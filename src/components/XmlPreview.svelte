<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info, Loader2 } from 'lucide-svelte';
  import { formatCount } from '../lib/format';
  import type { XmlImportAdapter } from '../lib/formats/xml-adapter';
  import type { ImportResult, ImportSheetResult } from '../lib/formats/types';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    fileName: string;
    text: string;
    bytes?: ArrayBuffer;
    /** Lazily loaded by the parent so fast-xml-parser stays out of the main bundle. */
    adapter: XmlImportAdapter;
    onOpen: (payload: { sheets: ImportSheetResult[] }) => void;
    onBack: () => void;
  }
  let { fileName, text, bytes, adapter, onOpen, onBack }: Props = $props();

  /* ---- probe: record-element candidates ---- */
  let candidates = $state<string[]>([]);
  let counts = $state<Record<string, number>>({});
  let probeError = $state<string | null>(null);
  let probed = $state(false);
  /** undefined = automatic detection. */
  let recordChoice = $state<string | undefined>(undefined);

  $effect(() => {
    const fileBytes = bytes;
    const fileText = text;
    let cancelled = false;
    probed = false;
    probeError = null;
    (async () => {
      try {
        const probeBytes =
          fileBytes ?? (new TextEncoder().encode(fileText).buffer as ArrayBuffer);
        const result = await adapter.probe({ fileName: `${fileName}.xml`, bytes: probeBytes });
        if (cancelled) return;
        candidates = result.recordCandidates ?? [];
        counts = result.recordCandidateCounts ?? {};
      } catch (e) {
        if (cancelled) return;
        probeError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
        candidates = [];
      } finally {
        if (!cancelled) probed = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  /* ---- import options ---- */
  let attributePrefix = $state('@');
  let separatorText = $state('.');
  let maxDepth = $state(16);
  const separator = $derived(separatorText.length === 1 ? separatorText : '.');
  const effectivePrefix = $derived(
    attributePrefix.length >= 1 && attributePrefix.length <= 8 && !/[\s<>&"']/u.test(attributePrefix)
      ? attributePrefix
      : '@',
  );

  /* ---- parse with chosen options ---- */
  let parseResult = $state<ImportResult | null>(null);
  let parseError = $state<string | null>(null);
  let loading = $state(false);
  let parseSeq = 0;

  $effect(() => {
    const fileText = text;
    const chosenRecord = recordChoice;
    const sep = separator;
    const depth = maxDepth;
    const prefix = effectivePrefix;
    if (!probed) return;
    const seq = ++parseSeq;
    loading = true;
    parseError = null;
    (async () => {
      try {
        const result = await adapter.parse({
          fileName: `${fileName}.xml`,
          text: fileText,
          options: {
            ...(chosenRecord !== undefined ? { recordPath: chosenRecord } : {}),
            attributePrefix: prefix,
            separator: sep,
            maxDepth: depth,
          },
        });
        if (seq !== parseSeq) return;
        parseResult = result;
      } catch (e) {
        if (seq !== parseSeq) return;
        parseResult = null;
        parseError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
      } finally {
        if (seq === parseSeq) loading = false;
      }
    })();
  });

  const sheets = $derived(parseResult?.sheets ?? []);
  const sheet = $derived(sheets[0]);
  const canOpen = $derived(
    !loading && parseResult !== null && sheets.some((s) => s.labels.length > 0),
  );
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('preview.checkFile')}</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span>
      {#if sheet}
        {t('preview.detectedRest', {
          rows: formatCount(sheet.dataRows.length, getLocaleTag()),
          cols: formatCount(sheet.labels.length, getLocaleTag()),
        })}
      {/if}
    </p>
  </div>

  {#if probeError || parseError}
    <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
      <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
      <p class="mt-1">{parseError ?? probeError}</p>
    </div>
  {/if}

  <!-- Record element + import options -->
  <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <fieldset>
      <legend class="mb-2 font-medium text-fg">{t('xmlpreview.recordElement')}</legend>
      <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('xmlpreview.recordElement')}>
        <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {recordChoice === undefined ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
          <input
            type="radio"
            name="xml-record"
            checked={recordChoice === undefined}
            onchange={() => (recordChoice = undefined)}
            class="accent-accent"
            data-testid="xml-record-auto"
          />
          <span>{t('jsonpreview.auto')}</span>
        </label>
        {#each candidates as cand (cand)}
          <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-mono {recordChoice === cand ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
            <input
              type="radio"
              name="xml-record"
              checked={recordChoice === cand}
              onchange={() => (recordChoice = cand)}
              class="accent-accent"
              data-testid="xml-record-candidate"
            />
            <span>
              {cand === '' ? t('jsonpreview.root') : cand}
              <span class="text-xs text-faint">×{formatCount(counts[cand] ?? 0, getLocaleTag())}</span>
            </span>
          </label>
        {/each}
      </div>
    </fieldset>

    <div class="mt-4 flex flex-wrap items-end gap-4">
      <label class="text-sm text-fg">
        <span class="mb-1 block font-medium">{t('xmlpreview.attributePrefix')}</span>
        <input
          bind:value={attributePrefix}
          maxlength="8"
          class="w-20 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="xml-prefix-input"
          aria-label={t('xmlpreview.attributePrefix')}
        />
      </label>
      <label class="text-sm text-fg">
        <span class="mb-1 block font-medium">{t('jsonpreview.separator')}</span>
        <input
          bind:value={separatorText}
          maxlength="1"
          class="w-14 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="xml-separator-input"
          aria-label={t('jsonpreview.separator')}
        />
      </label>
      <label class="text-sm text-fg">
        <span class="mb-1 block font-medium">{t('jsonpreview.maxDepth')}</span>
        <input
          bind:value={maxDepth}
          type="number"
          min="0"
          max="64"
          class="w-20 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="xml-depth-input"
          aria-label={t('jsonpreview.maxDepth')}
        />
      </label>
      {#if loading}
        <span class="flex items-center gap-2 pb-2 text-sm text-muted" role="status">
          <Loader2 size={15} class="animate-spin" /> {t('jsonpreview.reading')}
        </span>
      {/if}
    </div>
  </div>

  {#if parseResult && parseResult.warnings.length > 0}
    <div class="mt-4 space-y-1 rounded-xl border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
      {#each parseResult.warnings as w (w)}
        <p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>
      {/each}
    </div>
  {/if}

  {#if sheet}
    <div class="mt-4 overflow-auto rounded-xl border border-line bg-surface shadow-pop">
      <table class="min-w-full border-collapse text-sm">
        <thead>
          <tr class="bg-surface2">
            <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
            {#each sheet.labels as label, i (i)}
              <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">{label}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each sheet.dataRows.slice(0, 8) as row, ri (ri)}
            <tr class={ri % 2 === 1 ? 'bg-surface2/60' : ''}>
              <td class="border-b border-line px-3 py-2 text-right text-xs text-faint">{ri + 1}</td>
              {#each row as cell, ci (ci)}
                <td class="max-w-56 truncate border-b border-line px-3 py-2 whitespace-nowrap text-fg" title={cell}>
                  {#if cell === ''}<span class="text-faint">—</span>{:else}{cell}{/if}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      {#if sheet.labels.length === 0}
        <p class="px-4 py-6 text-center text-sm text-muted">{t('jsonpreview.emptyDataset')}</p>
      {:else if sheet.dataRows.length > 8}
        <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: 8, total: formatCount(sheet.dataRows.length, getLocaleTag()) })}</p>
      {/if}
    </div>
  {/if}

  <div class="mt-6 flex items-center justify-between">
    <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onBack}>{t('common.back')}</button>
    <button
      class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={!canOpen}
      onclick={() => onOpen({ sheets })}
      data-testid="open-editor-xml"
    >
      {t('preview.openInEditor')} <ArrowRight size={16} />
    </button>
  </div>
</div>
