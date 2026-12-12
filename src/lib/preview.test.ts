import { describe, expect, it } from 'vitest';
import { buildPreviewModel, diffDatasets } from './preview.js';
import type { Column, Dataset } from './types.js';

const col = (id: string, label: string, type: Column['type'] = 'text'): Column => ({
  id,
  label,
  type,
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

  it('reports changed columns over the full scan regardless of sample cap', () => {
    const cols = [col('c1', 'A'), col('c2', 'B')];
    const before = dataset(cols, [['1', 'x']]);
    const after = dataset(cols, [['1', 'y']]);
    const diff = diffDatasets(before, after, { sampleCap: 0 });
    expect(diff.changedColumns).toEqual(['B']);
    expect(diff.sample).toEqual([]);
    expect(diff.sampleTruncated).toBe(true);
  });
});

describe('buildPreviewModel', () => {
  it('auto-aligns same-shape in-place edits with before/after sample rows', () => {
    const cols = [col('c1', 'A'), col('c2', 'B')];
    const before = dataset(cols, [
      ['1', 'x'],
      ['2', 'y'],
    ]);
    const after = dataset(cols, [
      ['1', 'X'],
      ['2', 'y'],
    ]);
    const m = buildPreviewModel({ before, after, title: 'Uppercase' });
    expect(m.rowIdentity).toBe('aligned');
    expect(m.changedCells).toBe(1);
    expect(m.changedRows).toBe(1);
    expect(m.changedColumns).toEqual(['B']);
    expect(m.sample).toHaveLength(1);
    expect(m.sample[0]).toMatchObject({ index: 0, before: ['1', 'x'], after: ['1', 'X'], changed: [false, true] });
    expect(m.inputRows).toBe(2);
    expect(m.outputRows).toBe(2);
  });

  it('sort operations are opaque: no invented cell diffs, output sample only', () => {
    const cols = [col('c1', 'A'), col('c2', 'B', 'number')];
    const before = dataset(cols, [
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ]);
    const after = dataset(cols, [
      ['c', '3'],
      ['a', '1'],
      ['b', '2'],
    ]);
    const m = buildPreviewModel({ before, after, title: 'Sort', rowIdentity: 'opaque' });
    expect(m.rowIdentity).toBe('opaque');
    expect(m.changedCells).toBe(0);
    expect(m.changedRows).toBe(0);
    expect(m.sample[0]!.before).toBeNull();
    expect(m.sample[0]!.after).toEqual(['c', '3']);
    expect(m.sampleTruncated).toBe(false);
  });

  it('auto mode picks opaque when row count or column ids change (filter/group shapes)', () => {
    const cols = [col('c1', 'A'), col('c2', 'B', 'number')];
    const before = dataset(cols, [
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ]);
    const filtered = dataset(cols, [
      ['a', '1'],
      ['c', '3'],
    ]);
    const m = buildPreviewModel({ before, after: filtered, title: 'Filter', stats: { removedRows: 1 } });
    expect(m.rowIdentity).toBe('opaque');
    expect(m.removedRows).toBe(1);
    expect(m.addedRows).toBe(0);
    expect(m.sample.map((s) => s.after[0])).toEqual(['a', 'c']);
  });

  it('opaque stats hints override net length differences (group/join semantics)', () => {
    const before = dataset([col('c1', 'Klant'), col('c2', 'Bedrag', 'number')], [
      ['Jan', '100'],
      ['Jan', '150'],
      ['Piet', '75'],
    ]);
    const after = dataset([col('c1', 'Klant'), col('c3', 'Totaal', 'number')], [
      ['Jan', '250'],
      ['Piet', '75'],
    ]);
    const m = buildPreviewModel({
      before, after, title: 'Group', operation: 'group',
      stats: { removedRows: 3, addedRows: 2 },
    });
    expect(m.rowIdentity).toBe('opaque');
    expect(m.addedColumns).toEqual(['Totaal']);
    expect(m.removedColumns).toEqual(['Bedrag']);
    expect(m.changedColumns).toEqual([]);
    expect(m.removedRows).toBe(3);
    expect(m.addedRows).toBe(2);
    expect(m.outputLabels).toEqual(['Klant', 'Totaal']);
  });

  it('detects added, removed and renamed columns', () => {
    const before = dataset([col('c1', 'Old'), col('c2', 'Gone')], [['a', 'b']]);
    const after = dataset([col('c1', 'New'), col('c3', 'Fresh')], [['a', 'b']]);
    const m = buildPreviewModel({ before, after, title: 'Rename' });
    expect(m.addedColumns).toEqual(['Fresh']);
    expect(m.removedColumns).toEqual(['Gone']);
    expect(m.changedColumns).toEqual(['New']);
  });

  it('sample is capped while totals remain exact on large inputs', () => {
    const cols = [col('c1', 'A'), col('c2', 'B')];
    const rows = Array.from({ length: 5_000 }, (_, i) => [String(i), `v${i}`]);
    const before = dataset(cols, rows);
    const after = dataset(cols, rows.map((row) => [row[0]!, row[1]!.toUpperCase()]));
    const m = buildPreviewModel({ before, after, title: 'Upper', sampleRows: 8 });
    expect(m.sample).toHaveLength(8);
    expect(m.sampleTruncated).toBe(true);
    expect(m.changedCells).toBe(5_000);
    expect(m.changedRows).toBe(5_000);
    expect(m.changedColumns).toEqual(['B']);
  });

  it('passes warnings through and defaults operation to generic', () => {
    const cols = [col('c1', 'A')];
    const m = buildPreviewModel({
      before: dataset(cols, [['x']]),
      after: dataset(cols, [['x']]),
      title: 'T',
      warnings: [{ level: 'warning', message: 'careful' }],
    });
    expect(m.operation).toBe('generic');
    expect(m.warnings).toEqual([{ level: 'warning', message: 'careful' }]);
    expect(m.sampleTruncated).toBe(false);
  });

  it('does not mutate either dataset', () => {
    const cols = [col('c1', 'A'), col('c2', 'B')];
    const before = dataset(cols, [['1', 'x'], ['2', 'y']]);
    const after = dataset(cols, [['1', 'X'], ['2', 'y'], ['3', 'z']]);
    const snapB = JSON.stringify(before);
    const snapA = JSON.stringify(after);
    buildPreviewModel({ before, after, title: 'T' });
    buildPreviewModel({ before, after, title: 'T', rowIdentity: 'opaque' });
    expect(JSON.stringify(before)).toBe(snapB);
    expect(JSON.stringify(after)).toBe(snapA);
  });

  it('handles empty datasets', () => {
    const cols = [col('c1', 'A')];
    const m = buildPreviewModel({ before: dataset(cols, []), after: dataset(cols, []), title: 'Empty' });
    expect(m.inputRows).toBe(0);
    expect(m.outputRows).toBe(0);
    expect(m.sample).toEqual([]);
    expect(m.sampleTruncated).toBe(false);
  });
});
