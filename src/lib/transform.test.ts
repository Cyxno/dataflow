import { describe, expect, it } from 'vitest';
import {
  applyTransform,
  applyTransformSequence,
  clearColumnValues,
  describeTransform,
  formatDateWithTokens,
  TRANSFORM_CATALOG,
  type TransformStep,
} from './transform.js';
import type { Column, Dataset } from './types.js';
import { uid } from './types.js';

function makeDs(): Dataset {
  const columns: Column[] = [
    { id: 'name', label: 'Name', type: 'text', visible: true, width: 140 },
    { id: 'price', label: 'Prijs', type: 'currency', visible: true, width: 100, currencySymbol: '€' },
    { id: 'date', label: 'Datum', type: 'date', visible: true, width: 120 },
    { id: 'code', label: 'Code', type: 'text', visible: true, width: 120 },
  ];
  return {
    id: uid(),
    name: 't',
    columns,
    rows: [
      ['  Ada  Lovelace ', '€ 1.234,567', '03-04-2026', 'AB-12-XL'],
      ['bob', '€ 12,5', '25/12/2025', 'CD-34'],
      ['', '', '', ''],
    ],
  };
}

describe('text transforms', () => {
  it('upper/lowercase only touches target column', () => {
    const r = applyTransform(makeDs(), { kind: 'upperCase', columnId: 'name' });
    expect(r.error).toBeUndefined();
    expect(r.dataset.rows[0]![0]).toBe('  ADA  LOVELACE ');
    expect(r.dataset.rows[1]![0]).toBe('BOB');
    expect(r.affected).toBe(2);
  });
  it('trim + normalize whitespace', () => {
    const ds = makeDs();
    const t = applyTransform(ds, { kind: 'trimWhitespace' });
    expect(t.dataset.rows[0]![0]).toBe('Ada  Lovelace');
    const n = applyTransform(ds, { kind: 'normalizeWhitespace' });
    expect(n.dataset.rows[0]![0]).toBe('Ada Lovelace');
  });
  it('replace text honors case sensitivity and empty find errors', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'replaceText', columnId: 'name', find: 'ada', replace: 'X', caseSensitive: true });
    expect(r.affected).toBe(0); // 'Ada' ≠ 'ada' case-sensitive
    const r2 = applyTransform(ds, { kind: 'replaceText', columnId: 'name', find: 'ada', replace: 'X', caseSensitive: false });
    expect(r2.affected).toBe(1);
    expect(applyTransform(ds, { kind: 'replaceText', columnId: 'name', find: '', replace: 'x', caseSensitive: false }).error).toBeTruthy();
  });
  it('strip prefix/suffix only when present', () => {
    const ds = makeDs();
    const p = applyTransform(ds, { kind: 'stripPrefix', columnId: 'code', text: 'AB-' });
    expect(p.dataset.rows[0]![3]).toBe('12-XL');
    expect(p.dataset.rows[1]![3]).toBe('CD-34');
    const s = applyTransform(ds, { kind: 'stripSuffix', columnId: 'code', text: '-XL' });
    expect(s.dataset.rows[0]![3]).toBe('AB-12');
  });
  it('extract before/after delimiter (missing delimiter semantics)', () => {
    const ds = makeDs();
    const b = applyTransform(ds, { kind: 'extractBefore', columnId: 'code', delimiter: '-' });
    expect(b.dataset.rows[0]![3]).toBe('AB');
    const a = applyTransform(ds, { kind: 'extractAfter', columnId: 'code', delimiter: '-' });
    expect(a.dataset.rows[0]![3]).toBe('12-XL');
    // no delimiter: before keeps whole, after yields empty
    const one: Dataset = { ...ds, rows: [['x', '1', '2026-01-01', 'PLAIN']] };
    expect(applyTransform(one, { kind: 'extractBefore', columnId: 'code', delimiter: '-' }).dataset.rows[0]![3]).toBe('PLAIN');
    expect(applyTransform(one, { kind: 'extractAfter', columnId: 'code', delimiter: '-' }).dataset.rows[0]![3]).toBe('');
  });
});

