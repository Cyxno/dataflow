import { describe, expect, it } from 'vitest';
import {
  buildAppend,
  countDuplicatesRemoved,
  suggestColumnMatch,
  suggestMapping,
  type MergeSource,
} from './merge.js';

const src = (name: string, labels: string[], rows: string[][]): MergeSource => ({ id: name, name, labels, rows });

describe('column matching suggestions', () => {
  const targets = ['Employee', 'Price', 'Order Date', 'City'];
  it('exact match', () => {
    expect(suggestColumnMatch('Price', targets)).toMatchObject({ targetIndex: 1, confidence: 'exact', score: 1 });
  });
  it('case-insensitive match', () => {
    expect(suggestColumnMatch('PRICE', targets)).toMatchObject({ targetIndex: 1, confidence: 'case' });
  });
  it('normalized match (spacing/punctuation)', () => {
    expect(suggestColumnMatch('Order_Date', targets)).toMatchObject({ targetIndex: 2, confidence: 'normalized' });
    expect(suggestColumnMatch(' order  date ', targets)).toMatchObject({ targetIndex: 2 });
  });
  it('synonym match (Dutch → English)', () => {
    expect(suggestColumnMatch('Medewerker', targets)).toMatchObject({ targetIndex: 0, confidence: 'synonym' });
    expect(suggestColumnMatch('Prijs', targets)).toMatchObject({ targetIndex: 1, confidence: 'synonym' });
    expect(suggestColumnMatch('Datum', targets)).toMatchObject({ confidence: 'synonym' });
  });
  it('containment counts as similar (Employee Name → Employee)', () => {
    const m = suggestColumnMatch('Employee Name', targets);
    expect(m?.targetIndex).toBe(0);
    expect(m?.confidence).toBe('similar');
  });
  it('returns null below the confidence threshold (never guess)', () => {
    expect(suggestColumnMatch('Zebra Crossing Zone', targets)).toBeNull();
    expect(suggestColumnMatch('', targets)).toBeNull();
  });
  it('suggestMapping maps every source column', () => {
    const m = suggestMapping(['medewerker', 'zzz'], targets);
    expect(m[0]?.targetIndex).toBe(0);
    expect(m[1]).toBeNull();
  });
});

