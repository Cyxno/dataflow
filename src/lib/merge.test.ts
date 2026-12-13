import { describe, expect, it } from 'vitest';
import {
  buildAppend,
  buildJoin,
  buildJoinV2,
  countDuplicatesRemoved,
  countJoinOutput,
  datasetToMergeSource,
  joinPlanFromLegacy,
  suggestColumnMatch,
  suggestMapping,
  JOIN_MAX_ROWS,
  JOIN_WARNING_ROWS,
  type JoinPlanV2,
  type MergeSource,
} from './merge.js';
import type { Dataset } from './types.js';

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

describe('joins (left/inner, duplicate-key safe)', () => {
  const customers = src('customers', ['Id', 'Name'], [
    ['1', 'Ada'],
    ['2', 'Bob'],
    ['3', 'Cid'],
  ]);
  const orders = src('orders', ['CustomerId', 'Product'], [
    ['1', 'Lamp'],
    ['1', 'Mouse'], // duplicate key on the right
    ['9', 'Ghost'],
  ]);

  it('left join: first right match wins, unmatched left kept with empties', () => {
    const r = buildJoin({
      left: customers,
      right: orders,
      leftKeyIndex: 0,
      rightKeyIndex: 0,
      mode: 'left',
    });
    expect(r.labels).toEqual(['Id', 'Name', 'Product']);
    expect(r.rows).toEqual([
      ['1', 'Ada', 'Lamp'],
      ['2', 'Bob', ''],
      ['3', 'Cid', ''],
    ]);
    expect(r.matched).toBe(1);
    expect(r.leftUnmatched).toBe(2);
    expect(r.rightUnmatchedKeys).toBe(1); // key "9"
    expect(r.duplicateRightKeys).toEqual([{ key: '1', count: 2 }]);
    // rows never multiply
    expect(r.rows.length).toBe(customers.rows.length);
  });

  it('inner join drops unmatched left rows', () => {
    const r = buildJoin({ left: customers, right: orders, leftKeyIndex: 0, rightKeyIndex: 0, mode: 'inner' });
    expect(r.rows).toEqual([['1', 'Ada', 'Lamp']]);
    expect(r.matched).toBe(1);
  });

  it('empty keys never match; case-insensitive by default', () => {
    const left = src('l', ['K', 'V'], [
      ['', 'empty-left'],
      ['ABC', 'upper'],
    ]);
    const right = src('r', ['K', 'W'], [
      ['', 'empty-right'],
      ['abc', 'lower'],
    ]);
    const r = buildJoin({ left, right, leftKeyIndex: 0, rightKeyIndex: 0, mode: 'left' });
    expect(r.rows).toEqual([
      ['', 'empty-left', ''],
      ['ABC', 'upper', 'lower'],
    ]);
    const cs = buildJoin({ left, right, leftKeyIndex: 0, rightKeyIndex: 0, mode: 'left', caseSensitive: true });
    expect(cs.rows[1]).toEqual(['ABC', 'upper', '']);
  });

  it('colliding right column names are suffixed with the right file name', () => {
    const left = src('leftf', ['Id', 'Name'], [['1', 'Ada']]);
    const right = src('rightf', ['Id', 'Name'], [['1', 'LampCo']]);
    const r = buildJoin({ left, right, leftKeyIndex: 0, rightKeyIndex: 0, mode: 'left' });
    expect(r.labels).toEqual(['Id', 'Name', 'Name (rightf)']);
    expect(r.rows).toEqual([['1', 'Ada', 'LampCo']]);
  });
});

