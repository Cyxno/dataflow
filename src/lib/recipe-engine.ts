/**
 * Recipe engine (0.4.0 Fase 5) — pure, deterministic, all-or-nothing.
 *
 * Executes a Recipe's steps in order on a working dataset. Every
 * underlying operation is already pure/copy-on-change, so the input
 * dataset is never mutated and a failed or cancelled run returns the
 * original dataset untouched — there is no partial-result state.
 * On success the caller applies the returned dataset as ONE undo
 * step (Editor integration); the engine itself edits nothing.
 *
 * Column resolution: steps reference columns via RecipeColumnRef.
 * Resolution order per reference — column id → exact label →
 * case-insensitive label → normalized label — and the first level
 * that yields exactly one candidate wins. Zero candidates at every
 * level, or ambiguity (multiple candidates), fails the step with a
 * clear message. The stored ordinal is NEVER used as a silent
 * positional fallback: transforming the wrong column silently is
 * worse than failing. Bare-string params (tolerant legacy form) are
 * treated as column ids only.
 *
 * Supported steps: all 26 transform kinds (refs rewritten to ids,
 * then the existing applyTransform), plus recipe-special kinds
 * filterRows / sortRows (via data-engine applyView), findReplace
 * (replaceInCell over all or one column), removeDuplicates (the
 * Fase 1 duplicates engine with rich options) and groupAggregate
 * (Fase 3 engine; its output becomes the working dataset).
 *
 * Joins are deliberately NOT a recipe step in 0.4.0: a join needs a
 * second source whose reference (file or sheet) cannot be made
 * stable and validatable across files yet. That is a documented
 * limitation, not an oversight — recipes operate on one worksheet.
 *
 * Cancellation is cooperative via AbortSignal, checked between
 * steps. A single long step (e.g. a 250k-row transform) runs to
 * completion on the main thread; see Fase 5 report limitations.
 */
import { applyView, replaceInCell } from './data-engine.js';
import { removeDuplicates } from './duplicates.js';
import { groupAggregate, type AggregateSpec, type GroupSort } from './group.js';
import { normalizeLabelForMatch } from './merge.js';
import {
  columnParamLabel,
  isColumnRef,
  validateRecipe,
  type ColumnParam,
  type Recipe,
  type RecipeStep,
} from './recipes.js';
import { applyTransform, describeTransform, type TransformStep } from './transform.js';
import { translate, type Locale } from './i18n.js';
import type { TranslationKey } from './locales/en.js';
import type { ColumnFilter, Dataset, SortSpec } from './types.js';

export class RecipeStepError extends Error {
  readonly columnLabel?: string;
  constructor(message: string, columnLabel?: string) {
    super(message);
    this.name = 'RecipeStepError';
    if (columnLabel !== undefined) this.columnLabel = columnLabel;
  }
}

/**
 * Resolves a column reference against a dataset to a column index.
 * Chain: id → exact label → case-insensitive label → normalized label.
 * Throws RecipeStepError on missing or ambiguous columns.
 */
export function resolveColumnIndex(dataset: Dataset, param: ColumnParam): number {
  const cols = dataset.columns;
  const fail = (label: string, detail: string): never => {
    throw new RecipeStepError(`Column “${label}” ${detail}`, label);
  };

  if (typeof param === 'string') {
    const byId = cols.findIndex((c) => c.id === param);
    if (byId >= 0) return byId;
    fail(param, 'was not found (referenced by id).');
  }

  const ref = param as Exclude<ColumnParam, string>;
  const levels: { name: string; test: (c: Dataset['columns'][number]) => boolean }[] = [];
  if (ref.columnId) levels.push({ name: 'id', test: (c) => c.id === ref.columnId });
  levels.push({ name: 'exact label', test: (c) => c.label === ref.label });
  levels.push({ name: 'case-insensitive label', test: (c) => c.label.toLowerCase() === ref.label.toLowerCase() });
  const wantedNorm = ref.labelNormalized ?? normalizeLabelForMatch(ref.label);
  levels.push({ name: 'normalized label', test: (c) => normalizeLabelForMatch(c.label) === wantedNorm });

  for (const level of levels) {
    const hits = cols.map((c, i) => (level.test(c) ? i : -1)).filter((i) => i >= 0);
    if (hits.length === 1) return hits[0]!;
    if (hits.length > 1) {
      fail(ref.label, `is ambiguous (${hits.length} columns match by ${level.name}).`);
    }
  }
  return fail(ref.label, 'was not found on this dataset.');
}

