import { describe, expect, it } from 'vitest';
import { groupAggregate, type GroupPlan } from './group.js';
import type { Column, Dataset } from './types.js';
import { uid } from './types.js';

function col(id: string, label: string, type: Column['type'] = 'text', extra: Partial<Column> = {}): Column {
  return { id, label, type, visible: true, width: 120, ...extra };
}

function ds(columns: Column[], rows: string[][]): Dataset {
  return { id: uid(), name: 'sales', columns, rows };
}

const sales = () =>
  ds(
    [col('klant', 'Klant'), col('product', 'Product'), col('bedrag', 'Bedrag', 'number')],
    [
      ['Jan', 'A', '100'],
      ['Jan', 'B', '150'],
      ['Piet', 'A', '75'],
    ],
  );

describe('groupAggregate — basics', () => {
  it('spec example: group by klant with count + sum', () => {
    const r = groupAggregate(sales(), {
      groupByColumnIds: ['klant'],
      aggregates: [
        { fn: 'count', label: 'Aantal' },
        { fn: 'sum', columnId: 'bedrag', label: 'Totaal' },
      ],
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Klant', 'Aantal', 'Totaal']);
    expect(r.dataset.rows).toEqual([
      ['Jan', '2', '250'],
      ['Piet', '1', '75'],
    ]);
    expect(r.stats).toMatchObject({ inputRows: 3, outputRows: 2, excludedEmptyKeyRows: 0 });
  });

  it('supports multiple group-by columns in configured order', () => {
    const r = groupAggregate(sales(), {
      groupByColumnIds: ['product', 'klant'],
      aggregates: [{ fn: 'count', label: 'N' }],
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Product', 'Klant', 'N']);
    expect(r.dataset.rows).toEqual([
      ['A', 'Jan', '1'],
      ['B', 'Jan', '1'],
      ['A', 'Piet', '1'],
    ]);
  });

  it('keeps source column ids/metadata on group-key output columns', () => {
    const r = groupAggregate(sales(), {
      groupByColumnIds: ['klant'],
      aggregates: [{ fn: 'count', label: 'N' }],
    });
    expect(r.dataset.columns[0]!.id).toBe('klant');
    expect(r.dataset.columns[1]!.type).toBe('number');
  });

  it('validates plan shape', () => {
    const d = sales();
    expect(() => groupAggregate(d, { groupByColumnIds: [], aggregates: [{ fn: 'count', label: 'N' }] })).toThrow(/group-by/);
    expect(() => groupAggregate(d, { groupByColumnIds: ['klant'], aggregates: [] })).toThrow(/aggregate/);
    expect(() => groupAggregate(d, { groupByColumnIds: ['nope'], aggregates: [{ fn: 'count', label: 'N' }] })).toThrow(/not found/);
    expect(() =>
      groupAggregate(d, {
        groupByColumnIds: ['klant'],
        aggregates: [{ fn: 'count', label: 'N' }],
        sort: { kind: 'aggregate', index: 5, dir: 'asc' },
      }),
    ).toThrow(/out of range/);
  });

  it('empty dataset yields output columns and zero rows', () => {
    const r = groupAggregate(ds([col('g', 'G'), col('v', 'V', 'number')], []), {
      groupByColumnIds: ['g'],
      aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }],
    });
    expect(r.dataset.rows).toEqual([]);
    expect(r.stats.outputRows).toBe(0);
  });

  it('never mutates the input and is deterministic', () => {
    const d = sales();
    const snapshot = JSON.stringify(d);
    const plan: GroupPlan = {
      groupByColumnIds: ['klant'],
      aggregates: [{ fn: 'sum', columnId: 'bedrag', label: 'T' }],
    };
    const a = groupAggregate(d, plan);
    const b = groupAggregate(d, plan);
    expect(a.dataset.rows).toEqual(b.dataset.rows);
    expect(JSON.stringify(d)).toBe(snapshot);
  });

  it('deduplicates output labels', () => {
    const r = groupAggregate(sales(), {
      groupByColumnIds: ['klant'],
      aggregates: [
        { fn: 'sum', columnId: 'bedrag', label: 'Total' },
        { fn: 'sum', columnId: 'bedrag', label: 'Total' },
        { fn: 'count', label: 'Klant' },
      ],
    });
    expect(r.dataset.columns.map((c) => c.label)).toEqual(['Klant', 'Total', 'Total (2)', 'Klant (2)']);
  });
});

describe('all ten aggregations', () => {
  const data = () =>
    ds(
      [col('g', 'G'), col('v', 'V', 'number'), col('t', 'T')],
      [
        ['A', '10', 'one'],
        ['A', '20', 'two'],
        ['A', '', 'two'],
        ['A', 'abc', 'three'],
        ['A', '30', ''],
        ['B', '5', 'five'],
      ],
    );
  const plan: GroupPlan = {
    groupByColumnIds: ['g'],
    aggregates: [
      { fn: 'count', label: 'count' },
      { fn: 'countNonEmpty', columnId: 'v', label: 'nonEmpty' },
      { fn: 'sum', columnId: 'v', label: 'sum' },
      { fn: 'average', columnId: 'v', label: 'avg' },
      { fn: 'min', columnId: 'v', label: 'min' },
      { fn: 'max', columnId: 'v', label: 'max' },
      { fn: 'median', columnId: 'v', label: 'median' },
      { fn: 'distinctCount', columnId: 't', label: 'distinctT' },
      { fn: 'first', columnId: 'v', label: 'firstV' },
      { fn: 'last', columnId: 'v', label: 'lastV' },
    ],
  };

  it('computes every aggregate per group in one pass', () => {
    const r = groupAggregate(data(), plan);
    expect(r.dataset.rows).toEqual([
      ['A', '5', '4', '60', '20', '10', '30', '20', '3', '10', '30'],
      ['B', '1', '1', '5', '5', '5', '5', '5', '1', '5', '5'],
    ]);
  });

  it('counts non-empty unparseable values as skipped (empty cells are missing, not skipped)', () => {
    const r = groupAggregate(data(), plan);
    expect(r.stats.skippedByAggregate).toEqual([0, 0, 1, 1, 1, 1, 1, 0, 0, 0]);
  });

  it('median with even count averages the two middle values', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('v', 'V', 'number')], [
        ['A', '40'],
        ['A', '10'],
        ['A', '30'],
        ['A', '20'],
      ]),
      { groupByColumnIds: ['g'], aggregates: [{ fn: 'median', columnId: 'v', label: 'M' }] },
    );
    expect(r.dataset.rows).toEqual([['A', '25']]);
  });

  it('canonical formatting avoids float noise and trailing zeros', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('v', 'V', 'number')], [
        ['A', '0.1'],
        ['A', '0.2'],
        ['B', '2.50'],
      ]),
      {
        groupByColumnIds: ['g'],
        aggregates: [
          { fn: 'sum', columnId: 'v', label: 'S' },
          { fn: 'average', columnId: 'v', label: 'Avg' },
        ],
      },
    );
    expect(r.dataset.rows).toEqual([
      ['A', '0.3', '0.15'],
      ['B', '2.5', '2.5'],
    ]);
  });

  it('numeric aggregates over only-unparseable values yield empty cells, never zero', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('v', 'V', 'number')], [
        ['A', 'x'],
        ['A', 'y'],
        ['A', ''],
      ]),
      {
        groupByColumnIds: ['g'],
        aggregates: [
          { fn: 'sum', columnId: 'v', label: 'S' },
          { fn: 'count', label: 'N' },
        ],
      },
    );
    expect(r.dataset.rows).toEqual([['A', '', '3']]);
    expect(r.stats.skippedByAggregate).toEqual([2, 0]);
  });

  it('European number formats and percents go through parseNumber', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('v', 'V', 'number')], [
        ['A', '1.234,56'],
        ['A', '2,44'],
        ['B', '50%'],
        ['B', '50%'],
      ]),
      { groupByColumnIds: ['g'], aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }] },
    );
    expect(r.dataset.rows).toEqual([
      ['A', '1237'],
      ['B', '1'],
    ]);
  });

  it('distinctCount excludes exact empty strings but counts other distinct raw values', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('t', 'T')], [
        ['A', 'x'],
        ['A', ''],
        ['A', ' '],
        ['A', 'x'],
        ['A', 'X'],
      ]),
      { groupByColumnIds: ['g'], aggregates: [{ fn: 'distinctCount', columnId: 't', label: 'D' }] },
    );
    expect(r.dataset.rows).toEqual([['A', '3']]); // x, ' ', X
  });

  it('first/last follow dataset row order within the group (including empty cells)', () => {
    const r = groupAggregate(
      ds([col('g', 'G'), col('t', 'T')], [
        ['A', ''],
        ['B', 'b1'],
        ['A', 'a2'],
        ['B', 'b2'],
      ]),
      {
        groupByColumnIds: ['g'],
        aggregates: [
          { fn: 'first', columnId: 't', label: 'F' },
          { fn: 'last', columnId: 't', label: 'L' },
        ],
      },
    );
    expect(r.dataset.rows).toEqual([
      ['A', '', 'a2'],
      ['B', 'b1', 'b2'],
    ]);
  });
});

