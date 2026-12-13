import { describe, expect, it } from 'vitest';
import { runRecipe, resolveColumnIndex, RecipeStepError } from './recipe-engine.js';
import { createRecipe, makeColumnRef, type Recipe, type RecipeStep } from './recipes.js';
import type { Column, Dataset } from './types.js';
import { uid } from './types.js';

function makeDataset(): Dataset {
  const columns: Column[] = [
    { id: 'n1', label: 'Name', type: 'text', visible: true, width: 160 },
    { id: 'e1', label: 'Email', type: 'text', visible: true, width: 200 },
    { id: 'a1', label: 'Amount', type: 'number', visible: true, width: 100 },
    { id: 'c1', label: 'City', type: 'text', visible: true, width: 120 },
  ];
  return {
    id: 'ds-1',
    name: 'people',
    columns,
    rows: [
      ['  Jan Jansen ', 'TEST@example.com', '100', 'Amsterdam'],
      ['Piet', 'test@example.com', '50', 'Utrecht'],
      ['Klaas', 'klaas@example.com', '75', 'Amsterdam'],
    ],
  };
}

const ref = (d: Dataset, label: string) => {
  const i = d.columns.findIndex((c) => c.label === label);
  return makeColumnRef(d.columns[i]!, i);
};
const step = (id: string, kind: string, params: Record<string, unknown>): RecipeStep => ({ id, kind, params });
const recipe = (steps: RecipeStep[]): Recipe => createRecipe('R', '', steps);

