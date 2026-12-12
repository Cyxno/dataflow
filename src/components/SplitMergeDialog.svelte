<script lang="ts">
  import { untrack } from 'svelte';
  import { X } from 'lucide-svelte';
  import { applyTransform, type SplitMode, type TransformStep } from '../lib/transform';
  import { formatCount } from '../lib/format';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import type { Dataset } from '../lib/types';

  const SAMPLE_ROWS = 5;
  const DELIMITER_PRESETS = [',', ';', ' ', '-', '/', '|'] as const;

  interface Props {
    dataset: Dataset;
    onClose: () => void;
    /** Receives the exact previewed dataset; the parent applies it under one undo snapshot. */
    onApply: (next: Dataset) => void;
  }
  let { dataset, onClose, onApply }: Props = $props();

  const fc = (n: number) => formatCount(n, getLocaleTag());
  const firstColId = untrack(() => dataset.columns[0]?.id ?? '');

  let tab = $state<'split' | 'merge'>('split');

  /* ---- split ---- */
  let sourceColumnId = $state(firstColId);
  let splitMode = $state<SplitMode>('delimiter');
  let delimiter = $state(' ');
  let into = $state(2);
  let widthsText = $state('');
  let pattern = $state('');
  let flags = $state('');
  let keepSource = $state(false);
  let outputLabelsText = $state('');

  function parseWidths(text: string): number[] | null {
    const parts = text.split(',').map((s) => s.trim()).filter((s) => s !== '');
    if (parts.length === 0) return null;
    const nums = parts.map(Number);
    return nums.every((n) => Number.isInteger(n) && n > 0) ? nums : null;
  }
  const widthsInvalid = $derived(splitMode === 'fixedWidth' && widthsText.trim() !== '' && parseWidths(widthsText) === null);

  /* ---- merge ---- */
  let mergeIds = $state<string[]>(untrack(() => dataset.columns.slice(0, 2).map((c) => c.id)));
  let separator = $state(' ');
  let prefix = $state('');
  let suffix = $state('');
  let skipEmpty = $state(false);
  let trimValues = $state(false);
  let keepSources = $state(false);
  let newLabel = $state(untrack(() => t('sm.combinedDefault')));

  function toggleMerge(id: string) {
    mergeIds = mergeIds.includes(id) ? mergeIds.filter((m) => m !== id) : [...mergeIds, id];
  }
  function moveMerge(id: string, dir: 1 | -1) {
    const i = mergeIds.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= mergeIds.length) return;
    const next = [...mergeIds];
    [next[i], next[j]] = [next[j]!, next[i]!];
    mergeIds = next;
  }

  const step: TransformStep | null = $derived.by(() => {
    if (tab === 'split') {
      const base = {
        kind: 'splitColumn' as const,
        columnId: sourceColumnId,
        delimiter,
        into: Math.max(2, Math.floor(into) || 2),
      };
      const outputLabels = outputLabelsText.trim() === ''
        ? undefined
        : outputLabelsText.split(',').map((s) => s.trim());
      const labelsPart = outputLabels ? { outputLabels } : {};
      if (splitMode === 'fixedWidth') {
        return { ...base, mode: splitMode, widths: parseWidths(widthsText) ?? [], keepSource, ...labelsPart };
      }
      if (splitMode === 'regex') {
        return { ...base, mode: splitMode, pattern: pattern.trim(), flags: flags.trim(), keepSource, ...labelsPart };
      }
      return { ...base, mode: splitMode, keepSource, ...labelsPart };
    }
    return {
      kind: 'mergeColumns' as const,
      columnIds: mergeIds,
      separator,
      newLabel,
      skipEmpty,
      trimValues,
      prefix,
      suffix,
      keepSources,
    };
  });

  /** Preview = the exact dataset applyTransform produces; Apply reuses this object (no recomputation drift). */
  const preview = $derived(step ? applyTransform(dataset, step, getLocale()) : null);
  const canApply = $derived(preview !== null && !preview.error);

  const beforeIds = untrack(() => new Set(dataset.columns.map((c) => c.id)));
  const newColumnIds = $derived(
    preview && !preview.error
      ? preview.dataset.columns.filter((c) => !beforeIds.has(c.id)).map((c) => c.id)
      : [],
  );
  const sourceIndex = $derived(dataset.columns.findIndex((c) => c.id === sourceColumnId));
  const mergeIndexes = $derived(mergeIds.map((id) => dataset.columns.findIndex((c) => c.id === id)).filter((i) => i >= 0));
  const sampleRows = $derived(preview && !preview.error ? preview.dataset.rows.slice(0, SAMPLE_ROWS) : []);
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
  role="presentation"
  onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  onkeydown={(e) => e.key === 'Escape' && onClose()}
  data-testid="sm-dialog"
