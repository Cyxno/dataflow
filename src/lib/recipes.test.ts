import { beforeEach, describe, expect, it } from 'vitest';
import {
  addRecipe,
  createRecipe,
  duplicateRecipe,
  ensureUniqueRecipeId,
  loadRecipes,
  makeColumnRef,
  parseRecipeImport,
  parseStoredRecipes,
  removeRecipe,
  renameRecipe,
  serializeRecipe,
  serializeRecipes,
  setRecipeSteps,
  validateRecipe,
  type Recipe,
} from './recipes.js';
import type { Column } from './types.js';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const nameCol: Column = { id: 'n1', label: 'Name', type: 'text', visible: true, width: 120 };
const amountCol: Column = { id: 'a1', label: 'Amount', type: 'number', visible: true, width: 100 };

function sampleRecipe(): Recipe {
  return createRecipe('Tidy up', 'Trim, dedupe, uppercase', [
    { id: 's1', kind: 'trimWhitespace', params: {} },
    { id: 's2', kind: 'upperCase', params: { columnId: makeColumnRef(nameCol, 0) } },
    {
      id: 's3', kind: 'groupAggregate',
      params: {
        groupBy: [makeColumnRef(nameCol, 0)],
        aggregates: [{ fn: 'sum', column: makeColumnRef(amountCol, 1), label: 'Total' }],
      },
    },
  ]);
}

describe('recipe validation', () => {
  it('accepts a well-formed recipe and deep-copies it', () => {
    const r = sampleRecipe();
    const { recipe, errors } = validateRecipe(JSON.parse(JSON.stringify(r)));
    expect(errors).toEqual([]);
    expect(recipe).toEqual(r);
    expect(recipe).not.toBe(r);
  });

  it('rejects missing name and future format versions with clear errors', () => {
    expect(validateRecipe({ formatVersion: 1, name: '  ', steps: [] }).errors.join(' ')).toMatch(/name/);
    const future = validateRecipe({ formatVersion: 2, name: 'Future', steps: [] });
    expect(future.recipe).toBeUndefined();
    expect(future.errors.join(' ')).toMatch(/Unsupported recipe format version 2/);
    expect(validateRecipe({ name: 'NoVersion', steps: [] }).recipe).toBeUndefined();
    expect(validateRecipe('junk').errors).toHaveLength(1);
  });

  it('never silently accepts unknown step kinds', () => {
    const bad = validateRecipe({
      formatVersion: 1, name: 'Evil',
      steps: [{ id: 'x', kind: 'deleteEverything', params: {} }],
    });
    expect(bad.recipe).toBeUndefined();
    expect(bad.errors.join(' ')).toMatch(/unknown step kind/);
  });

  it('rejects duplicate step ids but generates missing ones', () => {
    const dup = validateRecipe({
      formatVersion: 1, name: 'Dup',
      steps: [
        { id: 'same', kind: 'trimWhitespace', params: {} },
        { id: 'same', kind: 'upperCase', params: { columnId: makeColumnRef(nameCol, 0) } },
      ],
    });
    expect(dup.recipe).toBeUndefined();
    expect(dup.errors.join(' ')).toMatch(/duplicate step id/);

    const generated = validateRecipe({
      formatVersion: 1, name: 'Gen',
      steps: [{ kind: 'trimWhitespace', params: {} }],
    });
    expect(generated.errors).toEqual([]);
    expect(generated.recipe!.steps[0]!.id).toBeTruthy();
  });

  it('validates special-step parameters', () => {
    const mk = (kind: string, params: unknown) => validateRecipe({ formatVersion: 1, name: 'X', steps: [{ id: 's', kind, params }] });
    expect(mk('filterRows', { filters: [{ column: makeColumnRef(nameCol, 0), op: 'wat', value: 'x' }] }).errors.join(' ')).toMatch(/unknown operator/);
    expect(mk('sortRows', { sorts: [{ column: makeColumnRef(nameCol, 0), dir: 'sideways' }] }).errors.join(' ')).toMatch(/asc\/desc/);
    expect(mk('findReplace', { find: '', replace: 'x' }).errors.join(' ')).toMatch(/find/);
    expect(mk('groupAggregate', { groupBy: [makeColumnRef(nameCol, 0)], aggregates: [{ fn: 'sum', label: 'S' }] }).errors.join(' ')).toMatch(/column/);
    expect(mk('groupAggregate', { groupBy: [], aggregates: [{ fn: 'count', label: 'N' }] }).errors.join(' ')).toMatch(/groupBy/);
    expect(mk('removeDuplicates', { keep: 'middle', keys: [makeColumnRef(nameCol, 0)] }).errors.join(' ')).toMatch(/first\/last/);
    expect(mk('upperCase', {}).errors.join(' ')).toMatch(/columnId/);
  });
});

