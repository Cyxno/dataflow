import { describe, expect, it } from 'vitest';
import {
  applyView,
  computeStats,
  detectType,
  normalizeColumnNames,
  parseDate,
  parseNumber,
  removeDuplicateRows,
  removeEmptyRows,
  sanitizeForSpreadsheet,
  trimWhitespace,
} from './data-engine.js';
import type { Dataset } from './types.js';

function makeDataset(): Dataset {
  return {
    id: 't',
    name: 'test',
    columns: [
      { id: 'name', label: 'Name', type: 'text', visible: true, width: 100 },
      { id: 'age', label: 'Age', type: 'number', visible: true, width: 80 },
      { id: 'joined', label: 'Joined', type: 'date', visible: true, width: 110 },
      { id: 'hidden', label: 'Secret', type: 'text', visible: false, width: 100 },
    ],
    rows: [
      ['Ada', '36', '2024-01-15', 'x'],
      ['Bob', '28', '2023-06-01', 'y'],
      ['Ada', '36', '2024-01-15', 'x'],
      ['', '', '', ''],
      ['Cid', '41', '2025-03-20', 'z'],
    ],
  };
}

describe('parseNumber', () => {
  it('parses US format', () => expect(parseNumber('1,234.56')).toBe(1234.56));
  it('parses European format', () => expect(parseNumber('1.234,56')).toBe(1234.56));
  it('parses currency and percent', () => {
    expect(parseNumber('€ 12,50')).toBe(12.5);
    expect(parseNumber('50%')).toBe(0.5);
  });
  it('returns null for text', () => expect(parseNumber('hello')).toBeNull());
});

describe('parseDate', () => {
  it('parses ISO dates', () => {
    const d = parseDate('2024-02-29');
    expect(d?.getUTCFullYear()).toBe(2024);
    expect(d?.getUTCMonth()).toBe(1);
  });
  it('parses European dd-mm-yyyy', () => {
    const d = parseDate('05-03-2024');
    expect(d?.getUTCDate()).toBe(5);
    expect(d?.getUTCMonth()).toBe(2);
  });
  it('rejects arbitrary text', () => expect(parseDate('next week')).toBeNull());
});

describe('detectType', () => {
  it('detects numbers', () => expect(detectType(['1', '2.5', '3']).type).toBe('number'));
  it('detects currency with symbol', () => {
    const r = detectType(['€9,95', '€12,00']);
    expect(r.type).toBe('currency');
    expect(r.currencySymbol).toBe('€');
  });
  it('detects dates and booleans', () => {
    expect(detectType(['2024-01-01', '2024-02-02']).type).toBe('date');
    expect(detectType(['true', 'false']).type).toBe('boolean');
  });
  it('falls back to text for mixed values', () =>
    expect(detectType(['1', 'hello']).type).toBe('text'));
  it('ignores empty values', () =>
    expect(detectType(['', '42', '']).type).toBe('number'));
});

describe('applyView filtering', () => {
  const ds = makeDataset();
  it('contains (case-insensitive)', () => {
    expect(applyView(ds, { filters: [{ columnId: 'name', op: 'contains', value: 'AD' }], sorts: [], search: '' }))
      .toEqual([0, 2]);
  });
  it('numeric greater than', () => {
    expect(applyView(ds, { filters: [{ columnId: 'age', op: 'gt', value: '30' }], sorts: [], search: '' }))
      .toEqual([0, 2, 4]);
  });
  it('date before', () => {
    expect(applyView(ds, { filters: [{ columnId: 'joined', op: 'before', value: '2024-01-01' }], sorts: [], search: '' }))
      .toEqual([1]);
  });
  it('empty / notEmpty', () => {
    expect(applyView(ds, { filters: [{ columnId: 'name', op: 'empty', value: '' }], sorts: [], search: '' }))
      .toEqual([3]);
    expect(applyView(ds, { filters: [{ columnId: 'name', op: 'notEmpty', value: '' }], sorts: [], search: '' }).length)
      .toBe(4);
  });
  it('combines multiple filters (AND)', () => {
    const out = applyView(ds, {
      filters: [
        { columnId: 'name', op: 'contains', value: 'ada' },
        { columnId: 'age', op: 'gte', value: '36' },
      ],
      sorts: [],
      search: '',
    });
    expect(out).toEqual([0, 2]);
  });
  it('global search only matches visible columns', () => {
    // 'x' appears only in the hidden Secret column (rows 0,2)
    expect(applyView(ds, { filters: [], sorts: [], search: 'x' })).toEqual([]);
    expect(applyView(ds, { filters: [], sorts: [], search: 'bob' })).toEqual([1]);
  });
});

describe('applyView sorting', () => {
  const ds = makeDataset();
  it('sorts numbers ascending with empties last', () => {
    const out = applyView(ds, { filters: [], sorts: [{ columnId: 'age', dir: 'asc' }], search: '' });
    expect(out[out.length - 1]).toBe(3);
    expect(out[0]).toBe(1); // age 28
  });
  it('sorts descending', () => {
    const out = applyView(ds, { filters: [], sorts: [{ columnId: 'age', dir: 'desc' }], search: '' });
    expect(out[0]).toBe(4); // 41
  });
  it('supports multi-column sort (ties broken by second key)', () => {
    const ds2: Dataset = {
      ...ds,
      rows: [
        ['Ada', '36', '2024-01-15', ''],
        ['Ada', '20', '2024-01-15', ''],
      ],
    };
    const out = applyView(ds2, {
      filters: [],
      sorts: [
        { columnId: 'name', dir: 'asc' },
        { columnId: 'age', dir: 'asc' },
      ],
      search: '',
    });
    expect(out).toEqual([1, 0]);
  });
});

describe('cleaning', () => {
  const ds = makeDataset();
  it('removes empty rows', () => {
    expect(removeEmptyRows(ds.rows).length).toBe(4);
  });
  it('removes duplicate rows keeping the first', () => {
    const out = removeDuplicateRows(ds.rows);
    expect(out.length).toBe(4);
    expect(out[0]).toEqual(['Ada', '36', '2024-01-15', 'x']);
  });
  it('trims whitespace without mutating input', () => {
    const input = [['  a ', ' b']];
    expect(trimWhitespace(input)).toEqual([['a', 'b']]);
    expect(input[0]![0]).toBe('  a ');
  });
  it('normalizes column names', () => {
    expect(normalizeColumnNames([' Name ', 'Name', '', '  Age  '] )).toEqual([
      'Name',
      'Name (2)',
      'Column 3',
      'Age',
    ]);
  });
});

describe('stats + sanitizing', () => {
  it('computes stats', () => {
    const s = computeStats(makeDataset());
    expect(s.totalRows).toBe(5);
    expect(s.duplicateRows).toBe(1);
    expect(s.emptyRows).toBe(1);
    expect(s.typeCounts.number).toBe(1);
  });
  it('sanitizes formula-like values but keeps negative numbers', () => {
    expect(sanitizeForSpreadsheet('=1+1')).toBe("'=1+1");
    expect(sanitizeForSpreadsheet('@cmd')).toBe("'@cmd");
    expect(sanitizeForSpreadsheet('-42')).toBe('-42');
    expect(sanitizeForSpreadsheet('Ada')).toBe('Ada');
  });
});
