<script lang="ts">
  // Fase 6 deviation (documented): this dialog intentionally does NOT use the
  // generic PreviewDialog. Its preview is interactive — per-group survivor
  // selection and coalescing choices are live state the generic
  // before/after table cannot express. Summary counts still come from the
  // shared preview core (diffDatasets removedRows), and apply remains one
  // undo step via the parent handler.
  import { onMount, untrack } from 'svelte';
  import { X } from 'lucide-svelte';
  import {
    applyDuplicateRemoval,
    findDuplicateGroups,
    type DuplicateReport,
  } from '../lib/duplicates';
  import { diffDatasets } from '../lib/preview';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';
  import type { Dataset } from '../lib/types';

  const GROUPS_SHOWN = 20;

  interface Props {
    dataset: Dataset;
    onClose: () => void;
    /** Receives the previewed result; the parent applies it under one undo snapshot. */
    onApply: (next: Dataset, removedCount: number) => void;
  }
  let { dataset, onClose, onApply }: Props = $props();

  const fc = (n: number) => formatCount(n, getLocaleTag());
  // Focus management (Fase 7): focus into the dialog on open, restore on close.
  let panelEl = <HTMLDivElement | null>(null);
  onMount(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelEl?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  });


  // Initial key = first column; the dialog remounts on every open ({#if} in Editor).
  let selectedKeys = $state<string[]>(untrack(() => (dataset.columns[0] ? [dataset.columns[0].id] : [])));
  let caseInsensitive = $state(true);
  let normalizeWhitespace = $state(false);
  let normalizeText = $state(false);
  let emptyKey = $state<'exclude' | 'group'>('exclude');
  let keep = $state<'first' | 'last'>('first');
  let mergeMissing = $state(false);
  let survivorChoices = $state<Record<number, number>>({});

  function toggleKey(id: string) {
    selectedKeys = selectedKeys.includes(id)
      ? selectedKeys.filter((k) => k !== id)
      : [...selectedKeys, id];
  }

  const report: DuplicateReport | null = $derived.by(() => {
    if (selectedKeys.length === 0) return null;
    try {
      return findDuplicateGroups(dataset, {
        keyColumnIds: selectedKeys,
        caseSensitive: !caseInsensitive,
        normalizeWhitespace,
        normalizeText,
        emptyKey,
      });
    } catch {
      return null;
    }
  });

  /** Valid survivor choices only; stale picks (after option changes) fall back to keep-setting. */
  const survivors = $derived.by(() => {
    const map = new Map<number, number>();
    if (report) {
      report.groups.forEach((g, ordinal) => {
        const choice = survivorChoices[ordinal];
        if (choice !== undefined && g.rowIndexes.includes(choice)) map.set(ordinal, choice);
      });
    }
    return map;
  });

  const preview = $derived.by(() => {
    if (!report) return null;
    try {
      const result = applyDuplicateRemoval(dataset, report, {
        keep,
        survivors,
        mergeMissingValues: mergeMissing,
      });
      return { result, diff: diffDatasets(dataset, result.dataset, { sampleCap: 0 }) };
    } catch {
      return null;
    }
  });

  function survivorFor(ordinal: number, rowIndexes: number[]): number {
    const chosen = survivors.get(ordinal);
    if (chosen !== undefined) return chosen;
    return keep === 'last' ? rowIndexes[rowIndexes.length - 1]! : rowIndexes[0]!;
  }

  const shownGroups = $derived(report ? report.groups.slice(0, GROUPS_SHOWN) : []);
  const canApply = $derived(report !== null && preview !== null && preview.result.removedIndexes.length > 0);
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
  role="presentation"
  onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}
  onkeydown={(e) => e.key === 'Escape' && onClose()}
  data-testid="dup-dialog"
