<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info, Loader2 } from 'lucide-svelte';
  import { formatCount } from '../lib/format';
  import { JsonImportAdapter } from '../lib/formats/json-adapter';
  import type { ArrayHandling } from '../lib/formats/flatten';
  import type { ImportResult, ImportSheetResult } from '../lib/formats/types';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    fileName: string;
    text: string;
    bytes?: ArrayBuffer;
    onOpen: (payload: { sheets: ImportSheetResult[] }) => void;
    onBack: () => void;
  }
  let { fileName, text, bytes, onOpen, onBack }: Props = $props();

  const adapter = new JsonImportAdapter();

  /* ---- structure probe (candidates) ---- */
  let candidates = $state<string[]>([]);
  let probeError = $state<string | null>(null);
  let probed = $state(false);
  /** undefined = automatic (root array / `data` preference). */
  let rootChoice = $state<string | undefined>(undefined);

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
        const result = await adapter.probe({ fileName: `${fileName}.json`, bytes: probeBytes });
        if (cancelled) return;
        candidates = result.recordCandidates ?? [''];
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

  /* ---- parse options ---- */
  let separatorText = $state('.');
  let maxDepth = $state(16);
  let arrayHandling = $state<ArrayHandling>('json-string');
  const separator = $derived(separatorText.length === 1 ? separatorText : '.');

  /* ---- parse with chosen options ---- */
  let parseResult = $state<ImportResult | null>(null);
  let parseError = $state<string | null>(null);
  let loading = $state(false);
  let parseSeq = 0;

  $effect(() => {
    // Re-run whenever the file or any option changes.
    const fileText = text;
    const chosenRoot = rootChoice;
    const sep = separator;
    const depth = maxDepth;
    const handling = arrayHandling;
    const ready = probed;
    if (!ready) return;
    const seq = ++parseSeq;
    loading = true;
    parseError = null;
    (async () => {
      try {
        const result = await adapter.parse({
          fileName: `${fileName}.json`,
          text: fileText,
          options: {
            ...(chosenRoot !== undefined ? { rootPath: chosenRoot } : {}),
            separator: sep,
            maxDepth: depth,
            arrayHandling: handling,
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
  const canOpen = $derived(
    !loading && parseResult !== null && sheets.some((s) => s.labels.length > 0),
  );
  const firstSheet = $derived(sheets[0]);
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('preview.checkFile')}</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span>
      {#if firstSheet}
        {t('preview.detectedRest', {
          rows: formatCount(firstSheet.dataRows.length, getLocaleTag()),
          cols: formatCount(firstSheet.labels.length, getLocaleTag()),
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

  <!-- Structure + flattening options -->
  <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <fieldset>
      <legend class="mb-2 font-medium text-fg">{t('jsonpreview.structure')}</legend>
      <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={t('jsonpreview.structure')}>
        <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm {rootChoice === undefined ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
          <input
            type="radio"
            name="json-root"
            checked={rootChoice === undefined}
            onchange={() => (rootChoice = undefined)}
            class="accent-accent"
            data-testid="json-root-auto"
          />
          <span>{t('jsonpreview.auto')}</span>
        </label>
        {#each candidates as cand (cand)}
          <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-mono {rootChoice === cand ? 'border-accent bg-accentsoft text-fg' : 'border-line text-muted hover:text-fg'}">
            <input
              type="radio"
              name="json-root"
              checked={rootChoice === cand}
              onchange={() => (rootChoice = cand)}
              class="accent-accent"
              data-testid="json-root-candidate"
            />
            <span>{cand === '' ? t('jsonpreview.root') : cand}</span>
          </label>
        {/each}
      </div>
    </fieldset>

    <div class="mt-4 flex flex-wrap items-end gap-4">
      <label class="text-sm text-fg">
        <span class="mb-1 block font-medium">{t('jsonpreview.separator')}</span>
        <input
          bind:value={separatorText}
          maxlength="1"
          class="w-14 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="json-separator-input"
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
          data-testid="json-depth-input"
          aria-label={t('jsonpreview.maxDepth')}
        />
      </label>
      <label class="text-sm text-fg">
        <span class="mb-1 block font-medium">{t('jsonpreview.arrayHandling')}</span>
        <select
          bind:value={arrayHandling}
          class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
          data-testid="json-array-select"
        >
          <option value="json-string">{t('jsonpreview.arrayJsonString')}</option>
          <option value="expand-safe">{t('jsonpreview.arrayExpand')}</option>
          <option value="separate-sheet">{t('jsonpreview.arraySeparate')}</option>
        </select>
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

  <!-- Per-sheet previews -->
  {#each sheets as sheet (sheet.name + sheet.labels.length)}
    {@const previewRows = sheet.dataRows.slice(0, 8)}
    <div class="mt-4">
      <p class="mb-2 text-sm text-muted">
        <span class="font-medium text-fg">{sheet.name}</span>
        · {t('home.rows', { count: formatCount(sheet.dataRows.length, getLocaleTag()) })}
        · {t('home.columns', { count: formatCount(sheet.labels.length, getLocaleTag()) })}
      </p>
      <div class="overflow-auto rounded-xl border border-line bg-surface shadow-pop">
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
            {#each previewRows as row, ri (ri)}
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
        {:else if sheet.dataRows.length > previewRows.length}
          <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: previewRows.length, total: formatCount(sheet.dataRows.length, getLocaleTag()) })}</p>
        {/if}
      </div>
    </div>
  {/each}

  <div class="mt-6 flex items-center justify-between">
    <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onBack}>{t('common.back')}</button>
    <button
      class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={!canOpen}
      onclick={() => onOpen({ sheets })}
      data-testid="open-editor-json"
    >
      {t('preview.openInEditor')} <ArrowRight size={16} />
    </button>
  </div>
</div>
