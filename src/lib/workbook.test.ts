import { describe, expect, it } from 'vitest';
import {
  HISTORY_CHAR_BUDGET,
  pushHistorySnapshot,
  redoSnapshotStep,
  undoSnapshotStep,
  addWorksheet,
  appendDatasetsToWorkbook,
  createSheetViewState,
  createWorksheet,
  moveWorksheet,
  removeWorksheet,
  renameWorksheet,
  replaceSheetDataset,
  sanitizeSheetName,
  uniqueSheetName,
  workbookCellCount,
  workbookFromDataset,
  worksheetsFromDatasets,
  uniqueCopyLabel,
  effectiveFrozenIds,
  freezeThroughColumn,
  setWorksheetFrozenColumnIds,
  activeSheet,
  createWorkbook,
} from './workbook.js';
import { uid, type Dataset } from './types.js';

function ds(name = 'data', rows: string[][] = [['1']]): Dataset {
  return {
    id: uid(),
    name,
    columns: [{ id: uid(), label: 'A', type: 'text', visible: true, width: 100 }],
    rows,
  };
}

describe('sanitizeSheetName', () => {
  it('strips Excel-forbidden characters', () => {
    expect(sanitizeSheetName('Q1: [Sales]?')).toBe('Q1 Sales');
    expect(sanitizeSheetName('a/b\\c')).toBe('a b c');
  });
  it('truncates to 31 chars and falls back when empty', () => {
    expect(sanitizeSheetName('x'.repeat(40))).toHaveLength(31);
    expect(sanitizeSheetName('???')).toBe('Sheet');
    expect(sanitizeSheetName('   ')).toBe('Sheet');
    expect(sanitizeSheetName('', 'Data')).toBe('Data');
  });
});

describe('uniqueSheetName', () => {
  it('suffixes clashes case-insensitively', () => {
    const existing = [{ id: '1', name: 'Data' }];
    expect(uniqueSheetName('data', existing)).toBe('data (2)');
    expect(uniqueSheetName('Data', [...existing, { id: '2', name: 'Data (2)' }])).toBe('Data (3)');
  });
  it('ignores the sheet being renamed (exceptId)', () => {
    const existing = [
      { id: '1', name: 'Data' },
      { id: '2', name: 'Other' },
    ];
    expect(uniqueSheetName('Data', existing, '1')).toBe('Data');
  });
});

describe('workbook identity', () => {
  it('sheet ids are stable across rename and reorder', () => {
    const wb0 = workbookFromDataset('orders', ds());
    const id = wb0.sheets[0]!.id;
    const wb1 = renameWorksheet(wb0, id, 'Renamed');
    expect(wb1.sheets[0]!.id).toBe(id);
    expect(wb1.sheets[0]!.name).toBe('Renamed');
    // original untouched (pure ops)
    expect(wb0.sheets[0]!.name).not.toBe('Renamed');
  });

  it('reorder keeps ids and active sheet follows id, not position', () => {
    let wb = workbookFromDataset('wb', ds());
    const s2 = createWorksheet('Second', ds(), wb.sheets);
    wb = addWorksheet(wb, s2);
    const s3 = createWorksheet('Third', ds(), wb.sheets);
    wb = { ...addWorksheet(wb, s3), activeSheetId: s3.id };
    const moved = moveWorksheet(wb, s3.id, 0);
    expect(moved.sheets.map((s) => s.name)).toEqual(['Third', 'wb', 'Second']);
    expect(moved.sheets[0]!.id).toBe(s3.id);
    expect(activeSheet(moved)!.id).toBe(s3.id);
  });

  it('removeWorksheet activates a neighbour and refuses to empty the workbook', () => {
    let wb = workbookFromDataset('wb', ds());
    const only = wb.sheets[0]!.id;
    expect(removeWorksheet(wb, only)).toBe(wb);
    const s2 = createWorksheet('Two', ds(), wb.sheets);
    wb = addWorksheet(wb, s2);
    const after = removeWorksheet(wb, only);
    expect(after.sheets).toHaveLength(1);
    expect(after.activeSheetId).toBe(s2.id);
  });

  it('replaceSheetDataset swaps only the target sheet (others by reference)', () => {
    let wb = workbookFromDataset('wb', ds());
    const s2 = createWorksheet('Two', ds(), wb.sheets);
    wb = addWorksheet(wb, s2);
    const newDs = ds('edited', [['99']]);
    const out = replaceSheetDataset(wb, wb.sheets[0]!.id, newDs);
    expect(out.sheets[0]!.dataset).toBe(newDs);
    expect(out.sheets[1]).toBe(wb.sheets[1]);
    expect(out.sheets[0]!.id).toBe(wb.sheets[0]!.id);
  });

  it('cell and row counts sum across sheets', () => {
    let wb = workbookFromDataset('wb', ds('a', [['1'], ['2'], ['3']]));
    wb = addWorksheet(wb, createWorksheet('B', ds('b', [['1'], ['2']]), wb.sheets));
    expect(workbookCellCount(wb)).toBe(5); // 1 column each
  });
});