function resolveColumnId(dataset: Dataset, param: ColumnParam): string {
  return dataset.columns[resolveColumnIndex(dataset, param)]!.id;
}

function asColumnParam(v: unknown): ColumnParam {
  if (typeof v === 'string') return v;
  if (isColumnRef(v)) return v;
  throw new RecipeStepError('Invalid column reference in step parameters.');
}

/** Rewrites transform-step column params (refs → ids) for applyTransform. */
function rewriteTransformParams(dataset: Dataset, params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...params };
  if ('columnId' in out) out.columnId = resolveColumnId(dataset, asColumnParam(out.columnId));
  for (const key of ['columnIds', 'keyColumnIds'] as const) {
    const v = out[key];
    if (Array.isArray(v)) out[key] = v.map((item) => resolveColumnId(dataset, asColumnParam(item)));
  }
  return out;
}

export interface RecipeStepOutcome {
  dataset: Dataset;
  affected: number;
}

/** Applies one validated step. Throws RecipeStepError on any problem. */
export function applyRecipeStep(dataset: Dataset, step: RecipeStep, locale: Locale = 'en'): RecipeStepOutcome {
  switch (step.kind) {
    case 'filterRows': {
      const rawFilters = (step.params.filters as { column: ColumnParam; op: ColumnFilter['op']; value?: string }[]) ?? [];
      const filters: ColumnFilter[] = rawFilters.map((f) => ({
        columnId: resolveColumnId(dataset, asColumnParam(f.column)),
        op: f.op,
        value: f.value ?? '',
      }));
      const indexes = applyView(dataset, { filters, sorts: [], search: '' });
      if (indexes.length === dataset.rows.length) return { dataset, affected: 0 };
      return {
        dataset: { ...dataset, rows: indexes.map((i) => dataset.rows[i]!) },
        affected: dataset.rows.length - indexes.length,
      };
    }
    case 'sortRows': {
      const rawSorts = (step.params.sorts as { column: ColumnParam; dir: 'asc' | 'desc' }[]) ?? [];
      const sorts: SortSpec[] = rawSorts.map((s) => ({
        columnId: resolveColumnId(dataset, asColumnParam(s.column)),
        dir: s.dir,
      }));
      const indexes = applyView(dataset, { filters: [], sorts, search: '' });
      const moved = indexes.filter((v, i) => v !== i).length;
      if (moved === 0) return { dataset, affected: 0 };
      return { dataset: { ...dataset, rows: indexes.map((i) => dataset.rows[i]!) }, affected: moved };
    }
    case 'findReplace': {
      const find = step.params.find as string;
      if (find === '') throw new RecipeStepError('Find text is empty.');
      const replace = (step.params.replace as string) ?? '';
      const caseSensitive = step.params.caseSensitive === true;
      const columnParam = step.params.column as ColumnParam | null | undefined;
      const targetIndexes =
        columnParam === undefined || columnParam === null
          ? dataset.columns.map((_, i) => i)
          : [resolveColumnIndex(dataset, asColumnParam(columnParam))];
      let affected = 0;
      const rows = dataset.rows.map((row) => {
        let copy: string[] | null = null;
        for (const ci of targetIndexes) {
          const before = row[ci] ?? '';
          const after = replaceInCell(before, find, replace, caseSensitive);
          if (after !== before) {
            affected++;
            copy ??= [...row];
            copy[ci] = after;
          }
        }
        return copy ?? row;
      });
      return { dataset: affected ? { ...dataset, rows } : dataset, affected };
    }
    case 'removeDuplicates': {
      const keysRaw = (step.params.keys as ColumnParam[] | undefined) ?? [];
      const keyColumnIds =
        keysRaw.length > 0
          ? keysRaw.map((k) => resolveColumnId(dataset, asColumnParam(k)))
          : dataset.columns.map((c) => c.id);
      const result = removeDuplicates(dataset, {
        keyColumnIds,
        keep: step.params.keep === 'last' ? 'last' : 'first',
        mergeMissingValues: step.params.mergeMissingValues === true,
        ...(step.params.caseSensitive === true ? { caseSensitive: true as const } : {}),
        normalizeWhitespace: step.params.normalizeWhitespace === true,
        normalizeText: step.params.normalizeText === true,
        emptyKey: step.params.emptyKey === 'group' ? 'group' : 'exclude',
      });
      return { dataset: result.dataset, affected: result.removedIndexes.length };
    }
    case 'groupAggregate': {
      const groupByRaw = (step.params.groupBy as ColumnParam[]) ?? [];
      const groupByColumnIds = groupByRaw.map((g) => resolveColumnId(dataset, asColumnParam(g)));
      const aggregates: AggregateSpec[] = (
        (step.params.aggregates as { fn: AggregateSpec['fn']; column?: ColumnParam; label: string }[]) ?? []
      ).map((a) =>
        a.fn === 'count'
          ? { fn: a.fn, label: a.label }
          : { fn: a.fn, columnId: resolveColumnId(dataset, asColumnParam(a.column as ColumnParam)), label: a.label },
      );
      const sort = step.params.sort as GroupSort | undefined;
      const result = groupAggregate(dataset, {
        groupByColumnIds,
        aggregates,
        emptyKey: step.params.emptyKey === 'exclude' ? 'exclude' : 'group',
        ...(sort ? { sort } : {}),
        name: dataset.name,
      });
      return { dataset: result.dataset, affected: result.dataset.rows.length };
    }
    default: {
      const rewritten = rewriteTransformParams(dataset, step.params);
      const r = applyTransform(dataset, { kind: step.kind, ...rewritten } as TransformStep, locale);
      if (r.error) throw new RecipeStepError(r.error);
      return { dataset: r.dataset, affected: r.affected };
    }
  }
}

