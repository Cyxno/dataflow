/**
 * Before/after preview core (0.4.0 Fase 1 diff, Fase 6 generic model).
 *
 * Pure diff between two datasets: exact totals computed in one pass
 * (no copies of either dataset), plus a deterministic sample of the
 * first changed cells in row-major order. Columns are matched by
 * stable column id, rows by index within the aligned prefix.
 *
 * Row identity (Fase 6, explicit — there are no row ids in the model):
 *  - 'aligned': row i before IS row i after. Only meaningful when the
 *    operation preserves row count and order (in-place cell edits).
 *    Per-cell before/after comparison and changed-cell totals apply.
 *  - 'opaque': rows are reordered, removed, added or regrouped
 *    (sort, filter, dedupe, group, join, split/merge shape change).
 *    A positional diff would be actively misleading, so the sample
 *    shows output rows only and counts come from the operation's own
 *    stats (duplicates report, join pre-count, recipe report…) or,
 *    absent hints, the net length difference. 'auto' (default)
 *    picks 'aligned' only when column-id sequence AND row count are
 *    identical — the one case where alignment is provably sound.
 *
 * Memory: totals are one streaming pass; the sample is capped at
 * `sampleRows` rows holding references to existing strings. Building
 * a preview of a 250k-row result allocates the sample only — never a
 * second dataset or a full diff structure.
 */
import type { Dataset } from './types.js';

export interface PreviewSampleCell {
  /** Row index in the aligned prefix (same index in before and after). */
  rowIndex: number;
  columnId: string;
  columnLabel: string;
  before: string;
  after: string;
}

export interface DatasetPreviewDiff {
  changedCells: number;
  changedRows: number;
  removedRows: number;
  addedRows: number;
  newColumns: string[];
  removedColumns: string[];
  /** Labels of common columns with at least one changed cell (full-scan, sample-independent). */
  changedColumns: string[];
  /** First `sampleCap` changed cells, row-major deterministic order. */
  sample: PreviewSampleCell[];
  /** True when more changed cells exist beyond the sample. */
  sampleTruncated: boolean;
}

export function diffDatasets(
  before: Dataset,
  after: Dataset,
  options: { sampleCap?: number } = {},
): DatasetPreviewDiff {
  const sampleCap = Math.max(0, options.sampleCap ?? 100);
  const beforeById = new Map(before.columns.map((c) => [c.id, c]));
  const afterById = new Map(after.columns.map((c) => [c.id, c]));
  const newColumns = after.columns.filter((c) => !beforeById.has(c.id)).map((c) => c.label);
  const removedColumns = before.columns.filter((c) => !afterById.has(c.id)).map((c) => c.label);

  const aligned = Math.min(before.rows.length, after.rows.length);
  let changedCells = 0;
  let changedRows = 0;
  const sample: PreviewSampleCell[] = [];
  const changedColumnSet = new Set<string>();

  for (let r = 0; r < aligned; r++) {
    const brow = before.rows[r]!;
    const arow = after.rows[r]!;
    let rowChanged = false;
    after.columns.forEach((acol, aci) => {
      const bcol = beforeById.get(acol.id);
      if (!bcol) return; // new column: counted above, not a cell change
      const bci = before.columns.indexOf(bcol);
      const bv = brow[bci] ?? '';
      const av = arow[aci] ?? '';
      if (bv === av) return;
      changedCells++;
      changedColumnSet.add(acol.label);
      rowChanged = true;
      if (sample.length < sampleCap) {
        sample.push({ rowIndex: r, columnId: acol.id, columnLabel: acol.label, before: bv, after: av });
      }
    });
    if (rowChanged) changedRows++;
  }

  return {
    changedCells,
    changedRows,
    removedRows: Math.max(0, before.rows.length - after.rows.length),
    addedRows: Math.max(0, after.rows.length - before.rows.length),
    newColumns,
    removedColumns,
    changedColumns: [...changedColumnSet],
    sample,
    sampleTruncated: changedCells > sample.length,
  };
}

/* ------------------------------------------------------------------ */
/* Generic preview model (Fase 6) — presentation-ready, capped sample */
/* ------------------------------------------------------------------ */

export type PreviewOperationKind =
  | 'transform'
  | 'duplicates'
  | 'split-merge'
  | 'group'
  | 'join'
  | 'recipe'
  | 'generic';

export type PreviewRowIdentity = 'aligned' | 'opaque';

export interface PreviewWarning {
  level: 'warning' | 'error';
  message: string;
}

export interface PreviewSampleRow {
  /** Index in the output (after) dataset. */
  index: number;
  /** Values aligned to output columns; null in opaque mode. New columns have null before-values in aligned mode. */
  before: (string | null)[] | null;
  after: string[];
  /** Per-output-column changed flags (aligned mode; all false in opaque mode). */
  changed: boolean[];
}

export interface PreviewModel {
  title: string;
  description?: string;
  operation: PreviewOperationKind;
  rowIdentity: PreviewRowIdentity;
  inputRows: number;
  inputColumns: number;
  outputRows: number;
  outputColumns: number;
  outputLabels: string[];
  addedColumns: string[];
  removedColumns: string[];
  /** Columns present in both whose label changed, or (aligned) whose cells changed. */
  changedColumns: string[];
  addedRows: number;
  removedRows: number;
  changedRows: number;
  changedCells: number;
  sample: PreviewSampleRow[];
  sampleTruncated: boolean;
  warnings: PreviewWarning[];
}

