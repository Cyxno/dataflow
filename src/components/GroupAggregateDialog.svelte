<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Plus, Trash2, X } from 'lucide-svelte';
  import {
    AGGREGATE_FNS,
    groupAggregate,
    type AggregateFn,
    type AggregateSpec,
    type GroupResult,
  } from '../lib/group';
  import PreviewDialog from './PreviewDialog.svelte';
  import { buildPreviewModel } from '../lib/preview';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';
  import type { TranslationKey } from '../lib/locales/en.js';
  import type { Dataset } from '../lib/types';

  const SAMPLE_ROWS = 8;
  const FN_KEYS: Record<AggregateFn, TranslationKey> = {
    count: 'grp.fn.count',
    countNonEmpty: 'grp.fn.countNonEmpty',
    sum: 'grp.fn.sum',
    average: 'grp.fn.average',
    min: 'grp.fn.min',
    max: 'grp.fn.max',
    median: 'grp.fn.median',
    distinctCount: 'grp.fn.distinctCount',
    first: 'grp.fn.first',
    last: 'grp.fn.last',
  };

  interface Props {
    dataset: Dataset;
    onClose: () => void;
    /** Default: append the grouped result as a new worksheet; the source sheet is untouched. */
    onApplyNewSheet: (name: string, result: Dataset) => void;
    /** Optional destructive path: replace the current worksheet (parent applies under one undo step). */
    onApplyReplace: (result: Dataset) => void;
  }
  let { dataset, onClose, onApplyNewSheet, onApplyReplace }: Props = $props();

  const fc = (n: number) => formatCount(n, getLocaleTag());
  // Focus management (Fase 7): focus into the dialog on open, restore on close.
  let panelEl = <HTMLDivElement | null>(null);
  onMount(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelEl?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  });

  const labelOf = (id: string) => dataset.columns.find((c) => c.id === id)?.label ?? id;
  const firstNumericCol =
    untrack(() => dataset.columns.find((c) => c.type === 'number' || c.type === 'currency')?.id) ??
    untrack(() => dataset.columns[0]?.id ?? '');

  let groupIds = $state<string[]>(untrack(() => (dataset.columns[0] ? [dataset.columns[0].id] : [])));
  let emptyKey = $state<'group' | 'exclude'>('group');
  let sortMode = $state<'none' | 'keyAsc' | 'keyDesc' | 'valueAsc' | 'valueDesc'>('none');
  let sortAggIndex = $state(0);
  let outputName = $state('');
  let replaceCurrent = $state(false);

  interface SpecDraft {
    uid: number;
    fn: AggregateFn;
    columnId: string;
    label: string;
    touched: boolean;
  }
  let nextUid = 1;
  function defaultLabel(fn: AggregateFn, columnId: string): string {
    return fn === 'count'
      ? t(FN_KEYS[fn])
      : t('grp.defaultAggLabel', { fn: t(FN_KEYS[fn]), column: labelOf(columnId) });
  }
  function newSpec(fn: AggregateFn = 'sum', columnId: string = firstNumericCol): SpecDraft {
    return { uid: nextUid++, fn, columnId, label: defaultLabel(fn, columnId), touched: false };
  }
  let specs = $state<SpecDraft[]>([newSpec('count', firstNumericCol), newSpec('sum', firstNumericCol)]);

  function toggleGroup(id: string) {
    groupIds = groupIds.includes(id) ? groupIds.filter((g) => g !== id) : [...groupIds, id];
  }
  function setSpecFn(spec: SpecDraft, fn: AggregateFn) {
    spec.fn = fn;
    if (!spec.touched) spec.label = defaultLabel(fn, spec.columnId);
  }
  function setSpecColumn(spec: SpecDraft, columnId: string) {
    spec.columnId = columnId;
    if (!spec.touched) spec.label = defaultLabel(spec.fn, columnId);
  }
  function setSpecLabel(spec: SpecDraft, label: string) {
    spec.label = label;
    spec.touched = true;
  }

  const plan = $derived.by(() => {
    const aggregates: AggregateSpec[] = specs.map((s) =>
      s.fn === 'count'
        ? { fn: s.fn, label: s.label }
        : { fn: s.fn, columnId: s.columnId, label: s.label },
    );
    const sort =
      sortMode === 'none'
        ? ({ kind: 'firstOccurrence' } as const)
        : sortMode === 'keyAsc'
          ? ({ kind: 'groupKey', dir: 'asc' } as const)
          : sortMode === 'keyDesc'
            ? ({ kind: 'groupKey', dir: 'desc' } as const)
            : sortMode === 'valueAsc'
              ? ({ kind: 'aggregate', index: Math.min(sortAggIndex, specs.length - 1), dir: 'asc' } as const)
              : ({ kind: 'aggregate', index: Math.min(sortAggIndex, specs.length - 1), dir: 'desc' } as const);
    return { groupByColumnIds: groupIds, aggregates, emptyKey, sort };
  });

  const result: GroupResult | null = $derived.by(() => {
    if (groupIds.length === 0 || specs.length === 0) return null;
    try {
      return groupAggregate(dataset, plan);
    } catch {
      return null;
    }
  });
  const canApply = $derived(result !== null);
  const sampleRows = $derived(result ? result.dataset.rows.slice(0, SAMPLE_ROWS) : []);
  const skippedTotal = $derived(result ? result.stats.skippedByAggregate.reduce((a, b) => a + b, 0) : 0);

  // Fase 6: replacing the current worksheet is destructive, so it confirms
  // through the generic PreviewDialog (opaque model: grouped output rows).
  // The new-sheet path needs no confirmation — the source stays untouched.
  let showPreview = $state(false);
  const previewModel = $derived.by(() => {
    if (!result) return null;
    const skipped = result.stats.skippedByAggregate.reduce((a, b) => a + b, 0);
    return buildPreviewModel({
      before: dataset,
      after: result.dataset,
      title: t('grp.title'),
      operation: 'group',
      rowIdentity: 'opaque',
      stats: { removedRows: result.stats.inputRows, addedRows: result.stats.outputRows },
      warnings: skipped > 0
        ? [{ level: 'warning' as const, message: t('grp.skippedValues', { count: fc(skipped) }) }]
        : [],
    });
  });

  function apply() {
    if (!result) return;
    if (replaceCurrent) showPreview = true;
    else onApplyNewSheet(outputName.trim() || t('grp.defaultSheetName'), result.dataset);
  }
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
  role="presentation"
  onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  onkeydown={(e) => e.key === 'Escape' && onClose()}
  data-testid="grp-dialog"
