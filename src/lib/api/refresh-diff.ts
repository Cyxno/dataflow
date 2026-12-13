/**
 * Grid diff for API refresh preview (0.6.0 Fase F, ADR-0005).
 * Pure positional comparison aligned by column label: rows are
 * compared in order over the columns present in both grids;
 * added/removed rows are the length delta beyond the overlap.
 */
export interface GridDiff {
  addedRows: number;
  removedRows: number;
  changedRows: number;
  unchangedRows: number;
  addedColumns: string[];
  removedColumns: string[];
  commonColumns: string[];
}

export function diffGrids(
  oldLabels: readonly string[],
  oldRows: readonly (readonly string[])[],
  newLabels: readonly string[],
  newRows: readonly (readonly string[])[],
): GridDiff {
  const oldIndex = new Map<string, number>();
  oldLabels.forEach((label, i) => {
    if (!oldIndex.has(label)) oldIndex.set(label, i);
  });
  const newIndex = new Map<string, number>();
  newLabels.forEach((label, i) => {
    if (!newIndex.has(label)) newIndex.set(label, i);
  });

  const commonColumns: string[] = [];
  const seenCommon = new Set<string>();
  for (const label of newLabels) {
    if (oldIndex.has(label) && !seenCommon.has(label)) {
      commonColumns.push(label);
      seenCommon.add(label);
    }
  }
  const addedColumns = newLabels.filter((l) => !oldIndex.has(l));
  const removedColumns = oldLabels.filter((l) => !newIndex.has(l));

  const overlap = Math.min(oldRows.length, newRows.length);
  let changedRows = 0;
  let unchangedRows = 0;
  for (let r = 0; r < overlap; r++) {
    const oldRow = oldRows[r]!;
    const newRow = newRows[r]!;
    let differs = false;
    for (const label of commonColumns) {
      const ov = oldRow[oldIndex.get(label)!] ?? '';
      const nv = newRow[newIndex.get(label)!] ?? '';
      if (ov !== nv) {
        differs = true;
        break;
      }
    }
    if (differs) changedRows++;
    else unchangedRows++;
  }

  return {
    addedRows: Math.max(0, newRows.length - oldRows.length),
    removedRows: Math.max(0, oldRows.length - newRows.length),
    changedRows,
    unchangedRows,
    addedColumns,
    removedColumns,
    commonColumns,
  };
}