>
  <div
    bind:this={panelEl}
    tabindex="-1"
    class="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in outline-none"
    role="dialog"
    aria-modal="true"
    aria-label={t('dup.title')}
  >
    <div class="flex items-center justify-between px-5 pt-4 pb-1">
      <h2 class="text-base font-semibold text-fg">{t('dup.title')}</h2>
      <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
        <X size={17} />
      </button>
    </div>
    <p class="px-5 text-sm leading-relaxed text-muted">{t('dup.intro')}</p>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
      <fieldset>
        <legend class="text-sm font-medium text-fg">{t('dup.keyColumns')}</legend>
        <div class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {#each dataset.columns as col (col.id)}
            <label class="inline-flex items-center gap-1.5 text-sm text-fg">
              <input
                type="checkbox"
                checked={selectedKeys.includes(col.id)}
                onchange={() => toggleKey(col.id)}
                data-testid="dup-key-{col.id}"
              />
              {col.label}
            </label>
          {/each}
        </div>
        {#if selectedKeys.length === 0}
          <p class="mt-1.5 text-sm text-warning" data-testid="dup-pick-key">{t('dup.pickKey')}</p>
        {/if}
      </fieldset>

      <div class="mt-4 grid gap-1.5 text-sm text-fg sm:grid-cols-2">
        <label class="inline-flex items-center gap-1.5">
          <input type="checkbox" bind:checked={caseInsensitive} data-testid="dup-case-insensitive" />
          {t('dup.caseInsensitive')}
        </label>
        <label class="inline-flex items-center gap-1.5">
          <input type="checkbox" bind:checked={normalizeWhitespace} data-testid="dup-normalize-whitespace" />
          {t('dup.normalizeWhitespace')}
        </label>
        <label class="inline-flex items-center gap-1.5">
          <input type="checkbox" bind:checked={normalizeText} data-testid="dup-normalize-text" />
          {t('dup.normalizeText')}
        </label>
        <label class="inline-flex items-center gap-1.5">
          <input type="checkbox" bind:checked={mergeMissing} data-testid="dup-merge-missing" />
          {t('dup.mergeMissing')}
        </label>
      </div>
      <p class="mt-1 text-xs text-faint">{t('dup.mergeMissingHint')}</p>

      <div class="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg">
        <label class="inline-flex items-center gap-1.5">
          {t('dup.emptyKeys')}:
          <select bind:value={emptyKey} class="rounded-lg border border-line bg-surface px-2 py-1 text-sm" data-testid="dup-empty-key">
            <option value="exclude">{t('dup.emptyExclude')}</option>
            <option value="group">{t('dup.emptyGroup')}</option>
          </select>
        </label>
        <span class="inline-flex items-center gap-2">
          {t('dup.keep')}:
          <label class="inline-flex items-center gap-1">
            <input type="radio" name="dup-keep" value="first" bind:group={keep} data-testid="dup-keep-first" />
            {t('dup.keepFirst')}
          </label>
          <label class="inline-flex items-center gap-1">
            <input type="radio" name="dup-keep" value="last" bind:group={keep} data-testid="dup-keep-last" />
            {t('dup.keepLast')}
          </label>
        </span>
      </div>

      {#if report}
        <div class="mt-4 rounded-lg bg-surface2 p-3 text-sm text-fg" data-testid="dup-summary">
          <span class="font-medium">{t('dup.summaryGroups', { count: fc(report.groups.length) })}</span>
          {#if preview}
            · {t('dup.summaryRemove', { count: fc(preview.diff.removedRows) })}
          {/if}
          {#if report.excludedEmptyRows > 0}
            · {t('dup.summaryExcluded', { count: fc(report.excludedEmptyRows) })}
          {/if}
        </div>

        {#if report.groups.length === 0}
          <p class="mt-3 text-sm text-muted" data-testid="dup-none">{t('dup.none')}</p>
        {:else}
          <div class="mt-3 space-y-3">
            {#each shownGroups as group, ordinal (ordinal)}
              {@const survivor = survivorFor(ordinal, group.rowIndexes)}
              <div class="rounded-lg border border-line p-3" data-testid="dup-group-{ordinal}">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="text-sm font-medium text-fg">
                    {t('dup.groupTitle', { index: ordinal + 1 })}
                    <span class="font-normal text-faint">({t('dup.rowsInGroup', { count: fc(group.rowIndexes.length) })})</span>
                  </h3>
                  <span class="truncate text-xs text-faint">{group.key.join(' · ')}</span>
                </div>
                <div class="mt-1.5 space-y-1">
                  {#each group.rowIndexes as rowIndex (rowIndex)}
                    <label class="flex items-center gap-2 rounded-md px-2 py-1 text-sm {rowIndex === survivor ? 'bg-accentsoft/60 text-fg' : 'text-muted hover:bg-surface2'}">
                      <input
                        type="radio"
                        name="dup-survivor-{ordinal}"
                        checked={rowIndex === survivor}
                        onchange={() => { survivorChoices = { ...survivorChoices, [ordinal]: rowIndex }; }}
                        aria-label={t('dup.survivorAria', { row: fc(rowIndex + 1) })}
                        data-testid="dup-survivor-{ordinal}-{rowIndex}"
                      />
                      <span class="shrink-0 text-xs text-faint">{t('dup.rowLabel', { number: fc(rowIndex + 1) })}</span>
                      <span class="truncate">
                        {dataset.columns.map((c, ci) => dataset.rows[rowIndex]?.[ci] ?? '').filter((v) => v !== '').join(' · ')}
                      </span>
                      {#if rowIndex === survivor}
                        <span class="ml-auto shrink-0 rounded-full bg-accentsoft px-2 py-0.5 text-xs font-medium text-accent">{t('dup.kept')}</span>
                      {/if}
                    </label>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          {#if report.groups.length > GROUPS_SHOWN}
            <p class="mt-2 text-xs text-faint">
              {t('dup.showingGroups', { shown: fc(shownGroups.length), total: fc(report.groups.length) })}
            </p>
          {/if}
        {/if}
      {/if}
    </div>

    <div class="flex justify-end gap-2 px-5 py-4">
      <button
        class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2"
        onclick={onClose}
      >
        {t('common.cancel')}
      </button>
      <button
        class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canApply}
        onclick={() => preview && onApply(preview.result.dataset, preview.result.removedIndexes.length)}
        data-testid="dup-apply"
      >
        {t('dup.apply')}
      </button>
    </div>
  </div>
</div>
