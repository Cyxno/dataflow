<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info } from 'lucide-svelte';
  import { guessHasHeader, splitHeader } from '../lib/csv';
  import type { ParsedSheet, XlsxSheetInfo } from '../lib/xlsx-import';
  import { formatCount } from '../lib/format';

  interface Props {
    fileName: string;
    sheets: XlsxSheetInfo[];
    loadSheet: (target: string) => Promise<ParsedSheet>;
    onOpen: (payload: { labels: string[]; dataRows: string[][]; sheetName: string }) => void;
    onBack: () => void;
  }
  let { fileName, sheets, loadSheet, onOpen, onBack }: Props = $props();

  let target = $state(sheets[0]?.target ?? '');
  let parsed = $state<ParsedSheet | null>(null);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let hasHeader = $state(true);

  $effect(() => {
    const t = target;
    loading = true;
    loadError = null;
    parsed = null;
    loadSheet(t)
      .then((p) => {
        parsed = p;
        hasHeader = guessHasHeader(p.rows);
      })
      .catch((e: unknown) => {
        loadError = e instanceof Error ? e.message : 'This worksheet could not be read.';
      })
      .finally(() => (loading = false));
  });

  const { labels, dataRows } = $derived.by(() => {
    if (!parsed) return { labels: [] as string[], dataRows: [] as string[][] };
    return splitHeader(parsed.rows, hasHeader);
  });
  const previewRows = $derived(dataRows.slice(0, 8));
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> Choose a different file
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">Check your Excel file</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span>
      {#if parsed}— {formatCount(dataRows.length)} rows, {labels.length} columns in this worksheet.{/if}
    </p>
  </div>

  {#if loadError}
    <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
      <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> This worksheet could not be read</p>
      <p class="mt-1">{loadError}</p>
    </div>
  {/if}

  {#if parsed && (parsed.formulaCells > 0 || parsed.errorCells > 0)}
    <div class="mt-4 space-y-1 rounded-xl border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
      {#if parsed.formulaCells > 0}
        <p class="flex gap-2">
          <Info size={15} class="mt-0.5 shrink-0" />
          <span>
            This worksheet contains {parsed.formulaCells} formula {parsed.formulaCells === 1 ? 'cell' : 'cells'}.
            SheetSlicer imports the last calculated values — formulas themselves are not kept.
            {#if parsed.formulaWithoutValue > 0}
              {parsed.formulaWithoutValue} of them had no calculated value and will be empty.
            {/if}
          </span>
        </p>
      {/if}
      {#if parsed.errorCells > 0}
        <p class="flex gap-2">
          <Info size={15} class="mt-0.5 shrink-0" />
          <span>{parsed.errorCells} error {parsed.errorCells === 1 ? 'cell' : 'cells'} (such as #DIV/0!) will be imported as empty.</span>
        </p>
      {/if}
    </div>
  {/if}

  <div class="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <label class="text-sm">
      <span class="mb-1 block font-medium text-fg">Worksheet</span>
      <select bind:value={target} class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" data-testid="sheet-select">
        {#each sheets as s (s.target)}
          <option value={s.target}>{s.name}</option>
        {/each}
      </select>
    </label>
    <label class="flex cursor-pointer items-center gap-2 pb-2 text-sm text-fg">
      <input type="checkbox" bind:checked={hasHeader} class="h-4 w-4 accent-accent" />
      First row contains column names
    </label>
  </div>

  {#if loading}
    <div class="mt-4 rounded-xl border border-line bg-surface px-4 py-10 text-center text-sm text-muted shadow-pop">
      Reading worksheet…
    </div>
  {:else if parsed}
    <div class="mt-4 overflow-auto rounded-xl border border-line bg-surface shadow-pop">
      <table class="min-w-full border-collapse text-sm">
        <thead>
          <tr class="bg-surface2">
            <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
            {#each labels as label, i (i)}
              <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">
                {hasHeader ? label : `Column ${i + 1}`}
              </th>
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
      {#if dataRows.length > previewRows.length}
        <p class="px-4 py-2.5 text-xs text-faint">Showing first {previewRows.length} of {formatCount(dataRows.length)} rows</p>
      {/if}
      {#if dataRows.length === 0}
        <p class="px-4 py-6 text-center text-sm text-muted">This worksheet appears to be empty.</p>
      {/if}
    </div>
  {/if}

  <div class="mt-6 flex items-center justify-between">
    <button
      class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2"
      onclick={onBack}
    >
      Back
    </button>
    <button
      class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={!parsed || loading || dataRows.length === 0}
      onclick={() => onOpen({ labels, dataRows, sheetName: sheets.find((s) => s.target === target)?.name ?? 'Sheet' })}
      data-testid="open-editor-xlsx"
    >
      Open in editor <ArrowRight size={16} />
    </button>
  </div>
</div>