export interface RecipeStepReport {
  stepId: string;
  kind: string;
  description: string;
  affected: number;
}

export interface RecipeRunReport {
  steps: RecipeStepReport[];
  durationMs: number;
}

export interface RecipeRunFailure {
  stepIndex: number; // -1 for validation failure before any step ran
  stepId: string;
  kind: string;
  message: string;
  columnLabel?: string;
}

export type RecipeRunResult =
  | { ok: true; dataset: Dataset; report: RecipeRunReport }
  | { ok: false; dataset: Dataset; error: RecipeRunFailure; report: RecipeStepReport[] };

export interface RunRecipeOptions {
  locale?: Locale;
  signal?: AbortSignal;
  onStep?: (report: RecipeStepReport, index: number) => void;
}

/**
 * Runs a recipe all-or-nothing. Validation happens first; then each
 * step is applied to the working dataset (pure ops — the input is
 * never mutated). The first failure stops the run and returns the
 * untouched input dataset plus the failing step's index/id/kind and
 * a plain-language message. On success the result preserves the
 * input dataset's id/name (sheet identity) so callers apply it as a
 * single undo step on that sheet.
 */
export function runRecipe(recipe: Recipe, dataset: Dataset, options: RunRecipeOptions = {}): RecipeRunResult {
  const { recipe: valid, errors } = validateRecipe(recipe);
  if (!valid) {
    return {
      ok: false,
      dataset,
      error: { stepIndex: -1, stepId: '', kind: '', message: errors.join(' ') },
      report: [],
    };
  }

  if (valid.steps.some((s) => s.kind === 'apiFetch')) {
    const idx = valid.steps.findIndex((s) => s.kind === 'apiFetch');
    return {
      ok: false,
      dataset,
      error: {
        stepIndex: idx,
        stepId: valid.steps[idx]!.id,
        kind: 'apiFetch',
        message: 'apiFetch steps require the async API runner.',
      },
      report: [],
    };
  }
  return applyRecipeSteps(valid.steps, dataset, options);
}