>
  <div
    bind:this={panelEl}
    tabindex="-1"
    class="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in outline-none"
    role="dialog"
    aria-modal="true"
    aria-label={t('grp.title')}
  >
    <div class="flex items-center justify-between px-5 pt-4 pb-1">
      <h2 class="text-base font-semibold text-fg">{t('grp.title')}</h2>
      <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
        <X size={17} />
      </button>
    </div>
    <p class="px-5 text-sm leading-relaxed text-muted">{t('grp.intro')}</p>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
      <fieldset>
        <legend class="text-sm font-medium text-fg">{t('grp.groupBy')}</legend>
        <div class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {#each dataset.columns as col (col.id)}
            {@const order = groupIds.indexOf(col.id)}
            <label class="inline-flex items-center gap-1.5 text-sm text-fg">
              <input type="checkbox" checked={order >= 0} onchange={() => toggleGroup(col.id)} data-testid="grp-col-{col.id}" />
              {col.label}
              {#if order >= 0}<span class="rounded-full bg-accentsoft px-1.5 text-xs font-semibold text-accent">{order + 1}</span>{/if}
            </label>
          {/each}
        </div>
        {#if groupIds.length === 0}
          <p class="mt-1.5 text-sm text-warning" data-testid="grp-pick-group">{t('grp.pickGroup')}</p>
        {/if}
      </fieldset>

      <div class="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <label class="inline-flex items-center gap-1.5 text-sm text-fg">
          {t('grp.emptyKeys')}:
          <select bind:value={emptyKey} class="rounded-lg border border-line bg-surface px-2 py-1 text-sm" data-testid="grp-empty-key">
            <option value="group">{t('grp.emptyGroup')}</option>
            <option value="exclude">{t('grp.emptyExclude')}</option>
          </select>
        </label>
        <label class="inline-flex items-center gap-1.5 text-sm text-fg">
          {t('grp.sort')}:
          <select bind:value={sortMode} class="rounded-lg border border-line bg-surface px-2 py-1 text-sm" data-testid="grp-sort-mode">
            <option value="none">{t('grp.sortNone')}</option>
            <option value="keyAsc">{t('grp.sortKeyAsc')}</option>
            <option value="keyDesc">{t('grp.sortKeyDesc')}</option>
            <option value="valueAsc">{t('grp.sortValueAsc')}</option>
            <option value="valueDesc">{t('grp.sortValueDesc')}</option>
          </select>
        </label>
        {#if sortMode === 'valueAsc' || sortMode === 'valueDesc'}
          <label class="inline-flex items-center gap-1.5 text-sm text-fg">
            {t('grp.sortAggregate')}:
            <select bind:value={sortAggIndex} class="rounded-lg border border-line bg-surface px-2 py-1 text-sm" data-testid="grp-sort-aggregate">
              {#each specs as spec, i (spec.uid)}
                <option value={i}>{spec.label || t(FN_KEYS[spec.fn])}</option>
              {/each}
            </select>
          </label>
        {/if}
      </div>

      <h3 class="mt-4 text-sm font-medium text-fg">{t('grp.aggregates')}</h3>
      <div class="mt-1.5 space-y-1.5">
        {#each specs as spec (spec.uid)}
          <div class="flex flex-wrap items-center gap-2" data-testid="grp-spec-{spec.uid}">
            <select
              value={spec.fn}
              onchange={(e) => setSpecFn(spec, (e.currentTarget as HTMLSelectElement).value as AggregateFn)}
              class="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
              data-testid="grp-spec-fn-{spec.uid}"
            >
              {#each AGGREGATE_FNS as fn (fn)}
                <option value={fn}>{t(FN_KEYS[fn])}</option>
              {/each}
            </select>
            {#if spec.fn !== 'count'}
              <select
                value={spec.columnId}
                onchange={(e) => setSpecColumn(spec, (e.currentTarget as HTMLSelectElement).value)}
                class="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
                data-testid="grp-spec-col-{spec.uid}"
                aria-label={t('grp.column')}
              >
                {#each dataset.columns as col (col.id)}
                  <option value={col.id}>{col.label}</option>
                {/each}
              </select>
            {/if}
            <input
              value={spec.label}
              oninput={(e) => setSpecLabel(spec, (e.currentTarget as HTMLInputElement).value)}
              class="min-w-36 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
              aria-label={t('grp.outputLabel')}
              data-testid="grp-spec-label-{spec.uid}"
            />
            <button
              type="button"
              class="rounded-md border border-line p-1.5 text-muted hover:bg-surface2 hover:text-danger disabled:opacity-40"
              disabled={specs.length === 1}
              onclick={() => { specs = specs.filter((s) => s.uid !== spec.uid); }}
              aria-label={t('grp.removeAggregate')}
              data-testid="grp-spec-remove-{spec.uid}"
            >
              <Trash2 size={14} />
            </button>
          </div>
        {/each}
      </div>
      <button
        type="button"
        class="mt-2 inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface2"
        onclick={() => { specs = [...specs, newSpec()]; }}
        data-testid="grp-add-spec"
      >
        <Plus size={14} /> {t('grp.addAggregate')}
      </button>

      <div class="mt-4 rounded-lg bg-surface2 p-3" data-testid="grp-preview">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-sm font-medium text-fg">{t('grp.preview')}</h3>
          {#if result}
            <span class="text-xs text-faint">
              {t('grp.inputRows', { count: fc(result.stats.inputRows) })} · {t('grp.outputRows', { count: fc(result.stats.outputRows) })}
              {#if result.stats.excludedEmptyKeyRows > 0}
                · {t('grp.excludedRows', { count: fc(result.stats.excludedEmptyKeyRows) })}
              {/if}
            </span>
          {/if}
        </div>
        {#if result}
          {#if skippedTotal > 0}
            <p class="mt-1 text-xs text-warning" data-testid="grp-skipped">
              {result.stats.skippedByAggregate
                .map((n, i) => (n > 0 ? `${plan.aggregates[i]?.label ?? ''}: ${t('grp.skippedValues', { count: fc(n) })}` : ''))
                .filter(Boolean)
                .join(' · ')}
            </p>
          {/if}
          <div class="mt-2 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead>
                <tr>
                  {#each result.dataset.columns as col (col.id)}
                    <th class="border-b border-line px-2 py-1 font-medium text-muted">{col.label}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each sampleRows as row, ri (ri)}
                  <tr>
                    {#each row as cell, ci (ci)}
                      <td class="border-b border-line/60 px-2 py-1 text-fg">{cell}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if result.stats.outputRows > SAMPLE_ROWS}
            <p class="mt-1.5 text-xs text-faint">
              {t('grp.showingRows', { shown: fc(sampleRows.length), total: fc(result.stats.outputRows) })}
            </p>
          {/if}
        {/if}
      </div>

      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <label class="block text-sm text-fg">
          <span class="font-medium">{t('grp.outputName')}</span>
          <input bind:value={outputName} placeholder={t('grp.outputNamePh')} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="grp-output-name" />
        </label>
        <div>
          <label class="inline-flex items-center gap-1.5 text-sm text-fg">
            <input type="checkbox" bind:checked={replaceCurrent} data-testid="grp-replace-current" />
            {t('grp.replaceCurrent')}
          </label>
          {#if replaceCurrent}
            <p class="mt-1 text-xs text-warning" data-testid="grp-replace-warning">{t('grp.replaceWarning')}</p>
          {/if}
        </div>
      </div>
    </div>

    <div class="flex justify-end gap-2 px-5 py-4">
      <button
        class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2"
        onclick={onClose}
        data-testid="grp-cancel"
      >
        {t('common.cancel')}
      </button>
      <button
        class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canApply}
        onclick={apply}
        data-testid="grp-apply"
      >
        {t('grp.apply')}
      </button>
    </div>
  </div>
</div>

{#if showPreview && result}
  <PreviewDialog
    model={previewModel}
    applyLabel={t('grp.apply')}
    onCancel={() => (showPreview = false)}
    onApply={() => { showPreview = false; onApplyReplace(result!.dataset); }}
  />
{/if}
