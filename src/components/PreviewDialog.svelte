<script lang="ts">
  import { onMount } from 'svelte';
  import { AlertTriangle, Loader2, X } from 'lucide-svelte';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';
  import type { PreviewModel } from '../lib/preview';

  interface Props {
    /** Presentation-only model from buildPreviewModel; this dialog never mutates data. */
    model: PreviewModel | null;
    loading?: boolean;
    /** Defaults to t('preview.applyDefault'). */
    applyLabel?: string;
    onCancel: () => void;
    onApply: () => void;
  }
  let { model, loading = false, applyLabel, onCancel, onApply }: Props = $props();

  const fc = (n: number) => formatCount(n, getLocaleTag());

  // Focus management (Fase 7): move focus into the dialog on open and
  // restore it to the previously focused element on close.
  let panelEl = $state<HTMLDivElement | null>(null);
  onMount(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelEl?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  });
  const hasError = $derived(model?.warnings.some((w) => w.level === 'error') ?? false);
  const canApply = $derived(!loading && model !== null && !hasError);
  const summaryParts = $derived.by(() => {
    if (!model) return [] as string[];
    const parts: string[] = [];
    if (model.addedRows > 0) parts.push(t('preview.addedRows', { count: fc(model.addedRows) }));
    if (model.removedRows > 0) parts.push(t('preview.removedRows', { count: fc(model.removedRows) }));
    if (model.rowIdentity === 'aligned' && model.changedRows > 0) {
      parts.push(t('preview.changedRows', { count: fc(model.changedRows) }));
    }
    if (model.rowIdentity === 'aligned' && model.changedCells > 0) {
      parts.push(t('preview.changedCells', { count: fc(model.changedCells) }));
    }
    return parts;
  });
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
  role="presentation"
  onclick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
  onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
  data-testid="preview-dialog"
>
  <div
    bind:this={panelEl}
    tabindex="-1"
    class="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in outline-none"
    role="dialog"
    aria-modal="true"
    aria-label={model?.title ?? t('preview.before')}
  >
    <div class="flex items-center justify-between px-5 pt-4 pb-1">
      <h2 class="text-base font-semibold text-fg">{model?.title ?? t('preview.loading')}</h2>
      <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onCancel} aria-label={t('common.close')}>
        <X size={17} />
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
      {#if loading}
        <p class="flex items-center gap-2 py-8 text-sm text-muted" data-testid="preview-loading">
          <Loader2 size={16} class="animate-spin" /> {t('preview.loading')}
        </p>
      {:else if !model}
        <p class="py-8 text-sm text-muted" data-testid="preview-empty">{t('preview.empty')}</p>
      {:else}
        {#if model.description}
          <p class="text-sm leading-relaxed text-muted">{model.description}</p>
        {/if}

        <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg" data-testid="preview-summary">
          <span>
            <span class="text-faint">{t('preview.before')}:</span> {fc(model.inputRows)} × {fc(model.inputColumns)}
            <span class="text-faint">→</span>
            <span class="text-faint">{t('preview.after')}:</span> {fc(model.outputRows)} × {fc(model.outputColumns)}
          </span>
          {#each summaryParts as part (part)}
            <span class="text-muted">{part}</span>
          {/each}
        </div>

        {#if model.addedColumns.length > 0 || model.removedColumns.length > 0 || model.changedColumns.length > 0}
          <div class="mt-2 flex flex-wrap gap-1.5" data-testid="preview-column-changes">
            {#each model.addedColumns as label (label)}
              <span class="rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">+ {t('preview.addedColumn')}: {label}</span>
            {/each}
            {#each model.removedColumns as label (label)}
              <span class="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">− {t('preview.removedColumn')}: {label}</span>
            {/each}
            {#each model.changedColumns as label (label)}
              <span class="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">~ {t('preview.changedColumn')}: {label}</span>
            {/each}
          </div>
        {/if}

        {#if model.warnings.length > 0}
          <div class="mt-2 space-y-1" data-testid="preview-warnings">
            {#each model.warnings as warning, wi (wi)}
              <p class="flex items-center gap-1.5 text-xs {warning.level === 'error' ? 'font-medium text-danger' : 'text-warning'}">
                <AlertTriangle size={12} /> {warning.message}
              </p>
            {/each}
          </div>
        {/if}

        {#if model.rowIdentity === 'opaque'}
          <p class="mt-2 text-xs text-faint" data-testid="preview-opaque-note">{t('preview.opaqueNote')}</p>
        {/if}

        {#if model.sample.length > 0}
          <div class="mt-3 overflow-x-auto rounded-lg border border-line" data-testid="preview-table">
            <table class="min-w-full border-collapse text-sm">
              <thead>
                <tr class="bg-surface2">
                  <th class="px-3 py-2 text-right text-xs font-medium text-faint">#</th>
                  {#each model.outputLabels as label, ci (ci)}
                    <th class="px-3 py-2 text-left text-xs font-semibold whitespace-nowrap text-fg">{label}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each model.sample as row (row.index)}
                  <tr class="border-t border-line/60">
                    <td class="px-3 py-1.5 text-right text-xs text-faint">{row.index + 1}</td>
                    {#each row.after as cell, ci (ci)}
                      <td class="max-w-56 px-3 py-1.5 whitespace-nowrap text-fg {row.changed[ci] ? 'bg-accentsoft/60' : ''}">
                        {#if row.before && row.changed[ci]}
                          <span class="block truncate text-xs text-faint line-through">{row.before[ci] ?? ''}</span>
                          <span class="block truncate font-medium">{cell}</span>
                        {:else}
                          <span class="block truncate">{cell}</span>
                        {/if}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}

        {#if model.sampleTruncated}
          <p class="mt-2 text-xs text-faint" data-testid="preview-sample-note">{t('preview.sampleNote')}</p>
        {/if}
      {/if}
    </div>

    <div class="flex justify-end gap-2 px-5 py-4">
      <button
        class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2"
        onclick={onCancel}
        data-testid="preview-cancel"
      >
        {t('common.cancel')}
      </button>
      <button
        class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canApply}
        onclick={onApply}
        data-testid="preview-apply"
      >
        {applyLabel ?? t('preview.applyDefault')}
      </button>
    </div>
  </div>
</div>