describe('building sheets from parsed datasets (import-all / add-sheet)', () => {
  it('sanitizes invalid names and dedupes duplicates', () => {
    const sheets = worksheetsFromDatasets([
      { name: 'Bad: Name?', dataset: ds() },
      { name: 'Bad Name', dataset: ds() },
      { name: '', dataset: ds() },
    ]);
    expect(sheets.map((s) => s.name)).toEqual(['Bad Name', 'Bad Name (2)', 'Sheet']);
    expect(new Set(sheets.map((s) => s.id)).size).toBe(3);
  });

  it('appendDatasetsToWorkbook adds sanitized sheets and activates the first added', () => {
    const wb0 = workbookFromDataset('book', ds());
    const firstName = wb0.sheets[0]!.name;
    const wb1 = appendDatasetsToWorkbook(wb0, [
      { name: firstName, dataset: ds() },
      { name: 'Extra [x]', dataset: ds() },
    ]);
    expect(wb1.sheets).toHaveLength(3);
    expect(wb1.sheets[1]!.name).toBe(`${firstName} (2)`);
    expect(wb1.sheets[2]!.name).toBe('Extra x');
    expect(wb1.activeSheetId).toBe(wb1.sheets[1]!.id);
    // original workbook untouched
    expect(wb0.sheets).toHaveLength(1);
  });

  it('handles an empty dataset (empty worksheet) without crashing', () => {
    const empty: Dataset = { id: uid(), name: 'empty', columns: [], rows: [] };
    const sheets = worksheetsFromDatasets([{ name: 'Leeg', dataset: empty }]);
    expect(sheets[0]!.dataset.columns).toEqual([]);
    expect(sheets[0]!.dataset.rows).toEqual([]);
  });
});

describe('freeze columns (Phase G)', () => {
  const col = (id: string, visible = true) => ({
    id, label: id, type: 'text' as const, visible, width: 120,
  });

  it('effectiveFrozenIds walks the visible prefix contiguously', () => {
    const cols = [col('a'), col('b'), col('c')];
    expect(effectiveFrozenIds(cols, ['a'])).toEqual(['a']);
    expect(effectiveFrozenIds(cols, ['a', 'b'])).toEqual(['a', 'b']);
    // non-contiguous config collapses to the true prefix
    expect(effectiveFrozenIds(cols, ['c'])).toEqual([]);
    expect(effectiveFrozenIds(cols, ['b'])).toEqual([]);
    expect(effectiveFrozenIds(cols, ['a', 'c'])).toEqual(['a']);
  });

  it('hidden columns do not break the prefix', () => {
    const cols = [col('a'), col('b', false), col('c')];
    expect(effectiveFrozenIds(cols, ['a', 'b', 'c'])).toEqual(['a', 'c']);
    expect(effectiveFrozenIds(cols, ['a', 'c'])).toEqual(['a', 'c']);
  });

  it('freezeThroughColumn freezes up to and including the target (visible order)', () => {
    const cols = [col('a'), col('b', false), col('c'), col('d')];
    expect(freezeThroughColumn(cols, [], 'a')).toEqual(['a']);
    expect(freezeThroughColumn(cols, [], 'c')).toEqual(['a', 'c']);
    expect(freezeThroughColumn(cols, ['a'], 'd')).toEqual(['a', 'c', 'd']);
    // hidden target: no-op
    expect(freezeThroughColumn(cols, ['a'], 'b')).toEqual(['a']);
    // unknown target: no-op
    expect(freezeThroughColumn(cols, [], 'nope')).toEqual([]);
  });

  it('unfreeze clears all; reorder keeps ids attached to their columns', () => {
    const cols = [col('a'), col('b'), col('c')];
    const frozen = freezeThroughColumn(cols, [], 'b');
    expect(effectiveFrozenIds(cols, frozen)).toEqual(['a', 'b']);
    const reordered = [cols[2]!, cols[0]!, cols[1]!];
    // c is now first and not frozen → prefix is empty (ids preserved for when order restores)
    expect(effectiveFrozenIds(reordered, frozen)).toEqual([]);
  });

  it('setWorksheetFrozenColumnIds only touches the target sheet', () => {
    const wb = createWorkbook('W', [
      createWorksheet('S1', ds('S1')),
      createWorksheet('S2', ds('S2')),
    ]);
    const next = setWorksheetFrozenColumnIds(wb, wb.sheets[0]!.id, ['x']);
    expect(next.sheets[0]!.frozenColumnIds).toEqual(['x']);
    expect(next.sheets[1]!.frozenColumnIds).toEqual([]);
    expect(wb.sheets[0]!.frozenColumnIds).toEqual([]);
  });
});