describe('column resolution', () => {
  it('resolves by id, exact label, case-insensitive and normalized label, in that order', () => {
    const d = makeDataset();
    expect(resolveColumnIndex(d, ref(d, 'Email'))).toBe(1);
    // stale id falls through to label levels
    expect(resolveColumnIndex(d, { columnId: 'stale', label: 'Email', labelNormalized: 'email' })).toBe(1);
    expect(resolveColumnIndex(d, { label: 'EMAIL', labelNormalized: 'email' })).toBe(1);
    // normalized level: stored normalized form matches even when the raw label differs in punctuation/spacing
    expect(resolveColumnIndex(d, { label: 'e-mail address', labelNormalized: 'email' })).toBe(1);
  });

  it('throws on missing columns, with the label attached', () => {
    const d = makeDataset();
    try {
      resolveColumnIndex(d, { label: 'Nope', labelNormalized: 'nope' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RecipeStepError);
      expect((e as RecipeStepError).columnLabel).toBe('Nope');
      expect((e as Error).message).toMatch(/not found/);
    }
  });

  it('throws on ambiguous case-variant labels instead of guessing', () => {
    const d: Dataset = {
      ...makeDataset(),
      columns: [
        { id: 'x1', label: 'Name', type: 'text', visible: true, width: 100 },
        { id: 'x2', label: 'name', type: 'text', visible: true, width: 100 },
      ],
      rows: [['a', 'b']],
    };
    expect(() => resolveColumnIndex(d, { label: 'NAME', labelNormalized: 'name' })).toThrow(/ambiguous/);
    // exact label still wins unambiguously
    expect(resolveColumnIndex(d, { label: 'name', labelNormalized: 'name' })).toBe(1);
  });
});

describe('runRecipe — supported steps', () => {
  it('chains transform steps with label refs: trim → dedupe by email', () => {
    const d = makeDataset();
    const r = recipe([
      step('s1', 'trimWhitespace', {}),
      step('s2', 'removeDuplicates', { keys: [ref(d, 'Email')] }),
    ]);
    const out = runRecipe(r, d);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.rows).toHaveLength(2);
    expect(out.dataset.rows[0]![0]).toBe('Jan Jansen');
    // trimWhitespace counts every row it rewrites (existing transform semantics); dedupe removes 1
    expect(out.report.steps.map((s) => s.affected)).toEqual([3, 1]);
    // sheet identity preserved for one-undo application
    expect(out.dataset.id).toBe(d.id);
    expect(out.dataset.name).toBe(d.name);
  });

  it('rename then address the column by its new label; old label then fails cleanly', () => {
    const d = makeDataset();
    // Id-less refs simulate a recipe saved from a different import of the same file:
    // resolution must fall through to labels (a preserved id would legitimately win).
    const ok = runRecipe(
      recipe([
        step('s1', 'renameColumn', { columnId: ref(d, 'Name'), label: 'Full Name' }),
        step('s2', 'upperCase', { columnId: { label: 'Full Name', labelNormalized: 'full name' } }),
      ]),
      d,
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.dataset.rows[1]![0]).toBe('PIET');

    const bad = runRecipe(
      recipe([
        step('s1', 'renameColumn', { columnId: ref(d, 'Name'), label: 'Full Name' }),
        step('s2', 'upperCase', { columnId: { label: 'Name', labelNormalized: 'name' } }),
      ]),
      d,
    );
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.error.stepIndex).toBe(1);
    expect(bad.error.columnLabel).toBe('Name');
    expect(bad.dataset).toBe(d); // original untouched, same reference
    expect(bad.report).toHaveLength(1); // first step reported before the failure
  });

  it('split with output labels, then merge by those labels', () => {
    const d = makeDataset();
    const out = runRecipe(
      recipe([
        step('s1', 'trimWhitespace', {}),
        step('s2', 'splitColumn', {
          columnId: ref(d, 'Name'), delimiter: ' ', into: 2, outputLabels: ['First', 'Last'],
        }),
        step('s3', 'mergeColumns', {
          columnIds: [
            { label: 'First', labelNormalized: 'first' },
            { label: 'Last', labelNormalized: 'last' },
          ],
          separator: ' ', newLabel: 'Full',
        }),
      ]),
      d,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.columns.map((c) => c.label)).toEqual(['Full', 'Email', 'Amount', 'City']);
    expect(out.dataset.rows[0]![0]).toBe('Jan Jansen');
  });

  it('filterRows keeps only matching rows', () => {
    const d = makeDataset();
    const out = runRecipe(recipe([step('s1', 'filterRows', { filters: [{ column: ref(d, 'Amount'), op: 'gt', value: '60' }] })]), d);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.rows.map((r) => r[0])).toEqual(['  Jan Jansen ', 'Klaas']);
  });

  it('sortRows materializes a deterministic order', () => {
    const d = makeDataset();
    const out = runRecipe(recipe([step('s1', 'sortRows', { sorts: [{ column: ref(d, 'Amount'), dir: 'desc' }] })]), d);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.rows.map((r) => r[2])).toEqual(['100', '75', '50']);
  });

  it('findReplace targets one column or all columns', () => {
    const d = makeDataset();
    const one = runRecipe(
      recipe([step('s1', 'findReplace', { column: ref(d, 'City'), find: 'dam', replace: 'damm', caseSensitive: false })]),
      d,
    );
    expect(one.ok).toBe(true);
    if (one.ok) expect(one.dataset.rows[0]![3]).toBe('Amsterdamm');

    const all = runRecipe(recipe([step('s1', 'findReplace', { find: 'example', replace: 'sample', caseSensitive: false })]), d);
    expect(all.ok).toBe(true);
    if (all.ok) expect(all.dataset.rows[0]![1]).toBe('TEST@sample.com');
  });

  it('rich removeDuplicates honours keep-last and merges missing values', () => {
    const d: Dataset = {
      ...makeDataset(),
      // columns are Name,Email,Amount,City — keys on Email (index 1)
      rows: [
        ['Jan', 'a@x.io', '1', 'Berlin'],
        ['Piet', 'A@x.io', '', ''],
        ['Klaas', 'b@x.io', '3', 'Paris'],
      ],
    };
    const out = runRecipe(
      recipe([step('s1', 'removeDuplicates', { keys: [ref(d, 'Email')], keep: 'last', mergeMissingValues: true })]),
      d,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.rows).toHaveLength(2);
    // Survivor Piet (last) inherits Amount+City from Jan via coalescing.
    expect(out.dataset.rows[0]).toEqual(['Piet', 'A@x.io', '1', 'Berlin']);
  });

  it('groupAggregate becomes the working dataset; later steps act on grouped output', () => {
    const d = makeDataset();
    const out = runRecipe(
      recipe([
        step('s1', 'groupAggregate', {
          groupBy: [ref(d, 'City')],
          aggregates: [{ fn: 'sum', column: ref(d, 'Amount'), label: 'Total' }],
        }),
        step('s2', 'sortRows', { sorts: [{ column: { label: 'Total', labelNormalized: 'total' }, dir: 'desc' }] }),
      ]),
      d,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.dataset.rows).toEqual([
      ['Amsterdam', '175'],
      ['Utrecht', '50'],
    ]);
    expect(out.dataset.id).toBe(d.id);
  });
});