describe('advanced joins (Fase 4: multi-key, right/full, first/all)', () => {
  const customers2 = src('customers', ['Id', 'Name'], [
    ['1', 'Ada'],
    ['2', 'Bob'],
  ]);
  const orders2 = src('orders', ['CustomerId', 'Product'], [
    ['1', 'Lamp'],
    ['3', 'Ghost'],
  ]);
  const base = (mode: JoinPlanV2['mode'], extra: Partial<JoinPlanV2> = {}): JoinPlanV2 => ({
    left: customers2,
    right: orders2,
    keyPairs: [{ leftIndex: 0, rightIndex: 0 }],
    mode,
    ...extra,
  });

  it('legacy adapter maps single-key plans and reproduces legacy results exactly', () => {
    const legacy = { left: customers2, right: orders2, leftKeyIndex: 0, rightKeyIndex: 0, mode: 'left' as const };
    const adapted = joinPlanFromLegacy(legacy);
    expect(adapted.keyPairs).toEqual([{ leftIndex: 0, rightIndex: 0 }]);
    expect(adapted.matchMode).toBe('first');
    const a = buildJoin(legacy);
    const b = buildJoinV2(adapted);
    expect(b.labels).toEqual(a.labels);
    expect(b.rows).toEqual(a.rows);
    expect(b.matched).toBe(a.matched);
    expect(b.leftUnmatched).toBe(a.leftUnmatched);
    expect(b.rightUnmatchedKeys).toBe(a.rightUnmatchedKeys);
    expect(b.duplicateRightKeys).toEqual(a.duplicateRightKeys);
  });

  it('inner: only matched combinations, right key column excluded (legacy schema)', () => {
    const r = buildJoinV2(base('inner'));
    expect(r.labels).toEqual(['Id', 'Name', 'Product']);
    expect(r.rows).toEqual([['1', 'Ada', 'Lamp']]);
    expect(r.preCount.outputRows).toBe(r.rows.length);
  });

  it('left: unmatched left rows kept with empty right side', () => {
    const r = buildJoinV2(base('left'));
    expect(r.rows).toEqual([
      ['1', 'Ada', 'Lamp'],
      ['2', 'Bob', ''],
    ]);
  });

  it('right: unmatched right rows appended with coalesced keys, right key column included', () => {
    const r = buildJoinV2(base('right'));
    expect(r.labels).toEqual(['Id', 'Name', 'CustomerId', 'Product']);
    expect(r.rows).toEqual([
      ['1', 'Ada', '1', 'Lamp'],
      ['3', '', '3', 'Ghost'],
    ]);
    expect(r.rightOnlyRows).toBe(1);
    expect(r.matched).toBe(1);
  });

  it('full: left order first, then unmatched right rows in original order', () => {
    const r = buildJoinV2(base('full'));
    expect(r.rows).toEqual([
      ['1', 'Ada', '1', 'Lamp'],
      ['2', 'Bob', '', ''],
      ['3', '', '3', 'Ghost'],
    ]);
    expect(r.matched).toBe(1);
    expect(r.leftUnmatched).toBe(1);
    expect(r.rightOnlyRows).toBe(1);
    expect(r.outputRows).toBe(3);
    expect(r.preCount).toMatchObject({ outputRows: 3, matchedPairs: 1, leftOnlyRows: 1, rightOnlyRows: 1 });
  });

  it('multi-key pairs must match on every component', () => {
    const left = src('l', ['Id', 'Region', 'Name'], [
      ['1', 'EU', 'Ada'],
      ['1', 'US', 'Ada US'],
      ['2', 'EU', 'Bob'],
    ]);
    const right = src('r', ['Id', 'Region', 'Item'], [
      ['1', 'EU', 'Lamp'],
      ['1', 'APAC', 'Mouse'],
    ]);
    const r = buildJoinV2({
      left, right, mode: 'inner',
      keyPairs: [
        { leftIndex: 0, rightIndex: 0 },
        { leftIndex: 1, rightIndex: 1 },
      ],
    });
    expect(r.rows).toEqual([['1', 'EU', 'Ada', 'Lamp']]);
    expect(r.matched).toBe(1);
    expect(r.leftUnmatched).toBe(2);
  });

  it('validates key pairs (empty, out of range, reused indexes, bad output columns)', () => {
    expect(() => buildJoinV2(base('inner', { keyPairs: [] }))).toThrow(/key pair/);
    expect(() => buildJoinV2(base('inner', { keyPairs: [{ leftIndex: 9, rightIndex: 0 }] }))).toThrow(/out of range/);
    expect(() => buildJoinV2(base('inner', { keyPairs: [{ leftIndex: 0, rightIndex: 9 }] }))).toThrow(/out of range/);
    expect(() =>
      buildJoinV2(base('inner', { keyPairs: [{ leftIndex: 0, rightIndex: 0 }, { leftIndex: 0, rightIndex: 1 }] })),
    ).toThrow(/at most one key pair/);
    expect(() => buildJoinV2(base('inner', { rightColumnIndexes: [9] }))).toThrow(/out of range/);
    expect(() => buildJoinV2(base('inner', { rightColumnIndexes: [1, 1] }))).toThrow(/repeated/);
  });

  it('first vs all: all emits every match in right-row order, only with opt-in', () => {
    const left = src('l', ['Id', 'Name'], [['1', 'Ada']]);
    const right = src('r', ['Id', 'Item'], [
      ['1', 'Lamp'],
      ['1', 'Mouse'],
      ['1', 'Cable'],
    ]);
    const plan = (extra: Partial<JoinPlanV2>): JoinPlanV2 => ({
      left, right, mode: 'left', keyPairs: [{ leftIndex: 0, rightIndex: 0 }], ...extra,
    });
    expect(buildJoinV2(plan({ matchMode: 'first' })).rows).toEqual([['1', 'Ada', 'Lamp']]);
    expect(() => buildJoinV2(plan({ matchMode: 'all' }))).toThrow(/opt-in/);
    const all = buildJoinV2(plan({ matchMode: 'all', allowManyToMany: true }));
    expect(all.rows).toEqual([
      ['1', 'Ada', 'Lamp'],
      ['1', 'Ada', 'Mouse'],
      ['1', 'Ada', 'Cable'],
    ]);
    expect(all.matched).toBe(1);
    expect(all.matchedPairs).toBe(3);
    expect(all.duplicateRightKeys).toEqual([{ key: '1', count: 3 }]);
  });

  it("all without actual multiplication does not require opt-in", () => {
    const pre = countJoinOutput(base('left', { matchMode: 'all' }));
    expect(pre.requiresOptIn).toBe(false);
    expect(buildJoinV2(base('left', { matchMode: 'all' })).rows).toHaveLength(2);
  });

  it('many left rows matching one right row is pairs==matched (no opt-in needed in all mode)', () => {
    const left = src('l', ['Id', 'N'], [['1', 'a'], ['1', 'b']]);
    const right = src('r', ['Id', 'I'], [['1', 'x']]);
    const pre = countJoinOutput({ left, right, mode: 'inner', keyPairs: [{ leftIndex: 0, rightIndex: 0 }], matchMode: 'all' });
    expect(pre).toMatchObject({ matchedLeftRows: 2, matchedPairs: 2, requiresOptIn: false });
  });

  it('empty key components never match (multi-key), in any mode', () => {
    const left = src('l', ['Id', 'Region', 'N'], [
      ['1', '', 'no-region'],
      ['1', 'EU', 'ok'],
    ]);
    const right = src('r', ['Id', 'Region', 'I'], [
      ['1', '', 'empty-region-right'],
      ['1', 'EU', 'lamp'],
    ]);
    const r = buildJoinV2({
      left, right, mode: 'full',
      keyPairs: [
        { leftIndex: 0, rightIndex: 0 },
        { leftIndex: 1, rightIndex: 1 },
      ],
    });
    // Only the fully-keyed pair matches; both empty-region rows surface as only-rows.
    expect(r.rows).toContainEqual(['1', 'EU', 'ok', '1', 'EU', 'lamp']);
    expect(r.matched).toBe(1);
    expect(r.leftUnmatched).toBe(1);
    expect(r.rightOnlyRows).toBe(1);
    expect(r.outputRows).toBe(3);
  });

  it('pre-count warns above 250k and refuses above 1M without building', () => {
    const many = (n: number, name: string) =>
      src(name, ['K', 'V'], Array.from({ length: n }, () => ['k', 'x']));
    const atWarn = (l: number, r: number): JoinPlanV2 => ({
      left: many(l, 'l'), right: many(r, 'r'), mode: 'inner',
      keyPairs: [{ leftIndex: 0, rightIndex: 0 }], matchMode: 'all', allowManyToMany: true,
    });
    const exact = countJoinOutput(atWarn(500, 500));
    expect(exact.outputRows).toBe(250_000);
    expect(exact.exceedsWarning).toBe(false); // strictly above the threshold warns
    const over = countJoinOutput(atWarn(501, 500));
    expect(over.outputRows).toBe(250_500);
    expect(over.exceedsWarning).toBe(true);
    expect(over.exceedsLimit).toBe(false);
    expect(JOIN_WARNING_ROWS).toBe(250_000);

    const huge = atWarn(1001, 1000);
    const pre = countJoinOutput(huge);
    expect(pre.outputRows).toBe(1_001_000);
    expect(pre.exceedsLimit).toBe(true);
    expect(JOIN_MAX_ROWS).toBe(1_000_000);
    expect(() => buildJoinV2(huge)).toThrow(/exceeding the limit/);
  });

  it('right column selection and prefix shape the right output side', () => {
    const left = src('l', ['Id', 'Product'], [['1', 'Mine']]);
    const right = src('r', ['Id', 'Product', 'Price'], [['1', 'Theirs', '9']]);
    const selected = buildJoinV2({
      left, right, mode: 'inner', keyPairs: [{ leftIndex: 0, rightIndex: 0 }],
      rightColumnIndexes: [2],
    });
    expect(selected.labels).toEqual(['Id', 'Product', 'Price']);
    expect(selected.rows).toEqual([['1', 'Mine', '9']]);

    const prefixed = buildJoinV2({
      left, right, mode: 'inner', keyPairs: [{ leftIndex: 0, rightIndex: 0 }],
      rightLabelPrefix: 'o_',
    });
    expect(prefixed.labels).toEqual(['Id', 'Product', 'o_Product', 'o_Price']);
  });

  it('collision labels in right mode: included right key is suffixed, schema stays deterministic', () => {
    const left = src('leftf', ['Id', 'Name'], [['1', 'Ada']]);
    const right = src('rightf', ['Id', 'Name'], [['1', 'LampCo']]);
    const r = buildJoinV2({
      left, right, mode: 'right', keyPairs: [{ leftIndex: 0, rightIndex: 0 }],
    });
    expect(r.labels).toEqual(['Id', 'Name', 'Id (rightf)', 'Name (rightf)']);
    expect(r.rows).toEqual([['1', 'Ada', '1', 'LampCo']]);
  });

  it('case-insensitive multi-key matching honours caseSensitive', () => {
    const left = src('l', ['Id', 'Region', 'N'], [['ABC', 'eu', 'a']]);
    const right = src('r', ['Id', 'Region', 'I'], [['abc', 'EU', 'x']]);
    const pairs = [
      { leftIndex: 0, rightIndex: 0 },
      { leftIndex: 1, rightIndex: 1 },
    ];
    expect(buildJoinV2({ left, right, mode: 'inner', keyPairs: pairs }).rows).toHaveLength(1);
    expect(buildJoinV2({ left, right, mode: 'inner', keyPairs: pairs, caseSensitive: true }).rows).toHaveLength(0);
  });

  it('pre-count matches built output size across modes', () => {
    for (const mode of ['inner', 'left', 'right', 'full'] as const) {
      const plan = base(mode);
      const pre = countJoinOutput(plan);
      expect(buildJoinV2(plan).outputRows).toBe(pre.outputRows);
    }
  });

  it('large inner join (250k x 250k unique keys) builds quickly', () => {
    const mk = (name: string): MergeSource => ({
      id: name, name, labels: ['Id', 'Val'],
      rows: Array.from({ length: 250_000 }, (_, i) => [String(i), `v${i}`]),
    });
    const t0 = performance.now();
    const r = buildJoinV2({
      left: mk('a'), right: mk('b'), mode: 'inner',
      keyPairs: [{ leftIndex: 0, rightIndex: 0 }],
    });
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[join 250k] ${Math.round(elapsed)}ms`);
    expect(r.outputRows).toBe(250_000);
    expect(r.matched).toBe(250_000);
    expect(elapsed).toBeLessThan(10_000);
  }, 60_000);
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

describe('datasetToMergeSource (Fase F join wiring)', () => {
  it('maps a Dataset to a MergeSource with labels and rows', () => {
    const ds: Dataset = {
      id: 'ds-1',
      name: 'People',
      columns: [
        { id: 'c1', label: 'id', type: 'number', visible: true, width: 60 },
        { id: 'c2', label: 'city', type: 'text', visible: true, width: 60 },
      ],
      rows: [['1', 'AMS']],
    };
    const src = datasetToMergeSource(ds);
    expect(src).toEqual({ id: 'ds-1', name: 'People', labels: ['id', 'city'], rows: [['1', 'AMS']] });
    // Engine joins two adapted datasets without modification.
    const other: Dataset = {
      ...ds,
      id: 'ds-2',
      name: 'Cities',
      columns: [
        { id: 'c9', label: 'city', type: 'text', visible: true, width: 60 },
        { id: 'c10', label: 'country', type: 'text', visible: true, width: 60 },
      ],
      rows: [['AMS', 'NL']],
    };
    const joined = buildJoinV2({
      left: src,
      right: datasetToMergeSource(other),
      keyPairs: [{ leftIndex: 1, rightIndex: 0 }],
      mode: 'left',
    });
    expect(joined.rows).toEqual([['1', 'AMS', 'NL']]);
  });
});
