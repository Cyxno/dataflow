<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocale, getLocaleTag, setLocale, t } from './lib/i18n.svelte';
  import { LOCALE_NAMES, SUPPORTED_LOCALES, type Locale } from './lib/i18n';
  import { Moon, Sun, Table2, CheckCircle2, AlertCircle, Info, Keyboard, Check, CircleDashed, Loader2 } from 'lucide-svelte';
  import Home from './components/Home.svelte';
  import ImportPreview from './components/ImportPreview.svelte';
  import JsonPreview from './components/JsonPreview.svelte';
  import XmlPreview from './components/XmlPreview.svelte';
  import OdsPreview from './components/OdsPreview.svelte';
  import type { XmlImportAdapter } from './lib/formats/xml-adapter';
  import type { OdsImportAdapter } from './lib/formats/ods-adapter';
  import XlsxPreview from './components/XlsxPreview.svelte';
  import Editor from './components/Editor.svelte';
  import SheetTabs from './components/SheetTabs.svelte';
  import Dialog from './components/Dialog.svelte';
  import MergeWizard, { type MergeCommitPayload, type MergeWizardSource } from './components/MergeWizard.svelte';
  import ShortcutsDialog from './components/ShortcutsDialog.svelte';
  import { guessHasHeader, parseCsvText, splitHeader } from './lib/csv';
  import {
    listXlsxSheets,
    parseXlsxSheet,
    parseXlsxWorkbook,
    XlsxImportError,
    type XlsxSheetInfo,
  } from './lib/xlsx-import';
  import { detectType } from './lib/data-engine';
  import { formatCount } from './lib/format';
  import {
    beginSave,
    completeSave,
    createSaveState,
    markDirty,
    type SaveState,
  } from './lib/save-status';
  import { SAMPLE_CSV } from './lib/sample';
  import type { Column, Dataset, SheetViewState, Workbook, Worksheet } from './lib/types';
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
    worksheetsFromDatasets,
  } from './lib/workbook';
  import {
    deleteWorkbook,
    listWorkbooks,
    loadWorkbook,
    saveWorkbook,
    PERSIST_CELL_CAP,
    type RecentWorkbook,
  } from './lib/storage';

  type View = 'home' | 'preview' | 'xlsx-preview' | 'json-preview' | 'xml-preview' | 'ods-preview' | 'merge' | 'editor';

  interface MergeFileState extends MergeWizardSource {
    text: string;
  }

  let view = $state<View>('home');
  let workbook = $state<Workbook | null>(null);
  /** Per-sheet editor view state (search/filters/sorts/undo history), keyed by sheet id. */
  let viewStates = $state<Record<string, SheetViewState>>({});
  let pendingFile = $state<{
    name: string;
    text: string;
    bytes: ArrayBuffer;
    format: 'csv' | 'tsv';
  } | null>(null);
  let pendingXlsx = $state<{ name: string; data: Uint8Array; sheets: XlsxSheetInfo[] } | null>(null);
  let pendingJson = $state<{ name: string; text: string; bytes: ArrayBuffer } | null>(null);
  let pendingXml = $state<{
    name: string;
    text: string;
    bytes: ArrayBuffer;
    adapter: XmlImportAdapter;
  } | null>(null);
  let pendingOds = $state<{
    name: string;
    bytes: ArrayBuffer;
    adapter: OdsImportAdapter;
  } | null>(null);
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
  /** When true, the next import appends sheets to the current workbook instead of replacing it. */
  let importAppend = $state(false);
  let pendingDeleteSheetId = $state<string | null>(null);
  let appendCsvInput = $state<HTMLInputElement | null>(null);
  let appendXlsxInput = $state<HTMLInputElement | null>(null);
  let combineWorkspaceInput = $state<HTMLInputElement | null>(null);
  let mergeSources = $state<MergeFileState[]>([]);
  let mergeParsingLabel = $state<string | null>(null);
  let shortcutsOpen = $state(false);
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

  function buildDataset(
    labels: string[],
    dataRows: string[][],
    name: string,
    columnSources?: ImportSheetResult['columnSources'],
    columnTypes?: ImportSheetResult['columnTypes'],
  ): Dataset {
    const columns: Column[] = labels.map((label, ci) => {
      const detected = detectType(dataRows.map((r) => r[ci] ?? ''));
      let width = Math.min(320, Math.max(110, label.length * 9 + 32));
      for (let i = 0; i < dataRows.length && i < 200; i++) {
        width = Math.max(width, Math.min(320, (dataRows[i]?.[ci] ?? '').length * 7.5 + 24));
      }
      const src = columnSources?.[ci];
      return {
        id: uid(),
        label,
        // ODS provenance hint wins over heuristics (Fase 5: "00123" stays text).
        type: columnTypes?.[ci] ?? detected.type,
        visible: true,
        width: Math.round(width),
        ...(detected.currencySymbol ? { currencySymbol: detected.currencySymbol } : {}),
        ...(detected.percent ? { percent: true } : {}),
        // Fase 3 provenance: reconstruction path/kind ride along on the
        // column so JSON export can unflatten after any edit session.
        ...(src ? { sourcePath: src.path, sourceKind: src.kind } : {}),
      };
    });
    const width = columns.length;
    // Memory optimization (Phase E): when every row already matches the
    // column count (the common case — CSV/XLSX parsers and the merge
    // builder all produce uniform rows), reuse the row arrays instead
    // of copying the whole dataset again.
    const rows = dataRows.every((r) => r.length === width)
      ? dataRows
      : dataRows.map((r) => {
          const nr = [...r];
          while (nr.length < width) nr.push('');
          return nr.slice(0, width);
        });
    return { id: uid(), name, columns, rows };
  }

  async function handleFile(file: File, opts: { append?: boolean } = {}) {
    importAppend = !!opts.append && workbook !== null;
    const isXlsx = /\.(xlsx|xlsm)$/i.test(file.name);
    const isLegacyXls = /\.xls$/i.test(file.name) && !isXlsx;
    // TSV (Fase 2) shares the delimited-text preview path; the format
    // tag only steers the preview's default delimiter and profiles.
    const isTsv = /\.(tsv|tab)$/i.test(file.name) || file.type.includes('tab-separated');
    const isCsv =
      !isXlsx &&
      !isLegacyXls &&
      (isTsv ||
        /\.csv$/i.test(file.name) ||
        /\.txt$/i.test(file.name) ||
        file.type.includes('csv') ||
        file.type === 'text/plain');
    if (isLegacyXls) {
      notify(t('app.toastOldXls'), 'error');
      return;
    }
    // JSON (Fase 3) and XML (Fase 4) get their own configuration previews.
    const isJson = /\.json$/i.test(file.name) || file.type === 'application/json';
    const isXml =
      /\.xml$/i.test(file.name) || file.type === 'text/xml' || file.type === 'application/xml';
    const isOds =
      /\.ods$/i.test(file.name) ||
      file.type === 'application/vnd.oasis.opendocument.spreadsheet';
    if (!isCsv && !isXlsx && !isJson && !isXml && !isOds) {
      notify(t('app.toastNotCsvXlsx', { name: file.name }), 'error');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      notify(t('app.toastTooBig'), 'error');
      return;
    }
    try {
      if (isOds) {
        const bytes = await file.arrayBuffer();
        // Lazy chunk: keeps the ODS engine out of the initial bundle.
        const mod = await import('./lib/formats/ods-adapter.js');
        void mod.ensureOdsAdaptersRegistered();
        pendingOds = {
          name: file.name.replace(/\.ods$/i, ''),
          bytes,
          adapter: new mod.OdsImportAdapter(),
        };
        view = 'ods-preview';
      } else if (isXml) {
        const bytes = await file.arrayBuffer();
        const text = new TextDecoder().decode(bytes);
        // Lazy chunk: keeps fast-xml-parser out of the main bundle.
        const mod = await import('./lib/formats/xml-adapter.js');
        void mod.ensureXmlAdaptersRegistered();
        pendingXml = {
          name: file.name.replace(/\.xml$/i, ''),
          text,
          bytes,
          adapter: new mod.XmlImportAdapter(),
        };
        view = 'xml-preview';
      } else if (isJson) {
        const bytes = await file.arrayBuffer();
        const text = new TextDecoder().decode(bytes);
        pendingJson = { name: file.name.replace(/\.json$/i, ''), text, bytes };
        view = 'json-preview';
      } else if (isXlsx) {
        const data = new Uint8Array(await file.arrayBuffer());
        const sheets = listXlsxSheets(data);
        pendingXlsx = { name: file.name.replace(/\.(xlsx|xlsm)$/i, ''), data, sheets };
        view = 'xlsx-preview';
      } else {
        const bytes = await file.arrayBuffer();
        const text = new TextDecoder().decode(bytes);
        pendingFile = {
          name: file.name.replace(/\.(csv|tsv|tab|txt)$/i, ''),
          text,
          bytes,
          format: isTsv ? 'tsv' : 'csv',
        };
        view = 'preview';
      }
    } catch (err) {
      if (err instanceof XlsxImportError) notify(err.message, 'error');
      else notify(t('app.toastUnreadable'), 'error');
    }
  }

  function openFromRows(
    name: string,
    payload: { labels: string[]; dataRows: string[][] },
    sheetName?: string,
  ) {
    const ds = buildDataset(payload.labels, payload.dataRows, name);
    if (importAppend && workbook) {
      const wb = appendDatasetsToWorkbook(workbook, [{ name: sheetName ?? name, dataset: ds }]);
      importAppend = false;
      openWorkbook(wb);
      void persistWorkbook();
      notify(t('app.toastAddedSheet', { count: formatCount(ds.rows.length, getLocaleTag()) }));
      return;
    }
    openWorkbook(workbookFromDataset(name, ds, sheetName));
    void persistWorkbook();
    notify(t('app.toastOpened', { name, count: formatCount(ds.rows.length, getLocaleTag()) }));
  }

  function openAllFromXlsxPreview(payload: {
    sheets: { sheetName: string; labels: string[]; dataRows: string[][] }[];
    failedSheets: string[];
  }) {
    if (!pendingXlsx || payload.sheets.length === 0) return;
    const entries = payload.sheets.map((s) => ({
      name: s.sheetName,
      dataset: buildDataset(s.labels, s.dataRows, pendingXlsx!.name),
    }));
    const failedNote =
      payload.failedSheets.length > 0
        ? t('app.toastFailedSheets', { count: formatCount(payload.failedSheets.length, getLocaleTag()) })
        : '';
    if (importAppend && workbook) {
      const wb = appendDatasetsToWorkbook(workbook, entries);
      importAppend = false;
      openWorkbook(wb);
      void persistWorkbook();
      notify(
        t('app.toastAddedWorksheets', {
          count: formatCount(entries.length, getLocaleTag()),
          name: workbook.name,
          failed: failedNote,
        }),
      );
      return;
    }
    const wb = createWorkbook(pendingXlsx.name, worksheetsFromDatasets(entries));
    openWorkbook(wb);
    void persistWorkbook();
    notify(
      t('app.toastOpenedWorkbook', { name: pendingXlsx.name, count: formatCount(entries.length, getLocaleTag()) }) +
        failedNote,
    );
  }

  async function loadAllXlsxSheets(
    onProgress: (done: number, total: number, currentName: string) => void,
  ) {
    if (!pendingXlsx) throw new Error('No workbook loaded.');
    await new Promise<void>((r) => setTimeout(r, 0));
    return parseXlsxWorkbook(pendingXlsx.data, { onProgress });
  }

  function openFromPreview(payload: { labels: string[]; dataRows: string[][] }) {
    if (!pendingFile) return;
    openFromRows(pendingFile.name, payload);
  }

  function openFromXlsxPreview(payload: { labels: string[]; dataRows: string[][]; sheetName: string }) {
    if (!pendingXlsx) return;
    openFromRows(pendingXlsx.name, payload, payload.sheetName);
  }

  /** Builds worksheets from an adapter import result, attaching provenance (Fase 3/4). */
  function worksheetsFromImportResults(
    sheets: ImportSheetResult[],
    existing: Worksheet[],
  ): Worksheet[] {
    const acc: Worksheet[] = [...existing];
    return sheets.map((s) => {
      const ws = createWorksheet(
        s.name,
        buildDataset(
          s.labels,
          s.dataRows,
          pendingXml?.name ?? pendingJson?.name ?? pendingOds?.name ?? 'SheetSlicer data',
          s.columnSources,
          s.columnTypes,
        ),
        acc,
      );
      const withSource: Worksheet = s.source ? { ...ws, source: s.source } : ws;
      acc.push(withSource);
      return withSource;
    });
  }

  /** Shared open/append flow for adapter import results (JSON Fase 3, XML Fase 4). */
  function openImportResults(workbookName: string, sheets: ImportSheetResult[]) {
    if (sheets.length === 0) return;
    if (importAppend && workbook) {
      const added = worksheetsFromImportResults(sheets, workbook.sheets);
      const wb: Workbook = {
        ...workbook,
        sheets: [...workbook.sheets, ...added],
        activeSheetId: added[0]!.id,
        updatedAt: Date.now(),
      };
      importAppend = false;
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
    const wb = createWorkbook(workbookName, worksheetsFromImportResults(sheets, []));
    openWorkbook(wb);
    void persistWorkbook();
    notify(
      t('app.toastOpenedWorkbook', {
        name: workbookName,
        count: formatCount(sheets.length, getLocaleTag()),
      }),
    );
  }

  function openFromJsonPreview(payload: { sheets: ImportSheetResult[] }) {
    if (!pendingJson) return;
    openImportResults(pendingJson.name, payload.sheets);
  }

  function openFromXmlPreview(payload: { sheets: ImportSheetResult[] }) {
    if (!pendingXml) return;
    openImportResults(pendingXml.name, payload.sheets);
  }

  function openFromOdsPreview(payload: { sheets: ImportSheetResult[] }) {
    if (!pendingOds) return;
    openImportResults(pendingOds.name, payload.sheets);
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
    pendingFile = null;
    pendingXlsx = null;
    importAppend = false;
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
  function addGroupedSheet(name: string, ds: Dataset): string {
    if (!workbook) return name;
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
    const csvs: File[] = [];
    const xlsxs: File[] = [];
    const jsons: File[] = [];
    const xmls: File[] = [];
    const odss: File[] = [];
    let invalid = 0;
    for (const f of files) {
      if (/\.ods$/i.test(f.name) || f.type === 'application/vnd.oasis.opendocument.spreadsheet') odss.push(f);
      else if (/\.xml$/i.test(f.name) || f.type === 'text/xml' || f.type === 'application/xml') xmls.push(f);
      else if (/\.json$/i.test(f.name) || f.type === 'application/json') jsons.push(f);
      else if (/\.(xlsx|xlsm)$/i.test(f.name) || f.type.includes('spreadsheetml')) xlsxs.push(f);
      else if (
        /\.(csv|tsv|tab|txt)$/i.test(f.name) ||
        f.type.includes('csv') ||
        f.type.includes('tab-separated') ||
        f.type === 'text/plain'
      )
        csvs.push(f);
      else invalid++;
    }
    // Single dropped JSON/XML files import directly; combining several
    // structured files arrives with the unified wizard (Fase 6).
    if (odss.length === 1 && csvs.length === 0 && xlsxs.length === 0 && jsons.length === 0 && xmls.length === 0) {
      if (invalid > 0) {
        notify(t('dnd.invalidFiles', { count: formatCount(invalid, getLocaleTag()) }), 'error');
      }
      void handleFile(odss[0]!, { append: true });
      return;
    }
    if (odss.length > 0) invalid += odss.length;
    if (xmls.length === 1 && csvs.length === 0 && xlsxs.length === 0 && jsons.length === 0) {
      if (invalid > 0) {
        notify(t('dnd.invalidFiles', { count: formatCount(invalid, getLocaleTag()) }), 'error');
      }
      void handleFile(xmls[0]!, { append: true });
      return;
    }
    if (xmls.length > 0) invalid += xmls.length;
    if (jsons.length === 1 && csvs.length === 0 && xlsxs.length === 0) {
      if (invalid > 0) {
        notify(t('dnd.invalidFiles', { count: formatCount(invalid, getLocaleTag()) }), 'error');
      }
      void handleFile(jsons[0]!, { append: true });
      return;
    }
    if (jsons.length > 0) invalid += jsons.length;
    if (invalid > 0) {
      notify(t('dnd.invalidFiles', { count: formatCount(invalid, getLocaleTag()) }), 'error');
    }
    if (csvs.length === 0 && xlsxs.length === 0) return;
    if (xlsxs.length > 0 && csvs.length === 0) {
      void handleFile(xlsxs[0]!, { append: true });
      if (xlsxs.length > 1) {
        notify(t('dnd.xlsxOneAtATime', { count: formatCount(xlsxs.length - 1, getLocaleTag()) }), 'info');
      }
      return;
    }
    if (csvs.length === 1 && xlsxs.length === 0) {
      void handleFile(csvs[0]!, { append: true });
      return;
    }
    void openMergeWizard(csvs);
    if (xlsxs.length > 0) {
      notify(t('dnd.mixedNote'), 'info');
    }
  }

  /** Frozen-column config change (Phase G): worksheet-level, persisted via scheduleSave. */
  function handleFrozenChange(ids: string[]) {
    if (!workbook || !currentSheet) return;
    workbook = setWorksheetFrozenColumnIds(workbook, currentSheet.id, ids);
    scheduleSave();
  }

  function pickAppendFile(kind: 'csv' | 'xlsx') {
    importAppend = workbook !== null;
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
  <header class="flex items-center gap-2.5 border-b border-line bg-surface px-4 py-2.5">
    <button class="flex items-center gap-2.5" onclick={backHome} aria-label={t('app.home')}>
      <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accentfg">
        <Table2 size={18} strokeWidth={1.9} />
      </span>
      <span class="text-base font-bold tracking-tight text-fg">
        Sheet<span class="text-accent">Slicer</span>
      </span>
    </button>
    <span class="ml-1 hidden text-sm text-faint sm:inline">{t('app.tagline')}</span>
    <div class="ml-auto flex items-center gap-2">
      <span class="hidden items-center text-xs text-faint md:inline-flex">{t('app.filesStay')}</span>
      <button
        class="rounded-lg border border-line bg-surface p-2 text-muted hover:bg-surface2 hover:text-fg"
        onclick={() => (shortcutsOpen = true)}
        aria-label={t('shortcuts.openAria')}
        title={t('shortcuts.openAria')}
        data-testid="shortcuts-open"
      >
        <Keyboard size={16} />
      </button>
      {#if saveState.status === 'saved'}
        <span class="hidden items-center gap-1 text-xs text-muted sm:inline-flex" data-testid="save-status" data-status="saved">
          <Check size={13} class="text-success" />
          {saveState.lastSavedAt
            ? t('save.savedAt', { time: new Date(saveState.lastSavedAt).toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit' }) })
            : t('save.saved')}
        </span>
      {:else if saveState.status === 'dirty'}
        <span class="hidden items-center gap-1 text-xs text-muted sm:inline-flex" data-testid="save-status" data-status="dirty">
          <CircleDashed size={13} /> {t('save.dirty')}
        </span>
      {:else if saveState.status === 'saving'}
        <span class="hidden items-center gap-1 text-xs text-muted sm:inline-flex" data-testid="save-status" data-status="saving">
          <Loader2 size={13} class="animate-spin" /> {t('save.saving')}
        </span>
      {:else if saveState.status === 'session'}
        <span class="hidden items-center gap-1 text-xs text-muted sm:inline-flex" data-testid="save-status" data-status="session">
          <CircleDashed size={13} /> {t('save.sessionOnly')}
        </span>
      {:else}
        <button
          class="hidden items-center gap-1 rounded-md px-1 text-xs font-medium text-danger hover:bg-dangersoft sm:inline-flex"
          onclick={persistWorkbook}
          data-testid="save-status-error"
          title={t('save.failed')}
        >
          <AlertCircle size={13} /> {t('save.failed')}
        </button>
      {/if}
      <select
        value={getLocale()}
        onchange={(e) => setLocale((e.currentTarget as HTMLSelectElement).value as Locale)}
        class="rounded-lg border border-line bg-surface px-1.5 py-1.5 text-xs text-muted hover:text-fg"
        aria-label={t('app.language')}
        title={t('app.language')}
        data-testid="language-select"
      >
        {#each SUPPORTED_LOCALES as loc (loc)}
          <option value={loc}>{LOCALE_NAMES[loc]}</option>
        {/each}
      </select>
      <button
        class="rounded-lg border border-line bg-surface p-2 text-muted hover:bg-surface2 hover:text-fg"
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
          onCombineFiles={(files) => void openMergeWizard(files)}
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
          bytes={pendingFile.bytes}
          format={pendingFile.format}
          onOpen={openFromPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'json-preview' && pendingJson}
      <div class="h-full overflow-y-auto">
        <JsonPreview
          fileName={pendingJson.name}
          text={pendingJson.text}
          bytes={pendingJson.bytes}
          onOpen={openFromJsonPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'xml-preview' && pendingXml}
      <div class="h-full overflow-y-auto">
        <XmlPreview
          fileName={pendingXml.name}
          text={pendingXml.text}
          bytes={pendingXml.bytes}
          adapter={pendingXml.adapter}
          onOpen={openFromXmlPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'ods-preview' && pendingOds}
      <div class="h-full overflow-y-auto">
        <OdsPreview
          fileName={pendingOds.name}
          bytes={pendingOds.bytes}
          adapter={pendingOds.adapter}
          onOpen={openFromOdsPreview}
          onBack={backHome}
        />
      </div>
    {:else if view === 'xlsx-preview' && pendingXlsx}
      <div class="h-full overflow-y-auto">
        <XlsxPreview
          fileName={pendingXlsx.name}
          sheets={pendingXlsx.sheets}
          loadSheet={loadXlsxSheet}
          loadAllSheets={loadAllXlsxSheets}
          onOpenSingle={openFromXlsxPreview}
          onOpenAll={openAllFromXlsxPreview}
          onBack={backHome}
        />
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
        <SheetTabs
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
        />
        <div class="min-h-0 flex-1">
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
              onDidChange={scheduleSave}
              onAddSheet={addGroupedSheet}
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
