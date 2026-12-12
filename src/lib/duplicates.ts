/**
 * Advanced duplicate detection (0.4.0 Fase 1) — pure functions, no UI.
 *
 * Finds rows that are duplicates on a chosen set of key columns under a
 * chosen comparison normalization, lets the caller pick a survivor per
 * group (default: first or last occurrence), optionally coalesces
 * missing values from the other group members into the survivor, and
 * removes the rest. Removal is a single new Dataset — applying it is
 * the caller's one-undo-step decision (see Editor integration); this
 * module never mutates its input and never deletes anything by itself.
 *
 * Determinism: groups are reported in first-occurrence order, rows
 * inside a group in dataset order, and the output dataset preserves
 * the original row order with survivors at their original positions.
 *
 * This complements — and deliberately does not replace — the basic
 * exact-match `removeDuplicateRows` in data-engine.ts, which existing
 * profiles, merge and stats code rely on.
 */
import type { Dataset } from './types.js';

/** How key-cell comparison is normalized before grouping. */
export interface DuplicateCompareOptions {
  /** When false (default), keys compare case-insensitively. */
  caseSensitive?: boolean;
  /** Trim each cell and collapse internal whitespace runs to one space. */
  normalizeWhitespace?: boolean;
  /**
   * NFKC-normalize, strip diacritics, then also apply whitespace
   * normalization and case folding (implies the two options above,
   * regardless of their values).
   */
  normalizeText?: boolean;
}

export interface DuplicateFindOptions extends DuplicateCompareOptions {
  /** Key columns, referenced by stable column id. At least one. */
  keyColumnIds: string[];
  /**
   * Rows whose key is empty in every key column after normalization:
   * 'exclude' (default) keeps them out of grouping entirely (mirrors
   * the join engine's empty-key policy); 'group' treats them as one group.
   */
  emptyKey?: 'exclude' | 'group';
}

export interface DuplicateGroup {
  /** Normalized key values, aligned with the report's key columns. */
  key: string[];
  /** Row indexes in dataset order (ascending). Always ≥ 2 entries. */
  rowIndexes: number[];
}

export interface DuplicateReport {
  groups: DuplicateGroup[];
  /** Key column indexes resolved against the dataset. */
  keyIndexes: number[];
  keyColumnIds: string[];
  totalRows: number;
  /** Rows beyond the survivor in every group (would be removed). */
  duplicateRows: number;
  /** Rows skipped because their key was empty (emptyKey: 'exclude'). */
  excludedEmptyRows: number;
}

export interface DuplicateRemovalOptions {
  /** Default survivor per group when no explicit choice is given. */
  keep?: 'first' | 'last';
  /**
   * Explicit survivor per group: group ordinal (index into
   * report.groups) → row index, which must be a member of that group.
   */
  survivors?: ReadonlyMap<number, number>;
  /**
   * Fill empty (trim-empty) survivor cells with the first non-empty
   * value for that column from the other group members, in row order.
   * Values are copied verbatim; only the survivor row is copied.
   */
  mergeMissingValues?: boolean;
}

export interface DuplicateRemovalResult {
  dataset: Dataset;
  /** Row indexes removed, ascending. */
  removedIndexes: number[];
  /** Survivor row index per group, aligned with report.groups. */
  survivorIndexes: number[];
  /** Cells filled by mergeMissingValues (0 when disabled). */
  mergedCells: number;
}

/**
 * Normalizes one key cell for comparison. Pipeline order is fixed:
 * NFKC + diacritic stripping (normalizeText) → whitespace trim/collapse
 * → case fold. Pure and locale-independent (Unicode default casing).
 */
export function normalizeDuplicateValue(value: string, opts: DuplicateCompareOptions = {}): string {
  let v = value ?? '';
  const normalizeText = opts.normalizeText === true;
  if (normalizeText) {
    v = v.normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '');
  }
  if (normalizeText || opts.normalizeWhitespace === true) {
    v = v.trim().replace(/\s+/g, ' ');
  }
  if (normalizeText || opts.caseSensitive !== true) {
    v = v.toLowerCase();
  }
  return v;
}

/** Collision-safe encoding of a normalized key tuple. */
export function encodeDuplicateKey(values: string[]): string {
  return JSON.stringify(values);
}

function resolveKeyIndexes(dataset: Dataset, keyColumnIds: string[]): number[] {
  if (keyColumnIds.length === 0) {
    throw new Error('At least one key column is required to find duplicates.');
  }
  return keyColumnIds.map((id) => {
    const idx = dataset.columns.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error(`Key column not found: ${id}`);
    return idx;
  });
}