describe('recipe storage', () => {
  it('round-trips through localStorage via add/load', () => {
    const r = sampleRecipe();
    addRecipe([], r);
    expect(loadRecipes()).toEqual([r]);
  });

  it('drops corrupt stored entries but keeps valid ones', () => {
    const good = sampleRecipe();
    store.set('sheetslicer-recipes-v1', JSON.stringify([{ nope: true }, good, 'junk', { formatVersion: 9, name: 'Future', steps: [] }]));
    expect(loadRecipes()).toEqual([good]);
    expect(parseStoredRecipes('{not json')).toEqual([]);
    expect(parseStoredRecipes(null)).toEqual([]);
  });

  it('rename/remove/setSteps update and bump updatedAt', () => {
    const r = sampleRecipe();
    let list = addRecipe([], r);
    list = renameRecipe(list, r.id, 'Renamed');
    expect(list[0]!.name).toBe('Renamed');
    list = setRecipeSteps(list, r.id, [{ id: 'only', kind: 'trimWhitespace', params: {} }]);
    expect(list[0]!.steps).toHaveLength(1);
    list = removeRecipe(list, r.id);
    expect(list).toEqual([]);
  });

  it('duplicate gets fresh recipe and step ids', () => {
    const r = sampleRecipe();
    const list = duplicateRecipe([r], r.id);
    expect(list).toHaveLength(2);
    const copy = list[1]!;
    expect(copy.id).not.toBe(r.id);
    expect(copy.name).toBe('Tidy up copy');
    expect(copy.steps.map((s) => s.id)).not.toEqual(r.steps.map((s) => s.id));
    expect(copy.steps.map((s) => s.kind)).toEqual(r.steps.map((s) => s.kind));
  });

  it('caps the stored list at 50 recipes', () => {
    let list: Recipe[] = [];
    for (let i = 0; i < 55; i++) list = addRecipe(list, createRecipe(`R${i}`));
    expect(list).toHaveLength(50);
    expect(loadRecipes()).toHaveLength(50);
  });
});

describe('JSON import/export', () => {
  it('round-trips a single recipe', () => {
    const r = sampleRecipe();
    const { recipes, errors } = parseRecipeImport(serializeRecipe(r));
    expect(errors).toEqual([]);
    expect(recipes).toEqual([r]);
  });

  it('imports multiple recipes and keeps valid siblings of invalid ones', () => {
    const a = createRecipe('A');
    const b = createRecipe('B');
    const text = JSON.stringify([a, { formatVersion: 3, name: 'Future', steps: [] }, b]);
    const { recipes, errors } = parseRecipeImport(text);
    expect(recipes.map((rec) => rec.name)).toEqual(['A', 'B']);
    expect(errors.join(' ')).toMatch(/Unsupported/);
    expect(serializeRecipes(recipes)).toContain('"A"');
  });

  it('reports corrupt JSON', () => {
    const { recipes, errors } = parseRecipeImport('{broken');
    expect(recipes).toEqual([]);
    expect(errors.join(' ')).toMatch(/not valid JSON/);
  });

  it('deconflicts ids on import collision', () => {
    const r = sampleRecipe();
    const same = ensureUniqueRecipeId(r, [r]);
    expect(same.id).not.toBe(r.id);
    expect(same.steps.map((s) => s.id)).not.toEqual(r.steps.map((s) => s.id));
    expect(ensureUniqueRecipeId(r, []).id).toBe(r.id);
  });
});

describe('apiFetch step validation (ADR-0006)', () => {
  const withApiFetch = (params: Record<string, unknown>, extraSteps: unknown[] = []) =>
    validateRecipe({
      id: 'r-api',
      name: 'API recipe',
      formatVersion: 1,
      version: 1,
      steps: [{ id: 's1', kind: 'apiFetch', params }, ...extraSteps],
    });

  it('accepts a reference-only apiFetch step', () => {
    const { recipe, errors } = withApiFetch({ connectionId: 'conn-1' });
    expect(errors).toEqual([]);
    expect(recipe?.steps[0]?.kind).toBe('apiFetch');
  });

  it('rejects credential-shaped and unknown params (allowlist)', () => {
    for (const bad of [
      { connectionId: 'c', url: 'https://api.test' },
      { connectionId: 'c', token: 'sekret' },
      { connectionId: 'c', headers: { Authorization: 'Bearer x' } },
      { connectionId: 'c', password: 'sekret' },
      { connectionId: 'c', anything: 1 },
    ]) {
      const { recipe, errors } = withApiFetch(bad);
      expect(recipe).toBeUndefined();
      expect(errors.join(' ')).toContain('not allowed in apiFetch');
    }
  });

  it('requires connectionId', () => {
    expect(withApiFetch({}).errors.join(' ')).toContain('connectionId');
    expect(withApiFetch({ connectionId: '' }).errors.join(' ')).toContain('connectionId');
  });

  it('apiFetch must be the first step', () => {
    const { recipe, errors } = validateRecipe({
      id: 'r2',
      name: 'Wrong order',
      formatVersion: 1,
      version: 1,
      steps: [
        { id: 's1', kind: 'trimWhitespace', params: { columnId: 'c1' } },
        { id: 's2', kind: 'apiFetch', params: { connectionId: 'conn-1' } },
      ],
    });
    expect(recipe).toBeUndefined();
    expect(errors.join(' ')).toContain('first step');
  });
});