describe('runRecipe — failure, cancel and determinism', () => {
  it('unknown step kind fails validation before running anything', () => {
    const d = makeDataset();
    const bad = createRecipe('Bad', '', [{ id: 's1', kind: 'dropTable', params: {} }]);
    const out = runRecipe(bad, d);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.stepIndex).toBe(-1);
    expect(out.dataset).toBe(d);
  });

  it('aborted signal stops between steps with the original dataset untouched', () => {
    const d = makeDataset();
    const controller = new AbortController();
    const out = runRecipe(
      recipe([
        step('s1', 'trimWhitespace', {}),
        step('s2', 'upperCase', { columnId: ref(d, 'Name') }),
      ]),
      d,
      {
        signal: controller.signal,
        onStep: () => controller.abort(),
      },
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.message).toMatch(/cancelled/);
    expect(out.error.stepIndex).toBe(1);
    expect(out.dataset).toBe(d);
  });

  it('pre-aborted signal runs nothing', () => {
    const d = makeDataset();
    const controller = new AbortController();
    controller.abort();
    const out = runRecipe(recipe([step('s1', 'trimWhitespace', {})]), d, { signal: controller.signal });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.report).toEqual([]);
    expect(out.dataset).toBe(d);
  });

  it('is deterministic: two runs produce identical rows', () => {
    const d = makeDataset();
    const r = recipe([
      step('s1', 'trimWhitespace', {}),
      step('s2', 'sortRows', { sorts: [{ column: ref(d, 'Amount'), dir: 'asc' }] }),
    ]);
    const a = runRecipe(r, d);
    const b = runRecipe(r, d);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.dataset.rows).toEqual(b.dataset.rows);
  });

  it('never mutates the input dataset on success or failure', () => {
    const d = makeDataset();
    const snapshot = JSON.stringify(d);
    runRecipe(
      recipe([
        step('s1', 'upperCase', { columnId: ref(d, 'Name') }),
        step('s2', 'upperCase', { columnId: { label: 'Gone', labelNormalized: 'gone' } }),
      ]),
      d,
    );
    runRecipe(recipe([step('s1', 'upperCase', { columnId: ref(d, 'Name') })]), d);
    expect(JSON.stringify(d)).toBe(snapshot);
  });

  it('empty recipe is a successful no-op returning the input', () => {
    const d = makeDataset();
    const out = runRecipe(createRecipe('Empty'), d);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.dataset).toBe(d);
  });
});

describe('performance smoke', () => {
  it('50,000-row multi-step recipe completes quickly', () => {
    const columns: Column[] = [
      { id: 'n1', label: 'Name', type: 'text', visible: true, width: 160 },
      { id: 'a1', label: 'Amount', type: 'number', visible: true, width: 100 },
    ];
    const rows = Array.from({ length: 50_000 }, (_, i) => [`  user${i} `, String(i % 100)]);
    const d: Dataset = { id: uid(), name: 'big', columns, rows };
    const r = recipe([
      step('s1', 'trimWhitespace', {}),
      step('s2', 'upperCase', { columnId: ref(d, 'Name') }),
      step('s3', 'filterRows', { filters: [{ column: ref(d, 'Amount'), op: 'gt', value: '50' }] }),
    ]);
    const t0 = performance.now();
    const out = runRecipe(r, d);
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[recipe 50k] ${Math.round(elapsed)}ms`);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.dataset.rows.length).toBe(24_500);
    expect(elapsed).toBeLessThan(5_000);
  });

  it('sync runner refuses apiFetch steps (async runner required)', () => {
    const d = makeDataset();
    const r = recipe([step('s1', 'apiFetch', { connectionId: 'conn-1' })]);
    const out = runRecipe(r, d);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.error?.kind).toBe('apiFetch');
      expect(out.error?.message).toContain('async API runner');
      expect(out.dataset).toBe(d);
    }
  });
});