describe('undo/redo snapshot stacks (Phase B)', () => {
  it('push → undo → redo round-trips exactly', () => {
    let { history, redoStack } = pushHistorySnapshot([], [], 'v0');
    ({ history, redoStack } = pushHistorySnapshot(history, redoStack, 'v1'));
    const u = undoSnapshotStep(history, redoStack, 'v2');
    expect(u.restored).toBe('v1');
    expect(u.redoStack).toEqual(['v2']);
    const r = redoSnapshotStep(u.history, u.redoStack, 'v1');
    expect(r.restored).toBe('v2');
    expect(r.history[r.history.length - 1]).toBe('v1');
    expect(r.redoStack).toEqual([]);
  });

  it('a new change after undo clears the redo forward-history', () => {
    const u = undoSnapshotStep(['v0'], [], 'v1');
    expect(u.redoStack).toEqual(['v1']);
    const pushed = pushHistorySnapshot(u.history, u.redoStack, 'vX');
    expect(pushed.redoStack).toEqual([]);
    expect(redoSnapshotStep(pushed.history, pushed.redoStack, 'vY').restored).toBeNull();
  });

  it('multiple undo/redo steps walk the whole stack', () => {
    let h: string[] = [];
    let r: string[] = [];
    for (const v of ['a', 'b', 'c']) {
      const res = pushHistorySnapshot(h, r, v);
      h = res.history; r = res.redoStack;
    }
    const seq: (string | null)[] = [];
    let cur = 'd';
    for (let i = 0; i < 3; i++) {
      const u = undoSnapshotStep(h, r, cur);
      seq.push(u.restored);
      h = u.history; r = u.redoStack;
      cur = u.restored ?? cur;
    }
    expect(seq).toEqual(['c', 'b', 'a']);
    for (let i = 0; i < 3; i++) {
      const rd = redoSnapshotStep(h, r, cur);
      cur = rd.restored ?? cur;
      h = rd.history; r = rd.redoStack;
    }
    expect(cur).toBe('d');
  });

  it('byte budget bounds combined stacks, newest undo point always kept', () => {
    const big = 'x'.repeat(40_000_000); // 40M chars per snapshot
    let h: string[] = [];
    let r: string[] = [];
    for (let i = 0; i < 4; i++) {
      const res = pushHistorySnapshot(h, r, big + i);
      h = res.history; r = res.redoStack;
    }
    const total = h.reduce((s, x) => s + x.length, 0);
    expect(total).toBeLessThanOrEqual(HISTORY_CHAR_BUDGET);
    expect(h[h.length - 1]).toContain('x'.repeat(10) + '3');
    // a single oversized snapshot is still kept (one undo level)
    const single = pushHistorySnapshot([], [], 'y'.repeat(HISTORY_CHAR_BUDGET + 5));
    expect(single.history).toHaveLength(1);
  });

  it('undo/redo on empty stacks are no-ops', () => {
    expect(undoSnapshotStep([], [], 'cur').restored).toBeNull();
    expect(redoSnapshotStep([], [], 'cur').restored).toBeNull();
  });
});

describe('uniqueCopyLabel', () => {
  it('suffixes copy, copy 2, ... case-insensitively', () => {
    expect(uniqueCopyLabel(['Name'], 'Name')).toBe('Name copy');
    expect(uniqueCopyLabel(['Name', 'Name copy'], 'Name')).toBe('Name copy 2');
    expect(uniqueCopyLabel(['name COPY'], 'Name')).toBe('Name copy 2');
    expect(uniqueCopyLabel(['Name', 'Name copy', 'Name copy 2', 'Name copy 3'], 'Name')).toBe('Name copy 4');
  });
});

describe('SheetViewState isolation', () => {
  it('states are independent objects (per-sheet undo stacks)', () => {
    const a = createSheetViewState();
    const b = createSheetViewState();
    a.history.push('snapshot-a');
    a.search = 'needle';
    expect(b.history).toEqual([]);
    expect(b.search).toBe('');
    expect(a).not.toBe(b);
  });

  it('undo simulation: popping one sheet history leaves the other intact', () => {
    const states = new Map<string, ReturnType<typeof createSheetViewState>>();
    const s1 = 'sheet-1';
    const s2 = 'sheet-2';
    states.set(s1, createSheetViewState());
    states.set(s2, createSheetViewState());
    states.get(s1)!.history.push('{"rows":1}');
    states.get(s2)!.history.push('{"rows":2}');
    states.get(s1)!.filters = [{ columnId: 'c1', op: 'contains', value: 'x' }];
    // undo on sheet 1
    const restored = states.get(s1)!.history.pop();
    expect(restored).toBe('{"rows":1}');
    expect(states.get(s2)!.history).toEqual(['{"rows":2}']);
    expect(states.get(s2)!.filters).toEqual([]);
  });
});
