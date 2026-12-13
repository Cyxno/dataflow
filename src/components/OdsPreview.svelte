<script lang="ts">
  import { ArrowLeft, ArrowRight, AlertTriangle, Info, Loader2 } from 'lucide-svelte';
  import { formatCount } from '../lib/format';
  import type { OdsImportAdapter } from '../lib/formats/ods-adapter';
  import type { ImportProgress, ImportResult, ImportSheetResult } from '../lib/formats/types';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    fileName: string;
    bytes: ArrayBuffer;
    /** Lazily loaded by the parent so the ODS engine stays out of the initial bundle. */
    adapter: OdsImportAdapter;
    onOpen: (payload: { sheets: ImportSheetResult[] }) => void;
    onBack: () => void;
  }
  let { fileName, bytes, adapter, onOpen, onBack }: Props = $props();

  let sheetNames = $state<string[]>([]);
  let selected = $state<Set<string>>(new Set());
  let probeError = $state<string | null>(null);
  let probed = $state(false);

  $effect(() => {
    const fileBytes = bytes;
    let cancelled = false;
    probed = false;
    probeError = null;
    (async () => {
      try {
        const probe = await adapter.probe({ fileName: `${fileName}.ods`, bytes: fileBytes });
        if (cancelled) return;
        sheetNames = probe.sheets.map((s) => s.name);
        selected = new Set(sheetNames);
      } catch (e) {
        if (cancelled) return;
        probeError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
      } finally {
        if (!cancelled) probed = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  let status = $state<'idle' | 'loading' | 'done' | 'error'>('idle');
  let progress = $state<ImportProgress | null>(null);
  let result = $state<ImportResult | null>(null);
  let readError = $state<string | null>(null);

  function toggle(name: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(name);
    else next.delete(name);
    selected = next;
    // Selection changed after a read: the preview is stale.
    result = null;
    status = 'idle';
  }

  async function readSelected() {
    status = 'loading';
    readError = null;
    result = null;
    try {
      const parsed = await adapter.parse(
        {
          fileName: `${fileName}.ods`,
          bytes,
          options: { includeSheets: [...selected] },
        },
        {
          onProgress: (p) => {
            progress = p;
          },
        },
      );
      result = parsed;
      status = 'done';
    } catch (e) {
      status = 'error';
      readError = e instanceof Error ? e.message : t('xlsx.workbookUnreadable');
    }
  }

  const progressPct = $derived(
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0,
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
      {t('xlsx.sheetsFound', { count: formatCount(sheetNames.length, getLocaleTag()) })}
    </p>
  </div>

  {#if probeError}
    <div class="mt-6 rounded-xl border border-danger/40 bg-dangersoft px-4 py-3 text-sm text-danger" role="alert">
      <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> {t('xlsx.workbookUnreadable')}</p>
      <p class="mt-1">{probeError}</p>
    </div>
  {/if}

  <div class="mt-6 rounded-xl border border-line bg-surface p-4 shadow-pop">
    <p class="text-sm leading-relaxed text-muted">{t('xlsx.allIntro')}</p>

    {#if sheetNames.length > 0}
      <div class="mt-3 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-line p-2" data-testid="ods-sheet-picker">
        {#each sheetNames as name (name)}
          <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-fg hover:bg-surface2">
            <input
              type="checkbox"
              checked={selected.has(name)}
              onchange={(e) => toggle(name, (e.currentTarget as HTMLInputElement).checked)}
              class="h-4 w-4 accent-accent"
            />
            <span class="font-medium">{name}</span>
          </label>
        {/each}
      </div>
    {/if}

    {#if status === 'idle' || status === 'loading'}
      <button
        class="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        onclick={readSelected}
        disabled={!probed || selected.size === 0 || status === 'loading'}
        data-testid="ods-read-selected"
      >
        {t('xlsx.readAll', { count: formatCount(selected.size, getLocaleTag()) })}
      </button>
    {/if}

    {#if status === 'loading'}
      <div class="mt-4" data-testid="ods-import-progress">
        <div class="h-2 overflow-hidden rounded-full bg-surface3">
          <div class="h-full bg-accent transition-[width] duration-200" style="width: {progressPct}%"></div>
        </div>
        <p class="mt-2 flex items-center gap-2 text-sm text-muted">
          <Loader2 size={15} class="animate-spin" />
          {t('xlsx.readingSheet', {
            name: progress?.label ?? '',
            done: (progress?.done ?? 0) + 1,
            total: progress?.total ?? selected.size,
          })}
        </p>
      </div>
    {:else if status === 'error'}
      <div class="mt-4 rounded-lg border border-danger/40 bg-dangersoft px-3 py-2.5 text-sm text-danger" role="alert">
        <p class="flex items-center gap-2 font-semibold"><AlertTriangle size={15} class="mt-0.5 shrink-0" /> {t('xlsx.workbookUnreadable')}</p>
        <p class="mt-1">{readError}</p>
      </div>
    {/if}

    {#if status === 'done' && result}
      <div class="mt-4 space-y-3">
        {#each result.warnings as w (w)}
          <p class="flex gap-2 text-sm text-warning" role="status"><Info size={15} class="mt-0.5 shrink-0" />{w}</p>
        {/each}
        <ul class="divide-y divide-line rounded-lg border border-line" data-testid="ods-sheet-list">
          {#each result.sheets as sh (sh.name)}
            <li class="flex items-center justify-between px-3 py-2 text-sm">
              <span class="font-medium text-fg">{sh.name}</span>
              <span class="text-xs text-muted">
                {#if sh.labels.length === 0}
                  {t('xlsx.empty')}
                {:else}
                  {t('home.rows', { count: formatCount(sh.dataRows.length, getLocaleTag()) })}
                  · {t('home.columns', { count: formatCount(sh.labels.length, getLocaleTag()) })}
                {/if}
              </span>
            </li>
          {/each}
        </ul>
        <div class="flex items-center justify-between pt-1">
          <button class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-fg hover:bg-surface2" onclick={onBack}>{t('common.back')}</button>
          <button
            class="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={result.sheets.length === 0}
            onclick={() => onOpen({ sheets: result!.sheets })}
            data-testid="open-workbook-ods"
          >
            {t('xlsx.openWorkbook')} <ArrowRight size={16} />
          </button>
        </div>
      </div>
    {/if}
  </div>
</div>
