/**
 * Transformation Recipes (0.4.0 Fase 5) — versioned, local, validated.
 *
 * A Recipe is an ordered, reusable sequence of data-preparation steps
 * that can be re-run on a later file. Recipes complement — and do not
 * replace — the 0.2/0.3 CleaningProfiles: profiles stay exactly as
 * they are (no automatic migration, no storage change); recipes are
 * the stricter, cross-file format with label-based column resolution
 * (see recipe-engine.ts) and JSON import/export.
 *
 * Storage follows the established localStorage pattern (import
 * profiles / export templates): tolerant load (invalid entries are
 * dropped, never fatal), capped list, silent drop on quota failure.
 * The on-disk format carries `formatVersion` (recipe schema) and
 * `version` (model version, mirroring import-profiles); unknown
 * future formats are refused with a clear error, never half-run.
 *
 * Step parameter shapes per kind are validated in validateRecipe:
 * unknown kinds and malformed params are errors, never silently
 * skipped — a recipe that "almost" runs is worse than a refused one.
 */
import { normalizeLabelForMatch } from './merge.js';
import { TRANSFORM_CATALOG } from './transform.js';
import { AGGREGATE_FNS } from './group.js';
import type { Column, FilterOp } from './types.js';
import { uid } from './types.js';

/**
 * A column reference that survives re-importing a different file:
 * the creating session's column id (hint only), the label at save
 * time, its normalized form, and the ordinal position (hint recorded
 * for messages; never used as a silent positional fallback).
 */
export interface RecipeColumnRef {
  columnId?: string;
  label: string;
  labelNormalized: string;
  ordinal?: number;
}

export function makeColumnRef(column: Column, ordinal: number): RecipeColumnRef {
  return {
    columnId: column.id,
    label: column.label,
    labelNormalized: normalizeLabelForMatch(column.label),
    ordinal,
  };
}

export function isColumnRef(v: unknown): v is RecipeColumnRef {
  if (v == null || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.label === 'string' &&
    r.label.trim() !== '' &&
    (r.columnId === undefined || typeof r.columnId === 'string') &&
    (r.labelNormalized === undefined || typeof r.labelNormalized === 'string') &&
    (r.ordinal === undefined || typeof r.ordinal === 'number')
  );
}

/** A column parameter value in stored JSON: a full ref, or (tolerantly) a bare column-id string. */
export type ColumnParam = RecipeColumnRef | string;

export function isColumnParam(v: unknown): v is ColumnParam {
  return (typeof v === 'string' && v !== '') || isColumnRef(v);
}

/** Display label for a column param (ref label, or the raw string). */
export function columnParamLabel(v: unknown): string {
  if (isColumnRef(v)) return v.label;
  return typeof v === 'string' ? v : '';
}

export interface RecipeStep {
  /** Stable within the recipe (reordering steps keeps their ids). */
  id: string;
  kind: string;
  params: Record<string, unknown>;
}

export interface RecipeExportConfig {
  rowMode?: 'view' | 'all';
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  /** Recipe format/schema version. Supported: 1. */
  formatVersion: 1;
  /** Model version (mirrors import-profiles' version field). */
  version: 1;
  createdAt: number;
  updatedAt: number;
  inputs?: { expectedColumns?: RecipeColumnRef[] };
  steps: RecipeStep[];
  export?: RecipeExportConfig;
}

/** Step kinds implemented by recipe-engine beyond the transform catalog. */
export const RECIPE_SPECIAL_KINDS = [
  'filterRows',
  'sortRows',
  'findReplace',
  'removeDuplicates',
  'groupAggregate',
  'apiFetch',
] as const;
export type RecipeSpecialKind = (typeof RECIPE_SPECIAL_KINDS)[number];

const TRANSFORM_KINDS = new Set<string>(TRANSFORM_CATALOG.map((e) => e.kind));
const CATALOG_BY_KIND = new Map<string, (typeof TRANSFORM_CATALOG)[number]>(
  TRANSFORM_CATALOG.map((e) => [e.kind, e]),
);
const FILTER_OPS: FilterOp[] = [
  'contains', 'equals', 'notContains', 'gt', 'gte', 'lt', 'lte', 'before', 'after', 'empty', 'notEmpty',
];