>
  <div
    class="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in"
    role="dialog"
    aria-modal="true"
    aria-label={t('sm.title')}
  >
    <div class="flex items-center justify-between px-5 pt-4 pb-1">
      <h2 class="text-base font-semibold text-fg">{t('sm.title')}</h2>
      <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
        <X size={17} />
      </button>
    </div>
    <p class="px-5 text-sm leading-relaxed text-muted">{t('sm.intro')}</p>

    <div class="px-5 pt-3">
      <div class="inline-flex rounded-lg border border-line bg-surface2 p-0.5" role="tablist" aria-label={t('sm.title')}>
        <button
          class="rounded-md px-3 py-1.5 text-sm font-medium {tab === 'split' ? 'bg-accent text-white' : 'text-fg hover:bg-surface'}"
          onclick={() => (tab = 'split')}
          data-testid="sm-tab-split"
        >
          {t('sm.modeSplit')}
        </button>
        <button
          class="rounded-md px-3 py-1.5 text-sm font-medium {tab === 'merge' ? 'bg-accent text-white' : 'text-fg hover:bg-surface'}"
          onclick={() => (tab = 'merge')}
          data-testid="sm-tab-merge"
        >
          {t('sm.modeMerge')}
        </button>
      </div>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
      {#if tab === 'split'}
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.sourceColumn')}</span>
            <select bind:value={sourceColumnId} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-source-column">
              {#each dataset.columns as col (col.id)}
                <option value={col.id}>{col.label}</option>
              {/each}
            </select>
          </label>
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.splitMode')}</span>
            <select bind:value={splitMode} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-split-mode">
              <option value="delimiter">{t('sm.modeDelimiter')}</option>
              <option value="first">{t('sm.modeFirst')}</option>
              <option value="last">{t('sm.modeLast')}</option>
              <option value="fixedWidth">{t('sm.modeFixedWidth')}</option>
              <option value="regex">{t('sm.modeRegex')}</option>
            </select>
          </label>

          {#if splitMode === 'delimiter' || splitMode === 'first' || splitMode === 'last'}
            <label class="block text-sm text-fg">
              <span class="font-medium">{t('sm.delimiter')}</span>
              <input bind:value={delimiter} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-delimiter" />
              <span class="mt-1 flex flex-wrap gap-1">
                {#each DELIMITER_PRESETS as preset, i (i)}
                  <button
                    type="button"
                    class="rounded-md border border-line bg-surface2 px-2 py-0.5 font-mono text-xs text-fg hover:bg-surface3"
                    onclick={() => (delimiter = preset)}
                    data-testid="sm-delimiter-preset-{i}"
                  >{preset === ' ' ? '␣' : preset}</button>
                {/each}
                <button
                  type="button"
                  class="rounded-md border border-line bg-surface2 px-2 py-0.5 text-xs text-fg hover:bg-surface3"
                  onclick={() => (delimiter = '\t')}
                  data-testid="sm-delimiter-preset-tab"
                >{t('sm.tab')}</button>
              </span>
            </label>
          {/if}

          {#if splitMode === 'delimiter' || splitMode === 'regex'}
            <label class="block text-sm text-fg">
              <span class="font-medium">{t('sm.into')}</span>
              <input type="number" min="2" step="1" bind:value={into} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-into" />
            </label>
          {/if}

          {#if splitMode === 'fixedWidth'}
            <label class="block text-sm text-fg">
              <span class="font-medium">{t('sm.widths')}</span>
              <input bind:value={widthsText} placeholder={t('sm.widthsPh')} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-widths" />
              {#if widthsInvalid}
                <span class="mt-1 block text-xs text-warning" data-testid="sm-widths-error">{t('sm.invalidWidths')}</span>
              {/if}
            </label>
          {/if}

          {#if splitMode === 'regex'}
            <label class="block text-sm text-fg">
              <span class="font-medium">{t('sm.pattern')}</span>
              <input bind:value={pattern} placeholder={t('sm.patternPh')} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-sm" data-testid="sm-pattern" />
            </label>
            <label class="block text-sm text-fg">
              <span class="font-medium">{t('sm.flags')}</span>
              <input bind:value={flags} placeholder="i" class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-sm" data-testid="sm-flags" />
            </label>
          {/if}

          <label class="block text-sm text-fg sm:col-span-2">
            <span class="font-medium">{t('sm.outputLabels')}</span>
            <input bind:value={outputLabelsText} placeholder={t('sm.outputLabelsPh')} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-output-labels" />
          </label>
          <label class="inline-flex items-center gap-1.5 text-sm text-fg sm:col-span-2">
            <input type="checkbox" bind:checked={keepSource} data-testid="sm-keep-source" />
            {t('sm.keepSource')}
          </label>
        </div>
      {:else}
        <fieldset>
          <legend class="text-sm font-medium text-fg">{t('sm.columnsToMerge')}</legend>
          <div class="mt-1.5 space-y-1">
            {#each dataset.columns as col (col.id)}
              {@const order = mergeIds.indexOf(col.id)}
              <div class="flex items-center gap-2 rounded-md px-2 py-1 text-sm {order >= 0 ? 'bg-accentsoft/50 text-fg' : 'text-muted hover:bg-surface2'}">
                <label class="inline-flex flex-1 items-center gap-1.5">
                  <input type="checkbox" checked={order >= 0} onchange={() => toggleMerge(col.id)} data-testid="sm-merge-col-{col.id}" />
                  {col.label}
                </label>
                {#if order >= 0}
                  <span class="rounded-full bg-accentsoft px-2 py-0.5 text-xs font-semibold text-accent">{order + 1}</span>
                  <button type="button" class="rounded-md border border-line px-1.5 py-0.5 text-xs hover:bg-surface3 disabled:opacity-40" disabled={order === 0} onclick={() => moveMerge(col.id, -1)} aria-label={t('sm.moveUp')} data-testid="sm-move-up-{col.id}">↑</button>
                  <button type="button" class="rounded-md border border-line px-1.5 py-0.5 text-xs hover:bg-surface3 disabled:opacity-40" disabled={order === mergeIds.length - 1} onclick={() => moveMerge(col.id, 1)} aria-label={t('sm.moveDown')} data-testid="sm-move-down-{col.id}">↓</button>
                {/if}
              </div>
            {/each}
          </div>
        </fieldset>

        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.separator')}</span>
            <input bind:value={separator} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-separator" />
            <span class="mt-1 flex flex-wrap gap-1">
              {#each DELIMITER_PRESETS as preset, i (i)}
                <button
                  type="button"
                  class="rounded-md border border-line bg-surface2 px-2 py-0.5 font-mono text-xs text-fg hover:bg-surface3"
                  onclick={() => (separator = preset)}
                  data-testid="sm-separator-preset-{i}"
                >{preset === ' ' ? '␣' : preset}</button>
              {/each}
              <button
                type="button"
                class="rounded-md border border-line bg-surface2 px-2 py-0.5 text-xs text-fg hover:bg-surface3"
                onclick={() => (separator = '\t')}
                data-testid="sm-separator-preset-tab"
              >{t('sm.tab')}</button>
            </span>
          </label>
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.newLabel')}</span>
            <input bind:value={newLabel} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-new-label" />
          </label>
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.prefix')}</span>
            <input bind:value={prefix} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-prefix" />
          </label>
          <label class="block text-sm text-fg">
            <span class="font-medium">{t('sm.suffix')}</span>
            <input bind:value={suffix} class="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" data-testid="sm-suffix" />
          </label>
          <label class="inline-flex items-center gap-1.5 text-sm text-fg">
            <input type="checkbox" bind:checked={skipEmpty} data-testid="sm-skip-empty" />
            {t('sm.skipEmpty')}
          </label>
          <label class="inline-flex items-center gap-1.5 text-sm text-fg">
            <input type="checkbox" bind:checked={trimValues} data-testid="sm-trim-values" />
            {t('sm.trimValues')}
          </label>
          <label class="inline-flex items-center gap-1.5 text-sm text-fg">
            <input type="checkbox" bind:checked={keepSources} data-testid="sm-keep-sources" />
            {t('sm.keepSources')}
          </label>
        </div>
      {/if}

      <div class="mt-4 rounded-lg bg-surface2 p-3" data-testid="sm-preview">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-sm font-medium text-fg">{t('sm.preview')}</h3>
          {#if preview && !preview.error}
            <span class="text-xs text-faint">{t('sm.affectedRows', { count: fc(preview.affected) })}</span>
          {/if}
        </div>
        {#if preview?.error}
          <p class="mt-1.5 text-sm text-warning" data-testid="sm-error">{preview.error}</p>
        {:else if preview}
          <div class="mt-1.5 space-y-1 font-mono text-xs text-fg">
            {#each sampleRows as row, ri (ri)}
              {@const afterValues = newColumnIds.map((id) => row[preview.dataset.columns.findIndex((c) => c.id === id)] ?? '').join(' | ')}
              <div class="truncate">
                {#if tab === 'split'}
                  <span class="text-muted">{dataset.rows[ri]?.[sourceIndex] ?? ''}</span>
                  <span class="text-faint"> → </span><span>{afterValues}</span>
                {:else}
                  <span class="text-muted">{mergeIndexes.map((ci) => dataset.rows[ri]?.[ci] ?? '').join(' + ')}</span>
                  <span class="text-faint"> → </span><span>{afterValues}</span>
                {/if}
              </div>
            {/each}
            {#if sampleRows.length === 0}
              <p class="font-sans text-sm text-muted">—</p>
            {/if}
          </div>
        {/if}
      </div>
    </div>

    <div class="flex justify-end gap-2 px-5 py-4">
      <button
        class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2"
        onclick={onClose}
        data-testid="sm-cancel"
      >
        {t('common.cancel')}
      </button>
      <button
        class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canApply}
        onclick={() => preview && onApply(preview.dataset)}
        data-testid="sm-apply"
      >
        {t('sm.apply')}
      </button>
    </div>
  </div>
</div>
