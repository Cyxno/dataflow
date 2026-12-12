<script lang="ts">
  import { onMount } from 'svelte';
  import { Moon, Sun, Table2, CheckCircle2, AlertCircle, Info } from 'lucide-svelte';
  import Home from './components/Home.svelte';
  import ImportPreview from './components/ImportPreview.svelte';
  import XlsxPreview from './components/XlsxPreview.svelte';
  import Editor from './components/Editor.svelte';
  import { parseCsvText, splitHeader } from './lib/csv';
  import {
    listXlsxSheets,
    parseXlsxSheet,
    XlsxImportError,
    type XlsxSheetInfo,
  } from './lib/xlsx-import';
  import { detectType } from './lib/data-engine';
  import { SAMPLE_CSV } from './lib/sample';
  import type { Column, Dataset, SheetViewState, Workbook } from './lib/types';
  import { uid } from './lib/types';
  import {
    activeSheet,
    createSheetViewState,
    replaceSheetDataset,
    workbookCellCount,
    workbookFromDataset,
  } from './lib/workbook';
  import {
    deleteWorkbook,
    listWorkbooks,
    loadWorkbook,
    saveWorkbook,
    PERSIST_CELL_CAP,
    type RecentWorkbook,
  } from './lib/storage';

  type View = 'home' | 'preview' | 'xlsx-preview' | 'editor';

  let view = $state<View>('home');
  let workbook = $state<Workbook | null>(null);
  /** Per-sheet editor view state (search/filters/sorts/undo history), keyed by sheet id. */
  let viewStates = $state<Record<string, SheetViewState>>({});
  let pendingFile = $state<{ name: string; text: string } | null>(null);
  let pendingXlsx = $state<{ name: string; data: Uint8Array; sheets: XlsxSheetInfo[] } | null>(null);
  let recents = $state<RecentWorkbook[]>([]);

  const currentSheet = $derived(workbook ? activeSheet(workbook) : undefined);
  const currentViewState = $derived(
    workbook && currentSheet ? (viewStates[currentSheet.id] ?? createSheetViewState()) : undefined,
  );

  function ensureViewState(sheetId: string): SheetViewState {
    viewStates[sheetId] ??= createSheetViewState();
    return viewStates[sheetId];
  }

  function openWorkbook(wb: Workbook) {
    workbook = wb;
    for (const sheet of wb.sheets) ensureViewState(sheet.id);
    view = 'editor';
  }
  let theme = $state<'light' | 'dark'>(
    (document.documentElement.dataset.theme as 'light' | 'dark') ?? 'light',
  );
  let toast = $state<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let warnedLarge = false;

  function notify(message: string, kind: 'success' | 'error' | 'info' = 'success') {
    toast = { message, kind };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 4500);
  }

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sheetslicer-theme', theme);
    } catch {
      /* storage unavailable */
    }
  }

  async function refreshRecents() {
    recents = await listWorkbooks();
  }
  onMount(refreshRecents);

  async function persistWorkbook() {
    if (!workbook) return;
    const cells = workbookCellCount(workbook);
    const saved = await saveWorkbook(workbook);
    if (!saved && cells > PERSIST_CELL_CAP && !warnedLarge) {
      warnedLarge = true;
      notify(
        'This file is large, so it will not be kept in “Recently opened” after you close it. Export it to keep a copy.',
        'info',
      );
    }
    if (saved) void refreshRecents();
  }

  function buildDataset(labels: string[], dataRows: string[][], name: string): Dataset {
    const columns: Column[] = labels.map((label, ci) => {
      const detected = detectType(dataRows.map((r) => r[ci] ?? ''));
      let width = Math.min(320, Math.max(110, label.length * 9 + 32));
      for (let i = 0; i < dataRows.length && i < 200; i++) {
        width = Math.max(width, Math.min(320, (dataRows[i]?.[ci] ?? '').length * 7.5 + 24));
      }
      return {
        id: uid(),
        label,
        type: detected.type,
        visible: true,
        width: Math.round(width),
        ...(detected.currencySymbol ? { currencySymbol: detected.currencySymbol } : {}),
        ...(detected.percent ? { percent: true } : {}),
      };
    });
    const width = columns.length;
    const rows = dataRows.map((r) => {
      const nr = [...r];
      while (nr.length < width) nr.push('');
      return nr.slice(0, width);
    });
    return { id: uid(), name, columns, rows };
  }

  async function handleFile(file: File) {
    const isXlsx = /\.(xlsx|xlsm)$/i.test(file.name);
    const isLegacyXls = /\.xls$/i.test(file.name) && !isXlsx;
    const isCsv =
      !isXlsx &&
      !isLegacyXls &&
      (/\.csv$/i.test(file.name) || /\.txt$/i.test(file.name) || file.type.includes('csv') || file.type === 'text/plain');
    if (isLegacyXls) {
      notify('That is the old .xls Excel format, which SheetSlicer cannot open. In Excel, choose “Save as” → Excel Workbook (.xlsx), then try again.', 'error');
      return;
    }
    if (!isCsv && !isXlsx) {
      notify(`“${file.name}” is not a CSV or Excel file. Please choose a .csv or .xlsx file.`, 'error');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      notify('That file is larger than 100 MB. SheetSlicer is built for everyday spreadsheets — try splitting the file first.', 'error');
      return;
    }
    try {
      if (isXlsx) {
        const data = new Uint8Array(await file.arrayBuffer());
        const sheets = listXlsxSheets(data);
        pendingXlsx = { name: file.name.replace(/\.(xlsx|xlsm)$/i, ''), data, sheets };
        view = 'xlsx-preview';
      } else {
        const text = await file.text();
        pendingFile = { name: file.name.replace(/\.csv$/i, ''), text };
        view = 'preview';
      }
    } catch (err) {
      if (err instanceof XlsxImportError) notify(err.message, 'error');
      else notify('This file could not be read. It may be corrupted or in an unsupported encoding.', 'error');
    }
  }

  function openFromRows(
    name: string,
    payload: { labels: string[]; dataRows: string[][] },
    sheetName?: string,
  ) {
    const ds = buildDataset(payload.labels, payload.dataRows, name);
    openWorkbook(workbookFromDataset(name, ds, sheetName));
    void persistWorkbook();
    notify(`Opened ${name} — ${ds.rows.length.toLocaleString()} rows ready to tidy.`);
  }

  function openFromPreview(payload: { labels: string[]; dataRows: string[][] }) {
    if (!pendingFile) return;
    openFromRows(pendingFile.name, payload);
  }

  function openFromXlsxPreview(payload: { labels: string[]; dataRows: string[][]; sheetName: string }) {
    if (!pendingXlsx) return;
    openFromRows(pendingXlsx.name, payload, payload.sheetName);
  }

  async function loadXlsxSheet(target: string) {
    if (!pendingXlsx) throw new Error('No workbook loaded.');
    // Parsing is synchronous CPU work; yield once so the loading state paints.
    await new Promise<void>((r) => setTimeout(r, 0));
    return parseXlsxSheet(pendingXlsx.data, target);
  }

  function openSample() {
    const parsed = parseCsvText(SAMPLE_CSV);
    const { labels, dataRows } = splitHeader(parsed.rows, true);
    const ds = buildDataset(labels, dataRows, 'Sample orders');
    openWorkbook(workbookFromDataset('Sample orders', ds));
    void persistWorkbook();
    notify('Sample data loaded — try sorting by Price or removing the duplicate row.');
  }

  async function openRecent(id: string) {
    const wb = await loadWorkbook(id);
    if (!wb) {
      notify('That file is no longer available on this device.', 'error');
      void refreshRecents();
      return;
    }
    openWorkbook(wb);
  }

  async function removeRecent(id: string) {
    await deleteWorkbook(id);
    void refreshRecents();
    notify('Removed from recently opened on this device.', 'info');
  }

  function backHome() {
    if (workbook) void persistWorkbook();
    view = 'home';
    workbook = null;
    pendingFile = null;
    pendingXlsx = null;
    void refreshRecents();
  }
