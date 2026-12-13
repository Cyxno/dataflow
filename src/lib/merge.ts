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
import type { Dataset, DataType } from './types.js';

export interface MergeSource {
  id: string;
  /** File base name (extension stripped) — also the default source-label value. */
  name: string;
  labels: string[];
  rows: string[][];
}

/**
 * Adapt an in-memory Dataset (existing workbook sheet / API sheet) to
 * the join engine's source shape (0.6.0 Fase F). Labels come from the
 * dataset columns; rows pass through by reference (engine never
 * mutates inputs). This is the only wiring the join UI needs — the
 * engine itself is unchanged.
 */
export function datasetToMergeSource(dataset: Dataset): MergeSource {
  return {
    id: dataset.id,
    name: dataset.name,
    labels: dataset.columns.map((c) => c.label),
    rows: dataset.rows,
  };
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
  /** Fase 4: present when this result came from a join (carried through the commit route). */
  joinStats?: JoinPreCount;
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
/* Join — legacy single-key (0.3) plus advanced multi-key (0.4.0)      */
/* ------------------------------------------------------------------ */

/** Legacy join plan (0.3): single key pair, left/inner, first-match. Kept working unchanged. */
export interface JoinPlan {
  left: MergeSource;
  right: MergeSource;
  leftKeyIndex: number;
  rightKeyIndex: number;
  mode: 'left' | 'inner';
  caseSensitive?: boolean;
}

export type JoinMode = 'inner' | 'left' | 'right' | 'full';
export type JoinMatchMode = 'first' | 'all';

export interface JoinKeyPair {
  leftIndex: number;
  rightIndex: number;
}

/** Advanced join plan (0.4.0 Fase 4): multi-key, four modes, first/all matching. */
export interface JoinPlanV2 {
  left: MergeSource;
  right: MergeSource;
  keyPairs: JoinKeyPair[];
  mode: JoinMode;
  /** 'first' (default): at most one match per left row — the legacy behaviour. */
  matchMode?: JoinMatchMode;
  caseSensitive?: boolean;
  /** Selected right-side output columns (indexes into right.labels); default depends on mode (see buildJoinV2). */
  rightColumnIndexes?: number[];
  /** Prepended to every right-side output label before collision suffixing. */
  rightLabelPrefix?: string;
  /**
   * Explicit many-to-many opt-in. Required when matchMode is 'all' and the
   * pre-count shows actual row multiplication (see countJoinOutput).
   */
  allowManyToMany?: boolean;
}

/** Expected output size and match statistics, computed BEFORE building any rows. */
export interface JoinPreCount {
  outputRows: number;
  matchedLeftRows: number;
  leftOnlyRows: number;
  rightOnlyRows: number;
  matchedPairs: number;
  duplicateRightKeyCount: number;
  /** True when matchMode 'all' would actually multiply rows. */
  requiresOptIn: boolean;
  /** outputRows > JOIN_WARNING_ROWS — warn before building. */
  exceedsWarning: boolean;
  /** outputRows > JOIN_MAX_ROWS — refuse to build. */
  exceedsLimit: boolean;
}

export interface JoinResult {
  labels: string[];
  rows: string[][];
  matched: number;
  leftUnmatched: number;
  /** Distinct right-side keys never matched by any left row. */
  rightUnmatchedKeys: number;
  /** Right-side keys occurring more than once (first occurrence wins in 'first' mode). */
  duplicateRightKeys: { key: string; count: number }[];
  /** Fase 4 additions (superset — legacy fields above keep their 0.3 meaning). */
  mode: JoinMode;
  matchMode: JoinMatchMode;
  matchedPairs: number;
  rightOnlyRows: number;
  outputRows: number;
  preCount: JoinPreCount;
}

/** Above this many expected output rows the UI must warn. */
export const JOIN_WARNING_ROWS = 250_000;
/** Above this many expected output rows the join is refused (no partial result). */
export const JOIN_MAX_ROWS = 1_000_000;

function joinKey(value: string, caseSensitive: boolean): string {
  const v = value ?? '';
  return caseSensitive ? v.trim() : v.trim().toLowerCase();
}

/** Adapts a legacy single-pair plan to v2 (first-match, same mode/case handling). */
export function joinPlanFromLegacy(plan: JoinPlan): JoinPlanV2 {
  return {
    left: plan.left,
    right: plan.right,
    keyPairs: [{ leftIndex: plan.leftKeyIndex, rightIndex: plan.rightKeyIndex }],
    mode: plan.mode,
    matchMode: 'first',
    ...(plan.caseSensitive !== undefined ? { caseSensitive: plan.caseSensitive } : {}),
  };
}

function validateJoinPlanV2(plan: JoinPlanV2): { caseSensitive: boolean; matchMode: JoinMatchMode } {
  if (plan.keyPairs.length === 0) throw new Error('Join requires at least one key pair.');
  const seenLeft = new Set<number>();
  const seenRight = new Set<number>();
  for (const pair of plan.keyPairs) {
    if (pair.leftIndex < 0 || pair.leftIndex >= plan.left.labels.length) {
      throw new Error(`Left key index out of range: ${pair.leftIndex}`);
    }
    if (pair.rightIndex < 0 || pair.rightIndex >= plan.right.labels.length) {
      throw new Error(`Right key index out of range: ${pair.rightIndex}`);
    }
    if (seenLeft.has(pair.leftIndex) || seenRight.has(pair.rightIndex)) {
      throw new Error('Each column can be used in at most one key pair.');
    }
    seenLeft.add(pair.leftIndex);
    seenRight.add(pair.rightIndex);
  }
  if (plan.rightColumnIndexes) {
    const seen = new Set<number>();
    for (const idx of plan.rightColumnIndexes) {
      if (idx < 0 || idx >= plan.right.labels.length) throw new Error(`Right output column out of range: ${idx}`);
      if (seen.has(idx)) throw new Error(`Right output column repeated: ${idx}`);
      seen.add(idx);
    }
  }
  return {
    caseSensitive: plan.caseSensitive ?? false,
    matchMode: plan.matchMode ?? 'first',
  };
}

interface RightIndex {
  byEncodedKey: Map<string, { values: string[]; rowIndexes: number[] }>;
}

/** Normalized composite key values for a row; matchable only when every component is non-empty. */
function compositeKey(
  row: string[],
  indexes: number[],
  caseSensitive: boolean,
): { values: string[]; matchable: boolean } {
  const values = indexes.map((i) => joinKey(row[i] ?? '', caseSensitive));
  return { values, matchable: values.every((v) => v !== '') };
}

function buildRightIndex(plan: JoinPlanV2, caseSensitive: boolean): RightIndex {
  const rightKeyIndexes = plan.keyPairs.map((p) => p.rightIndex);
  const byEncodedKey = new Map<string, { values: string[]; rowIndexes: number[] }>();
  plan.right.rows.forEach((row, ri) => {
    const { values, matchable } = compositeKey(row, rightKeyIndexes, caseSensitive);
    if (!matchable) return;
    const encoded = JSON.stringify(values);
    const existing = byEncodedKey.get(encoded);
    if (existing) existing.rowIndexes.push(ri);
    else byEncodedKey.set(encoded, { values, rowIndexes: [ri] });
  });
  return { byEncodedKey };
}

/**
 * Computes the expected join output size and match statistics without
 * building result rows. This is the safety gate for many-to-many:
 * callers must check exceedsLimit (refuse) and exceedsWarning (warn)
 * and, for actual multiplication under matchMode 'all', require the
 * explicit allowManyToMany opt-in before building.
 */
export function countJoinOutput(plan: JoinPlanV2): JoinPreCount {
  const { caseSensitive, matchMode } = validateJoinPlanV2(plan);
  const { byEncodedKey } = buildRightIndex(plan, caseSensitive);
  const leftKeyIndexes = plan.keyPairs.map((p) => p.leftIndex);

  let matchedLeftRows = 0;
  let matchedPairs = 0;
  const usedRightRows = new Set<number>();
  const matchedKeys = new Set<string>();

  for (const lrow of plan.left.rows) {
    const { values, matchable } = compositeKey(lrow, leftKeyIndexes, caseSensitive);
    if (!matchable) continue;
    const encoded = JSON.stringify(values);
    const entry = byEncodedKey.get(encoded);
    if (!entry) continue;
    matchedLeftRows++;
    matchedKeys.add(encoded);
    if (matchMode === 'first') {
      matchedPairs++;
      usedRightRows.add(entry.rowIndexes[0]!);
    } else {
      matchedPairs += entry.rowIndexes.length;
      for (const ri of entry.rowIndexes) usedRightRows.add(ri);
    }
  }

  const leftOnlyRows = plan.left.rows.length - matchedLeftRows;
  const rightOnlyRows = plan.right.rows.length - usedRightRows.size;
  let outputRows: number;
  switch (plan.mode) {
    case 'inner':
      outputRows = matchedPairs;
      break;
    case 'left':
      outputRows = matchedPairs + leftOnlyRows;
      break;
    case 'right':
      outputRows = matchedPairs + rightOnlyRows;
      break;
    case 'full':
      outputRows = matchedPairs + leftOnlyRows + rightOnlyRows;
      break;
  }
  const duplicateRightKeyCount = [...byEncodedKey.values()].filter((e) => e.rowIndexes.length > 1).length;
  return {
    outputRows,
    matchedLeftRows,
    leftOnlyRows,
    rightOnlyRows,
    matchedPairs,
    duplicateRightKeyCount,
    requiresOptIn: matchMode === 'all' && matchedPairs > matchedLeftRows,
    exceedsWarning: outputRows > JOIN_WARNING_ROWS,
    exceedsLimit: outputRows > JOIN_MAX_ROWS,
  };
}

/**
 * Builds a join result from a v2 plan.
 *
 * Deterministic order: left rows in original order (each followed by
 * its matches in right-row order under matchMode 'all'), then — for
 * right/full — unmatched right rows in original order with coalesced
 * key values in the left key columns.
 *
 * Output columns: all left columns, then the selected right columns.
 * By default the right key columns are excluded for inner/left
 * (legacy behaviour) and included for right/full (their values would
 * otherwise be lost for unmatched right rows). Colliding right labels
 * are suffixed with the right source name; rightLabelPrefix is applied
 * before that check. Empty keys (any component empty) never match.
 *
 * Throws instead of returning a partial result when the pre-count
 * exceeds JOIN_MAX_ROWS, or when many-to-many multiplication would
 * occur without allowManyToMany.
 */
export function buildJoinV2(plan: JoinPlanV2): JoinResult {
  const { caseSensitive, matchMode } = validateJoinPlanV2(plan);
  const preCount = countJoinOutput(plan);
  if (preCount.exceedsLimit) {
    throw new Error(
      `Join would produce ${preCount.outputRows} rows, exceeding the limit of ${JOIN_MAX_ROWS}. Refine the keys or filters first.`,
    );
  }
  if (preCount.requiresOptIn && plan.allowManyToMany !== true) {
    throw new Error('Many-to-many join requires explicit opt-in (allowManyToMany).');
  }
  const { left, right } = plan;
  const { byEncodedKey } = buildRightIndex(plan, caseSensitive);
  const leftKeyIndexes = plan.keyPairs.map((p) => p.leftIndex);
  const rightKeyIndexes = plan.keyPairs.map((p) => p.rightIndex);
  const rightKeySet = new Set(rightKeyIndexes);

  const rightValueIndexes = plan.rightColumnIndexes
    ? [...plan.rightColumnIndexes]
    : right.labels.map((_, i) => i).filter((i) => plan.mode === 'right' || plan.mode === 'full' || !rightKeySet.has(i));
  const prefix = plan.rightLabelPrefix ?? '';
  const leftLabelSet = new Set(left.labels.map((l) => l.toLowerCase()));
  const rightLabels = rightValueIndexes.map((i) => {
    const label = `${prefix}${right.labels[i]!}`;
    return leftLabelSet.has(label.toLowerCase()) ? `${label} (${right.name})` : label;
  });
  const labels = normalizeColumnNames([...left.labels, ...rightLabels]);

  const duplicateRightKeys = [...byEncodedKey.values()]
    .filter((e) => e.rowIndexes.length > 1)
    .map((e) => ({ key: e.values.join(' · '), count: e.rowIndexes.length }))
    .sort((a, b) => b.count - a.count);

  const rows: string[][] = [];
  const usedRightRows = new Set<number>();
  const matchedKeys = new Set<string>();
  let matched = 0;
  let leftUnmatched = 0;
  let matchedPairs = 0;

  for (const lrow of left.rows) {
    const { values, matchable } = compositeKey(lrow, leftKeyIndexes, caseSensitive);
    const entry = matchable ? byEncodedKey.get(JSON.stringify(values)) : undefined;
    if (!entry) {
      leftUnmatched++;
      if (plan.mode === 'left' || plan.mode === 'full') {
        rows.push([...lrow, ...rightValueIndexes.map(() => '')]);
      }
      continue;
    }
    matched++;
    matchedKeys.add(JSON.stringify(values));
    const selected = matchMode === 'first' ? [entry.rowIndexes[0]!] : entry.rowIndexes;
    matchedPairs += selected.length;
    for (const ri of selected) {
      usedRightRows.add(ri);
      const rrow = right.rows[ri]!;
      rows.push([...lrow, ...rightValueIndexes.map((i) => rrow[i] ?? '')]);
    }
  }

  let rightOnlyRows = 0;
  if (plan.mode === 'right' || plan.mode === 'full') {
    right.rows.forEach((rrow, ri) => {
      if (usedRightRows.has(ri)) return;
      rightOnlyRows++;
      const leftPart = left.labels.map(() => '');
      plan.keyPairs.forEach((pair) => {
        leftPart[pair.leftIndex] = rrow[pair.rightIndex] ?? '';
      });
      rows.push([...leftPart, ...rightValueIndexes.map((i) => rrow[i] ?? '')]);
    });
  }

  const rightUnmatchedKeys = [...byEncodedKey.keys()].filter((k) => !matchedKeys.has(k)).length;

  return {
    labels,
    rows,
    matched,
    leftUnmatched,
    rightUnmatchedKeys,
    duplicateRightKeys,
    mode: plan.mode,
    matchMode,
    matchedPairs,
    rightOnlyRows,
    outputRows: rows.length,
    preCount,
  };
}

/**
 * Legacy entry point (0.3 behaviour frozen): single key pair,
 * left/inner, first-match-wins, rows never multiply, empty keys
 * never match, colliding right labels suffixed with the right name.
 * Delegates to buildJoinV2 via joinPlanFromLegacy.
 */
export function buildJoin(plan: JoinPlan): JoinResult {
  return buildJoinV2(joinPlanFromLegacy(plan));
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
