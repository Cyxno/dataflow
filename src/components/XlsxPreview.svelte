<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info, Loader2 } from 'lucide-svelte';
  import { guessHasHeader, splitHeader } from '../lib/csv';
  import {
    LARGE_WORKBOOK_CELLS,
    type ParsedSheet,
    type ParsedWorkbook,
    type XlsxSheetInfo,
  } from '../lib/xlsx-import';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    fileName: string;
    sheets: XlsxSheetInfo[];
    loadSheet: (target: string) => Promise<ParsedSheet>;
    loadAllSheets: (onProgress: (done: number, total: number, currentName: string) => void) => Promise<ParsedWorkbook>;
    onOpenSingle: (payload: { labels: string[]; dataRows: string[][]; sheetName: string }) => void;
    onOpenAll: (payload: {
      sheets: { sheetName: string; labels: string[]; dataRows: string[][] }[];
      failedSheets: string[];
    }) => void;
    onBack: () => void;
  }
  let { fileName, sheets, loadSheet, loadAllSheets, onOpenSingle, onOpenAll, onBack }: Props = $props();

  let mode = $state<'all' | 'single'>(sheets.length > 1 ? 'all' : 'single');
  let hasHeader = $state(true);

  /* ---- single-sheet preview ---- */
  let target = $state(sheets[0]?.target ?? '');
  let parsed = $state<ParsedSheet | null>(null);
  let loading = $state(true);
  let loadError = $state<string | null>(null);

  $effect(() => {
    if (mode !== 'single') return;
    const targetValue = target;
    loading = true;
    loadError = null;
    parsed = null;
    loadSheet(targetValue)
      .then((p) => {
        parsed = p;
        hasHeader = guessHasHeader(p.rows);
      })
      .catch((e: unknown) => {
        loadError = e instanceof Error ? e.message : t('xlsx.worksheetUnreadable');
      })
      .finally(() => (loading = false));
  });

  const singleSplit = $derived.by(() => {
    if (!parsed) return { labels: [] as string[], dataRows: [] as string[][] };
    return splitHeader(parsed.rows, hasHeader);
  });

  /* ---- all-sheets import ---- */
  let allStatus = $state<'idle' | 'loading' | 'done' | 'error'>('idle');
  let allProgress = $state<{ done: number; total: number; current: string } | null>(null);
  let allResult = $state<ParsedWorkbook | null>(null);
  let allError = $state<string | null>(null);

  async function readAll() {
    allStatus = 'loading';
    allError = null;
    allResult = null;
    try {
      const result = await loadAllSheets((done, total, current) => {
        allProgress = { done, total, current };
      });
      allResult = result;
      allStatus = 'done';
      if (result.sheets.length > 0) {
        const first = result.sheets[0]!;
        hasHeader = guessHasHeader(first.parsed.rows);
      }
    } catch (e) {
      allStatus = 'error';
      allError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
    }
  }

  const allFormulaCells = $derived(
    allResult ? allResult.sheets.reduce((s, sh) => s + sh.parsed.formulaCells, 0) : 0,
  );
  const allLarge = $derived(allResult !== null && allResult.totalCells > LARGE_WORKBOOK_CELLS);

  function openAll() {
    if (!allResult) return;
    onOpenAll({
      // Header detection is per-sheet: sheets differ (a 1-row sheet would
      // otherwise lose its only row to a shared "has header" guess).
      sheets: allResult.sheets.map((sh) => {
        const split = splitHeader(sh.parsed.rows, guessHasHeader(sh.parsed.rows));
        return { sheetName: sh.name, labels: split.labels, dataRows: split.dataRows };
      }),
      failedSheets: allResult.errors.map((e) => e.name),
    });
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('xlsx.checkExcel')}</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span> {t('xlsx.sheetsFound', { count: formatCount(sheets.length, getLocaleTag()) })}
    </p>
  </div>

  {#if sheets.length > 1}
    <div class="mt-6 flex flex-wrap gap-2" role="radiogroup" aria-label={t('xlsx.importMode')}>
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {mode === 'all' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (mode = 'all')}
        role="radio"
        aria-checked={mode === 'all'}
        data-testid="import-mode-all"
      >
        {t('xlsx.importAll')}
      </button>
      <button
        class="rounded-lg border px-4 py-2 text-sm font-medium {mode === 'single' ? 'border-accent bg-accentsoft text-fg' : 'border-line bg-surface text-muted hover:text-fg'}"
        onclick={() => (mode = 'single')}
        role="radio"
        aria-checked={mode === 'single'}
        data-testid="import-mode-single"
      >
        {t('xlsx.importSingle')}
      </button>
    </div>
  {/if}

  {#if mode === 'single'}
    {#if loadError}
      <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
        <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('xlsx.worksheetUnreadable')}</p>
        <p class="mt-1">{loadError}</p>
      </div>
    {/if}

    {#if parsed && (parsed.formulaCells > 0 || parsed.errorCells > 0)}
      <div class="mt-4 space-y-1 rounded-xl border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
        {#if parsed.formulaCells > 0}
          <p class="flex gap-2">
            <Info size={15} class="mt-0.5 shrink-0" />
            <span>
              {t('xlsx.formulaNote', { count: formatCount(parsed.formulaCells, getLocaleTag()) })}
              {#if parsed.formulaWithoutValue > 0}
                {t('xlsx.formulaNoValue', { count: formatCount(parsed.formulaWithoutValue, getLocaleTag()) })}
              {/if}
            </span>
          </p>
        {/if}
        {#if parsed.errorCells > 0}
          <p class="flex gap-2">
            <Info size={15} class="mt-0.5 shrink-0" />
            <span>{t('xlsx.errorCells', { count: formatCount(parsed.errorCells, getLocaleTag()) })}</span>
          </p>
        {/if}
      </div>
    {/if}

    <div class="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-4 shadow-pop">
      <label class="text-sm">
        <span class="mb-1 block font-medium text-fg">{t('xlsx.worksheetLabel')}</span>
        <select bind:value={target} class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="sheet-select">
          {#each sheets as s (s.target)}
            <option value={s.target}>{s.name}</option>
          {/each}
        </select>
      </label>
      <label class="flex cursor-pointer items-center gap-2 pb-2 text-sm text-fg">
        <input type="checkbox" bind:checked={hasHeader} class="h-4 w-4 accent-accent" />
        {t('preview.hasHeader')}
      </label>
    </div>

    {#if loading}
      <div class="mt-4 rounded-xl border border-line bg-surface px-4 py-10 text-center text-sm text-muted shadow-pop">
        {t('xlsx.reading')}
      </div>
    {:else if parsed}
      <div class="mt-4 overflow-auto rounded-xl border border-line bg-surface shadow-pop">
        <table class="min-w-full border-collapse text-sm">
          <thead>
            <tr class="bg-surface2">
              <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
              {#each singleSplit.labels as label, i (i)}
                <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">
                  {hasHeader ? label : t('preview.columnN', { n: i + 1 })}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each singleSplit.dataRows.slice(0, 8) as row, ri (ri)}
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
        {#if singleSplit.dataRows.length > 8}
          <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: 8, total: formatCount(singleSplit.dataRows.length, getLocaleTag()) })}</p>
        {/if}
        {#if singleSplit.dataRows.length === 0}
          <p class="px-4 py-6 text-center text-sm text-muted">{t('xlsx.emptySheet')}</p>
        {/if}
      </div>
    {/if}

    <div class="mt-6 flex items-center justify-between">
      <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onBack}>{t('common.back')}</button>
      <button
        class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!parsed || loading || singleSplit.dataRows.length === 0}
        onclick={() =>
          onOpenSingle({
            labels: singleSplit.labels,
            dataRows: singleSplit.dataRows,
            sheetName: sheets.find((s) => s.target === target)?.name ?? 'Sheet',
          })}
        data-testid="open-editor-xlsx"
      >
        {t('preview.openInEditor')} <ArrowRight size={16} />
      </button>
    </div>
  {:else}
    <!-- Import-all flow -->
    <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
      <p class="text-sm leading-relaxed text-muted">
        {t('xlsx.allIntro')}
      </p>

      {#if allStatus === 'idle'}
        <button
          class="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90"
          onclick={readAll}
          data-testid="xlsx-read-all"
        >
          {t('xlsx.readAll', { count: formatCount(sheets.length, getLocaleTag()) })}
        </button>
      {:else if allStatus === 'loading'}
        <div class="mt-4" data-testid="xlsx-import-progress">
          <div class="h-2 overflow-hidden rounded-full bg-surface3">
            <div
              class="h-full bg-accent transition-[width] duration-200"
              style="width: {allProgress && allProgress.total > 0 ? Math.round((allProgress.done / allProgress.total) * 100) : 0}%"
            ></div>
          </div>
          <p class="mt-2 flex items-center gap-2 text-sm text-muted">
            <Loader2 size={15} class="animate-spin" />
            {t('xlsx.readingSheet', { name: allProgress?.current ?? '', done: (allProgress?.done ?? 0) + 1, total: allProgress?.total ?? sheets.length })}
          </p>
        </div>
      {:else if allStatus === 'error'}
        <div class="mt-4 rounded-lg border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
          <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} /> {t('xlsx.workbookUnreadable')}</p>
          <p class="mt-1">{allError}</p>
        </div>
      {/if}

      {#if allStatus === 'done' && allResult}
        <div class="mt-4 space-y-3">
          {#if allLarge}
            <div class="flex gap-2 rounded-lg border border-warning/40 bg-warningsoft px-3 py-2.5 text-sm text-warning" role="status" data-testid="xlsx-large-warning">
              <AlertTriangle size={15} class="mt-0.5 shrink-0" />
              <p>
                {t('xlsx.largeWarning', { cells: formatCount(allResult.totalCells, getLocaleTag()) })}
              </p>
            </div>
          {/if}
          {#if allFormulaCells > 0}
            <div class="flex gap-2 rounded-lg border border-warning/40 bg-warningsoft px-3 py-2.5 text-sm text-warning" role="status">
              <Info size={15} class="mt-0.5 shrink-0" />
              <p>
                {t('xlsx.formulasFound', { count: formatCount(allFormulaCells, getLocaleTag()) })}
              </p>
            </div>
          {/if}
          {#each allResult.errors as e (e.target)}
            <div class="flex gap-2 rounded-lg border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
              <AlertTriangle size={15} class="mt-0.5 shrink-0" />
              <p>{t('xlsx.sheetSkipped', { name: e.name, message: e.message })}</p>
            </div>
          {/each}

          <ul class="divide-y divide-line rounded-lg border border-line" data-testid="xlsx-sheet-list">
            {#each allResult.sheets as sh (sh.target)}
              {@const split = splitHeader(sh.parsed.rows, guessHasHeader(sh.parsed.rows))}
              <li class="flex items-center justify-between px-3 py-2 text-sm">
                <span class="font-medium text-fg">{sh.name}</span>
                <span class="text-xs text-muted">
                  {#if sh.parsed.rows.length === 0}
                    {t('xlsx.empty')}
                  {:else}
                    {t('home.rows', { count: formatCount(split.dataRows.length, getLocaleTag()) })} · {t('home.columns', { count: formatCount(split.labels.length, getLocaleTag()) })}
                    {#if sh.parsed.formulaCells > 0}{t('xlsx.formulasSuffix', { count: formatCount(sh.parsed.formulaCells, getLocaleTag()) })}{/if}
                  {/if}
                </span>
              </li>
            {/each}
          </ul>

          <div class="flex items-center justify-between pt-1">
            <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onBack}>{t('common.back')}</button>
            <button
              class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={allResult.sheets.length === 0}
              onclick={openAll}
              data-testid="open-workbook-all"
            >
              {t('xlsx.openWorkbook')} <ArrowRight size={16} />
            </button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>