describe('empty group keys (D6)', () => {
  const data = () =>
    ds([col('g', 'G'), col('v', 'V', 'number')], [
      ['A', '1'],
      ['', '2'],
      [' ', '3'],
      ['A', '4'],
      ['', '5'],
    ]);

  it("default 'group': trim-empty keys form one blank group", () => {
    const r = groupAggregate(data(), {
      groupByColumnIds: ['g'],
      aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }],
    });
    expect(r.dataset.rows).toEqual([
      ['A', '5'],
      ['', '10'],
    ]);
    expect(r.stats.excludedEmptyKeyRows).toBe(0);
  });

  it("emptyKey: 'exclude' skips them and counts them", () => {
    const r = groupAggregate(data(), {
      groupByColumnIds: ['g'],
      aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }],
      emptyKey: 'exclude',
    });
    expect(r.dataset.rows).toEqual([['A', '5']]);
    expect(r.stats.excludedEmptyKeyRows).toBe(3);
  });
});

describe('currency metadata', () => {
  it('numeric aggregates on currency columns keep type+symbol and prefix values', () => {
    const r = groupAggregate(
      ds(
        [col('g', 'G'), col('amt', 'Bedrag', 'currency', { currencySymbol: '€' })],
        [
          ['A', '€ 100'],
          ['A', '€ 150'],
          ['B', '€ 75'],
        ],
      ),
      {
        groupByColumnIds: ['g'],
        aggregates: [
          { fn: 'sum', columnId: 'amt', label: 'Totaal' },
          { fn: 'count', label: 'N' },
          { fn: 'first', columnId: 'amt', label: 'Eerste' },
        ],
      },
    );
    const [sumCol, countCol, firstCol] = r.dataset.columns.slice(1);
    expect(sumCol).toMatchObject({ type: 'currency', currencySymbol: '€' });
    expect(countCol).toMatchObject({ type: 'number' });
    expect(firstCol).toMatchObject({ type: 'currency', currencySymbol: '€' });
    expect(r.dataset.rows).toEqual([
      ['A', '€250', '2', '€ 100'],
      ['B', '€75', '1', '€ 75'],
    ]);
  });
});