describe('buildAppend alignment', () => {
  it('aligns reordered columns and fills missing values', () => {
    const jan = src('jan', ['Id', 'Name', 'City'], [
      ['1', 'Ada', 'Berlin'],
      ['2', 'Bob', 'Paris'],
    ]);
    const feb = src('feb', ['City', 'Name', 'Id', 'Discount'], [
      ['Rome', 'Cid', '3', '10%'],
    ]);
    const result = buildAppend({
      outputColumns: ['Id', 'Name', 'City', 'Discount'],
      sources: [
        { source: jan, mapping: [0, 1, 2, -1] },
        { source: feb, mapping: [2, 1, 0, 3] },
      ],
    });
    expect(result.labels).toEqual(['Id', 'Name', 'City', 'Discount']);
    expect(result.rows).toEqual([
      ['1', 'Ada', 'Berlin', ''],
      ['2', 'Bob', 'Paris', ''],
      ['3', 'Cid', 'Rome', '10%'],
    ]);
    expect(result.inputRows).toBe(3);
    expect(result.outputRows).toBe(3);
    expect(result.duplicatesRemoved).toBe(0);
    expect(result.perSourceRows).toEqual([2, 1]);
  });

  it('ignores unmapped columns and preserves raw values verbatim', () => {
    const s1 = src('a', ['Code', 'Junk'], [[' 007 ', 'x']]);
    const result = buildAppend({
      outputColumns: ['Code'],
      sources: [{ source: s1, mapping: [0, -1] }],
    });
    expect(result.rows).toEqual([[' 007 ']]);
  });

  it('adds the optional source-file column with the file name', () => {
    const s1 = src('orders-jan', ['Id'], [['1']]);
    const result = buildAppend({
      outputColumns: ['Id'],
      sources: [{ source: s1, mapping: [0] }],
      includeSourceColumn: true,
    });
    expect(result.labels).toEqual(['Id', '_Source file']);
    expect(result.rows).toEqual([['1', 'orders-jan']]);
  });

  it('dedupes exact rows and by key columns, counting removals', () => {
    const s1 = src('a', ['Id', 'Val'], [
      ['1', 'x'],
      ['1', 'y'],
      ['1', 'x'],
      ['2', 'x'],
    ]);
    const exact = buildAppend({
      outputColumns: ['Id', 'Val'],
      sources: [{ source: s1, mapping: [0, 1] }],
      duplicates: { mode: 'exact' },
    });
    expect(exact.outputRows).toBe(3);
    expect(exact.duplicatesRemoved).toBe(1);

    const byKey = buildAppend({
      outputColumns: ['Id', 'Val'],
      sources: [{ source: s1, mapping: [0, 1] }],
      duplicates: { mode: 'keys', keyOutputIndexes: [0] },
    });
    expect(byKey.outputRows).toBe(2);
    expect(byKey.duplicatesRemoved).toBe(2);
    expect(byKey.rows).toEqual([
      ['1', 'x'],
      ['2', 'x'],
    ]);
    expect(countDuplicatesRemoved(exact.rows, { mode: 'exact' })).toBe(0);
  });

  it('handles empty sources (header-only files)', () => {
    const empty = src('empty', ['Id'], []);
    const result = buildAppend({
      outputColumns: ['Id'],
      sources: [{ source: empty, mapping: [0] }],
    });
    expect(result.rows).toEqual([]);
    expect(result.perSourceRows).toEqual([0]);
  });
});

describe('type inconsistency warnings', () => {
  it('warns when sources disagree on a column type (number vs text)', () => {
    const nums = src('nums', ['Amount'], [['10'], ['20']]);
    const texts = src('texts', ['Amount'], [['hello'], ['world']]);
    const result = buildAppend({
      outputColumns: ['Amount'],
      sources: [
        { source: nums, mapping: [0] },
        { source: texts, mapping: [0] },
      ],
    });
    expect(result.typeWarnings).toHaveLength(1);
    expect(result.typeWarnings[0]!.column).toBe('Amount');
    // values are preserved raw (no coercion)
    expect(result.rows).toEqual([['10'], ['20'], ['hello'], ['world']]);
  });

  it('does not warn when sources agree', () => {
    const a = src('a', ['Amount'], [['10'], ['20']]);
    const b = src('b', ['Amount'], [['30']]);
    const result = buildAppend({
      outputColumns: ['Amount'],
      sources: [
        { source: a, mapping: [0] },
        { source: b, mapping: [0] },
      ],
    });
    expect(result.typeWarnings).toEqual([]);
  });
});

describe('large append (250k+ combined rows)', () => {
  it('builds two 125k-row sources quickly with correct counts', () => {
    const mk = (name: string, start: number): MergeSource => ({
      id: name,
      name,
      labels: ['Id', 'Val'],
      rows: Array.from({ length: 125_000 }, (_, i) => [String(start + i), `v${i % 1000}`]),
    });
    const t0 = performance.now();
    const result = buildAppend({
      outputColumns: ['Id', 'Val'],
      sources: [
        { source: mk('a', 0), mapping: [0, 1] },
        { source: mk('b', 125_000), mapping: [0, 1] },
      ],
      duplicates: { mode: 'exact' },
    });
    const elapsed = performance.now() - t0;
    expect(result.inputRows).toBe(250_000);
    expect(result.outputRows).toBe(250_000);
    expect(elapsed).toBeLessThan(20_000);
    console.log(`[merge 250k] ${elapsed.toFixed(0)}ms`);
  }, 60_000);
});
