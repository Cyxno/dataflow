<script lang="ts">
  import {
    UploadCloud,
    FileSpreadsheet,
    ShieldCheck,
    Sparkles,
    Trash2,
    FolderOpen,
    ArrowRight,
    Link2,
    Wand2,
    FileDown,
  } from 'lucide-svelte';
  import type { RecentWorkbook } from '../lib/storage';
  import DataFlowMark from './DataFlowMark.svelte';
  import { formatCount } from '../lib/format';
  import { getLocaleTag, t } from '../lib/i18n.svelte';

  interface Props {
    recents: RecentWorkbook[];
    onFile: (file: File) => void;
    onCombineFiles: (files: File[]) => void;
    onSample: () => void;
    onOpenRecent: (id: string) => void;
    onDeleteRecent: (id: string) => void;
    onApiSource: () => void;
  }
  let { recents, onFile, onCombineFiles, onSample, onOpenRecent, onDeleteRecent, onApiSource }: Props = $props();

  let dragging = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let combineInput = $state<HTMLInputElement | null>(null);

  function pickFiles(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) onFile(file);
    input.value = '';
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length > 1) onCombineFiles(files);
    else if (files[0]) onFile(files[0]);
  }

  function pickCombine(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) onCombineFiles(files);
  }

  function timeAgo(ts: number): string {
    const mins = Math.floor((Date.now() - ts) / 60000);
    if (mins < 1) return t('home.justNow');
    if (mins < 60) return t('home.minutesAgo', { count: formatCount(mins, getLocaleTag()) });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return t('home.hoursAgo', { count: formatCount(hrs, getLocaleTag()) });
    const days = Math.floor(hrs / 24);
    return days === 1 ? t('home.yesterday') : t('home.daysAgo', { count: formatCount(days, getLocaleTag()) });
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <!-- Hero -->
  <section class="pt-10 pb-8 text-center sm:pt-16">
    <div class="animate-fade-up">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accentfg shadow-card">
        <DataFlowMark size={32} />
      </div>
      <h1 class="text-3xl font-bold tracking-tight text-fg sm:text-4xl">{t('home.heroTitle')}</h1>
      <p class="mx-auto mt-3 max-w-xl text-base leading-relaxed text-muted">
        {t('home.heroSub')}
      </p>
    </div>

    <!-- Drop zone -->
    <div
      role="button"
      tabindex="0"
      aria-label={t('home.dropAria')}
      class="animate-fade-up mx-auto mt-8 max-w-2xl cursor-pointer rounded-2xl border-2 border-dashed px-6 py-12 transition-colors {dragging
        ? 'border-accent bg-accentsoft'
        : 'border-line-strong bg-surface hover:border-accent hover:bg-surface2'}"
      onclick={() => fileInput?.click()}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput?.click()}
      ondragover={(e) => { e.preventDefault(); dragging = true; }}
      ondragleave={() => (dragging = false)}
      ondrop={drop}
    >
      <UploadCloud size={40} strokeWidth={1.5} class="mx-auto text-accent" />
      <p class="mt-4 text-lg font-medium text-fg">
        {dragging ? t('home.dropActive') : t('home.dropTitle')}
      </p>
      <p class="mt-1 text-sm text-muted">{t('home.or')}</p>
      <span class="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop">
        <FileSpreadsheet size={17} /> {t('home.chooseFile')}
      </span>
      <p class="mt-4 text-xs text-faint">{t('home.supportedFormats')}</p>
      <input bind:this={fileInput} type="file" accept=".csv,.txt,.tsv,.tab,.json,.xml,.ods,.xlsx,.xlsm,text/csv,text/tab-separated-values,application/json,text/xml,application/xml,application/vnd.oasis.opendocument.spreadsheet,text/plain" class="hidden" onchange={pickFiles} data-testid="file-input" />
    </div>

    <div class="mt-5 flex flex-wrap items-center justify-center gap-3">
      <button
        class="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2"
        onclick={onSample}
      >
        <Sparkles size={16} class="text-accent" /> {t('home.trySample')}
      </button>
      <button
        class="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2"
        onclick={() => combineInput?.click()}
        data-testid="combine-files-button"
      >
        <FileSpreadsheet size={16} class="text-accent" /> {t('home.combineFiles')}
      </button>
      <input
        bind:this={combineInput}
        type="file"
        accept=".csv,.txt,.tsv,.tab,text/csv,text/tab-separated-values,text/plain"
        multiple
        class="hidden"
        onchange={pickCombine}
        data-testid="combine-input"
      />
      <button
        class="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2"
        onclick={onApiSource}
        data-testid="home-api-source"
      >
        <Link2 size={16} class="text-accent" /> {t('api.title')}
      </button>
      <span class="inline-flex items-center gap-1.5 text-sm text-muted">
        <ShieldCheck size={16} class="text-success" /> {t('home.privacy')}
      </span>
    </div>
  </section>

  <!-- How it works -->
  <section class="grid gap-3 sm:grid-cols-3">
    {#each [
      { icon: UploadCloud, title: t('home.step1Title'), text: t('home.step1Text') },
      { icon: Wand2, title: t('home.step2Title'), text: t('home.step2Text') },
      { icon: FileDown, title: t('home.step3Title'), text: t('home.step3Text') },
    ] as step}
      <div class="rounded-xl border border-line bg-surface p-5 shadow-pop">
        <step.icon size={22} class="text-accent" strokeWidth={1.7} />
        <h3 class="mt-3 text-sm font-semibold text-fg">{step.title}</h3>
        <p class="mt-1 text-sm leading-relaxed text-muted">{step.text}</p>
      </div>
    {/each}
  </section>

  <!-- Recent projects -->
  {#if recents.length > 0}
    <section class="mt-10">
      <h2 class="text-sm font-semibold tracking-wide text-fg uppercase">{t('home.recent')}</h2>
      <div class="mt-3 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
        {#each recents as r (r.id)}
          <div class="group flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-surface2">
            <button class="flex min-w-0 flex-1 items-center gap-3 text-left" onclick={() => onOpenRecent(r.id)}>
              <FileSpreadsheet size={18} class="shrink-0 text-accent" />
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-fg">{r.name}</span>
                <span class="block text-xs text-faint">
                  {t('home.rows', { count: formatCount(r.totalRows, getLocaleTag()) })} · {t('home.columns', { count: formatCount(r.columnCount, getLocaleTag()) })}{#if r.sheetCount > 1} · {t('home.sheets', { count: formatCount(r.sheetCount, getLocaleTag()) })}{/if} · {timeAgo(r.updatedAt)}
                </span>
              </span>
            </button>
            <FolderOpen size={16} class="text-faint opacity-0 transition-opacity group-hover:opacity-100" />
            <ArrowRight size={16} class="text-faint" />
            <button
              class="rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger"
              onclick={() => onDeleteRecent(r.id)}
              aria-label={t('home.removeAria', { name: r.name })}
              title={t('home.removeRecent')}
            >
              <Trash2 size={15} />
            </button>
          </div>
        {/each}
      </div>
      <p class="mt-2 text-xs text-faint">{t('home.recentNote')}</p>
    </section>
  {/if}
</div>