describe('sorting', () => {
  const data = () =>
    ds([col('g', 'G'), col('v', 'V', 'number')], [
      ['b', '2'],
      ['a', '10'],
      ['', '1'],
      ['b', '3'],
      ['a', '1'],
    ]);
  const aggs = [{ fn: 'sum', columnId: 'v', label: 'S' }] as const;

  it('default is first-occurrence order', () => {
    const r = groupAggregate(data(), { groupByColumnIds: ['g'], aggregates: [...aggs] });
    expect(r.dataset.rows.map((row) => row[0])).toEqual(['b', 'a', '']);
  });

  it('groupKey asc/desc with empties last in both directions', () => {
    const asc = groupAggregate(data(), {
      groupByColumnIds: ['g'], aggregates: [...aggs], sort: { kind: 'groupKey', dir: 'asc' },
    });
    expect(asc.dataset.rows.map((row) => row[0])).toEqual(['a', 'b', '']);
    const desc = groupAggregate(data(), {
      groupByColumnIds: ['g'], aggregates: [...aggs], sort: { kind: 'groupKey', dir: 'desc' },
    });
    expect(desc.dataset.rows.map((row) => row[0])).toEqual(['b', 'a', '']);
  });

  it('aggregate asc/desc, numeric-aware, empties last, stable ties by first occurrence', () => {
    const d = ds([col('g', 'G'), col('v', 'V', 'number')], [
      ['x', '10'],
      ['y', '2'],
      ['z', 'xx'],
      ['w', '2'],
    ]);
    const asc = groupAggregate(d, {
      groupByColumnIds: ['g'],
      aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }],
      sort: { kind: 'aggregate', index: 0, dir: 'asc' },
    });
    expect(asc.dataset.rows.map((row) => row[0])).toEqual(['y', 'w', 'x', 'z']);
    const desc = groupAggregate(d, {
      groupByColumnIds: ['g'],
      aggregates: [{ fn: 'sum', columnId: 'v', label: 'S' }],
      sort: { kind: 'aggregate', index: 0, dir: 'desc' },
    });
    expect(desc.dataset.rows.map((row) => row[0])).toEqual(['x', 'y', 'w', 'z']);
  });
});

describe('performance smoke (5k / 50k / 250k)', () => {
  function bigData(n: number): Dataset {
    const rows: string[][] = [];
    for (let i = 0; i < n; i++) rows.push([`g${i % 1000}`, String(i % 97), `p${i % 13}`]);
    return ds([col('g', 'G'), col('v', 'V', 'number'), col('p', 'P')], rows);
  }
  const plan: GroupPlan = {
    groupByColumnIds: ['g'],
    aggregates: [
      { fn: 'count', label: 'N' },
      { fn: 'sum', columnId: 'v', label: 'S' },
      { fn: 'median', columnId: 'v', label: 'M' },
      { fn: 'distinctCount', columnId: 'p', label: 'D' },
    ],
  };

  it('5,000 rows', () => {
    const t0 = performance.now();
    const r = groupAggregate(bigData(5_000), plan);
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[group 5k] ${Math.round(elapsed)}ms`);
    expect(r.stats).toMatchObject({ inputRows: 5_000, outputRows: 1_000 });
    expect(elapsed).toBeLessThan(5_000);
  });

  it('50,000 rows', () => {
    const t0 = performance.now();
    const r = groupAggregate(bigData(50_000), plan);
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[group 50k] ${Math.round(elapsed)}ms`);
    expect(r.stats.outputRows).toBe(1_000);
    expect(elapsed).toBeLessThan(5_000);
  });

  it('250,000 rows', () => {
    const t0 = performance.now();
    const r = groupAggregate(bigData(250_000), plan);
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[group 250k] ${Math.round(elapsed)}ms`);
    expect(r.stats).toMatchObject({ inputRows: 250_000, outputRows: 1_000 });
    expect(elapsed).toBeLessThan(5_000);
  });
});
