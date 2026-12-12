/**
 * Before/after preview core (0.4.0, started in Fase 1 per plan D1;
 * the generic PreviewDialog component follows in Fase 6).
 *
 * Pure diff between two datasets: exact totals computed in one pass
 * (no copies of either dataset), plus a deterministic sample of the
 * first changed cells in row-major order. Columns are matched by
 * stable column id, rows by index within the aligned prefix.
 *
 * Alignment caveat (by design): for structural operations that
 * remove rows (duplicate removal, joins), index alignment shifts
 * after the first removed row, so per-cell diffs are only
 * meaningful for same-shape results. Structural ops therefore supply
 * their own row-level metadata (see duplicates.ts reports); this
 * diff provides the uniform totals/sample for in-place changes and
 * the removed/added counts everywhere.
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
    sample,
    sampleTruncated: changedCells > sample.length,
  };
}
