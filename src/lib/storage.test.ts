import { describe, expect, it } from 'vitest';
import {
  PERSIST_CELL_CAP,
  shouldPersistWorkbook,
  storedRecordToWorkbook,
  storedToWorkbook,
  workbookToStored,
} from './storage.js';
import {
  setWorksheetFrozenColumnIds,
  workbookFromDataset,
  workbookCellCount,
} from './workbook.js';
import type { Column, Dataset } from './types.js';
import { uid } from './types.js';

const cols: Column[] = [
  { id: 'c1', label: 'Name', type: 'text', visible: true, width: 120 },
  { id: 'c2', label: 'Age', type: 'number', visible: true, width: 80 },
];

function v1Record() {
  return {
    id: 'proj-1',
    name: 'people',
    columns: cols,
    rows: [
      ['Ada', '36'],
      ['Bob', '28'],
    ],
    updatedAt: 1700000000000,
    rowCount: 2,
  };
}

describe('storage v1 → v2 migration', () => {
  it('wraps a v1 project as a 1-sheet workbook', () => {
    const migrated = storedRecordToWorkbook(v1Record());
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(2);
    expect(migrated!.id).toBe('proj-1');
    expect(migrated!.name).toBe('people');
    expect(migrated!.sheets).toHaveLength(1);
    expect(migrated!.sheets[0]!.name).toBe('people');
    expect(migrated!.sheets[0]!.rows).toEqual([
      ['Ada', '36'],
      ['Bob', '28'],
    ]);
    expect(migrated!.totalCells).toBe(4);
    expect(migrated!.activeSheetId).toBe(migrated!.sheets[0]!.id);
    expect(migrated!.updatedAt).toBe(1700000000000);
  });

  it('sanitizes the migrated sheet name', () => {
    const rec = { ...v1Record(), name: 'Bad: Name [x]' };
    const migrated = storedRecordToWorkbook(rec);
    expect(migrated!.sheets[0]!.name).toBe('Bad Name x');
  });

  it('round-trips a v2 record through storedToWorkbook', () => {
    const migrated = storedRecordToWorkbook(v1Record())!;
    const wb = storedToWorkbook(migrated);
    expect(wb.sheets).toHaveLength(1);
    expect(wb.sheets[0]!.dataset.rows).toHaveLength(2);
    expect(wb.activeSheetId).toBe(wb.sheets[0]!.id);
  });

  it('keeps an existing v2 record intact (ids, active sheet, deduped names)', () => {
    const rec = {
      version: 2,
      id: 'wb-9',
      name: 'Book',
      activeSheetId: 's2',
      createdAt: 1,
      updatedAt: 2,
      totalCells: 999,
      sheets: [
        { id: 's1', name: 'Data', columns: cols, rows: [['a', '1']] },
        { id: 's2', name: 'data', columns: cols, rows: [['b', '2']] },
      ],
    };
    const out = storedRecordToWorkbook(rec)!;
    expect(out.sheets.map((s) => s.name)).toEqual(['Data', 'data (2)']);
    expect(out.activeSheetId).toBe('s2');
    expect(out.totalCells).toBe(4); // recomputed, not trusted
  });

  it('returns null for corrupt or unrecognised records', () => {
    expect(storedRecordToWorkbook(null)).toBeNull();
    expect(storedRecordToWorkbook('junk')).toBeNull();
    expect(storedRecordToWorkbook({ hello: 'world' })).toBeNull();
    expect(storedRecordToWorkbook({ id: 'x', columns: 'nope', rows: [] })).toBeNull();
    expect(storedRecordToWorkbook({ id: 'x', version: 2, sheets: [] })).toBeNull();
    expect(
      storedRecordToWorkbook({ id: 'x', version: 2, sheets: [{ id: 's', name: 'S', columns: cols, rows: [[1]] }] }),
    ).toBeNull(); // non-string cell
  });
});

describe('per-workbook persistence cap', () => {
  function bigDataset(rows: number, colCount: number): Dataset {
    const columns: Column[] = Array.from({ length: colCount }, (_, i) => ({
      id: uid(),
      label: `C${i}`,
      type: 'text',
      visible: true,
      width: 80,
    }));
    return {
      id: uid(),
      name: 'big',
      columns,
      rows: Array.from({ length: rows }, () => Array.from({ length: colCount }, () => 'x')),
    };
  }

  it('persists at exactly the cap and refuses above it (summed across sheets)', () => {
    const under = workbookFromDataset('under', bigDataset(100_000, 2)); // 200k cells
    expect(shouldPersistWorkbook(under)).toBe(true);

    const exact = workbookFromDataset('exact', bigDataset(PERSIST_CELL_CAP / 4, 4)); // 250k
    expect(workbookCellCount(exact)).toBe(PERSIST_CELL_CAP);
    expect(shouldPersistWorkbook(exact)).toBe(true);

    const over = workbookFromDataset('over', bigDataset(PERSIST_CELL_CAP + 1, 1));
    expect(shouldPersistWorkbook(over)).toBe(false);
  });

  it('workbookToStored stamps Date.now and recomputes cells', () => {
    const wb = workbookFromDataset('book', bigDataset(10, 3));
    const stored = workbookToStored(wb);
    expect(stored.version).toBe(2);
    expect(stored.totalCells).toBe(30);
    expect(stored.sheets[0]!.id).toBe(wb.sheets[0]!.id);
  });
});

describe('frozenColumnIds persistence (Phase G)', () => {
  it('round-trips frozen ids and prunes ids of deleted columns', () => {
    const wb = workbookFromDataset('F', { id: uid(), name: 'F', columns: cols, rows: [['Ada', '36']] });
    const sheetId = wb.sheets[0]!.id;
    const frozen = setWorksheetFrozenColumnIds(wb, sheetId, ['c1', 'ghost']);
    const stored = workbookToStored(frozen);
    expect(stored.sheets[0]!.frozenColumnIds).toEqual(['c1']);
    const back = storedToWorkbook(stored);
    expect(back.sheets[0]!.frozenColumnIds).toEqual(['c1']);
  });

  it('older records without the field (or with junk) load as unfrozen', () => {
    const wb = workbookFromDataset('F2', { id: uid(), name: 'F2', columns: cols, rows: [['Ada', '36']] });
    const stored = workbookToStored(wb) as unknown as { sheets: Record<string, unknown>[] };
    delete stored.sheets[0]!.frozenColumnIds;
    expect(storedToWorkbook(stored as never).sheets[0]!.frozenColumnIds).toEqual([]);
    stored.sheets[0]!.frozenColumnIds = 'not-an-array';
    expect(storedToWorkbook(stored as never).sheets[0]!.frozenColumnIds).toEqual([]);
    stored.sheets[0]!.frozenColumnIds = ['c1', 42, null];
    expect(storedToWorkbook(stored as never).sheets[0]!.frozenColumnIds).toEqual(['c1']);
  });
});
