<script lang="ts">
  import { untrack } from 'svelte';
  import { ArrowDown, ArrowUp, ChefHat, Copy, Download, Pencil, Play, Plus, Trash2, Upload, X } from 'lucide-svelte';
  import Dialog from './Dialog.svelte';
  import PreviewDialog from './PreviewDialog.svelte';
  import { buildPreviewModel } from '../lib/preview';
  import { downloadBlob } from '../lib/excel';
  import { formatCount } from '../lib/format';
  import { AGGREGATE_FNS, type AggregateFn } from '../lib/group';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import type { TranslationKey } from '../lib/locales/en.js';
  import {
    addRecipe,
    createRecipe,
    duplicateRecipe,
    ensureUniqueRecipeId,
    makeColumnRef,
    parseRecipeImport,
    removeRecipe,
    renameRecipe,
    serializeRecipe,
    serializeRecipes,
    setRecipeDescription,
    setRecipeSteps,
    validateRecipe,
    type ColumnParam,
    type Recipe,
    type RecipeStep,
  } from '../lib/recipes';
  import { applyRecipeSteps, describeRecipeStep, resolveColumnIndex, runRecipe } from '../lib/recipe-engine';
  import ApiSecretPrompt from './ApiSecretPrompt.svelte';
  import { loadApiConnections, type ApiConnection } from '../lib/api/connections';
  import { connectionNeedsSecrets, fetchApiRecipeSheet, type ApiRecipeSecrets } from '../lib/api/recipe-fetch';
  import { buildDataset } from '../lib/import-build';
  import { ApiFetchError } from '../lib/api/types';
  import { TRANSFORM_CATALOG, type TransformParamDef } from '../lib/transform';
  import type { Dataset, FilterOp } from '../lib/types';
  import { uid } from '../lib/types';

  const GROUPS = ['Text', 'Columns', 'Numbers', 'Dates', 'Cleaning'] as const;
  const FILTER_OPS: FilterOp[] = ['contains', 'equals', 'notContains', 'gt', 'gte', 'lt', 'lte', 'before', 'after', 'empty', 'notEmpty'];
  const OP_KEYS: Record<FilterOp, TranslationKey> = {
    contains: 'ops.contains', equals: 'ops.equals', notContains: 'ops.notContains',
    gt: 'ops.gt', gte: 'ops.gte', lt: 'ops.lt', lte: 'ops.lte',
    before: 'ops.before', after: 'ops.after', empty: 'ops.empty', notEmpty: 'ops.notEmpty',
  };
  const FN_KEYS: Record<AggregateFn, TranslationKey> = {
    count: 'grp.fn.count', countNonEmpty: 'grp.fn.countNonEmpty', sum: 'grp.fn.sum',
    average: 'grp.fn.average', min: 'grp.fn.min', max: 'grp.fn.max', median: 'grp.fn.median',
    distinctCount: 'grp.fn.distinctCount', first: 'grp.fn.first', last: 'grp.fn.last',
  };

  interface Props {
    dataset: Dataset;
    recipes: Recipe[];
    onClose: () => void;
    onRecipesChange: (list: Recipe[]) => void;
    onApply: (next: Dataset, recipeName: string) => void;
    /** Fase 2: gerenderd binnen de tabbed inspector — geen eigen aside/header; de inspector levert landmark + sluitknop. */
    embedded?: boolean;
  }
  let { dataset, recipes, onClose, onRecipesChange, onApply, embedded = false }: Props = $props();

  const fc = (n: number) => formatCount(n, getLocaleTag());
  const firstColId = untrack(() => dataset.columns[0]?.id ?? '');
  const colById = (id: string) => dataset.columns.find((c) => c.id === id) ?? dataset.columns[0]!;
  const refById = (id: string) => {
    const col = colById(id);
    return makeColumnRef(col, dataset.columns.indexOf(col));
  };
  const resolveToId = (param: unknown): string => {
    try {
      return dataset.columns[resolveColumnIndex(dataset, param as ColumnParam)]!.id;
    } catch {
      return firstColId;
    }
  };

  let selectedId = $state<string | null>(untrack(() => recipes[0]?.id ?? null));
  let newName = $state('');
  let newDescription = $state('');
  let deleteTarget = $state<Recipe | null>(null);
  let message = $state<{ text: string; kind: 'error' | 'info' } | null>(null);
  let importInput = $state<HTMLInputElement | null>(null);

  const selected = $derived(recipes.find((r) => r.id === selectedId) ?? null);
  const run = $derived(selected ? runRecipe(selected, dataset, { locale: getLocale() }) : null);

  // Fase 6: applying a recipe confirms through the generic PreviewDialog,
  // modelled on the exact previewed run result (no recomputation).
  let showPreview = $state(false);
  const previewModel = $derived.by(() =>
    run?.ok && selected
      ? buildPreviewModel({
          before: dataset,
          after: run.dataset,
          title: t('recipe.title'),
          description: selected.name,
          operation: 'recipe',
        })
      : null,
  );

  // apiFetch async apply flow (0.6.0 Fase F, ADR-0006): the sync runner
  // refuses apiFetch steps; here we fetch first (prompting for secrets
  // when needed), then run the remaining steps through the same engine
  // and confirm through the same PreviewDialog.
  const apiFetchStep = $derived(selected?.steps.find((s) => s.kind === 'apiFetch'));
  let showApiPreview = $state(false);
  const apiPreviewModel = $derived.by(() =>
    apiResultDataset && selected
      ? buildPreviewModel({
          before: dataset,
          after: apiResultDataset,
          title: t('recipe.title'),
          description: selected.name,
          operation: 'recipe',
        })
      : null,
  );

  async function runApiFetch(
    recipe: Recipe,
    conn: ApiConnection,
    secrets: ApiRecipeSecrets,
  ): Promise<void> {
    apiBusy = true;
    apiErrorMsg = null;
    apiAbort = new AbortController();
    try {
      const stepParams = recipe.steps[0]!.params;
      const outcome = await fetchApiRecipeSheet(
        {
          connectionId: String(stepParams.connectionId ?? ''),
          ...(typeof stepParams.sheetName === 'string' ? { sheetName: stepParams.sheetName } : {}),
        },
        secrets,
        { signal: apiAbort.signal, locale: getLocale() },
      );
      if (!outcome.ok) {
        apiErrorMsg =
          outcome.reason === 'missing-connection'
            ? t('refresh.missingConnection')
            : t('refresh.postRefused');
        return;
      }
      const preserve = new Map(dataset.columns.map((c) => [c.label, c.id]));
      const fetchedDs = buildDataset(
        outcome.sheet.labels,
        outcome.sheet.dataRows,
        dataset.name,
        outcome.sheet.columnSources,
        outcome.sheet.columnTypes,
        { preserveIdsByLabel: preserve },
      );
      const rest = applyRecipeSteps(recipe.steps.slice(1), fetchedDs, { locale: getLocale() });
      if (!rest.ok) {
        apiErrorMsg = rest.error.message;
        return;
      }
      apiResultDataset = rest.dataset;
      showApiPreview = true;
    } catch (e) {
      apiErrorMsg =
        e instanceof ApiFetchError && e.kind === 'cancelled'
          ? t('api.errCancelled')
          : e instanceof Error
            ? e.message
            : t('api.errGeneric');
    } finally {
      apiBusy = false;
    }
  }

  function startApiRecipe(): void {
    if (!selected || !apiFetchStep) return;
    const connId = String(apiFetchStep.params.connectionId ?? '');
    const conn = loadApiConnections().find((c) => c.id === connId);
    if (!conn) {
      apiErrorMsg = t('refresh.missingConnection');
      return;
    }
    if (conn.method === 'POST') {
      apiErrorMsg = t('refresh.postRefused');
      return;
    }
    apiErrorMsg = null;
    if (connectionNeedsSecrets(conn)) {
      promptConn = conn;
      return;
    }
    void runApiFetch(selected, conn, { headerSecrets: {} });
  }

  /* ---- step builder ---- */
  let builderOpen = $state(false);
  let editingStepId = $state<string | null>(null);
  let builderKind = $state('trimWhitespace');
  let draftParams = $state<Record<string, string | number | boolean | string[]>>({});
  // special-kind form state
  let filterColumn = $state(firstColId);
  let filterOp = $state<FilterOp>('contains');
  let filterValue = $state('');
  let sortColumn = $state(firstColId);
  let sortDir = $state<'asc' | 'desc'>('asc');
  let frColumn = $state('__all');
  let frFind = $state('');
  let frReplace = $state('');
  let frCase = $state(false);
  let dupKeys = $state<string[]>([]);
  // apiFetch step form + async apply flow (0.6.0 Fase F, ADR-0006)
  let apiFetchConnId = $state('');
  let apiFetchSheetName = $state('');
  let savedConnections = $state<ApiConnection[]>(loadApiConnections());
  let promptConn = $state<ApiConnection | null>(null);
  let apiBusy = $state(false);
  let apiErrorMsg = $state<string | null>(null);
  let apiResultDataset = $state<Dataset | null>(null);
  let apiAbort: AbortController | null = null;
  let dupKeep = $state<'first' | 'last'>('first');
  let dupMerge = $state(false);
  let grpCol = $state(firstColId);
  let grpCol2 = $state('__none');
  interface AggDraft { fn: AggregateFn; columnId: string; label: string }
  let grpAggs = $state<AggDraft[]>([{ fn: 'sum', columnId: firstColId, label: '' }]);

  const catalogEntry = $derived(TRANSFORM_CATALOG.find((e) => e.kind === builderKind));
  const isCatalogKind = $derived(catalogEntry !== undefined && builderKind !== 'removeDuplicates');

  function resetDraft(kind: string) {
    const entry = TRANSFORM_CATALOG.find((e) => e.kind === kind);
    const params: Record<string, string | number | boolean | string[]> = {};
    if (entry) {
      for (const p of entry.params) {
        if (p.type === 'column') params[p.key] = firstColId;
        else if (p.type === 'columns') params[p.key] = dataset.columns[0] ? [dataset.columns[0].id] : [];
        else if (p.type === 'boolean') params[p.key] = false;
        else if (p.type === 'number') params[p.key] = typeof p.default === 'number' ? p.default : 0;
        else if (p.type === 'select') params[p.key] = String(p.default ?? p.options?.[0]?.value ?? '');
        else params[p.key] = String(p.default ?? '');
      }
    }
    draftParams = params;
  }

  function setKind(kind: string) {
    builderKind = kind;
    editingStepId = null;
    resetDraft(kind);
    if (kind === 'apiFetch') {
      savedConnections = loadApiConnections();
      if (!savedConnections.some((c) => c.id === apiFetchConnId)) {
        apiFetchConnId = savedConnections[0]?.id ?? '';
      }
    }
  }

  function loadStepIntoBuilder(step: RecipeStep) {
    builderKind = step.kind;
    builderOpen = true;
    editingStepId = step.id;
    const p = step.params;
    if (step.kind === 'filterRows') {
      const f = (p.filters as { column: ColumnParam; op: FilterOp; value?: string }[] | undefined)?.[0];
      if (f) { filterColumn = resolveToId(f.column); filterOp = f.op; filterValue = f.value ?? ''; }
    } else if (step.kind === 'sortRows') {
      const s = (p.sorts as { column: ColumnParam; dir: 'asc' | 'desc' }[] | undefined)?.[0];
      if (s) { sortColumn = resolveToId(s.column); sortDir = s.dir; }
    } else if (step.kind === 'findReplace') {
      frFind = (p.find as string) ?? '';
      frReplace = (p.replace as string) ?? '';
      frCase = p.caseSensitive === true;
      frColumn = p.column == null ? '__all' : resolveToId(p.column);
    } else if (step.kind === 'removeDuplicates') {
      dupKeys = ((p.keys as ColumnParam[] | undefined) ?? []).map(resolveToId);
      dupKeep = p.keep === 'last' ? 'last' : 'first';
      dupMerge = p.mergeMissingValues === true;
    } else if (step.kind === 'apiFetch') {
      savedConnections = loadApiConnections();
      apiFetchConnId = typeof p.connectionId === 'string' ? p.connectionId : '';
      apiFetchSheetName = typeof p.sheetName === 'string' ? p.sheetName : '';
    } else if (step.kind === 'groupAggregate') {
      const gb = (p.groupBy as ColumnParam[] | undefined) ?? [];
      grpCol = gb[0] ? resolveToId(gb[0]) : firstColId;
      grpCol2 = gb[1] ? resolveToId(gb[1]) : '__none';
      grpAggs = ((p.aggregates as { fn: AggregateFn; column?: ColumnParam; label: string }[] | undefined) ?? []).map((a) => ({
        fn: a.fn,
        columnId: a.column ? resolveToId(a.column) : firstColId,
        label: a.label ?? '',
      }));
      if (grpAggs.length === 0) grpAggs = [{ fn: 'sum', columnId: firstColId, label: '' }];
    } else {
      const entry = TRANSFORM_CATALOG.find((e) => e.kind === step.kind);
      const params: Record<string, string | number | boolean | string[]> = {};
      if (entry) {
        for (const def of entry.params) {
          const raw = p[def.key];
          if (def.type === 'column') params[def.key] = raw !== undefined ? resolveToId(raw) : firstColId;
          else if (def.type === 'columns') params[def.key] = Array.isArray(raw) ? raw.map(resolveToId) : [];
          else if (def.type === 'number') params[def.key] = typeof raw === 'number' ? raw : Number(def.default ?? 0);
          else if (def.type === 'boolean') params[def.key] = raw === true;
          else params[def.key] = typeof raw === 'string' ? raw : String(def.default ?? '');
        }
      }
      draftParams = params;
    }
  }

  function buildStepFromForm(): RecipeStep | null {
    const id = editingStepId ?? uid();
    if (builderKind === 'filterRows') {
      return { id, kind: builderKind, params: { filters: [{ column: refById(filterColumn), op: filterOp, value: filterValue }] } };
    }
    if (builderKind === 'sortRows') {
      return { id, kind: builderKind, params: { sorts: [{ column: refById(sortColumn), dir: sortDir }] } };
    }
    if (builderKind === 'findReplace') {
      return {
        id, kind: builderKind,
        params: {
          find: frFind, replace: frReplace, caseSensitive: frCase,
          column: frColumn === '__all' ? null : refById(frColumn),
        },
      };
    }
    if (builderKind === 'removeDuplicates') {
      return { id, kind: builderKind, params: { keys: dupKeys.map(refById), keep: dupKeep, mergeMissingValues: dupMerge } };
    }
    if (builderKind === 'apiFetch') {
      return {
        id, kind: builderKind,
        params: {
          connectionId: apiFetchConnId,
          ...(apiFetchSheetName.trim() ? { sheetName: apiFetchSheetName.trim() } : {}),
        },
      };
    }
    if (builderKind === 'groupAggregate') {
      return {
        id, kind: builderKind,
        params: {
          groupBy: [refById(grpCol), ...(grpCol2 !== '__none' ? [refById(grpCol2)] : [])],
          aggregates: grpAggs.map((a) => ({
            fn: a.fn,
            ...(a.fn !== 'count' ? { column: refById(a.columnId) } : {}),
            label: a.label.trim() || t(FN_KEYS[a.fn]),
          })),
        },
      };
    }
    const entry = TRANSFORM_CATALOG.find((e) => e.kind === builderKind);
    if (!entry) return null;
    const params: Record<string, unknown> = {};
    for (const def of entry.params) {
      const v = draftParams[def.key];
      if (def.type === 'column') params[def.key] = refById(String(v ?? firstColId));
      else if (def.type === 'columns') params[def.key] = ((v as string[] | undefined) ?? []).map(refById);
      else if (def.type === 'number') params[def.key] = Number(v ?? 0);
      else if (def.type === 'boolean') params[def.key] = v === true;
      else params[def.key] = String(v ?? '');
    }
    return { id, kind: builderKind, params };
  }

  function saveStep() {
    if (!selected) return;
    const built = buildStepFromForm();
    if (!built) { message = { text: t('recipe.stepError'), kind: 'error' }; return; }
    const steps = editingStepId
      ? selected.steps.map((s) => (s.id === editingStepId ? built : s))
      : [...selected.steps, built];
    const candidate: Recipe = { ...selected, steps };
    const { errors } = validateRecipe(candidate);
    if (errors.length > 0) {
      message = { text: errors.join(' '), kind: 'error' };
      return;
    }
    onRecipesChange(setRecipeSteps(recipes, selected.id, steps));
    builderOpen = false;
    editingStepId = null;
    message = null;
  }

  function moveStep(stepId: string, dir: 1 | -1) {
    if (!selected) return;
    const steps = [...selected.steps];
    const i = steps.findIndex((s) => s.id === stepId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j]!, steps[i]!];
    onRecipesChange(setRecipeSteps(recipes, selected.id, steps));
  }

  function removeStep(stepId: string) {
    if (!selected) return;
    onRecipesChange(setRecipeSteps(recipes, selected.id, selected.steps.filter((s) => s.id !== stepId)));
  }

  function createFromForm() {
    const rec = createRecipe(newName, newDescription);
    onRecipesChange(addRecipe(recipes, rec));
    selectedId = rec.id;
    newName = '';
    newDescription = '';
    message = null;
  }

  function exportOne() {
    if (!selected) return;
    const fileName = `${selected.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'recipe'}.recipe.json`;
    downloadBlob(new Blob([serializeRecipe(selected)], { type: 'application/json' }), fileName);
  }

  function exportAll() {
    downloadBlob(new Blob([serializeRecipes(recipes)], { type: 'application/json' }), 'dataflow-recipes.json');
  }

  async function importFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const text = await file.text();
    const { recipes: imported, errors } = parseRecipeImport(text);
    if (imported.length === 0) {
      message = { text: t('recipe.importFailed', { errors: errors.join(' ') || '—' }), kind: 'error' };
      return;
    }
    let list = recipes;
    for (const rec of imported) {
      list = addRecipe(list, ensureUniqueRecipeId(rec, list));
    }
    onRecipesChange(list);
    selectedId = list[list.length - imported.length]?.id ?? selectedId;
    message = {
      text: errors.length > 0
        ? `${t('recipe.imported', { count: fc(imported.length) })} ${t('recipe.importFailed', { errors: errors.join(' ') })}`
        : t('recipe.imported', { count: fc(imported.length) }),
      kind: errors.length > 0 ? 'error' : 'info',
    };
  }

  function toggleDraftList(key: string, id: string) {
    const cur = (draftParams[key] as string[] | undefined) ?? [];
    draftParams = { ...draftParams, [key]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
  }
  function toggleDupKey(id: string) {
    dupKeys = dupKeys.includes(id) ? dupKeys.filter((x) => x !== id) : [...dupKeys, id];
  }
</script>

<svelte:element
  this={embedded ? 'div' : 'aside'}
  class={embedded
    ? 'flex min-h-0 flex-1 flex-col'
    : 'absolute top-0 right-0 z-40 flex h-full w-96 max-w-[94vw] flex-col border-l border-line bg-surface shadow-overlay'}
  aria-label={embedded ? undefined : t('recipe.title')}
  data-testid="recipe-panel"
>
  {#if !embedded}
    <div class="flex items-center justify-between border-b border-line px-4 py-3">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-fg">
        <ChefHat size={16} class="text-accent" /> {t('recipe.title')}
      </h2>
      <button class="rounded-control p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
        <X size={16} />
      </button>
    </div>
  {/if}

  <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
    <p class="text-xs leading-relaxed text-muted">{t('recipe.intro')}</p>

    {#if message}
      <p class="rounded-control p-2.5 text-xs {message.kind === 'error' ? 'bg-dangersoft text-danger' : 'bg-accentsoft text-fg'}" data-testid="recipe-message">{message.text}</p>
    {/if}

    {#if recipes.length === 0}
      <p class="text-sm text-muted" data-testid="recipe-none">{t('recipe.noRecipes')}</p>
    {:else}
      <div class="space-y-1" data-testid="recipe-list">
        {#each recipes as rec (rec.id)}
          <button
            type="button"
            class="flex w-full items-center justify-between rounded-control border px-3 py-2 text-left text-sm {rec.id === selectedId ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-fg hover:bg-surface2'}"
            onclick={() => { selectedId = rec.id; builderOpen = false; editingStepId = null; }}
            data-testid="recipe-item-{rec.id}"
          >
            <span class="truncate font-medium">{rec.name}</span>
            <span class="ml-2 shrink-0 text-xs text-faint">{rec.steps.length}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="grid gap-2">
      <input bind:value={newName} placeholder={t('recipe.newName')} aria-label={t('recipe.newName')} class="rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-new-name" />
      <input bind:value={newDescription} placeholder={t('recipe.descriptionPh')} aria-label={t('recipe.description')} class="rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-new-desc" />
      <button type="button" class="inline-flex items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-2 text-sm font-medium text-accentfg hover:opacity-90" onclick={createFromForm} data-testid="recipe-create">
        <Plus size={14} /> {t('recipe.newRecipe')}
      </button>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-surface2 disabled:opacity-40" disabled={!selected} onclick={exportOne} data-testid="recipe-export">
        <Download size={13} /> {t('recipe.export')}
      </button>
      <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-surface2 disabled:opacity-40" disabled={recipes.length === 0} onclick={exportAll} data-testid="recipe-export-all">
        <Download size={13} /> {t('recipe.exportAll')}
      </button>
      <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-surface2" onclick={() => importInput?.click()} data-testid="recipe-import-btn">
        <Upload size={13} /> {t('recipe.importBtn')}
      </button>
      <input bind:this={importInput} type="file" accept=".json,application/json" class="hidden" onchange={(e) => void importFiles((e.currentTarget as HTMLInputElement).files)} data-testid="recipe-import-input" />
    </div>

    {#if selected}
      <section class="space-y-2 rounded-panel border border-line p-3">
        <input value={selected.name} onchange={(e) => onRecipesChange(renameRecipe(recipes, selected.id, (e.currentTarget as HTMLInputElement).value))} aria-label={t('recipe.newName')} class="w-full rounded-control border border-line bg-surface px-2.5 py-1.5 text-sm font-medium text-fg" data-testid="recipe-name" />
        <input value={selected.description} onchange={(e) => onRecipesChange(setRecipeDescription(recipes, selected.id, (e.currentTarget as HTMLInputElement).value))} placeholder={t('recipe.descriptionPh')} aria-label={t('recipe.description')} class="w-full rounded-control border border-line bg-surface px-2.5 py-1.5 text-sm text-fg" data-testid="recipe-description" />
        <div class="flex gap-1.5">
          <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-surface2" onclick={() => onRecipesChange(duplicateRecipe(recipes, selected.id))} data-testid="recipe-duplicate">
            <Copy size={13} /> {t('recipe.duplicate')}
          </button>
          <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-surface2" onclick={() => (deleteTarget = selected)} data-testid="recipe-delete">
            <Trash2 size={13} /> {t('recipe.delete')}
          </button>
        </div>

        <h3 class="pt-1 text-xs font-semibold tracking-wide text-faint uppercase">{t('recipe.steps')}</h3>
        {#if selected.steps.length === 0}
          <p class="text-sm text-muted">{t('recipe.noSteps')}</p>
        {:else}
          <ol class="space-y-1.5">
            {#each selected.steps as step, i (step.id)}
              <li class="flex items-center gap-1.5 rounded-control border border-line px-2.5 py-1.5 text-sm" data-testid="recipe-step-{step.id}">
                <span class="w-5 shrink-0 text-xs text-faint">{i + 1}.</span>
                <span class="min-w-0 flex-1 truncate text-fg" title={describeRecipeStep(step, dataset, getLocale())}>{describeRecipeStep(step, dataset, getLocale())}</span>
                <button type="button" class="rounded-control p-1 text-muted hover:bg-surface2 disabled:opacity-40" disabled={i === 0} onclick={() => moveStep(step.id, -1)} aria-label={t('recipe.moveUp')} data-testid="recipe-step-up-{step.id}"><ArrowUp size={13} /></button>
                <button type="button" class="rounded-control p-1 text-muted hover:bg-surface2 disabled:opacity-40" disabled={i === selected.steps.length - 1} onclick={() => moveStep(step.id, 1)} aria-label={t('recipe.moveDown')} data-testid="recipe-step-down-{step.id}"><ArrowDown size={13} /></button>
                <button type="button" class="rounded-control p-1 text-muted hover:bg-surface2" onclick={() => loadStepIntoBuilder(step)} aria-label={t('recipe.editStep')} data-testid="recipe-step-edit-{step.id}"><Pencil size={13} /></button>
                <button type="button" class="rounded-control p-1 text-muted hover:bg-surface2 hover:text-danger" onclick={() => removeStep(step.id)} aria-label={t('recipe.removeStep')} data-testid="recipe-step-remove-{step.id}"><Trash2 size={13} /></button>
              </li>
            {/each}
          </ol>
        {/if}

        {#if !builderOpen}
          <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => { builderOpen = true; editingStepId = null; resetDraft(builderKind); }} data-testid="recipe-add-step">
            <Plus size={14} /> {t('recipe.addStep')}
          </button>
        {:else}
          <div class="space-y-2 rounded-control bg-surface2 p-3" data-testid="recipe-builder">
            <label class="block text-xs font-medium text-fg">
              {t('recipe.kind')}
              <select value={builderKind} onchange={(e) => setKind((e.currentTarget as HTMLSelectElement).value)} class="mt-1 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-builder-kind">
                <optgroup label={t('recipe.opFilterRows')}>
                  <option value="filterRows">{t('recipe.opFilterRows')}</option>
                  <option value="sortRows">{t('recipe.opSortRows')}</option>
                  <option value="findReplace">{t('recipe.opFindReplace')}</option>
                  <option value="removeDuplicates">{t('recipe.opRemoveDuplicatesRich')}</option>
                  <option value="groupAggregate">{t('recipe.opGroupAggregate')}</option>
                  <option value="apiFetch">{t('recipe.opApiFetch')}</option>
                </optgroup>
                {#each GROUPS as group (group)}
                  <optgroup label={group}>
                    {#each TRANSFORM_CATALOG.filter((e) => e.group === group && e.kind !== 'removeDuplicates') as e (e.kind)}
                      <option value={e.kind}>{t(e.labelKey)}</option>
                    {/each}
                  </optgroup>
                {/each}
              </select>
            </label>

            {#if isCatalogKind && catalogEntry}
              {#each catalogEntry.params as def (def.key)}
                {@const label = t(def.labelKey)}
                {#if def.type === 'column'}
                  <label class="block text-xs font-medium text-fg">{label}
                    <select value={String(draftParams[def.key] ?? firstColId)} onchange={(e) => { draftParams = { ...draftParams, [def.key]: (e.currentTarget as HTMLSelectElement).value }; }} class="mt-1 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-param-{def.key}">
                      {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                    </select>
                  </label>
                {:else if def.type === 'columns'}
                  <div>
                    <span class="text-xs font-medium text-fg">{label}</span>
                    <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      {#each dataset.columns as col (col.id)}
                        <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                          <input type="checkbox" checked={((draftParams[def.key] as string[] | undefined) ?? []).includes(col.id)} onchange={() => toggleDraftList(def.key, col.id)} data-testid="recipe-param-{def.key}-{col.id}" />
                          {col.label}
                        </label>
                      {/each}
                    </div>
                  </div>
                {:else if def.type === 'number'}
                  <label class="block text-xs font-medium text-fg">{label}
                    <input type="number" value={draftParams[def.key] as number} oninput={(e) => { draftParams = { ...draftParams, [def.key]: Number((e.currentTarget as HTMLInputElement).value) }; }} class="mt-1 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-param-{def.key}" />
                  </label>
                {:else if def.type === 'select'}
                  <label class="block text-xs font-medium text-fg">{label}
                    <select value={String(draftParams[def.key] ?? '')} onchange={(e) => { draftParams = { ...draftParams, [def.key]: (e.currentTarget as HTMLSelectElement).value }; }} class="mt-1 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-param-{def.key}">
                      {#each def.options ?? [] as opt (opt.value)}<option value={opt.value}>{opt.label}</option>{/each}
                    </select>
                  </label>
                {:else if def.type === 'boolean'}
                  <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                    <input type="checkbox" checked={draftParams[def.key] === true} onchange={(e) => { draftParams = { ...draftParams, [def.key]: (e.currentTarget as HTMLInputElement).checked }; }} data-testid="recipe-param-{def.key}" />
                    {label}
                  </label>
                {:else}
                  <label class="block text-xs font-medium text-fg">{label}
                    <input value={String(draftParams[def.key] ?? '')} placeholder={def.placeholder ?? ''} oninput={(e) => { draftParams = { ...draftParams, [def.key]: (e.currentTarget as HTMLInputElement).value }; }} class="mt-1 w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-param-{def.key}" />
                  </label>
                {/if}
              {/each}
            {:else if builderKind === 'filterRows'}
              <div class="grid grid-cols-2 gap-2">
                <label class="block text-xs font-medium text-fg">{t('panel.column')}
                  <select bind:value={filterColumn} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-filter-column">
                    {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                  </select>
                </label>
                <label class="block text-xs font-medium text-fg">{t('recipe.fieldFilterOp')}
                  <select bind:value={filterOp} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-filter-op">
                    {#each FILTER_OPS as op (op)}<option value={op}>{t(OP_KEYS[op])}</option>{/each}
                  </select>
                </label>
              </div>
              <input bind:value={filterValue} placeholder={t('recipe.fieldFilterValue')} aria-label={t('recipe.fieldFilterValue')} class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-filter-value" />
            {:else if builderKind === 'sortRows'}
              <div class="grid grid-cols-2 gap-2">
                <label class="block text-xs font-medium text-fg">{t('panel.column')}
                  <select bind:value={sortColumn} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-sort-column">
                    {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                  </select>
                </label>
                <label class="block text-xs font-medium text-fg">{t('recipe.fieldSortDir')}
                  <select bind:value={sortDir} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-sort-dir">
                    <option value="asc">{t('recipe.sortAsc')}</option>
                    <option value="desc">{t('recipe.sortDesc')}</option>
                  </select>
                </label>
              </div>
            {:else if builderKind === 'findReplace'}
              <label class="block text-xs font-medium text-fg">{t('panel.column')}
                <select bind:value={frColumn} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-fr-column">
                  <option value="__all">{t('recipe.allColumns')}</option>
                  {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                </select>
              </label>
              <input bind:value={frFind} placeholder={t('recipe.fieldFind')} aria-label={t('recipe.fieldFind')} class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-fr-find" />
              <input bind:value={frReplace} placeholder={t('recipe.fieldReplace')} aria-label={t('recipe.fieldReplace')} class="w-full rounded-control border border-line bg-surface px-2.5 py-2 text-sm text-fg" data-testid="recipe-fr-replace" />
              <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                <input type="checkbox" bind:checked={frCase} data-testid="recipe-fr-case" /> {t('recipe.fieldCaseSensitive')}
              </label>
            {:else if builderKind === 'removeDuplicates'}
              <div>
                <span class="text-xs font-medium text-fg">{t('recipe.fieldKeys')}</span>
                <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {#each dataset.columns as col, ci (col.id)}
                    <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                      <input type="checkbox" checked={dupKeys.includes(col.id)} onchange={() => toggleDupKey(col.id)} data-testid="recipe-dup-key-{ci}" />
                      {col.label}
                    </label>
                  {/each}
                </div>
              </div>
              <label class="block text-xs font-medium text-fg">{t('recipe.fieldKeep')}
                <select bind:value={dupKeep} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-dup-keep">
                  <option value="first">{t('recipe.keepFirst')}</option>
                  <option value="last">{t('recipe.keepLast')}</option>
                </select>
              </label>
              <label class="inline-flex items-center gap-1.5 text-sm text-fg">
                <input type="checkbox" bind:checked={dupMerge} data-testid="recipe-dup-merge" /> {t('recipe.fieldMergeMissing')}
              </label>
            {:else if builderKind === 'apiFetch'}
              <label class="block text-xs font-medium text-fg">{t('recipe.apiFetchConnection')}
                <select bind:value={apiFetchConnId} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-apifetch-conn">
                  {#each savedConnections as conn (conn.id)}<option value={conn.id}>{conn.name}</option>{/each}
                </select>
              </label>
              {#if savedConnections.length === 0}
                <p class="text-xs text-danger" role="status">{t('recipe.apiFetchNoConnections')}</p>
              {/if}
              <label class="block text-xs font-medium text-fg">{t('recipe.apiFetchSheetName')}
                <input bind:value={apiFetchSheetName} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-apifetch-sheet" />
              </label>
            {:else if builderKind === 'groupAggregate'}
              <div class="grid grid-cols-2 gap-2">
                <label class="block text-xs font-medium text-fg">{t('recipe.fieldGroupBy')}
                  <select bind:value={grpCol} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-grp-col">
                    {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                  </select>
                </label>
                <label class="block text-xs font-medium text-fg">{t('recipe.fieldGroupBy')} 2
                  <select bind:value={grpCol2} class="mt-1 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-grp-col2">
                    <option value="__none">—</option>
                    {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                  </select>
                </label>
              </div>
              <span class="text-xs font-medium text-fg">{t('recipe.fieldAggregates')}</span>
              {#each grpAggs as agg, i (i)}
                <div class="flex items-center gap-1.5">
                  <select bind:value={agg.fn} class="rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-grp-agg-fn-{i}">
                    {#each AGGREGATE_FNS as fn (fn)}<option value={fn}>{t(FN_KEYS[fn])}</option>{/each}
                  </select>
                  {#if agg.fn !== 'count'}
                    <select bind:value={agg.columnId} class="rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-grp-agg-col-{i}" aria-label={t('panel.column')}>
                      {#each dataset.columns as col (col.id)}<option value={col.id}>{col.label}</option>{/each}
                    </select>
                  {/if}
                  <input bind:value={agg.label} placeholder={t('recipe.fieldAggLabel')} aria-label={t('recipe.fieldAggLabel')} class="min-w-0 flex-1 rounded-control border border-line bg-surface px-2 py-1.5 text-sm" data-testid="recipe-grp-agg-label-{i}" />
                  <button type="button" class="rounded-control p-1 text-muted hover:bg-surface2 hover:text-danger disabled:opacity-40" disabled={grpAggs.length === 1} onclick={() => { grpAggs = grpAggs.filter((_, j) => j !== i); }} aria-label={t('recipe.removeAggregate')} data-testid="recipe-grp-agg-remove-{i}"><Trash2 size={13} /></button>
                </div>
              {/each}
              <button type="button" class="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-surface2" onclick={() => { grpAggs = [...grpAggs, { fn: 'sum', columnId: firstColId, label: '' }]; }} data-testid="recipe-grp-agg-add">
                <Plus size={13} /> {t('recipe.addAggregate')}
              </button>
            {/if}

            <div class="flex gap-1.5 pt-1">
              <button type="button" class="rounded-control bg-accent px-3 py-1.5 text-sm font-medium text-accentfg hover:opacity-90" onclick={saveStep} data-testid="recipe-save-step">{t('recipe.saveStep')}</button>
              <button type="button" class="rounded-control border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2" onclick={() => { builderOpen = false; editingStepId = null; }}>{t('common.cancel')}</button>
            </div>
          </div>
        {/if}

        <div class="rounded-control bg-surface2 p-3" data-testid="recipe-preview">
          <h3 class="text-xs font-semibold tracking-wide text-faint uppercase">{t('recipe.preview')}</h3>
          {#if apiFetchStep}
            {#if apiBusy}
              <p class="mt-1 flex items-center gap-2 text-xs text-fg" role="status">
                {t('api.fetching')}
                <button type="button" class="rounded-control border border-line px-2 py-0.5 text-xs font-medium text-fg hover:bg-surface2" onclick={() => apiAbort?.abort()} data-testid="recipe-api-cancel">{t('api.cancelFetch')}</button>
              </p>
            {:else if apiErrorMsg}
              <p class="mt-1 text-xs font-medium text-danger" role="alert" data-testid="recipe-api-error">{apiErrorMsg}</p>
            {:else}
              <p class="mt-1 text-xs text-muted">{t('recipe.opApiFetch')}</p>
            {/if}
          {:else if run?.ok}
            <p class="mt-1 text-xs text-fg" data-testid="recipe-preview-ok">{t('recipe.previewOk')}</p>
            <ul class="mt-1 space-y-0.5 text-xs text-muted">
              {#each run.report.steps as rep (rep.stepId)}
                <li>{rep.description} · {fc(rep.affected)}</li>
              {/each}
            </ul>
          {:else if run}
            <p class="mt-1 text-xs font-medium text-danger" data-testid="recipe-preview-error">
              {t('recipe.previewFailed', { index: run.error.stepIndex + 1, message: run.error.message })}
            </p>
          {/if}
          <button
            type="button"
            class="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-2 text-sm font-medium text-accentfg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={(!run?.ok && !apiFetchStep) || apiBusy}
            onclick={() => { if (apiFetchStep) startApiRecipe(); else if (run?.ok) showPreview = true; }}
            data-testid="recipe-apply"
          >
            <Play size={14} /> {t('recipe.apply')}
          </button>
        </div>
      </section>
    {/if}
  </div>
</svelte:element>

{#if deleteTarget}
  <Dialog
    open={true}
    title={t('recipe.deleteTitle')}
    confirmLabel={t('recipe.delete')}
    danger={true}
    onConfirm={() => {
      const id = deleteTarget!.id;
      const remaining = removeRecipe(recipes, id);
      onRecipesChange(remaining);
      if (selectedId === id) selectedId = remaining[0]?.id ?? null;
      deleteTarget = null;
    }}
    onCancel={() => (deleteTarget = null)}
  >
    <p>{t('recipe.deleteMsg', { name: deleteTarget.name })}</p>
  </Dialog>
{/if}

{#if promptConn}
  <ApiSecretPrompt
    connection={promptConn}
    onSubmit={(secrets) => {
      const conn = promptConn;
      promptConn = null;
      if (selected && conn) void runApiFetch(selected, conn, secrets);
    }}
    onCancel={() => (promptConn = null)}
  />
{/if}

{#if showApiPreview && apiResultDataset && selected && apiPreviewModel}
  <PreviewDialog
    model={apiPreviewModel}
    applyLabel={t('recipe.apply')}
    onCancel={() => { showApiPreview = false; apiResultDataset = null; }}
    onApply={() => {
      showApiPreview = false;
      onApply(apiResultDataset!, selected!.name);
      apiResultDataset = null;
    }}
  />
{/if}

{#if showPreview && run?.ok && selected}
  <PreviewDialog
    model={previewModel}
    applyLabel={t('recipe.apply')}
    onCancel={() => (showPreview = false)}
    onApply={() => { showPreview = false; onApply(run!.dataset, selected!.name); }}
  />
{/if}
