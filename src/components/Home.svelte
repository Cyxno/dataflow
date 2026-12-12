<script lang="ts">
  import {
    UploadCloud,
    FileSpreadsheet,
    ShieldCheck,
    Sparkles,
    Trash2,
    FolderOpen,
    ArrowRight,
    Table2,
    Wand2,
    FileDown,
  } from 'lucide-svelte';
  import type { RecentWorkbook } from '../lib/storage';
  import { formatCount } from '../lib/format';

  interface Props {
    recents: RecentWorkbook[];
    onFile: (file: File) => void;
    onCombineFiles: (files: File[]) => void;
    onSample: () => void;
    onOpenRecent: (id: string) => void;
    onDeleteRecent: (id: string) => void;
  }
  let { recents, onFile, onCombineFiles, onSample, onOpenRecent, onDeleteRecent }: Props = $props();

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
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} h ago`;
    const days = Math.floor(hrs / 24);
    return days === 1 ? 'yesterday' : `${days} days ago`;
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
  <!-- Hero -->
  <section class="pt-10 pb-8 text-center sm:pt-16">
    <div class="animate-fade-up">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accentfg shadow-card">
        <Table2 size={28} strokeWidth={1.8} />
      </div>
      <h1 class="text-3xl font-bold tracking-tight text-fg sm:text-4xl">From raw data to polished spreadsheets</h1>
      <p class="mx-auto mt-3 max-w-xl text-base leading-relaxed text-muted">
        Drop in a messy CSV file. SheetSlicer cleans it up, lets you sort, filter and tidy the columns —
        then exports a professional Excel file. No formulas, no menus, no account.
      </p>
    </div>

    <!-- Drop zone -->
    <div
      role="button"
      tabindex="0"
      aria-label="Upload a CSV file"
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
        {dragging ? 'Drop the file to open it' : 'Drag & drop your CSV or Excel file here'}
      </p>
      <p class="mt-1 text-sm text-muted">or</p>
      <span class="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-accentfg shadow-pop">
        <FileSpreadsheet size={17} /> Choose a file
      </span>
      <p class="mt-4 text-xs text-faint">Supports comma, semicolon and tab separated CSV files, and Excel (.xlsx) workbooks</p>
      <input bind:this={fileInput} type="file" accept=".csv,.txt,.xlsx,.xlsm,text/csv,text/plain" class="hidden" onchange={pickFiles} data-testid="file-input" />
    </div>

    <div class="mt-5 flex flex-wrap items-center justify-center gap-3">
      <button
        class="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2"
        onclick={onSample}
      >
        <Sparkles size={16} class="text-accent" /> Try the sample data
      </button>
      <button
        class="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-pop hover:bg-surface2"
        onclick={() => combineInput?.click()}
        data-testid="combine-files-button"
      >
        <FileSpreadsheet size={16} class="text-accent" /> Combine CSV files
      </button>
      <input
        bind:this={combineInput}
        type="file"
        accept=".csv,.txt,text/csv,text/plain"
        multiple
        class="hidden"
        onchange={pickCombine}
        data-testid="combine-input"
      />
      <span class="inline-flex items-center gap-1.5 text-sm text-muted">
        <ShieldCheck size={16} class="text-success" /> Your files stay on your device
      </span>
    </div>
  </section>

  <!-- How it works -->
  <section class="grid gap-3 sm:grid-cols-3">
    {#each [
      { icon: UploadCloud, title: '1. Open your CSV', text: 'We detect the separator and column types for you — dates, numbers and currency included.' },
      { icon: Wand2, title: '2. Tidy it up', text: 'Remove duplicates and empty rows, rename columns, filter and sort with plain-language controls.' },
      { icon: FileDown, title: '3. Export to Excel', text: 'Download a professionally formatted .xlsx with styled headers, filters and correct number formats.' },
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
      <h2 class="text-sm font-semibold tracking-wide text-fg uppercase">Recently opened</h2>
      <div class="mt-3 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
        {#each recents as r (r.id)}
          <div class="group flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-surface2">
            <button class="flex min-w-0 flex-1 items-center gap-3 text-left" onclick={() => onOpenRecent(r.id)}>
              <FileSpreadsheet size={18} class="shrink-0 text-accent" />
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-fg">{r.name}</span>
                <span class="block text-xs text-faint">
                  {formatCount(r.totalRows)} rows · {r.columnCount} columns{#if r.sheetCount > 1} · {r.sheetCount} sheets{/if} · {timeAgo(r.updatedAt)}
                </span>
              </span>
            </button>
            <FolderOpen size={16} class="text-faint opacity-0 transition-opacity group-hover:opacity-100" />
            <ArrowRight size={16} class="text-faint" />
            <button
              class="rounded-md p-1.5 text-faint hover:bg-dangersoft hover:text-danger"
              onclick={() => onDeleteRecent(r.id)}
              aria-label={`Remove ${r.name} from recent projects`}
              title="Remove from this device"
            >
              <Trash2 size={15} />
            </button>
          </div>
        {/each}
      </div>
      <p class="mt-2 text-xs text-faint">Recent files are stored only in this browser, on this device.</p>
    </section>
  {/if}
</div>
