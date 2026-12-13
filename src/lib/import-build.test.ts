import { describe, expect, it } from 'vitest';
import type { ImportSheetResult } from './formats/types.js';
import { buildDataset, worksheetsFromImportResults } from './import-build.js';

describe('buildDataset (extracted, behavior preserved)', () => {
  it('detects types and pads ragged rows to label width', () => {
    const ds = buildDataset(['id', 'price', 'note'], [['1', '2.5'], ['2']], 'Sheet1');
    expect(ds.columns.map((c) => c.type)).toEqual(['number', 'number', 'text']);
    expect(ds.rows).toEqual([
      ['1', '2.5', ''],
      ['2', '', ''],
    ]);
    expect(ds.columns.every((c) => c.visible && c.width >= 110 && c.width <= 320)).toBe(true);
  });

  it('columnTypes hint wins over heuristics and sources attach', () => {
    const ds = buildDataset(
      ['code', 'city'],
      [['00123', 'AMS']],
      'S',
      [
        { path: 'code', kind: 'value' },
        { path: 'address.city', kind: 'value' },
      ],
      ['text', undefined],
    );
    expect(ds.columns[0]?.type).toBe('text');
    expect(ds.columns[0]?.sourcePath).toBe('code');
    expect(ds.columns[1]?.sourcePath).toBe('address.city');
  });

  it('preserveIdsByLabel keeps ids for matched labels only', () => {
    const preserve = new Map([
      ['id', 'col-id-1'],
      ['gone', 'col-id-9'],
    ]);
    const ds = buildDataset(['id', 'fresh'], [['1', 'x']], 'S', undefined, undefined, {
      preserveIdsByLabel: preserve,
    });
    expect(ds.columns[0]?.id).toBe('col-id-1');
    expect(ds.columns[1]?.id).not.toBe('col-id-9');
    expect(ds.columns[1]?.id).toBeTruthy();
  });

  it('duplicate labels never share a preserved id', () => {
    const preserve = new Map([['x', 'same-id']]);
    const ds = buildDataset(['x', 'x'], [['1', '2']], 'S', undefined, undefined, {
      preserveIdsByLabel: preserve,
    });
    const ids = ds.columns.map((c) => c.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain('same-id');
  });
});

describe('worksheetsFromImportResults', () => {
  it('attaches source provenance and unique sheet names', () => {
    const sheets: ImportSheetResult[] = [
      {
        name: 'Data',
        labels: ['id'],
        dataRows: [['1']],
        source: { format: 'json', rootPath: 'data', apiOrigin: 'https://api.test' },
      },
      { name: 'Data', labels: ['id'], dataRows: [['2']] },
    ];
    const out = worksheetsFromImportResults(sheets, [], 'wb');
    expect(out).toHaveLength(2);
    expect(out[0]?.source?.apiOrigin).toBe('https://api.test');
    expect(out[1]?.source).toBeUndefined();
    expect(out[0]?.name).not.toBe(out[1]?.name);
    expect(out[0]?.dataset.rows).toEqual([['1']]);
  });
});