export interface PreviewStatsHint {
  addedRows?: number;
  removedRows?: number;
  changedRows?: number;
  changedCells?: number;
}

export interface BuildPreviewModelInput {
  before: Dataset;
  after: Dataset;
  title: string;
  description?: string;
  operation?: PreviewOperationKind;
  /** 'auto' (default): aligned only when column-id sequence and row count match exactly. */
  rowIdentity?: PreviewRowIdentity | 'auto';
  /** Operation-supplied counts (required for meaningful opaque totals). */
  stats?: PreviewStatsHint;
  warnings?: PreviewWarning[];
  /** Max sample rows shown (default 8). Totals always cover the full datasets. */
  sampleRows?: number;
}

function sameColumnSequence(a: Dataset, b: Dataset): boolean {
  return a.columns.length === b.columns.length && a.columns.every((c, i) => c.id === b.columns[i]!.id);
}

export function buildPreviewModel(input: BuildPreviewModelInput): PreviewModel {
  const { before, after } = input;
  const sampleCap = Math.max(0, input.sampleRows ?? 8);
  const beforeById = new Map(before.columns.map((c) => [c.id, c]));
  const afterById = new Map(after.columns.map((c) => [c.id, c]));
  const beforeIndexById = new Map(before.columns.map((c, i) => [c.id, i]));

  const addedColumns = after.columns.filter((c) => !beforeById.has(c.id)).map((c) => c.label);
  const removedColumns = before.columns.filter((c) => !afterById.has(c.id)).map((c) => c.label);

  const identity: PreviewRowIdentity =
    input.rowIdentity === 'aligned' || input.rowIdentity === 'opaque'
      ? input.rowIdentity
      : sameColumnSequence(before, after) && before.rows.length === after.rows.length
        ? 'aligned'
        : 'opaque';

  const outputLabels = after.columns.map((c) => c.label);
  let addedRows: number;
  let removedRows: number;
  let changedRows: number;
  let changedCells: number;
  const changedColumnSet = new Set<string>();
  // renamed columns (same id, different label) count as changed in both modes
  for (const acol of after.columns) {
    const bcol = beforeById.get(acol.id);
    if (bcol && bcol.label !== acol.label) changedColumnSet.add(acol.label);
  }

  const sample: PreviewSampleRow[] = [];
  if (identity === 'aligned') {
    const diff = diffDatasets(before, after, { sampleCap: 0 });
    addedRows = input.stats?.addedRows ?? diff.addedRows;
    removedRows = input.stats?.removedRows ?? diff.removedRows;
    changedRows = input.stats?.changedRows ?? diff.changedRows;
    changedCells = input.stats?.changedCells ?? diff.changedCells;
    for (const label of diff.changedColumns) changedColumnSet.add(label);
    // Sample: first changed rows (deterministic), else the first rows for context.
    if (sampleCap > 0) {
      const pickRow = (r: number): PreviewSampleRow => {
        const brow = before.rows[r]!;
        const arow = after.rows[r]!;
        const beforeVals = after.columns.map((acol) => {
          const bi = beforeIndexById.get(acol.id);
          return bi === undefined ? null : (brow[bi] ?? '');
        });
        const afterVals = after.columns.map((_, ci) => arow[ci] ?? '');
        return {
          index: r,
          before: beforeVals,
          after: afterVals,
          changed: afterVals.map((av, ci) => beforeVals[ci] !== av),
        };
      };
      for (let r = 0; r < before.rows.length && sample.length < sampleCap; r++) {
        const probe = pickRow(r);
        if (probe.changed.some(Boolean)) sample.push(probe);
      }
      for (let r = 0; sample.length === 0 && r < Math.min(sampleCap, before.rows.length); r++) {
        sample.push(pickRow(r));
      }
    }
  } else {
    addedRows = input.stats?.addedRows ?? Math.max(0, after.rows.length - before.rows.length);
    removedRows = input.stats?.removedRows ?? Math.max(0, before.rows.length - after.rows.length);
    changedRows = input.stats?.changedRows ?? 0;
    changedCells = input.stats?.changedCells ?? 0;
    for (let r = 0; r < Math.min(sampleCap, after.rows.length); r++) {
      sample.push({
        index: r,
        before: null,
        after: after.columns.map((_, ci) => after.rows[r]![ci] ?? ''),
        changed: after.columns.map(() => false),
      });
    }
  }

  const relevantRows = identity === 'aligned' ? Math.min(before.rows.length, after.rows.length) : after.rows.length;
  return {
    title: input.title,
    ...(input.description !== undefined ? { description: input.description } : {}),
    operation: input.operation ?? 'generic',
    rowIdentity: identity,
    inputRows: before.rows.length,
    inputColumns: before.columns.length,
    outputRows: after.rows.length,
    outputColumns: after.columns.length,
    outputLabels,
    addedColumns,
    removedColumns,
    changedColumns: [...changedColumnSet],
    addedRows,
    removedRows,
    changedRows,
    changedCells,
    sample,
    sampleTruncated: relevantRows > sample.length,
    warnings: input.warnings ?? [],
  };
}