describe('column transforms', () => {
  it('split column replaces it in place, pads and joins overflow into last', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'splitColumn', columnId: 'code', delimiter: '-', into: 2 });
    expect(r.error).toBeUndefined();
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Name', 'Prijs', 'Datum', 'Code 1', 'Code 2']);
    expect(r.dataset.rows[0]).toEqual(['  Ada  Lovelace ', '€ 1.234,567', '03-04-2026', 'AB', '12-XL']);
    expect(r.dataset.rows[1]![4]).toBe('34');
  });
  it('merge columns joins in order at first position', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' · ', newLabel: 'Full' });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Full', 'Prijs', 'Datum']);
    expect(r.dataset.rows[1]![0]).toBe('bob · CD-34');
  });
  it('rename + move column', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'renameColumn', columnId: 'name', label: 'Prijs' });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Prijs', 'Prijs (2)', 'Datum', 'Code']);
    const m = applyTransform(ds, { kind: 'moveColumn', columnId: 'code', toIndex: 0 });
    expect(m.dataset.columns.map((c) => c.label)).toEqual(['Code', 'Name', 'Prijs', 'Datum']);
    expect(m.dataset.rows[0]![0]).toBe('AB-12-XL');
  });
  it('changeType updates metadata without touching values', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'changeType', columnId: 'price', to: 'text' });
    expect(r.dataset.columns[1]!.type).toBe('text');
    expect(r.dataset.columns[1]!.currencySymbol).toBeUndefined();
    expect(r.dataset.rows[0]![1]).toBe('€ 1.234,567');
  });
});

