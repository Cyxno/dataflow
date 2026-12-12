<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info } from 'lucide-svelte';
  import { delimiterName, guessHasHeader, parseCsvText, splitHeader } from '../lib/csv';
  import { formatCount } from '../lib/format';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    fileName: string;
    text: string;
    onOpen: (payload: { labels: string[]; dataRows: string[][] }) => void;
    onBack: () => void;
  }
  let { fileName, text, onOpen, onBack }: Props = $props();

  const initial = parseCsvText(text, { locale: getLocale() });
  let delimiter = $state(initial.delimiter);
  let hasHeader = $state(guessHasHeader(initial.rows));

  const parsed = $derived(parseCsvText(text, { delimiter, locale: getLocale() }));
  const { labels, dataRows } = $derived(splitHeader(parsed.rows, hasHeader));
  const previewRows = $derived(dataRows.slice(0, 8));
  const colCount = $derived(labels.length);
  const hasErrors = $derived(parsed.errors.length > 0);
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <div class="pt-8 animate-fade-up">
    <button class="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onclick={onBack}>
      <ArrowLeft size={16} /> {t('preview.chooseDifferent')}
    </button>
    <h1 class="mt-3 text-2xl font-bold tracking-tight text-fg">{t('preview.checkFile')}</h1>
    <p class="mt-1 text-sm text-muted">
      <span class="font-medium text-fg">{fileName}</span> {t('preview.detectedRest', { rows: formatCount(dataRows.length, getLocaleTag()), cols: formatCount(colCount, getLocaleTag()) })}
    </p>
  </div>

  {#if parsed.errors.length > 0}
    <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
      <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('preview.unreadable')}</p>
      {#each parsed.errors as e}<p class="mt-1">{e}</p>{/each}
    </div>
  {/if}
  {#if parsed.warnings.length > 0}
    <div class="mt-4 rounded-xl border border-warning/40 bg-warningsoft px-4 py-3 text-sm text-warning" role="status">
      {#each parsed.warnings as w}<p class="flex gap-2"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>{/each}
    </div>
  {/if}

  <!-- Options -->
  <div class="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <label class="text-sm">
      <span class="mb-1 block font-medium text-fg">{t('preview.separator')}</span>
      <select
        bind:value={delimiter}
        class="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
        data-testid="delimiter-select"
      >
        <option value=",">{delimiterName(',')}</option>
        <option value=";">{delimiterName(';')}</option>
        <option value="\t">{delimiterName('\t')}</option>
        <option value="|">{delimiterName('|')}</option>
      </select>
    </label>
    <label class="flex cursor-pointer items-center gap-2 pb-2 text-sm text-fg">
      <input type="checkbox" bind:checked={hasHeader} class="h-4 w-4 accent-accent" />
      {t('preview.hasHeader')}
    </label>
  </div>

  <!-- Preview table -->
  <div class="mt-4 overflow-auto rounded-xl border border-line bg-surface shadow-pop">
    <table class="min-w-full border-collapse text-sm">
      <thead>
        <tr class="bg-surface2">
          <th class="border-b border-line px-3 py-2 text-right text-xs font-medium text-faint">#</th>
          {#each labels as label, i (i)}
            <th class="border-b border-line px-3 py-2 text-left font-semibold whitespace-nowrap text-fg">
              {hasHeader ? label : t('preview.columnN', { n: i + 1 })}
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
      <p class="px-4 py-2.5 text-xs text-faint">{t('preview.showingFirst', { shown: previewRows.length, total: formatCount(dataRows.length, getLocaleTag()) })}</p>
    {/if}
  </div>

  <div class="mt-6 flex items-center justify-between">
    <button
      class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2"
      onclick={onBack}
    >
      {t('common.back')}
    </button>
    <button
      class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={hasErrors}
      onclick={() => onOpen({ labels, dataRows })}
      data-testid="open-editor"
    >
      {t('preview.openInEditor')} <ArrowRight size={16} />
    </button>
  </div>
</div>
