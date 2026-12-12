import { describe, expect, it } from 'vitest';
import { diffDatasets } from './preview.js';
import type { Column, Dataset } from './types.js';

const col = (id: string, label: string): Column => ({
  id,
  label,
  type: 'text',
  visible: true,
  width: 100,
});

function dataset(columns: Column[], rows: string[][]): Dataset {
  return { id: 'd', name: 'd', columns, rows };
}

describe('diffDatasets (preview core)', () => {
  it('counts changed cells/rows and samples deterministically in row-major order', () => {
    const cols = [col('c1', 'A'), col('c2', 'B')];
    const before = dataset(cols, [
      ['1', 'x'],
      ['2', 'y'],
      ['3', 'z'],
    ]);
    const after = dataset(cols, [
      ['1', 'x'],
      ['2', 'Y2'],
      ['3!', 'z!'],
    ]);
    const diff = diffDatasets(before, after);
    expect(diff.changedCells).toBe(3);
    expect(diff.changedRows).toBe(2);
    expect(diff.sample.map((s) => [s.rowIndex, s.columnId])).toEqual([
      [1, 'c2'],
      [2, 'c1'],
      [2, 'c2'],
    ]);
    expect(diff.sampleTruncated).toBe(false);
  });

  it('caps the sample and flags truncation while totals stay exact', () => {
    const cols = [col('c1', 'A')];
    const before = dataset(cols, Array.from({ length: 10 }, (_, i) => [String(i)]));
    const after = dataset(cols, Array.from({ length: 10 }, (_, i) => [`v${i}`]));
    const diff = diffDatasets(before, after, { sampleCap: 3 });
    expect(diff.changedCells).toBe(10);
    expect(diff.sample).toHaveLength(3);
    expect(diff.sampleTruncated).toBe(true);
  });

  it('matches columns by id: renames are not new columns, add/remove are reported', () => {
    const before = dataset([col('c1', 'Old'), col('c2', 'Gone')], [['a', 'b']]);
    const after = dataset([col('c1', 'New label'), col('c3', 'Fresh')], [['a', 'b']]);
    const diff = diffDatasets(before, after);
    expect(diff.newColumns).toEqual(['Fresh']);
    expect(diff.removedColumns).toEqual(['Gone']);
    expect(diff.changedCells).toBe(0);
  });

  it('reports removed and added row counts', () => {
    const cols = [col('c1', 'A')];
    const before = dataset(cols, [['1'], ['2'], ['3']]);
    expect(diffDatasets(before, dataset(cols, [['1']])).removedRows).toBe(2);
    expect(diffDatasets(before, dataset(cols, [['1'], ['2'], ['3'], ['4']])).addedRows).toBe(1);
  });

  it('identical datasets diff to zero', () => {
    const d = dataset([col('c1', 'A')], [['x']]);
    const diff = diffDatasets(d, d);
    expect(diff.changedCells).toBe(0);
    expect(diff.changedRows).toBe(0);
    expect(diff.removedRows).toBe(0);
    expect(diff.addedRows).toBe(0);
    expect(diff.sample).toEqual([]);
  });
});
