/**
 * CSV append/merge engine (0.3 Phase D) — pure functions, no UI.
 *
 * The wizard (UI) owns the *plan*: which output columns exist and how
 * each source column maps onto them. This module owns:
 *  - column-match suggestions (exact / case / normalized / synonym /
 *    similar) — suggestions are always shown for confirmation, never
 *    applied silently below the confidence threshold;
 *  - building the combined rows (missing values filled empty,
 *    original text preserved verbatim);
 *  - duplicate counting/removal (exact rows or chosen key columns);
 *  - type-inconsistency warnings (values are never coerced).
 */
import { detectType, normalizeColumnNames, removeDuplicateRows } from './data-engine.js';
import type { DataType } from './types.js';

export interface MergeSource {
  id: string;
  /** File base name (extension stripped) — also the default source-label value. */
  name: string;
  labels: string[];
  rows: string[][];
}

/* ------------------------------------------------------------------ */
/* Column matching suggestions                                         */
/* ------------------------------------------------------------------ */

export type MatchConfidence = 'exact' | 'case' | 'normalized' | 'synonym' | 'similar';

export interface ColumnSuggestion {
  targetIndex: number;
  confidence: MatchConfidence;
  /** 0..1 heuristic confidence. */
  score: number;
}

export function normalizeLabelForMatch(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Small NL↔EN synonym set for common spreadsheet headers (normalized forms). */
const SYNONYM_PAIRS: [string, string][] = [
  ['medewerker', 'employee'],
  ['werknemer', 'employee'],
  ['personeel', 'employee'],
  ['naam', 'name'],
  ['klant', 'customer'],
  ['afnemer', 'customer'],
  ['prijs', 'price'],
  ['bedrag', 'amount'],
  ['totaal', 'total'],
  ['datum', 'date'],
  ['aantal', 'quantity'],
  ['hoeveelheid', 'quantity'],
  ['qty', 'quantity'],
  ['stad', 'city'],
  ['plaats', 'city'],
  ['woonplaats', 'city'],
  ['adres', 'address'],
  ['telefoon', 'phone'],
  ['tel', 'phone'],
  ['factuur', 'invoice'],
  ['bestelling', 'order'],
  ['artikel', 'product'],
  ['product', 'product'],
  ['omschrijving', 'description'],
  ['beschrijving', 'description'],
  ['status', 'status'],
  ['categorie', 'category'],
  ['land', 'country'],
  ['postcode', 'postal code'],
  ['email', 'email'],
  ['e mail', 'email'],
  ['id', 'identifier'],
  ['nummer', 'number'],
  ['omschrijving', 'description'],
  ['begin datum', 'start date'],
  ['eind datum', 'end date'],
  ['startdatum', 'start date'],
  ['einddatum', 'end date'],
];

const SYNONYM_CANONICAL = new Map<string, string>();
for (const [a, b] of SYNONYM_PAIRS) {
  SYNONYM_CANONICAL.set(a, b);
  SYNONYM_CANONICAL.set(b, b);
}

function levenshtein(a: string, b: string): number {
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(
        dp[j]! + 1,
        dp[j - 1]! + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/**
 * Suggests the best target column for one source label, or null when
 * nothing is confident enough (≥ 0.80). Matching order: exact string,
 * case-insensitive, normalized, synonym dictionary, token containment
 * ("Employee Name" → "Employee"), then edit-distance similarity.
 */
export function suggestColumnMatch(
  sourceLabel: string,
  targetLabels: string[],
): ColumnSuggestion | null {
  const src = sourceLabel.trim();
  if (src === '') return null;

  const exact = targetLabels.findIndex((t) => t === src);
  if (exact >= 0) return { targetIndex: exact, confidence: 'exact', score: 1 };

  const lower = targetLabels.findIndex((t) => t.toLowerCase() === src.toLowerCase());
  if (lower >= 0) return { targetIndex: lower, confidence: 'case', score: 0.97 };

  const normSrc = normalizeLabelForMatch(src);
  const normTargets = targetLabels.map(normalizeLabelForMatch);
  const normalized = normTargets.findIndex((t) => t === normSrc);
  if (normalized >= 0) return { targetIndex: normalized, confidence: 'normalized', score: 0.93 };

  const canonSrc = SYNONYM_CANONICAL.get(normSrc);
  if (canonSrc) {
    const syn = normTargets.findIndex((t) => {
      if (t === normSrc || SYNONYM_CANONICAL.get(t) === canonSrc) return true;
      // Token-level: "Datum" → "Order Date" (canonical 'date' is a target token)
      return t
        .split(' ')
        .filter(Boolean)
        .some((tok) => tok === canonSrc || SYNONYM_CANONICAL.get(tok) === canonSrc);
    });
    if (syn >= 0) return { targetIndex: syn, confidence: 'synonym', score: 0.88 };
  }

  // Token containment: whole normalized target appears inside the source
  // (or vice versa) as a token sequence, e.g. "employee name" ⊃ "employee".
  const srcTokens = new Set(normSrc.split(' ').filter(Boolean));
  let best: ColumnSuggestion | null = null;
  normTargets.forEach((t, idx) => {
    if (t === '' || normSrc === '') return;
    const tTokens = t.split(' ').filter(Boolean);
    const contained =
      tTokens.every((tok) => srcTokens.has(tok)) ||
      normSrc.split(' ').filter(Boolean).every((tok) => tTokens.includes(tok));
    if (contained) {
      const score = 0.85;
      if (!best || score > best.score) best = { targetIndex: idx, confidence: 'similar', score };
    }
  });
  if (best) return best;

  // Edit-distance similarity on normalized labels.
  let bestRatio = 0;
  let bestIdx = -1;
  normTargets.forEach((t, idx) => {
    if (t === '' ) return;
    const dist = levenshtein(normSrc, t);
    const maxLen = Math.max(normSrc.length, t.length);
    const ratio = maxLen === 0 ? 1 : 1 - dist / maxLen;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestIdx = idx;
    }
  });
  if (bestIdx >= 0 && bestRatio >= 0.82) {
    return { targetIndex: bestIdx, confidence: 'similar', score: Math.round(bestRatio * 100) / 100 };
  }
  return null;
}

/** Suggestions for every source column (null = no confident match). */
export function suggestMapping(
  sourceLabels: string[],
  targetLabels: string[],
): (ColumnSuggestion | null)[] {
  return sourceLabels.map((label) => suggestColumnMatch(label, targetLabels));
}

/* ------------------------------------------------------------------ */
/* Append / UNION builder                                              */
/* ------------------------------------------------------------------ */

export interface AppendSourcePlan {
  source: MergeSource;
  /** Per source column: output column index, or -1 to ignore the column. */
  mapping: number[];
}

export type DuplicateMode =
  | { mode: 'keep' }
  | { mode: 'exact' }
  | { mode: 'keys'; keyOutputIndexes: number[] };

export interface AppendPlan {
  outputColumns: string[];
  sources: AppendSourcePlan[];
  includeSourceColumn?: boolean;
  sourceColumnLabel?: string;
  duplicates?: DuplicateMode;
}

export interface TypeWarning {
  column: string;
  outputIndex: number;
  types: { source: string; type: DataType }[];
}

export interface AppendResult {
  labels: string[];
  rows: string[][];
  inputRows: number;
  outputRows: number;
  duplicatesRemoved: number;
  perSourceRows: number[];
  typeWarnings: TypeWarning[];
}

const DEFAULT_SOURCE_LABEL = '_Source file';

/**
 * Builds the combined dataset from a confirmed plan. Values are copied
 * verbatim (no coercion); unmapped/missing cells become ''. Duplicate
 * handling runs after alignment and is counted, never silent.
 */
export function buildAppend(plan: AppendPlan): AppendResult {
  const includeSource = plan.includeSourceColumn === true;
  const labels = normalizeColumnNames([
    ...plan.outputColumns,
    ...(includeSource ? [plan.sourceColumnLabel ?? DEFAULT_SOURCE_LABEL] : []),
  ]);
  const width = labels.length;
  const sourceColIndex = width - 1;
  const rows: string[][] = [];
  const perSourceRows: number[] = [];

  for (const { source, mapping } of plan.sources) {
    perSourceRows.push(source.rows.length);
    for (const row of source.rows) {
      const out: string[] = new Array(width).fill('');
      mapping.forEach((targetIdx, sourceColIdx) => {
        if (targetIdx >= 0 && targetIdx < width) out[targetIdx] = row[sourceColIdx] ?? '';
      });
      if (includeSource) out[sourceColIndex] = source.name;
      rows.push(out);
    }
  }

  const inputRows = rows.length;
  const dup = plan.duplicates ?? { mode: 'keep' as const };
  let resultRows = rows;
  if (dup.mode === 'exact') resultRows = removeDuplicateRows(rows);
  else if (dup.mode === 'keys' && dup.keyOutputIndexes.length > 0) {
    resultRows = removeDuplicateRows(rows, dup.keyOutputIndexes);
  }

  // Type-inconsistency warnings: per output column, compare the detected
  // type of each contributing source column (raw values, no coercion).
  const typeWarnings: TypeWarning[] = [];
  plan.outputColumns.forEach((label, outIdx) => {
    const seen = new Map<string, DataType>();
    for (const { source, mapping } of plan.sources) {
      const srcCols = mapping
        .map((targetIdx, srcIdx) => (targetIdx === outIdx ? srcIdx : -1))
        .filter((i) => i >= 0);
      for (const srcIdx of srcCols) {
        const values = source.rows.map((r) => r[srcIdx] ?? '');
        if (values.every((v) => v.trim() === '')) continue;
        const detected = detectType(values);
        const key = source.name;
        if (!seen.has(key)) seen.set(key, detected.type);
      }
    }
    const distinct = new Set(seen.values());
    if (distinct.size > 1) {
      typeWarnings.push({
        column: labels[outIdx] ?? label,
        outputIndex: outIdx,
        types: [...seen.entries()].map(([source, type]) => ({ source, type })),
      });
    }
  });

  return {
    labels,
    rows: resultRows,
    inputRows,
    outputRows: resultRows.length,
    duplicatesRemoved: inputRows - resultRows.length,
    perSourceRows,
    typeWarnings,
  };
}

/* ------------------------------------------------------------------ */
/* Join (left / inner on one key pair) — never multiplies rows         */
/* ------------------------------------------------------------------ */

export interface JoinPlan {
  left: MergeSource;
  right: MergeSource;
  leftKeyIndex: number;
  rightKeyIndex: number;
  mode: 'left' | 'inner';
  caseSensitive?: boolean;
}

export interface JoinResult {
  labels: string[];
  rows: string[][];
  matched: number;
  leftUnmatched: number;
  /** Distinct right-side keys never matched by any left row. */
  rightUnmatchedKeys: number;
  /** Right-side keys occurring more than once (first occurrence wins). */
  duplicateRightKeys: { key: string; count: number }[];
}

function joinKey(value: string, caseSensitive: boolean): string {
  const v = value ?? '';
  return caseSensitive ? v.trim() : v.trim().toLowerCase();
}

/**
 * Builds a left or inner join on a single key pair.
 *
 * Safety rules (never silently misleading):
 *  - Right-side duplicate keys: the FIRST right row wins; every
 *    duplicated key is reported with its count. Rows are never
 *    multiplied (no many-to-many explosion).
 *  - Empty keys never match (left rows with empty keys are unmatched;
 *    inner join drops them).
 *  - Colliding right column names are suffixed with the right file
 *    name so nothing is silently overwritten.
 *  - Source rows are referenced only where untouched; output rows are
 *    new arrays (result is a new dataset by design).
 */
export function buildJoin(plan: JoinPlan): JoinResult {
  const caseSensitive = plan.caseSensitive ?? false;
  const { left, right } = plan;

  const rightIndexByKey = new Map<string, number>();
  const rightKeyCounts = new Map<string, number>();
  right.rows.forEach((row, ri) => {
    const key = joinKey(row[plan.rightKeyIndex] ?? '', caseSensitive);
    if (key === '') return;
    rightKeyCounts.set(key, (rightKeyCounts.get(key) ?? 0) + 1);
    if (!rightIndexByKey.has(key)) rightIndexByKey.set(key, ri);
  });
  const duplicateRightKeys = [...rightKeyCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count);

  const rightValueIndexes = right.labels
    .map((_, i) => i)
    .filter((i) => i !== plan.rightKeyIndex);
  const leftLabelSet = new Set(left.labels.map((l) => l.toLowerCase()));
  const rightLabels = rightValueIndexes.map((i) => {
    const label = right.labels[i]!;
    return leftLabelSet.has(label.toLowerCase()) ? `${label} (${right.name})` : label;
  });
  const labels = normalizeColumnNames([...left.labels, ...rightLabels]);

  const rows: string[][] = [];
  let matched = 0;
  let leftUnmatched = 0;
  const matchedRightKeys = new Set<string>();

  for (const lrow of left.rows) {
    const key = joinKey(lrow[plan.leftKeyIndex] ?? '', caseSensitive);
    const hitIdx = key === '' ? undefined : rightIndexByKey.get(key);
    if (hitIdx === undefined) {
      leftUnmatched++;
      if (plan.mode === 'left') {
        rows.push([...lrow, ...rightValueIndexes.map(() => '')]);
      }
      continue;
    }
    matched++;
    matchedRightKeys.add(key);
    const rrow = right.rows[hitIdx]!;
    rows.push([...lrow, ...rightValueIndexes.map((i) => rrow[i] ?? '')]);
  }

  const rightUnmatchedKeys = [...rightIndexByKey.keys()].filter((k) => !matchedRightKeys.has(k)).length;

  return { labels, rows, matched, leftUnmatched, rightUnmatchedKeys, duplicateRightKeys };
}

/** Counts rows that WOULD be removed for a duplicate mode (preview, no build). */
export function countDuplicatesRemoved(
  rows: string[][],
  mode: DuplicateMode,
): number {
  if (mode.mode === 'keep') return 0;
  if (mode.mode === 'exact') return rows.length - removeDuplicateRows(rows).length;
  if (mode.keyOutputIndexes.length === 0) return 0;
  return rows.length - removeDuplicateRows(rows, mode.keyOutputIndexes).length;
}