/**
 * Apply already-validated steps to a dataset (all-or-nothing semantics
 * identical to `runRecipe`'s loop). Exported for the async API runner
 * (0.6.0 Fase F): after an `apiFetch` step fetches its source dataset,
 * the remaining steps run through here. An `apiFetch` step reaching
 * this synchronous core is an error — fetching is async-only.
 */
export function applyRecipeSteps(
  steps: RecipeStep[],
  dataset: Dataset,
  options: RunRecipeOptions = {},
): RecipeRunResult {
  const locale = options.locale ?? 'en';
  const t0 = performance.now();
  let working = dataset;
  const reports: RecipeStepReport[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.kind === 'apiFetch') {
      return {
        ok: false,
        dataset,
        error: { stepIndex: i, stepId: step.id, kind: step.kind, message: 'apiFetch steps require the async API runner.' },
        report: reports,
      };
    }
    if (options.signal?.aborted) {
      return {
        ok: false,
        dataset,
        error: { stepIndex: i, stepId: step.id, kind: step.kind, message: 'Recipe run cancelled.' },
        report: reports,
      };
    }
    const description = describeRecipeStep(step, working, locale);
    try {
      const outcome = applyRecipeStep(working, step, locale);
      working = outcome.dataset;
      const report: RecipeStepReport = { stepId: step.id, kind: step.kind, description, affected: outcome.affected };
      reports.push(report);
      options.onStep?.(report, i);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Step failed.';
      const columnLabel = e instanceof RecipeStepError ? e.columnLabel : undefined;
      return {
        ok: false,
        dataset,
        error: { stepIndex: i, stepId: step.id, kind: step.kind, message, ...(columnLabel !== undefined ? { columnLabel } : {}) },
        report: reports,
      };
    }
  }

  const resultDataset = working === dataset ? dataset : { ...working, id: dataset.id, name: dataset.name };
  return { ok: true, dataset: resultDataset, report: { steps: reports, durationMs: performance.now() - t0 } };
}

/** Plain-language step description for lists and run reports. */
export function describeRecipeStep(step: RecipeStep, dataset: Dataset, locale: Locale = 'en'): string {
  const tr = (key: TranslationKey, params?: Record<string, string | number>) => translate(locale, key, params);
  const labelsOf = (params: ListParam): string =>
    (params ?? []).map((p) => resolveLabel(dataset, p)).join(', ');

  switch (step.kind) {
    case 'filterRows': {
      const filters = (step.params.filters as { column: ColumnParam }[]) ?? [];
      return tr('recipe.descFilter', { columns: labelsOf(filters.map((f) => f.column)) });
    }
    case 'sortRows': {
      const sorts = (step.params.sorts as { column: ColumnParam }[]) ?? [];
      return tr('recipe.descSort', { columns: labelsOf(sorts.map((s) => s.column)) });
    }
    case 'findReplace': {
      const col = step.params.column as ColumnParam | null | undefined;
      return tr('recipe.descFindReplace', {
        find: (step.params.find as string) ?? '',
        replace: (step.params.replace as string) ?? '',
        column: col == null ? tr('recipe.allColumns') : resolveLabel(dataset, col),
      });
    }
    case 'removeDuplicates': {
      const keys = (step.params.keys as ColumnParam[] | undefined) ?? [];
      return tr('recipe.descRemoveDuplicates', {
        columns: keys.length > 0 ? labelsOf(keys) : tr('recipe.allColumns'),
      });
    }
    case 'groupAggregate': {
      const groupBy = (step.params.groupBy as ColumnParam[]) ?? [];
      const aggregates = (step.params.aggregates as unknown[]) ?? [];
      return tr('recipe.descGroup', { columns: labelsOf(groupBy), count: aggregates.length });
    }
    default: {
      try {
        const rewritten = rewriteTransformParams(dataset, step.params);
        return describeTransform({ kind: step.kind, ...rewritten } as TransformStep, dataset, locale);
      } catch {
        return tr('recipe.descGeneric', { kind: step.kind });
      }
    }
  }
}

type ListParam = ColumnParam[];

function resolveLabel(dataset: Dataset, param: ColumnParam): string {
  try {
    return dataset.columns[resolveColumnIndex(dataset, param)]!.label;
  } catch {
    return columnParamLabel(param);
  }
}
