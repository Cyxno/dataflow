<script lang="ts">
  import { AlertTriangle, Loader2 } from 'lucide-svelte';
  import ModalShell from './ui/ModalShell.svelte';
  import Button from './ui/Button.svelte';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';
  import type { PreviewModel } from '../lib/preview';
  import Badge from './ui/Badge.svelte';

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

  // Focus management: ModalShell (paneelfocus + restore zoals voorheen; Fase 3).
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

<ModalShell
  open={true}
  title={model?.title ?? t('preview.loading')}
  onClose={onCancel}
  size="lg"
  initialFocus="panel"
  stopEscape
  testId="preview-dialog"
>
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
              <Badge tone="success">+ {t('preview.addedColumn')}: {label}</Badge>
            {/each}
            {#each model.removedColumns as label (label)}
              <Badge tone="danger">− {t('preview.removedColumn')}: {label}</Badge>
            {/each}
            {#each model.changedColumns as label (label)}
              <Badge tone="warning">~ {t('preview.changedColumn')}: {label}</Badge>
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
          <div class="mt-3 overflow-x-auto rounded-control border border-line" data-testid="preview-table">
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
  {#snippet footer()}
    <Button variant="secondary" onclick={onCancel} data-testid="preview-cancel">
      {t('common.cancel')}
    </Button>
    <Button variant="primary" disabled={!canApply} onclick={onApply} data-testid="preview-apply">
      {applyLabel ?? t('preview.applyDefault')}
    </Button>
  {/snippet}
</ModalShell>