/**
 * Groups duplicate rows on the chosen key columns. One pass with a
 * Map; keys reference existing cell strings (no row copies).
 */
export function findDuplicateGroups(dataset: Dataset, options: DuplicateFindOptions): DuplicateReport {
  const keyIndexes = resolveKeyIndexes(dataset, options.keyColumnIds);
  const emptyKey = options.emptyKey ?? 'exclude';
  const byKey = new Map<string, DuplicateGroup>();
  let excludedEmptyRows = 0;

  dataset.rows.forEach((row, rowIndex) => {
    const key = keyIndexes.map((ci) => normalizeDuplicateValue(row[ci] ?? '', options));
    const isEmpty = key.every((v) => v === '');
    if (isEmpty && emptyKey === 'exclude') {
      excludedEmptyRows++;
      return;
    }
    const encoded = encodeDuplicateKey(key);
    const existing = byKey.get(encoded);
    if (existing) existing.rowIndexes.push(rowIndex);
    else byKey.set(encoded, { key, rowIndexes: [rowIndex] });
  });

  const groups = [...byKey.values()].filter((g) => g.rowIndexes.length > 1);
  const duplicateRows = groups.reduce((sum, g) => sum + g.rowIndexes.length - 1, 0);
  return {
    groups,
    keyIndexes,
    keyColumnIds: [...options.keyColumnIds],
    totalRows: dataset.rows.length,
    duplicateRows,
    excludedEmptyRows,
  };
}

function pickSurvivor(
  group: DuplicateGroup,
  groupOrdinal: number,
  options: DuplicateRemovalOptions,
): number {
  const chosen = options.survivors?.get(groupOrdinal);
  if (chosen !== undefined) {
    if (!group.rowIndexes.includes(chosen)) {
      throw new Error(`Survivor row ${chosen} is not a member of duplicate group ${groupOrdinal}.`);
    }
    return chosen;
  }
  return options.keep === 'last' ? group.rowIndexes[group.rowIndexes.length - 1]! : group.rowIndexes[0]!;
}

/**
 * Builds the dataset that remains after keeping one survivor per
 * group. Unchanged rows (including unmerged survivors) are shared by
 * reference; a coalesced survivor is a single copied row.
 */
export function applyDuplicateRemoval(
  dataset: Dataset,
  report: DuplicateReport,
  options: DuplicateRemovalOptions = {},
): DuplicateRemovalResult {
  const removed = new Set<number>();
  const survivorIndexes: number[] = [];
  const coalesced = new Map<number, string[]>();

  report.groups.forEach((group, ordinal) => {
    const survivor = pickSurvivor(group, ordinal, options);
    survivorIndexes.push(survivor);
    for (const idx of group.rowIndexes) {
      if (idx !== survivor) removed.add(idx);
    }
    if (options.mergeMissingValues === true) {
      const base = dataset.rows[survivor] ?? [];
      const others = group.rowIndexes.filter((i) => i !== survivor);
      let copy: string[] | null = null;
      for (let ci = 0; ci < base.length; ci++) {
        if ((base[ci] ?? '').trim() !== '') continue;
        for (const otherIdx of others) {
          const candidate = dataset.rows[otherIdx]?.[ci] ?? '';
          if (candidate.trim() !== '') {
            copy ??= [...base];
            copy[ci] = candidate;
            break;
          }
        }
      }
      if (copy) coalesced.set(survivor, copy);
    }
  });

  let mergedCells = 0;
  for (const [idx, copy] of coalesced) {
    const base = dataset.rows[idx] ?? [];
    for (let ci = 0; ci < copy.length; ci++) {
      if (copy[ci] !== base[ci]) mergedCells++;
    }
  }

  if (removed.size === 0 && coalesced.size === 0) {
    return { dataset, removedIndexes: [], survivorIndexes, mergedCells: 0 };
  }
  const rows: string[][] = [];
  for (let i = 0; i < dataset.rows.length; i++) {
    if (removed.has(i)) continue;
    rows.push(coalesced.get(i) ?? dataset.rows[i]!);
  }
  return {
    dataset: { ...dataset, rows },
    removedIndexes: [...removed].sort((a, b) => a - b),
    survivorIndexes,
    mergedCells,
  };
}

/** Convenience: find + remove in one call (same semantics as the two steps). */
export function removeDuplicates(
  dataset: Dataset,
  options: DuplicateFindOptions & DuplicateRemovalOptions,
): DuplicateRemovalResult & { report: DuplicateReport } {
  const report = findDuplicateGroups(dataset, options);
  const result = applyDuplicateRemoval(dataset, report, options);
  return { ...result, report };
}