export function isKnownStepKind(kind: string): boolean {
  return TRANSFORM_KINDS.has(kind) || (RECIPE_SPECIAL_KINDS as readonly string[]).includes(kind);
}

export interface RecipeValidation {
  recipe?: Recipe;
  errors: string[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function validateColumnParam(value: unknown, ctx: string, errors: string[]): void {
  if (!isColumnParam(value)) errors.push(`${ctx}: expected a column reference.`);
}

function validateStepParams(kind: string, params: Record<string, unknown>, ctx: string, errors: string[]): void {
  const catalog = CATALOG_BY_KIND.get(kind);
  // 'removeDuplicates' is a recipe-special kind (rich options) even though
  // the transform catalog also has a basic kind of the same name.
  if (catalog && kind !== 'removeDuplicates') {
    for (const def of catalog.params) {
      const v = params[def.key];
      if (v === undefined) {
        errors.push(`${ctx}: missing parameter “${def.key}”.`);
        continue;
      }
      if (def.type === 'column') validateColumnParam(v, `${ctx}.${def.key}`, errors);
      else if (def.type === 'columns') {
        if (!Array.isArray(v) || v.length === 0) errors.push(`${ctx}.${def.key}: expected a non-empty column list.`);
        else v.forEach((item, i) => validateColumnParam(item, `${ctx}.${def.key}[${i}]`, errors));
      } else if (def.type === 'text' || def.type === 'select') {
        if (typeof v !== 'string') errors.push(`${ctx}.${def.key}: expected text.`);
      } else if (def.type === 'number') {
        if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${ctx}.${def.key}: expected a number.`);
      } else if (def.type === 'boolean') {
        if (typeof v !== 'boolean') errors.push(`${ctx}.${def.key}: expected true/false.`);
      }
    }
    // Fase 2 optional split fields: type-check when present.
    if (kind === 'splitColumn') {
      if (params.mode !== undefined && !['delimiter', 'first', 'last', 'fixedWidth', 'regex'].includes(params.mode as string)) {
        errors.push(`${ctx}.mode: unknown split mode.`);
      }
      if (params.widths !== undefined && (!Array.isArray(params.widths) || params.widths.some((w) => typeof w !== 'number'))) {
        errors.push(`${ctx}.widths: expected numbers.`);
      }
      if (params.pattern !== undefined && typeof params.pattern !== 'string') errors.push(`${ctx}.pattern: expected text.`);
      if (params.outputLabels !== undefined && (!Array.isArray(params.outputLabels) || params.outputLabels.some((l) => typeof l !== 'string'))) {
        errors.push(`${ctx}.outputLabels: expected text list.`);
      }
    }
    if (kind === 'mergeColumns') {
      if (params.skipEmpty !== undefined && typeof params.skipEmpty !== 'boolean') errors.push(`${ctx}.skipEmpty: expected true/false.`);
      if (params.trimValues !== undefined && typeof params.trimValues !== 'boolean') errors.push(`${ctx}.trimValues: expected true/false.`);
      if (params.keepSources !== undefined && typeof params.keepSources !== 'boolean') errors.push(`${ctx}.keepSources: expected true/false.`);
      if (params.prefix !== undefined && typeof params.prefix !== 'string') errors.push(`${ctx}.prefix: expected text.`);
      if (params.suffix !== undefined && typeof params.suffix !== 'string') errors.push(`${ctx}.suffix: expected text.`);
    }
    return;
  }

  switch (kind as RecipeSpecialKind) {
    case 'filterRows': {
      const filters = params.filters;
      if (!Array.isArray(filters) || filters.length === 0) {
        errors.push(`${ctx}.filters: expected a non-empty list.`);
        return;
      }
      filters.forEach((f, i) => {
        if (!isPlainObject(f)) return void errors.push(`${ctx}.filters[${i}]: expected an object.`);
        validateColumnParam(f.column, `${ctx}.filters[${i}].column`, errors);
        if (!(FILTER_OPS as string[]).includes(f.op as string)) errors.push(`${ctx}.filters[${i}].op: unknown operator.`);
        if (f.value !== undefined && typeof f.value !== 'string') errors.push(`${ctx}.filters[${i}].value: expected text.`);
      });
      return;
    }
    case 'sortRows': {
      const sorts = params.sorts;
      if (!Array.isArray(sorts) || sorts.length === 0) {
        errors.push(`${ctx}.sorts: expected a non-empty list.`);
        return;
      }
      sorts.forEach((s, i) => {
        if (!isPlainObject(s)) return void errors.push(`${ctx}.sorts[${i}]: expected an object.`);
        validateColumnParam(s.column, `${ctx}.sorts[${i}].column`, errors);
        if (s.dir !== 'asc' && s.dir !== 'desc') errors.push(`${ctx}.sorts[${i}].dir: expected asc/desc.`);
      });
      return;
    }
    case 'findReplace': {
      if (typeof params.find !== 'string' || params.find === '') errors.push(`${ctx}.find: expected non-empty text.`);
      if (typeof params.replace !== 'string') errors.push(`${ctx}.replace: expected text.`);
      if (params.caseSensitive !== undefined && typeof params.caseSensitive !== 'boolean') {
        errors.push(`${ctx}.caseSensitive: expected true/false.`);
      }
      if (params.column !== undefined && params.column !== null) validateColumnParam(params.column, `${ctx}.column`, errors);
      return;
    }
    case 'removeDuplicates': {
      if (params.keys !== undefined) {
        if (!Array.isArray(params.keys)) errors.push(`${ctx}.keys: expected a column list.`);
        else params.keys.forEach((k, i) => validateColumnParam(k, `${ctx}.keys[${i}]`, errors));
      }
      if (params.keep !== undefined && params.keep !== 'first' && params.keep !== 'last') {
        errors.push(`${ctx}.keep: expected first/last.`);
      }
      if (params.emptyKey !== undefined && params.emptyKey !== 'exclude' && params.emptyKey !== 'group') {
        errors.push(`${ctx}.emptyKey: expected exclude/group.`);
      }
      for (const key of ['mergeMissingValues', 'caseSensitive', 'normalizeWhitespace', 'normalizeText'] as const) {
        if (params[key] !== undefined && typeof params[key] !== 'boolean') errors.push(`${ctx}.${key}: expected true/false.`);
      }
      return;
    }
    case 'groupAggregate': {
      const groupBy = params.groupBy;
      if (!Array.isArray(groupBy) || groupBy.length === 0) errors.push(`${ctx}.groupBy: expected a non-empty column list.`);
      else groupBy.forEach((g, i) => validateColumnParam(g, `${ctx}.groupBy[${i}]`, errors));
      const aggregates = params.aggregates;
      if (!Array.isArray(aggregates) || aggregates.length === 0) {
        errors.push(`${ctx}.aggregates: expected a non-empty list.`);
        return;
      }
      aggregates.forEach((a, i) => {
        if (!isPlainObject(a)) return void errors.push(`${ctx}.aggregates[${i}]: expected an object.`);
        if (!(AGGREGATE_FNS as string[]).includes(a.fn as string)) errors.push(`${ctx}.aggregates[${i}].fn: unknown aggregate.`);
        if (typeof a.label !== 'string') errors.push(`${ctx}.aggregates[${i}].label: expected text.`);
        if (a.fn !== 'count') validateColumnParam(a.column, `${ctx}.aggregates[${i}].column`, errors);
      });
      if (params.emptyKey !== undefined && params.emptyKey !== 'exclude' && params.emptyKey !== 'group') {
        errors.push(`${ctx}.emptyKey: expected exclude/group.`);
      }
      return;
    }
    case 'apiFetch': {
      // ADR-0006: connection references ONLY — an allowlist, not a denylist.
      // Any other key (urls, headers, tokens, nested config) is an error,
      // so a recipe can never carry credentials by construction.
      const allowed = new Set(['connectionId', 'sheetName']);
      for (const key of Object.keys(params)) {
        if (!allowed.has(key)) {
          errors.push(`${ctx}.${key}: not allowed in apiFetch steps (connection references only, never credentials).`);
        }
      }
      if (typeof params.connectionId !== 'string' || params.connectionId === '') {
        errors.push(`${ctx}.connectionId: expected a non-empty connection reference.`);
      }
      if (params.sheetName !== undefined && typeof params.sheetName !== 'string') {
        errors.push(`${ctx}.sheetName: expected text.`);
      }
      return;
    }
    default:
      errors.push(`${ctx}: unknown step kind “${kind}”.`);
  }
}

/**
 * Validates untrusted recipe data (stored JSON or file import).
 * On success returns a clean, deep-copied Recipe; on any structural
 * problem returns all errors found and no recipe. Missing ids are
 * generated; duplicate step ids are an error (ambiguous ordering).
 */
export function validateRecipe(raw: unknown): RecipeValidation {
  const errors: string[] = [];
  if (!isPlainObject(raw)) return { errors: ['Recipe must be a JSON object.'] };

  const formatVersion = raw.formatVersion;
  if (typeof formatVersion !== 'number') {
    errors.push('Missing or invalid formatVersion.');
  } else if (formatVersion > 1) {
    errors.push(`Unsupported recipe format version ${formatVersion} (this version supports 1).`);
  } else if (formatVersion !== 1) {
    errors.push(`Unsupported recipe format version ${formatVersion}.`);
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name === '') errors.push('Recipe needs a name.');

  if (!Array.isArray(raw.steps)) {
    errors.push('Recipe steps must be a list.');
    return { errors };
  }

  const steps: RecipeStep[] = [];
  const seenStepIds = new Set<string>();
  raw.steps.forEach((item, i) => {
    const ctx = `Step ${i + 1}`;
    if (!isPlainObject(item)) {
      errors.push(`${ctx}: expected an object.`);
      return;
    }
    const kind = typeof item.kind === 'string' ? item.kind : '';
    if (kind === '' || !isKnownStepKind(kind)) {
      errors.push(`${ctx}: unknown step kind “${kind}”.`);
      return;
    }
    if (!isPlainObject(item.params)) {
      errors.push(`${ctx}: parameters must be an object.`);
      return;
    }
    validateStepParams(kind, item.params, ctx, errors);
    let stepId = typeof item.id === 'string' && item.id !== '' ? item.id : uid();
    if (seenStepIds.has(stepId)) {
      errors.push(`${ctx}: duplicate step id “${stepId}”.`);
      return;
    }
    seenStepIds.add(stepId);
    steps.push({ id: stepId, kind, params: clone(item.params) });
  });

  // apiFetch replaces the working dataset, so it is only meaningful as
  // the first step (ADR-0006); anywhere else is a validation error.
  const apiFetchIndex = steps.findIndex((s) => s.kind === 'apiFetch');
  if (apiFetchIndex > 0) {
    errors.push('apiFetch must be the first step of a recipe.');
  }

  if (errors.length > 0) return { errors };

  const now = Date.now();
  const recipe: Recipe = {
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : uid(),
    name,
    description: typeof raw.description === 'string' ? raw.description : '',
    formatVersion: 1,
    version: 1,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    steps,
  };
  if (isPlainObject(raw.inputs)) {
    const expected = (raw.inputs as Record<string, unknown>).expectedColumns;
    if (Array.isArray(expected)) {
      recipe.inputs = { expectedColumns: expected.filter(isColumnRef).map((r) => clone(r)) };
    }
  }
  if (isPlainObject(raw.export)) {
    const rowMode = (raw.export as Record<string, unknown>).rowMode;
    if (rowMode === 'view' || rowMode === 'all') recipe.export = { rowMode };
  }
  return { recipe, errors };
}

/* ------------------------------------------------------------------ */
/* Storage (localStorage pattern, like import-profiles)                */
/* ------------------------------------------------------------------ */

const KEY = 'sheetslicer-recipes-v1'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.
const MAX_RECIPES = 50;

export function parseStoredRecipes(raw: string | null): Recipe[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Recipe[] = [];
    for (const entry of parsed) {
      const { recipe } = validateRecipe(entry);
      if (recipe) out.push(recipe);
      if (out.length >= MAX_RECIPES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function loadRecipes(): Recipe[] {
  try {
    return parseStoredRecipes(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function persist(recipes: Recipe[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(recipes.slice(0, MAX_RECIPES)));
  } catch {
    /* storage full/unavailable — recipes are a convenience; export JSON is the durable copy */
  }
}

export function createRecipe(name: string, description = '', steps: RecipeStep[] = []): Recipe {
  const now = Date.now();
  return {
    id: uid(),
    name: name.trim() || 'Untitled recipe',
    description,
    formatVersion: 1,
    version: 1,
    createdAt: now,
    updatedAt: now,
    steps: steps.map((s) => ({ ...s, params: clone(s.params) })),
  };
}

export function addRecipe(list: Recipe[], recipe: Recipe): Recipe[] {
  const next = [...list.slice(0, MAX_RECIPES - 1), recipe];
  persist(next);
  return next;
}

export function removeRecipe(list: Recipe[], id: string): Recipe[] {
  const next = list.filter((r) => r.id !== id);
  persist(next);
  return next;
}

export function renameRecipe(list: Recipe[], id: string, name: string): Recipe[] {
  const trimmed = name.trim();
  if (!trimmed) return list;
  const next = list.map((r) => (r.id === id ? { ...r, name: trimmed, updatedAt: Date.now() } : r));
  persist(next);
  return next;
}

export function setRecipeDescription(list: Recipe[], id: string, description: string): Recipe[] {
  const next = list.map((r) => (r.id === id ? { ...r, description, updatedAt: Date.now() } : r));
  persist(next);
  return next;
}

export function setRecipeSteps(list: Recipe[], id: string, steps: RecipeStep[]): Recipe[] {
  const next = list.map((r) =>
    r.id === id ? { ...r, steps: steps.map((s) => ({ ...s, params: clone(s.params) })), updatedAt: Date.now() } : r,
  );
  persist(next);
  return next;
}

export function duplicateRecipe(list: Recipe[], id: string): Recipe[] {
  const src = list.find((r) => r.id === id);
  if (!src) return list;
  const now = Date.now();
  const copy: Recipe = {
    ...clone(src),
    id: uid(),
    name: `${src.name} copy`,
    createdAt: now,
    updatedAt: now,
    steps: src.steps.map((s) => ({ ...s, id: uid(), params: clone(s.params) })),
  };
  const next = [...list, copy].slice(0, MAX_RECIPES);
  persist(next);
  return next;
}

/* ------------------------------------------------------------------ */
/* JSON import/export                                                  */
/* ------------------------------------------------------------------ */

export function serializeRecipe(recipe: Recipe): string {
  return JSON.stringify(recipe, null, 2);
}

export function serializeRecipes(recipes: Recipe[]): string {
  return JSON.stringify(recipes, null, 2);
}

/** Gives a recipe a fresh id when its id collides with an existing one (import/duplicate safety). */
export function ensureUniqueRecipeId(recipe: Recipe, existing: Recipe[]): Recipe {
  if (!existing.some((r) => r.id === recipe.id)) return recipe;
  return { ...recipe, id: uid(), steps: recipe.steps.map((s) => ({ ...s, id: uid() })) };
}

export interface RecipeImportResult {
  recipes: Recipe[];
  errors: string[];
}

/**
 * Parses imported JSON: a single recipe object or an array of them.
 * Valid recipes are returned (ids left for the caller to deconflict);
 * invalid entries contribute errors but never block valid siblings.
 */
export function parseRecipeImport(text: string): RecipeImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { recipes: [], errors: ['File is not valid JSON.'] };
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const recipes: Recipe[] = [];
  const errors: string[] = [];
  items.forEach((item, i) => {
    const { recipe, errors: itemErrors } = validateRecipe(item);
    if (recipe) recipes.push(recipe);
    else errors.push(...itemErrors.map((e) => (items.length > 1 ? `Recipe ${i + 1}: ${e}` : e)));
  });
  return { recipes, errors };
}