describe('splitColumn modes (Fase 2)', () => {
  const oneCol = (rows: string[][], label = 'V'): Dataset => ({
    id: uid(),
    name: 't',
    columns: [{ id: 'v', label, type: 'text', visible: true, width: 140 }],
    rows,
  });

  it('first/last split at the first/last delimiter occurrence only', () => {
    const d = oneCol([['A-B-C'], ['plain']]);
    const first = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '-', into: 2, mode: 'first' });
    expect(first.error).toBeUndefined();
    expect(first.dataset.columns).toHaveLength(2);
    expect(first.dataset.rows).toEqual([
      ['A', 'B-C'],
      ['plain', ''],
    ]);
    const last = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '-', into: 2, mode: 'last' });
    expect(last.dataset.rows).toEqual([
      ['A-B', 'C'],
      ['plain', ''],
    ]);
  });

  it('fixedWidth slices by cumulative widths, last part takes the remainder', () => {
    const r = applyTransform(oneCol([['ABCDEFGHIJ'], ['xy']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'fixedWidth', widths: [3, 4],
    });
    expect(r.error).toBeUndefined();
    expect(r.dataset.rows).toEqual([
      ['ABC', 'DEFG', 'HIJ'],
      ['xy', '', ''],
    ]);
    const bad = applyTransform(oneCol([['abc']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'fixedWidth', widths: [0],
    });
    expect(bad.error).toBeTruthy();
    const empty = applyTransform(oneCol([['abc']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'fixedWidth', widths: [],
    });
    expect(empty.error).toBeTruthy();
  });

  it('regex splits on matches, surplus rejoined with the matched text', () => {
    const r = applyTransform(oneCol([['Jan Jansen extra']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: '\\s+',
    });
    expect(r.error).toBeUndefined();
    expect(r.dataset.rows).toEqual([['Jan', 'Jansen extra']]);
  });

  it('regex capture groups never leak into cells (unlike String.split)', () => {
    const r = applyTransform(oneCol([['a1b22c']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 3, mode: 'regex', pattern: '(\\d+)',
    });
    expect(r.dataset.rows).toEqual([['a', 'b', 'c']]);
  });

  it('regex empty matches terminate and preserve the value in the last cell', () => {
    const r = applyTransform(oneCol([['ab']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: 'x*',
    });
    expect(r.error).toBeUndefined();
    expect(r.dataset.rows).toEqual([['', 'ab']]);
  });

  it('invalid regex pattern, flags and oversized patterns are safe errors with unchanged dataset', () => {
    const d = oneCol([['abc']]);
    const invalid = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: '(' });
    expect(invalid.error).toBeTruthy();
    expect(invalid.dataset).toBe(d);
    const badFlags = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: 'a', flags: 'z' });
    expect(badFlags.error).toBeTruthy();
    const tooLong = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: 'a'.repeat(201) });
    expect(tooLong.error).toBeTruthy();
    const missing = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: '', into: 2, mode: 'regex', pattern: '' });
    expect(missing.error).toBeTruthy();
  });

  it('outputLabels name the new columns; count mismatch errors; duplicates are normalized unique', () => {
    const d = oneCol([['Jan Jansen']], 'Name');
    const r = applyTransform(d, {
      kind: 'splitColumn', columnId: 'v', delimiter: ' ', into: 2, outputLabels: ['Voornaam', 'Achternaam'],
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Voornaam', 'Achternaam']);
    const mismatch = applyTransform(d, {
      kind: 'splitColumn', columnId: 'v', delimiter: ' ', into: 2, outputLabels: ['only'],
    });
    expect(mismatch.error).toBeTruthy();
    const dup = applyTransform(d, {
      kind: 'splitColumn', columnId: 'v', delimiter: ' ', into: 2, outputLabels: ['X', 'X'],
    });
    expect(dup.dataset.columns.map((c) => c.label)).toEqual(['X', 'X (2)']);
  });

  it('keepSource retains the original column before the new ones', () => {
    const r = applyTransform(oneCol([['A-B']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '-', into: 2, keepSource: true,
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['V', 'V 1', 'V 2']);
    expect(r.dataset.rows).toEqual([['A-B', 'A', 'B']]);
  });

  it('empty values split to empty cells and do not count as affected', () => {
    const r = applyTransform(oneCol([[''], ['x']]), {
      kind: 'splitColumn', columnId: 'v', delimiter: '-', into: 2,
    });
    expect(r.dataset.rows).toEqual([
      ['', ''],
      ['x', ''],
    ]);
    expect(r.affected).toBe(1);
  });

  it('legacy step JSON without any Fase 2 fields behaves exactly as before', () => {
    const legacy = JSON.parse(JSON.stringify({ kind: 'splitColumn', columnId: 'code', delimiter: '-', into: 3 })) as TransformStep;
    const r = applyTransform(makeDs(), legacy);
    expect(r.error).toBeUndefined();
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Name', 'Prijs', 'Datum', 'Code 1', 'Code 2', 'Code 3']);
    expect(r.dataset.rows[0]).toEqual(['  Ada  Lovelace ', '€ 1.234,567', '03-04-2026', 'AB', '12', 'XL']);
  });

  it('splits 250,000 rows quickly', () => {
    const rows = Array.from({ length: 250_000 }, (_, i) => [`user${i} example ${i}`]);
    const d = oneCol(rows);
    const t0 = performance.now();
    const r = applyTransform(d, { kind: 'splitColumn', columnId: 'v', delimiter: ' ', into: 2 });
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[split 250k] ${Math.round(elapsed)}ms`);
    expect(r.affected).toBe(250_000);
    expect(r.dataset.rows[249_999]).toEqual(['user249999', 'example 249999']);
    expect(elapsed).toBeLessThan(5_000);
  });
});

describe('mergeColumns options (Fase 2)', () => {
  it('skipEmpty + trimValues drops padded empties instead of leaving stray separators', () => {
    const d = makeDs();
    const plain = applyTransform(d, { kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' ', newLabel: 'X' });
    expect(plain.dataset.rows[2]![0]).toBe(' '); // legacy: both empty → separator remains
    const trimmed = applyTransform(d, {
      kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' ', newLabel: 'X',
      trimValues: true, skipEmpty: true,
    });
    expect(trimmed.dataset.rows[0]![0]).toBe('Ada  Lovelace AB-12-XL');
    expect(trimmed.dataset.rows[2]![0]).toBe('');
  });

  it('prefix/suffix wrap non-empty results only', () => {
    const d = makeDs();
    const r = applyTransform(d, {
      kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' · ', newLabel: 'X', prefix: '[', suffix: ']',
    });
    expect(r.dataset.rows[1]![0]).toBe('[bob · CD-34]');
    expect(r.dataset.rows[2]![0]).toBe('[ · ]'); // legacy join of two empties is ' · ' (non-empty) → wrapped
    const skipped = applyTransform(d, {
      kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' · ', newLabel: 'X',
      prefix: '[', suffix: ']', skipEmpty: true,
    });
    expect(skipped.dataset.rows[2]![0]).toBe(''); // nothing left → no prefix/suffix
  });

  it('keepSources inserts the merged column before the first source and keeps sources intact', () => {
    const r = applyTransform(makeDs(), {
      kind: 'mergeColumns', columnIds: ['code', 'name'], separator: ' ', newLabel: 'Full', keepSources: true,
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Full', 'Name', 'Prijs', 'Datum', 'Code']);
    expect(r.dataset.rows[1]![0]).toBe('CD-34 bob');
    expect(r.dataset.rows[1]![1]).toBe('bob');
    expect(r.dataset.rows[1]![4]).toBe('CD-34');
  });

  it('columnIds order is the join order (configurable sequence)', () => {
    const r = applyTransform(makeDs(), { kind: 'mergeColumns', columnIds: ['code', 'name'], separator: '-', newLabel: 'R' });
    expect(r.dataset.rows[1]![0]).toBe('CD-34-bob');
    const custom = applyTransform(makeDs(), { kind: 'mergeColumns', columnIds: ['name', 'code'], separator: '\t', newLabel: 'R' });
    expect(custom.dataset.rows[1]![0]).toBe('bob\tCD-34');
  });

  it('legacy merge step JSON without Fase 2 fields behaves exactly as before', () => {
    const legacy = JSON.parse(JSON.stringify({ kind: 'mergeColumns', columnIds: ['name', 'code'], separator: ' · ', newLabel: 'Full' })) as TransformStep;
    const r = applyTransform(makeDs(), legacy);
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Full', 'Prijs', 'Datum']);
    expect(r.dataset.rows[1]![0]).toBe('bob · CD-34');
    expect(r.dataset.rows[2]![0]).toBe(' · ');
  });
});

describe('numeric transforms (European formats)', () => {
  it('round preserves currency symbol', () => {
    const r = applyTransform(makeDs(), { kind: 'roundNumber', columnId: 'price', decimals: 2 });
    expect(r.dataset.rows[0]![1]).toBe('€1234.57');
    expect(r.dataset.rows[1]![1]).toBe('€12.5');
  });
  it('setDecimalPrecision pads zeros', () => {
    const r = applyTransform(makeDs(), { kind: 'setDecimalPrecision', columnId: 'price', decimals: 2 });
    expect(r.dataset.rows[1]![1]).toBe('€12.50');
  });
  it('remove thousands separators normalizes both conventions', () => {
    const ds: Dataset = {
      ...makeDs(),
      rows: [['a', '1.234,56', '', ''], ['b', '1,234.56', '', ''], ['c', '12', '', '']],
    };
    const r = applyTransform(ds, { kind: 'removeThousands', columnId: 'price' });
    expect(r.dataset.rows.map((row) => row[1])).toEqual(['€1234.56', '€1234.56', '€12']);
  });
  it('convert decimal separator both ways, non-numeric untouched', () => {
    const ds: Dataset = { ...makeDs(), rows: [['a', '€ 12,5', '', ''], ['b', 'n/a', '', '']] };
    const comma = applyTransform(ds, { kind: 'convertDecimalSeparator', columnId: 'price', to: ',' });
    expect(comma.dataset.rows[0]![1]).toBe('€12,5');
    expect(comma.dataset.rows[1]![1]).toBe('n/a');
    const dot = applyTransform(ds, { kind: 'convertDecimalSeparator', columnId: 'price', to: '.' });
    expect(dot.dataset.rows[0]![1]).toBe('€12.5');
  });
  it('convert percent both ways', () => {
    const ds: Dataset = {
      ...makeDs(),
      rows: [['a', '0.25', '', ''], ['b', '50%', '', '']],
    };
    const toPct = applyTransform(ds, { kind: 'convertPercent', columnId: 'price', mode: 'toPercent' });
    expect(toPct.dataset.rows.map((r) => r[1])).toEqual(['25%', '50%']);
    const toFrac = applyTransform(ds, { kind: 'convertPercent', columnId: 'price', mode: 'toFraction' });
    expect(toFrac.dataset.rows.map((r) => r[1])).toEqual(['0.25', '0.5']);
  });
});

describe('date transforms', () => {
  it('reformat with tokens; unparseable values untouched', () => {
    const r = applyTransform(makeDs(), { kind: 'dateReformat', columnId: 'date', format: 'dd/mm/yyyy' });
    expect(r.dataset.rows[0]![2]).toBe('03/04/2026');
    expect(r.dataset.rows[1]![2]).toBe('25/12/2025');
  });
  it('normalize dates to ISO (ambiguous dates are day-first)', () => {
    const r = applyTransform(makeDs(), { kind: 'normalizeDates', columnId: 'date' });
    expect(r.dataset.rows[0]![2]).toBe('2026-04-03');
    expect(r.dataset.rows[1]![2]).toBe('2025-12-25');
  });
  it('extract year/month/day', () => {
    const ds = makeDs();
    expect(applyTransform(ds, { kind: 'extractDatePart', columnId: 'date', part: 'year' }).dataset.rows[0]![2]).toBe('2026');
    expect(applyTransform(ds, { kind: 'extractDatePart', columnId: 'date', part: 'month' }).dataset.rows[0]![2]).toBe('4');
    expect(applyTransform(ds, { kind: 'extractDatePart', columnId: 'date', part: 'day' }).dataset.rows[1]![2]).toBe('25');
  });
  it('formatDateWithTokens handles all tokens', () => {
    const d = new Date(Date.UTC(2026, 3, 3, 14, 5, 9));
    expect(formatDateWithTokens(d, 'yyyy-MM-dd HH:mm:ss')).toBe('2026-04-03 14:05:09');
    expect(formatDateWithTokens(d, 'd/M/yy')).toBe('3/4/26');
  });
});

describe('cleaning steps + errors + sequences', () => {
  it('removeEmptyRows / removeEmptyColumns / normalizeColumnNames', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'removeEmptyRows' });
    expect(r.dataset.rows).toHaveLength(2);
    expect(r.affected).toBe(1);
    const allEmpty: Dataset = {
      ...ds,
      rows: ds.rows.map((row) => [row[0]!, '', row[2]!, row[3]!]),
    };
    const c = applyTransform(allEmpty, { kind: 'removeEmptyColumns' });
    expect(c.dataset.columns.map((x) => x.label)).toEqual(['Name', 'Datum', 'Code']);
  });
  it('missing column → plain-language error, dataset unchanged (same reference)', () => {
    const ds = makeDs();
    const r = applyTransform(ds, { kind: 'upperCase', columnId: 'gone' });
    expect(r.error).toBeTruthy();
    expect(r.dataset).toBe(ds);
  });
  it('sequence applies in order; a failing step is skipped and reported', () => {
    const steps: TransformStep[] = [
      { kind: 'trimWhitespace' },
      { kind: 'upperCase', columnId: 'missing' },
      { kind: 'lowerCase', columnId: 'name' },
    ];
    const { dataset, results } = applyTransformSequence(makeDs(), steps);
    expect(results[1]!.error).toBeTruthy();
    expect(dataset.rows[0]![0]).toBe('ada  lovelace'); // trimmed then lowercased
    expect(results).toHaveLength(3);
  });
  it('original dataset is never mutated', () => {
    const ds = makeDs();
    const before = JSON.stringify(ds.rows);
    applyTransform(ds, { kind: 'upperCase', columnId: 'name' });
    expect(JSON.stringify(ds.rows)).toBe(before);
  });
  it('catalog covers every step kind the UI can build', () => {
    const kinds = new Set(TRANSFORM_CATALOG.map((e) => e.kind));
    const expected: TransformStep['kind'][] = [
      'upperCase', 'lowerCase', 'replaceText', 'stripPrefix', 'stripSuffix', 'extractBefore',
      'extractAfter', 'splitColumn', 'mergeColumns', 'renameColumn', 'moveColumn', 'changeType',
      'roundNumber', 'setDecimalPrecision', 'removeThousands', 'convertDecimalSeparator',
      'convertPercent', 'dateReformat', 'normalizeDates', 'extractDatePart', 'trimWhitespace',
      'normalizeWhitespace', 'removeEmptyRows', 'removeDuplicates', 'removeEmptyColumns',
      'normalizeColumnNames',
    ];
    for (const k of expected) expect(kinds.has(k), k).toBe(true);
  });
  it('describeTransform produces plain language with column labels', () => {
    const ds = makeDs();
    expect(describeTransform({ kind: 'upperCase', columnId: 'name' }, ds)).toBe('Uppercase “Name”');
  });
});

describe('clearColumnValues (context menu)', () => {
  it('empties only the target column, counts non-empty cells, shares untouched rows', () => {
    const ds = makeDs();
    const r = clearColumnValues(ds, 'code');
    expect(r.error).toBeUndefined();
    expect(r.affected).toBe(2);
    expect(r.dataset.rows.map((row) => row[3])).toEqual(['', '', '']);
    expect(r.dataset.rows[0]![0]).toBe(ds.rows[0]![0]);
    // unchanged empty row shared by reference
    expect(r.dataset.rows[2]).toBe(ds.rows[2]);
    // original untouched
    expect(ds.rows[0]![3]).toBe('AB-12-XL');
  });
  it('missing column → error, dataset unchanged', () => {
    const ds = makeDs();
    const r = clearColumnValues(ds, 'gone');
    expect(r.error).toBeTruthy();
    expect(r.dataset).toBe(ds);
  });
});

describe('large dataset transform', () => {
  it('applies a text transform to 250k rows quickly, copying only changed rows', () => {
    const rows = Array.from({ length: 250_000 }, (_, i) => [`item-${i}`, 'x', '2026-01-01', 'c']);
    const ds: Dataset = { ...makeDs(), rows };
    const t0 = performance.now();
    const r = applyTransform(ds, { kind: 'upperCase', columnId: 'name' });
    const elapsed = performance.now() - t0;
    expect(r.affected).toBe(250_000);
    expect(r.dataset.rows[0]![0]).toBe('ITEM-0');
    expect(elapsed).toBeLessThan(10_000);
    console.log(`[transform 250k] ${elapsed.toFixed(0)}ms`);
  }, 60_000);
});