</script>

<div class="flex h-full flex-col">
  <header class="flex items-center gap-2.5 border-b border-line bg-surface px-4 py-2.5">
    <button class="flex items-center gap-2.5" onclick={backHome} aria-label="SheetSlicer home">
      <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accentfg">
        <Table2 size={18} strokeWidth={1.9} />
      </span>
      <span class="text-base font-bold tracking-tight text-fg">
        Sheet<span class="text-accent">Slicer</span>
      </span>
    </button>
    <span class="ml-1 hidden text-sm text-faint sm:inline">From raw data to polished spreadsheets</span>
    <div class="ml-auto flex items-center gap-2">
      <span class="hidden items-center text-xs text-faint md:inline-flex">Your files stay on your device</span>
      <button
        class="rounded-lg border border-line bg-surface p-2 text-muted hover:bg-surface2 hover:text-fg"
        onclick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
      >
        {#if theme === 'dark'}<Sun size={16} />{:else}<Moon size={16} />{/if}
      </button>
    </div>
  </header>

  <main class="min-h-0 flex-1 overflow-hidden">
    {#if view === 'home'}
      <div class="h-full overflow-y-auto">
        <Home
          {recents}
          onFile={handleFile}
          onSample={openSample}
          onOpenRecent={openRecent}
          onDeleteRecent={removeRecent}
        />
      </div>
    {:else if view === 'preview' && pendingFile}
      <div class="h-full overflow-y-auto">
        <ImportPreview
          fileName={pendingFile.name}
          text={pendingFile.text}
          onOpen={openFromPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'xlsx-preview' && pendingXlsx}
      <div class="h-full overflow-y-auto">
        <XlsxPreview
          fileName={pendingXlsx.name}
          sheets={pendingXlsx.sheets}
          loadSheet={loadXlsxSheet}
          onOpen={openFromXlsxPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'editor' && workbook && currentSheet && currentViewState}
      <Editor
        dataset={currentSheet.dataset}
        viewState={currentViewState}
        onDatasetChange={(ds) => {
          if (workbook && currentSheet) workbook = replaceSheetDataset(workbook, currentSheet.id, ds);
        }}
        onClose={backHome}
        onDidChange={persistWorkbook}
        {notify}
      />
    {/if}
  </main>
</div>

{#if toast}
  <div
    class="fixed bottom-4 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border px-4 py-3 text-sm shadow-card animate-pop-in {toast.kind ===
    'error'
      ? 'border-danger/40 bg-dangersoft text-danger'
      : toast.kind === 'info'
        ? 'border-line bg-surface text-fg'
        : 'border-success/40 bg-successsoft text-fg'}"
    role="status"
  >
    {#if toast.kind === 'error'}
      <AlertCircle size={17} class="shrink-0 text-danger" />
    {:else if toast.kind === 'info'}
      <Info size={17} class="shrink-0 text-accent" />
    {:else}
      <CheckCircle2 size={17} class="shrink-0 text-success" />
    {/if}
    <span>{toast.message}</span>
  </div>
{/if}
