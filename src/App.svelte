<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocale, getLocaleTag, setLocale, t } from './lib/i18n.svelte';
  import { LOCALE_NAMES, SUPPORTED_LOCALES, type Locale } from './lib/i18n';
  import { Moon, Sun, CheckCircle2, AlertCircle, Info, Keyboard, Check, CircleDashed, Loader2, Search } from 'lucide-svelte';
  import DataFlowMark from './components/DataFlowMark.svelte';
  import Home from './components/Home.svelte';
  import ImportWizard from './components/ImportWizard.svelte';
  import ApiWizard from './components/ApiWizard.svelte';
  import { classifyImportFiles } from './lib/formats/import-session';
  import Editor from './components/Editor.svelte';
  import SheetTabs from './components/SheetTabs.svelte';
  import Dialog from './components/Dialog.svelte';
  import MergeWizard, { type MergeCommitPayload, type MergeWizardSource } from './components/MergeWizard.svelte';
  import ShortcutsDialog from './components/ShortcutsDialog.svelte';
  import CommandPalette from './components/CommandPalette.svelte';
  import { guessHasHeader, parseCsvText, splitHeader } from './lib/csv';
  import { buildDataset, worksheetsFromImportResults } from './lib/import-build';
  import { formatCount } from './lib/format';
  import {
    beginSave,
    completeSave,
    createSaveState,
    markDirty,
    type SaveState,
  } from './lib/save-status';
  import { SAMPLE_CSV } from './lib/sample';
  import type { Column, Dataset, SheetSourceMetadata, SheetViewState, Workbook, Worksheet } from './lib/types';
  import type { ImportSheetResult } from './lib/formats/types';
  import { uid } from './lib/types';
  import {
    activeSheet,
    appendDatasetsToWorkbook,
  setWorksheetFrozenColumnIds,
    createSheetViewState,
    createWorkbook,
    createWorksheet,
    moveWorksheet,
    removeWorksheet,
    renameWorksheet,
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

  type View = 'home' | 'import' | 'merge' | 'editor' | 'api';

  interface MergeFileState extends MergeWizardSource {
    text: string;
  }

  let view = $state<View>('home');
  let workbook = $state<Workbook | null>(null);
  /** Per-sheet editor view state (search/filters/sorts/undo history), keyed by sheet id. */
  let viewStates = $state<Record<string, SheetViewState>>({});
  /** Unified import session (0.5.0 Fase 6): files enter through one wizard. */
  let importSession = $state<{ id: number; files: File[]; append: boolean } | null>(null);
  /** API import session (0.6.0 Fase D): append=true when opened from the editor. */
  let apiSession = $state<{ id: number; append: boolean } | null>(null);
  let sessionSeq = 0;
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
    clearTimeout(saveTimer);
    saveState = createSaveState(saveState.requestSeq);
    workbook = wb;
    for (const sheet of wb.sheets) ensureViewState(sheet.id);
    view = 'editor';
  }
  let theme = $state<'light' | 'dark'>(
    (document.documentElement.dataset.theme as 'light' | 'dark') ?? 'light',
  );
  // (Append intent lives on the import session, captured at start.)
  let pendingDeleteSheetId = $state<string | null>(null);
  let appendCsvInput = $state<HTMLInputElement | null>(null);
  let appendXlsxInput = $state<HTMLInputElement | null>(null);
  let combineWorkspaceInput = $state<HTMLInputElement | null>(null);
  let mergeSources = $state<MergeFileState[]>([]);
  let mergeParsingLabel = $state<string | null>(null);
  let shortcutsOpen = $state(false);
  let paletteOpen = $state(false);

  /** Command palette actions, contextual to the current view (Fase G). */
  const paletteActions = $derived.by(() => {
    const list = [{ id: 'api-import', label: t('palette.apiImport') }];
    if (view === 'home') list.push({ id: 'sample', label: t('palette.sampleData') });
    if (view === 'editor') {
      list.push({ id: 'join', label: t('palette.joinSheets') });
      if (currentSheet?.source?.apiConnectionId) {
        list.push({ id: 'refresh-api', label: t('palette.refreshApi') });
      }
    }
    list.push(
      { id: 'theme', label: t('palette.toggleTheme') },
      { id: 'shortcuts', label: t('palette.shortcuts') },
    );
    if (view !== 'home') list.push({ id: 'home', label: t('palette.goHome') });
    return list;
  });

  function executePaletteAction(id: string): void {
    paletteOpen = false;
    switch (id) {
      case 'api-import':
        startApiWizard(view === 'editor');
        break;
      case 'sample':
        openSample();
        break;
      case 'theme':
        toggleTheme();
        break;
      case 'shortcuts':
        shortcutsOpen = true;
        break;
      case 'home':
        backHome();
        break;
      case 'join':
        document.querySelector<HTMLButtonElement>('[data-testid="editor-join"]')?.click();
        break;
      case 'refresh-api':
        document.querySelector<HTMLButtonElement>('[data-testid="editor-refresh-api"]')?.click();
        break;
    }
  }
  let toast = $state<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let warnedLarge = false;

  function notify(message: string, kind: 'success' | 'error' | 'info' = 'success') {
    toast = { message, kind };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 4500);
  }

  // '?' opens the shortcuts overview (never while typing in a field).
  $effect(() => {
    const handler = (e: KeyboardEvent) => {
      // The palette handles its own Escape; don't also close shortcuts.
      if (paletteOpen && e.key === 'Escape') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        paletteOpen = !paletteOpen;
        return;
      }
      if (shortcutsOpen && e.key === 'Escape') {
        shortcutsOpen = false;
        e.preventDefault();
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === '?') {
        e.preventDefault();
        shortcutsOpen = true;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      // Legacy SheetSlicer storage key, kept verbatim for compatibility (see storage.ts).
      localStorage.setItem('sheetslicer-theme', theme);
    } catch {
      /* storage unavailable */
    }
  }

  async function refreshRecents() {
    recents = await listWorkbooks();
  }
  onMount(refreshRecents);

  // Autosave status (Phase C): dirty -> saving -> saved/error, race-guarded by sequence.
  let saveState = $state<SaveState>(createSaveState());
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  /** Signals a workbook change: mark dirty and debounce the actual save. */
  function scheduleSave() {
    if (!workbook) return;
    saveState = markDirty(saveState);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void runSave(), 700);
  }

  /** Immediate save attempt (open/switch/close paths + retry affordance). */
  async function runSave() {
    if (!workbook) return;
    const wb = workbook;
    const begun = beginSave(saveState);
    saveState = begun.state;
    const cells = workbookCellCount(wb);
    if (cells > PERSIST_CELL_CAP) {
      saveState = completeSave(saveState, begun.seq, 'skipped', Date.now());
      if (!warnedLarge) {
        warnedLarge = true;
        notify(t('app.toastLargeNotPersisted'), 'info');
      }
      return;
    }
    const saved = await saveWorkbook(wb);
    // A workbook switch during the write discards this completion entirely.
    if (workbook?.id !== wb.id) return;
    saveState = completeSave(saveState, begun.seq, saved ? 'saved' : 'error', Date.now());
    if (saved) void refreshRecents();
  }

  function persistWorkbook() {
    clearTimeout(saveTimer);
    void runSave();
  }

  /** Starts a Unified Import Wizard session (0.5.0 Fase 6). */
  function startImportSession(files: File[], append: boolean): void {
    if (files.some((f) => f.size > 100 * 1024 * 1024)) {
      notify(t('app.toastTooBig'), 'error');
      return;
    }
    importSession = {
      id: ++sessionSeq,
      files,
      append: append && workbook !== null,
    };
    view = 'import';
  }

  async function handleFile(file: File, opts: { append?: boolean } = {}) {
    if (/\.xls$/i.test(file.name) && !/\.xlsx$/i.test(file.name)) {
      notify(t('app.toastOldXls'), 'error');
      return;
    }
    startImportSession([file], !!opts.append);
  }



  /** Shared open/append flow for Unified Import Wizard results (Fase 6). */
  function openImportResults(workbookName: string, sheets: ImportSheetResult[], append: boolean) {
    if (sheets.length === 0) return;
    if (append && workbook) {
      const added = worksheetsFromImportResults(sheets, workbook.sheets, workbookName);
      const wb: Workbook = {
        ...workbook,
        sheets: [...workbook.sheets, ...added],
        activeSheetId: added[0]!.id,
        updatedAt: Date.now(),
      };
      openWorkbook(wb);
      void persistWorkbook();
      notify(
        t('app.toastAddedWorksheets', {
          count: formatCount(added.length, getLocaleTag()),
          name: workbook.name,
          failed: '',
        }),
      );
      return;
    }
    const wb = createWorkbook(workbookName, worksheetsFromImportResults(sheets, [], workbookName));
    openWorkbook(wb);
    void persistWorkbook();
    notify(
      t('app.toastOpenedWorkbook', {
        name: workbookName,
        count: formatCount(sheets.length, getLocaleTag()),
      }),
    );
  }

  /** Starts an API import wizard session (0.6.0 Fase D). */
  function startApiWizard(toAppend: boolean): void {
    apiSession = {
      id: ++sessionSeq,
      append: toAppend && workbook !== null,
    };
    view = 'api';
  }

  function cancelApiWizard() {
    const wasAppend = apiSession?.append ?? false;
    apiSession = null;
    if (wasAppend && workbook) {
      view = 'editor';
    } else {
      backHome();
    }
  }

  function cancelImportSession() {
    const wasAppend = importSession?.append ?? false;
    importSession = null;
    if (wasAppend && workbook) {
      view = 'editor';
    } else {
      backHome();
    }
  }

  function openSample() {
    const parsed = parseCsvText(SAMPLE_CSV);
    const { labels, dataRows } = splitHeader(parsed.rows, true);
    const ds = buildDataset(labels, dataRows, 'Sample orders');
    openWorkbook(workbookFromDataset('Sample orders', ds));
    void persistWorkbook();
    notify(t('app.toastSampleLoaded'));
  }

  async function openRecent(id: string) {
    const wb = await loadWorkbook(id);
    if (!wb) {
      notify(t('app.toastUnavailable'), 'error');
      void refreshRecents();
      return;
    }
    openWorkbook(wb);
  }

  async function removeRecent(id: string) {
    await deleteWorkbook(id);
    void refreshRecents();
    notify(t('app.toastRemovedRecent'), 'info');
  }

  function backHome() {
    if (workbook) void persistWorkbook();
    view = 'home';
    workbook = null;
    importSession = null;
    void refreshRecents();
  }

  /* ---------------- worksheet management ---------------- */
  function selectSheet(id: string) {
    if (!workbook || workbook.activeSheetId === id) return;
    ensureViewState(id);
    workbook = { ...workbook, activeSheetId: id, updatedAt: Date.now() };
    void persistWorkbook();
  }

  function renameSheet(id: string, name: string) {
    if (!workbook) return;
    workbook = renameWorksheet(workbook, id, name);
    void persistWorkbook();
  }

  function moveSheet(id: string, toIndex: number) {
    if (!workbook) return;
    workbook = moveWorksheet(workbook, id, toIndex);
    void persistWorkbook();
  }

  function confirmDeleteSheet() {
    if (!workbook || !pendingDeleteSheetId) return;
    const id = pendingDeleteSheetId;
    const sheet = workbook.sheets.find((s) => s.id === id);
    workbook = removeWorksheet(workbook, id);
    delete viewStates[id];
    pendingDeleteSheetId = null;
    void persistWorkbook();
    notify(t('app.toastDeletedSheet', { name: sheet?.name ?? '' }), 'info');
  }

  function addBlankSheet() {
    if (!workbook) return;
    const ds: Dataset = {
      id: uid(),
      name: 'Sheet',
      columns: [{ id: uid(), label: 'Column 1', type: 'text', visible: true, width: 180 }],
      rows: [],
    };
    const wb = appendDatasetsToWorkbook(workbook, [{ name: 'Sheet', dataset: ds }]);
    openWorkbook(wb);
    void persistWorkbook();
    notify(t('app.toastBlankAdded'), 'info');
  }

  /* ---------------- CSV combine (Phase D) ---------------- */
  function parseMergeSource(id: string, name: string, text: string, delimiter?: string, hasHeaderOverride?: boolean): MergeFileState {
    const parsed = parseCsvText(text, delimiter ? { delimiter } : {});
    const hasHeader = hasHeaderOverride ?? guessHasHeader(parsed.rows);
    const { labels, dataRows } = splitHeader(parsed.rows, hasHeader);
    return {
      id,
      name,
      text,
      delimiter: parsed.delimiter,
      hasHeader,
      labels,
      rows: dataRows,
      included: true,
    };
  }

  async function openMergeWizard(files: File[]) {
    const csvFiles = files.filter(
      (f) =>
        /\.(csv|tsv|tab|txt)$/i.test(f.name) ||
        f.type.includes('csv') ||
        f.type.includes('tab-separated') ||
        f.type === 'text/plain',
    );
    const skipped = files.length - csvFiles.length;
    if (skipped > 0) {
      notify(t('app.toastSkippedFiles', { count: formatCount(skipped, getLocaleTag()) }), 'info');
    }
    if (csvFiles.length === 0) return;
    if (csvFiles.length === 1 && mergeSources.length === 0 && !workbook) {
      // A single file dropped for combining: still open the wizard so the
      // user can add more files there.
    }
    for (const file of csvFiles) {
      mergeParsingLabel = file.name;
      try {
        const text = await file.text();
        const baseName = file.name.replace(/\.(csv|txt)$/i, '');
        mergeSources = [...mergeSources, parseMergeSource(uid(), baseName, text)];
      } catch {
        notify(t('app.toastFileSkipped', { name: file.name }), 'error');
      }
      // Yield between files so large multi-file sets don't freeze the UI.
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    mergeParsingLabel = null;
    view = 'merge';
  }

  function reparseMergeSource(id: string, opts: { delimiter: string; hasHeader: boolean }) {
    mergeSources = mergeSources.map((s) =>
      s.id === id ? parseMergeSource(s.id, s.name, s.text, opts.delimiter, opts.hasHeader) : s,
    );
  }

  function cancelMerge() {
    mergeSources = [];
    view = workbook ? 'editor' : 'home';
  }

  /** Group & aggregate (0.4.0 Fase 3): append the result as a new worksheet, source untouched. Returns the final unique sheet name. */
  function addGroupedSheet(name: string, ds: Dataset, source?: SheetSourceMetadata): string {
    if (!workbook) return name;
    if (source) {
      // API refresh "add as new sheet(s)": carry provenance (Fase F).
      const ws0 = createWorksheet(name, ds, workbook.sheets);
      const ws = { ...ws0, source };
      const wb = { ...workbook, sheets: [...workbook.sheets, ws], activeSheetId: ws.id, updatedAt: Date.now() };
      openWorkbook(wb);
      void persistWorkbook();
      return ws.name;
    }
    const wb = appendDatasetsToWorkbook(workbook, [{ name, dataset: ds }]);
    const finalName = wb.sheets[wb.sheets.length - 1]!.name;
    openWorkbook(wb);
    void persistWorkbook();
    return finalName;
  }

  function commitMerge(payload: MergeCommitPayload) {
    const ds = buildDataset(payload.result.labels, payload.result.rows, payload.name);
    const dupNote =
      payload.result.duplicatesRemoved > 0
        ? t('app.toastDupRemoved', { count: formatCount(payload.result.duplicatesRemoved, getLocaleTag()) })
        : '';
    const warnNote =
      payload.result.typeWarnings.length > 0
        ? t('app.toastTypeWarnings', { count: formatCount(payload.result.typeWarnings.length, getLocaleTag()) })
        : '';
    mergeSources = [];
    if (payload.appendToWorkbook && workbook) {
      const wb = appendDatasetsToWorkbook(workbook, [{ name: payload.name, dataset: ds }]);
      openWorkbook(wb);
      void persistWorkbook();
      notify(
        t('app.toastCombinedAdded', {
          count: formatCount(payload.result.outputRows, getLocaleTag()),
          extra: dupNote + warnNote,
        }),
      );
    } else {
      openWorkbook(workbookFromDataset(payload.name, ds, payload.name));
      void persistWorkbook();
      notify(
        t('app.toastCreated', {
          name: payload.name,
          count: formatCount(payload.result.outputRows, getLocaleTag()),
          extra: dupNote + warnNote,
        }),
      );
    }
  }

  /**
   * Routes files dropped onto the worksheet (Phase B):
   *  - 1 CSV -> append-sheet import preview; multiple CSVs -> merge wizard
   *  - 1 XLSX -> append-sheet preview; multiple XLSX -> first file only
   *    (never silently merged into one workbook — one at a time)
   *  - mixed -> CSVs go to the wizard; Excel files are reported, not imported
   * Existing worksheets are never overwritten (append semantics throughout).
   */
  function routeDroppedFiles(files: File[]) {
    const cls = classifyImportFiles(files);
    if (cls.invalidCount > 0) {
      notify(t('dnd.invalidFiles', { count: formatCount(cls.invalidCount, getLocaleTag()) }), 'error');
    }
    if (cls.route === 'merge') {
      void openMergeWizard(cls.supported as File[]);
      return;
    }
    if (cls.route === 'wizard') {
      startImportSession(cls.supported as File[], true);
    }
  }

  /** Home "combine files" entry (Fase 6): delimited sets merge, everything else opens the wizard. */
  function handleCombineFiles(files: File[]) {
    const cls = classifyImportFiles(files);
    if (cls.invalidCount > 0 && cls.supported.length === 0) {
      notify(t('app.toastNotCsvXlsx', { name: files[0]?.name ?? '' }), 'error');
      return;
    }
    if (cls.route === 'merge') {
      void openMergeWizard(cls.supported as File[]);
      return;
    }
    if (cls.route === 'wizard') {
      startImportSession(cls.supported as File[], false);
    }
  }

  /** Frozen-column config change (Phase G): worksheet-level, persisted via scheduleSave. */
  function handleFrozenChange(ids: string[]) {
    if (!workbook || !currentSheet) return;
    workbook = setWorksheetFrozenColumnIds(workbook, currentSheet.id, ids);
    scheduleSave();
  }

  function pickAppendFile(kind: 'csv' | 'xlsx') {
    if (kind === 'csv') appendCsvInput?.click();
    else appendXlsxInput?.click();
  }

  function appendFilePicked(e: Event, kind: 'csv' | 'xlsx') {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void handleFile(file, { append: true });
    void kind;
  }
</script>

<div class="flex h-full flex-col">
  <header
    class="flex items-center gap-2.5 border-b border-line bg-surface px-3 sm:px-4 {view === 'editor'
      ? 'py-1.5'
      : 'py-2.5'}"
  >
    <button class="flex shrink-0 items-center gap-2.5" onclick={backHome} aria-label={t('app.home')}>
      <span
        class="flex items-center justify-center rounded-control bg-accent text-accentfg {view === 'editor'
          ? 'h-7 w-7'
          : 'h-8 w-8'}"
      >
        <DataFlowMark size={20} />
      </span>
      <span class="text-base font-bold tracking-tight whitespace-nowrap text-fg {view === 'editor' ? 'hidden xl:inline' : 'hidden min-[480px]:inline'}">
        Data<span class="text-accent">Flow</span>
      </span>
    </button>
    {#if view === 'editor' && workbook}
      <SheetTabs
        embedded
        sheets={workbook.sheets}
        activeId={workbook.activeSheetId}
        onSelect={selectSheet}
        onRename={renameSheet}
        onDelete={(id) => (pendingDeleteSheetId = id)}
        onMove={moveSheet}
        onAddBlank={addBlankSheet}
        onAddFromCsv={() => pickAppendFile('csv')}
        onAddFromExcel={() => pickAppendFile('xlsx')}
        onCombineCsv={() => combineWorkspaceInput?.click()}
        onAddFromApi={() => startApiWizard(true)}
      />
    {:else}
      <span class="ml-1 hidden text-sm text-faint sm:inline">{t('app.tagline')}</span>
    {/if}
    <div class="ml-auto flex shrink-0 items-center gap-2">
      {#if view !== 'editor'}
        <span class="hidden items-center text-xs text-faint md:inline-flex">{t('app.filesStay')}</span>
      {/if}
      <button
        class="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2 py-1.5 text-xs text-faint transition-colors hover:bg-surface2 hover:text-fg"
        onclick={() => (paletteOpen = true)}
        aria-label={t('palette.placeholder')}
        title={t('palette.placeholder')}
        data-testid="command-palette-open"
      >
        <Search size={14} />
        <span class="hidden lg:inline">{t('palette.placeholder')}</span>
        <kbd class="hidden rounded border border-line bg-surface2 px-1 font-mono text-[10px] lg:inline">⌘K</kbd>
      </button>
      <button
        class="hidden rounded-control border border-line bg-surface p-2 text-muted hover:bg-surface2 hover:text-fg sm:inline-flex"
        onclick={() => (shortcutsOpen = true)}
        aria-label={t('shortcuts.openAria')}
        title={t('shortcuts.openAria')}
        data-testid="shortcuts-open"
      >
        <Keyboard size={16} />
      </button>
      {#if saveState.status === 'saved'}
        <span class="inline-flex items-center gap-1 text-xs text-muted" data-testid="save-status" data-status="saved">
          <Check size={13} class="text-success" />
          <span class="{view === 'editor' ? 'hidden xl:inline' : 'hidden sm:inline'}">
            {saveState.lastSavedAt
              ? t('save.savedAt', { time: new Date(saveState.lastSavedAt).toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit' }) })
              : t('save.saved')}
          </span>
        </span>
      {:else if saveState.status === 'dirty'}
        <span class="inline-flex items-center gap-1 text-xs text-muted" data-testid="save-status" data-status="dirty">
          <CircleDashed size={13} /> <span class="{view === 'editor' ? 'hidden xl:inline' : 'hidden sm:inline'}">{t('save.dirty')}</span>
        </span>
      {:else if saveState.status === 'saving'}
        <span class="inline-flex items-center gap-1 text-xs text-muted" data-testid="save-status" data-status="saving">
          <Loader2 size={13} class="animate-spin" /> <span class="{view === 'editor' ? 'hidden xl:inline' : 'hidden sm:inline'}">{t('save.saving')}</span>
        </span>
      {:else if saveState.status === 'session'}
        <span class="inline-flex items-center gap-1 text-xs text-muted" data-testid="save-status" data-status="session">
          <CircleDashed size={13} /> <span class="{view === 'editor' ? 'hidden xl:inline' : 'hidden sm:inline'}">{t('save.sessionOnly')}</span>
        </span>
      {:else}
        <button
          class="inline-flex items-center gap-1 rounded-control px-1 text-xs font-medium text-danger hover:bg-dangersoft"
          onclick={persistWorkbook}
          data-testid="save-status-error"
          title={t('save.failed')}
        >
          <AlertCircle size={13} /> <span class="{view === 'editor' ? 'hidden xl:inline' : 'hidden sm:inline'}">{t('save.failed')}</span>
        </button>
      {/if}
      <select
        value={getLocale()}
        onchange={(e) => setLocale((e.currentTarget as HTMLSelectElement).value as Locale)}
        class="max-w-28 rounded-control border border-line bg-surface px-1.5 py-1.5 text-xs text-muted hover:text-fg sm:max-w-none"
        aria-label={t('app.language')}
        title={t('app.language')}
        data-testid="language-select"
      >
        {#each SUPPORTED_LOCALES as loc (loc)}
          <option value={loc}>{LOCALE_NAMES[loc]}</option>
        {/each}
      </select>
      <button
        class="rounded-control border border-line bg-surface p-2 text-muted hover:bg-surface2 hover:text-fg"
        onclick={toggleTheme}
        aria-label={theme === 'dark' ? t('app.themeLight') : t('app.themeDark')}
        title={theme === 'dark' ? t('app.lightMode') : t('app.darkMode')}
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
          onCombineFiles={handleCombineFiles}
          onSample={openSample}
          onOpenRecent={openRecent}
          onDeleteRecent={removeRecent}
          onApiSource={() => startApiWizard(false)}
        />
      </div>
    {:else if view === 'import' && importSession}
      <div class="h-full overflow-y-auto">
        {#key importSession.id}
          <ImportWizard
            files={importSession.files}
            append={importSession.append}
            onDone={(payload) => {
              const wasAppend = importSession?.append ?? false;
              const name = payload.workbookName;
              const sheets = payload.sheets;
              importSession = null;
              openImportResults(name, sheets, wasAppend);
            }}
            onCancel={cancelImportSession}
          />
        {/key}
      </div>
    {:else if view === 'api' && apiSession}
      <div class="h-full overflow-y-auto">
        {#key apiSession.id}
          <ApiWizard
            append={apiSession.append}
            onDone={(payload) => {
              const wasAppend = apiSession?.append ?? false;
              const name = payload.workbookName;
              const sheets = payload.sheets;
              apiSession = null;
              openImportResults(name, sheets, wasAppend);
            }}
            onCancel={cancelApiWizard}
          />
        {/key}
      </div>
    {:else if view === 'merge'}
      <div class="h-full overflow-y-auto">
        <MergeWizard
          sources={mergeSources}
          canAppendToWorkbook={workbook !== null}
          parsingLabel={mergeParsingLabel}
          onReparse={reparseMergeSource}
          onToggleIncluded={(id, included) => {
            mergeSources = mergeSources.map((s) => (s.id === id ? { ...s, included } : s));
          }}
          onRemove={(id) => (mergeSources = mergeSources.filter((s) => s.id !== id))}
          onAddFiles={(files) => void openMergeWizard(files)}
          onCommit={commitMerge}
          onCancel={cancelMerge}
        />
      </div>
    {:else if view === 'editor' && workbook && currentSheet && currentViewState}
      <div class="flex h-full flex-col">
        <div id="editor-sheet-panel" role="tabpanel" aria-label={currentSheet.name} class="min-h-0 flex-1">
          {#key currentSheet.id}
            <Editor
              dataset={currentSheet.dataset}
              viewState={currentViewState}
              workbookSheets={workbook.sheets}
              activeSheetId={workbook.activeSheetId}
              onDropFiles={routeDroppedFiles}
              frozenColumnIds={currentSheet.frozenColumnIds}
              onFrozenChange={handleFrozenChange}
              onDatasetChange={(ds) => {
                const wb = workbook;
                const sheet = currentSheet;
                if (wb && sheet) workbook = replaceSheetDataset(wb, sheet.id, ds);
              }}
              onClose={backHome}
              saveStatus={saveState}
              onDidChange={scheduleSave}
              onAddSheet={addGroupedSheet}
              onSourceChange={(source) => {
                const wb = workbook;
                if (wb) {
                  workbook = {
                    ...wb,
                    sheets: wb.sheets.map((s) => {
                      if (s.id !== wb.activeSheetId) return s;
                      if (source) return { ...s, source };
                      const { source: _dropped, ...rest } = s;
                      return rest;
                    }),
                    updatedAt: Date.now(),
                  };
                  void persistWorkbook();
                }
              }}
              {notify}
            />
          {/key}
        </div>
        <input
          bind:this={appendCsvInput}
          type="file"
          accept=".csv,.txt,.tsv,.tab,text/csv,text/tab-separated-values,text/plain"
          class="hidden"
          onchange={(e) => appendFilePicked(e, 'csv')}
          data-testid="append-csv-input"
        />
        <input
          bind:this={appendXlsxInput}
          type="file"
          accept=".xlsx,.xlsm"
          class="hidden"
          onchange={(e) => appendFilePicked(e, 'xlsx')}
          data-testid="append-xlsx-input"
        />
        <input
          bind:this={combineWorkspaceInput}
          type="file"
          accept=".csv,.txt,.tsv,.tab,text/csv,text/tab-separated-values,text/plain"
          multiple
          class="hidden"
          onchange={(e) => {
            const files = Array.from((e.currentTarget as HTMLInputElement).files ?? []);
            (e.currentTarget as HTMLInputElement).value = '';
            if (files.length) void openMergeWizard(files);
          }}
          data-testid="combine-workspace-input"
        />
      </div>

      <Dialog
        open={pendingDeleteSheetId !== null}
        title={t('editor.deleteSheetTitle')}
        confirmLabel={t('editor.deleteSheetTitle')}
        danger={true}
        onConfirm={confirmDeleteSheet}
        onCancel={() => (pendingDeleteSheetId = null)}
      >
        <p>
          {t('editor.deleteSheetMsg', {
            name: workbook.sheets.find((s) => s.id === pendingDeleteSheetId)?.name ?? '',
          })}
        </p>
      </Dialog>
    {/if}
  </main>
</div>

<ShortcutsDialog open={shortcutsOpen} onClose={() => (shortcutsOpen = false)} />

{#if paletteOpen}
  <CommandPalette actions={paletteActions} onSelect={executePaletteAction} onClose={() => (paletteOpen = false)} />
{/if}

{#if toast}
  <div
    class="fixed bottom-4 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-modal border px-4 py-3 text-sm shadow-overlay animate-pop-in {toast.kind ===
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
