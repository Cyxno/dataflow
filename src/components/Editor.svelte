<script lang="ts">
  import { get } from 'svelte/store';
  import { tick, untrack } from 'svelte';
  import { createVirtualizer } from '@tanstack/svelte-virtual';
  import {
    ArrowDown,
    ArrowUp,
    Calendar,
    ChevronDown,
    Check,
    ChefHat,
    Copy,
    DollarSign,
    Download,
    Eraser,
    Eye,
    EyeOff,
    Filter,
    AlertCircle,
    CircleDashed,
    Loader2,
    Group,
    Hash,
    AlertTriangle,
    ClipboardCheck,
    RefreshCw,
    GitMerge,
    LayoutGrid,
    Plus,
    Replace,
    Scissors,
    Search,
    SlidersHorizontal,
    ToggleLeft,
    Trash2,
    Type,
    Redo2,
    Undo2,
    Wand2,
    X,
    ChevronLeft,
  } from 'lucide-svelte';
  import type {
    Column,
    ColumnFilter,
    DataType,
    Dataset,
    FilterOp,
    SheetViewState,
    SheetSourceMetadata,
    SortSpec,
  } from '../lib/types';
  import { uid } from '../lib/types';
  import RefreshDialog from './RefreshDialog.svelte';
  import JoinDialog from './JoinDialog.svelte';
  import { loadApiConnections } from '../lib/api/connections';
  import { buildDataset } from '../lib/import-build';
  import type { ImportResult } from '../lib/formats/types';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import Menu from './ui/Menu.svelte';
  import MenuItem from './ui/MenuItem.svelte';
  import DrawerPanel from './ui/DrawerPanel.svelte';
  import Button from './ui/Button.svelte';
  import IconButton from './ui/IconButton.svelte';
  import type { SaveState } from '../lib/save-status';
  import type { TranslationKey } from '../lib/locales/en.js';
  import {
    effectiveFrozenIds,
    freezeThroughColumn,
    pushHistorySnapshot,
    redoSnapshotStep,
    sanitizeSheetName,
    undoSnapshotStep,
    uniqueCopyLabel,
  } from '../lib/workbook';
  import {
    applyView,
    computeStats,
    findCells,
    parseBoolean,
    parseDate,
    parseNumber,
    replaceInCell,
    type CellRef,
  } from '../lib/data-engine';
  import { addPreset, createPreset, loadPresets, removePreset, type FilterPreset } from '../lib/presets';
  import {
    addProfile,
    CLEAN_OP_LABELS,
    cleanOpToStep,
    createProfile,
    duplicateProfile,
    loadProfiles,
    removeProfile,
    renameProfile,
    type CleanOpKind,
    type CleaningProfile,
  } from '../lib/profiles';
  import { applyTransform, applyTransformSequence, clearColumnValues, describeTransform, type TransformStep } from '../lib/transform';
  import {
    columnFindings,
    computeQualityChunked,
    type QualityFinding,
    type QualityReport,
  } from '../lib/quality';
  import {
    duplicateExportTemplate,
    loadExportTemplates,
    removeExportTemplate,
    renameExportTemplate,
    resolveExportTemplate,
    saveExportTemplate,
    templateSheetsToExport,
    type ExportTemplate,
  } from '../lib/export-templates';
  // (CSV export goes through CsvExportAdapter since Fase 7.)
  import { CsvExportAdapter } from '../lib/formats/csv-adapter.js';
  import { TsvExportAdapter } from '../lib/formats/tsv-adapter.js';
  import { JsonExportAdapter } from '../lib/formats/json-adapter.js';
  import { ImportCancelledError } from '../lib/formats/types.js';
  import { strToU8, zipSync } from 'fflate';
  import {
    buildXlsxWorkbookBlob,
    cancelXlsxExport,
    downloadBlob,
    ExportCancelledError,
    type XlsxProgress,
  } from '../lib/excel';
  import { formatCell, formatCount } from '../lib/format';
  const fc = (n: number) => formatCount(n, getLocaleTag());
  import Dialog from './Dialog.svelte';
  import ExportWizard, { type ExportConfig } from './ExportWizard.svelte';
  import FindReplace from './FindReplace.svelte';
  import ProfilesDialog from './ProfilesDialog.svelte';
  import TransformPanel from './TransformPanel.svelte';
  import DuplicateFinder from './DuplicateFinder.svelte';
  import SplitMergeDialog from './SplitMergeDialog.svelte';
  import GroupAggregateDialog from './GroupAggregateDialog.svelte';
  import RecipesPanel from './RecipesPanel.svelte';
  import PreviewDialog from './PreviewDialog.svelte';
  import { buildPreviewModel, type PreviewModel } from '../lib/preview';
  import { loadRecipes, type Recipe } from '../lib/recipes';
  import TemplatesDialog from './TemplatesDialog.svelte';

  interface Props {
    dataset: Dataset;
    /** Per-sheet view state owned by the parent (survives sheet switches). */
    viewState: SheetViewState;
    /** All worksheets in the workbook (for multi-sheet export). */
    workbookSheets: { id: string; name: string; dataset: Dataset; source?: SheetSourceMetadata }[];
    activeSheetId: string;
    onDatasetChange: (ds: Dataset) => void;
    onDropFiles: (files: File[]) => void;
    frozenColumnIds: string[];
    onFrozenChange: (ids: string[]) => void;
    onClose: () => void;
    onDidChange: () => void;
    /** Append a prepared dataset as a new worksheet (group & aggregate); returns the final unique sheet name. */
    onAddSheet?: (name: string, dataset: Dataset, source?: SheetSourceMetadata) => string;
    /** Update the active sheet's source provenance (API refresh, Fase F). */
    onSourceChange?: (source: SheetSourceMetadata | undefined) => void;
    notify: (message: string, kind?: 'success' | 'error' | 'info') => void;
    /** Autosave-status van de App-shell; getoond in de editor-statusbalk (Fase 2). */
    saveStatus?: SaveState;
  }
  let { dataset, viewState, workbookSheets, activeSheetId, onDatasetChange, onDropFiles, frozenColumnIds, onFrozenChange, onClose, onDidChange, onAddSheet, onSourceChange, notify, saveStatus }: Props =
    $props();

  // --- API refresh (0.6.0 Fase F) -------------------------------------------
  let refreshOpen = $state(false);
  let joinOpen = $state(false);

  function applyJoin(name: string, ds: Dataset): void {
    onAddSheet?.(name, ds);
    joinOpen = false;
    notify(t('join.created'), 'success');
  }
  const activeSource = $derived(
    workbookSheets.find((s) => s.id === activeSheetId)?.source,
  );
  const refreshConnection = $derived(
    activeSource?.apiConnectionId
      ? loadApiConnections().find((c) => c.id === activeSource.apiConnectionId)
      : undefined,
  );
  function openRefresh(): void {
    if (activeSource?.apiConnectionId && !refreshConnection) {
      notify(t('refresh.missingConnection'), 'error');
      return;
    }
    refreshOpen = true;
  }
  function applyApiRefresh(mode: 'replace' | 'new', result: ImportResult): void {
    const first = result.sheets[0];
    if (!first) return;
    if (mode === 'replace') {
      const preserveIds = new Map(dataset.columns.map((c) => [c.label, c.id]));
      const ds = buildDataset(first.labels, first.dataRows, dataset.name, first.columnSources, first.columnTypes, {
        preserveIdsByLabel: preserveIds,
      });
      pushHistory();
      setDataset(ds);
      onSourceChange?.(first.source);
    } else {
      // Pre-build every dataset first so a build failure cannot leave
      // a half-added set of sheets behind (atomicity, Fase F review M3).
      const built = result.sheets.map((s) => ({
        name: s.name,
        ds: buildDataset(s.labels, s.dataRows, s.name, s.columnSources, s.columnTypes),
        source: s.source,
      }));
      for (const b of built) onAddSheet?.(b.name, b.ds, b.source);
    }
    refreshOpen = false;
  }

  /** All dataset mutations go through here so the parent workbook stays in sync. */
  function setDataset(ds: Dataset) {
    onDatasetChange(ds);
  }

  const ROW_HEIGHT = 34;
  const ROW_NUM_WIDTH = 52;

  /* ---------------- view state (mirrors the parent-owned SheetViewState) ---------------- */
  let search = $state(viewState.search);
  let filters = $state<ColumnFilter[]>(viewState.filters);
  let sorts = $state<SortSpec[]>(viewState.sorts);
  // Keep the parent's per-sheet state current on every change (undo history included).
  $effect(() => {
    viewState.search = search;
    viewState.filters = filters;
    viewState.sorts = sorts;
    viewState.history = history;
    viewState.redoStack = redoStack;
    viewState.scrollRowIndex = scrollRowIndex;
  });
  let showFilters = $state(false);
  let showFindReplace = $state(false);
  /* Fase 2: één tabbed inspector i.p.v. vier stapelbare asides (Quality/Columns/Transform/Recipes). */
  type InspectorTab = 'quality' | 'columns' | 'transform' | 'recipes';
  let inspectorTab = $state<InspectorTab | null>(null);
  let inspectorReturnFocus: HTMLElement | null = null;
  // Transform/Recipes mounten pas bij eerste bezoek aan hun tab en blijven daarna
  // gemount (verborgen) — zo blijft de DOM schoon vóór eerste gebruik (review M1).
  let transformEverOpened = $state(false);
  let recipesEverOpened = $state(false);
  function openInspector(tab: InspectorTab) {
    if (inspectorTab === null) {
      inspectorReturnFocus = document.activeElement as HTMLElement | null;
    }
    // Review M1: een transform-preset hoort alleen bij de Transform-tab; bij
    // overstappen naar een andere tab wisssen, anders herrijst hij later ten onrechte.
    if (tab !== 'transform') transformPreset = null;
    if (tab === 'transform') transformEverOpened = true;
    if (tab === 'recipes') recipesEverOpened = true;
    inspectorTab = tab;
  }
  function toggleInspector(tab: InspectorTab) {
    if (inspectorTab === tab) closeInspector();
    else openInspector(tab);
  }
  function closeInspector() {
    inspectorTab = null;
    transformPreset = null;
    const back = inspectorReturnFocus;
    inspectorReturnFocus = null;
    if (back?.isConnected) back.focus();
  }
  // Bij openen (null → tab): focus naar de sluitknop; sluiten herstelt via
  // closeInspector. Review M2: alleen op de null-overgang focussen — niet bij
  // elke tabwissel, anders verliest toetsenbordnavigatie haar plaats.
  let prevInspectorTab: InspectorTab | null = null;
  $effect(() => {
    const cur = inspectorTab;
    const was = prevInspectorTab;
    prevInspectorTab = cur;
    if (cur && was === null) {
      void tick().then(() => {
        if (inspectorTab) document.querySelector<HTMLElement>('[data-testid="inspector-close"]')?.focus();
      });
    }
  });
  const inspectorTabs = $derived([
    { id: 'quality' as InspectorTab, label: t('quality.title') },
    { id: 'columns' as InspectorTab, label: t('editor.columns') },
    { id: 'transform' as InspectorTab, label: t('panel.title') },
    { id: 'recipes' as InspectorTab, label: t('recipe.openButton') },
  ]);
  const inspectorTitle = $derived(
    inspectorTab === 'quality'
      ? t('quality.title')
      : inspectorTab === 'columns'
        ? t('editor.columns')
        : inspectorTab === 'transform'
          ? t('panel.title')
          : t('recipe.title'),
  );
  let transformPreset = $state<TransformStep[] | null>(null);
  let showDuplicates = $state(false);
  let showSplitMerge = $state(false);
  let showGroup = $state(false);
  let recipes = $state<Recipe[]>(loadRecipes());

  /* Toolbar-knopklassen (Fase 2): één taal voor openers en toggles; pressed = accent-soft + aria-pressed. */
  const TB =
    'inline-flex shrink-0 items-center gap-1.5 rounded-control px-2.5 py-1.5 text-sm font-medium transition-colors';
  const tbToggle = (active: boolean) =>
    `${TB} ${active ? 'bg-accentsoft text-fg' : 'text-muted hover:bg-surface2 hover:text-fg'}`;

  /* ---- data quality (Phase E): chunked recompute, stale-guarded ---- */
  let qualityReport = $state<QualityReport | null>(null);
  let highlightColId = $state<string | null>(null);
  let qualityToken = 0;
  $effect(() => {
    void dataset;
    const token = ++qualityToken;
    const ds = dataset;
    const timer = setTimeout(() => {
      void computeQualityChunked(ds, () => token !== qualityToken).then((r) => {
        if (r && token === qualityToken) qualityReport = r;
      });
    }, 250);
    return () => clearTimeout(timer);
  });

  const qualityGroups = $derived.by(() => {
    if (!qualityReport) return [];
    return qualityReport.columns
      .map((q) => ({ q, findings: columnFindings(q) }))
      .filter((g) => g.findings.length > 0);
  });

  const QUALITY_KIND_KEYS: Record<QualityFinding['kind'], TranslationKey> = {
    empty: 'quality.empty',
    whitespace: 'quality.whitespace',
    padded: 'quality.padded',
    duplicates: 'quality.duplicates',
    invalidDates: 'quality.invalidDates',
    mixedDateFormats: 'quality.mixedDateFormats',
    numbers: 'quality.numbers',
    deviating: 'quality.deviating',
    caseVariants: 'quality.caseVariants',
  };

  function qualityAction(f: QualityFinding): { label: string; run: () => void } | null {
    switch (f.kind) {
      case 'padded':
      case 'whitespace':
        return { label: t('quality.actionOpenTransform'), run: () => openTransformWith([{ kind: 'trimWhitespace' }]) };
      case 'duplicates':
        return { label: t('quality.actionDedupe'), run: () => openTransformWith([{ kind: 'removeDuplicates', keyColumnIds: [f.columnId] }]) };
      case 'invalidDates':
      case 'mixedDateFormats':
        return { label: t('quality.actionOpenTransform'), run: () => openTransformWith([{ kind: 'normalizeDates', columnId: f.columnId }]) };
      case 'numbers':
      case 'deviating':
        return { label: t('quality.actionReviewType'), run: () => openInspector('columns') };
      case 'caseVariants':
        return { label: t('quality.actionLowercase'), run: () => openTransformWith([{ kind: 'lowerCase', columnId: f.columnId }]) };
      default:
        return null;
    }
  }

  function selectQualityColumn(columnId: string) {
    const col = dataset.columns.find((c) => c.id === columnId);
    if (!col) return;
    if (!col.visible) {
      setColumns(dataset.columns.map((c) => (c.id === columnId ? { ...c, visible: true } : c)));
    }
    highlightColId = columnId;
    setTimeout(() => {
      if (highlightColId === columnId) highlightColId = null;
    }, 1800);
    if (scrollEl) {
      let left = 0;
      for (const { col: c, dWidth } of displayCols) {
        if (c.id === columnId) break;
        left += dWidth;
      }
      scrollEl.scrollLeft = Math.max(0, left - 8);
    }
  }

  let transformSeed = $state(0);
  function openTransformWith(steps: TransformStep[]) {
    transformPreset = steps;
    transformSeed += 1;
    openInspector('transform');
  }
  let highlight = $state<CellRef | null>(null);
  let presets = $state<FilterPreset[]>(loadPresets());
  let presetName = $state('');
  let selectedPresetId = $state('');
  let profiles = $state<CleaningProfile[]>(loadProfiles());
  let exportTemplates = $state<ExportTemplate[]>(loadExportTemplates());
  let templatesOpen = $state(false);
  let exportTemplateId = $state<string | null>(null);
  let profilesOpen = $state(false);
  let cleanOpen = $state(false);
  let exportOpen = $state(false);
  let exporting = $state(false);
  let exportProgress = $state<XlsxProgress | null>(null);
  let exportAbort: AbortController | null = null;

  let editing = $state<{ row: number; col: number; value: string } | null>(null);
  let renamingId = $state<string | null>(null);
  let renameValue = $state('');
  let dragColId = $state<string | null>(null);
  let confirm = $state<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    /** Fase 6: when present, the generic PreviewDialog renders instead of Dialog. */
    preview?: PreviewModel;
    action: () => void;
  } | null>(null);

  /* ---------------- derived data ---------------- */
  const viewRows = $derived(
    applyView(dataset, { filters, sorts, search }),
  );
  const visibleCols = $derived(
    dataset.columns
      .map((col, idx) => ({ col, idx }))
      .filter((v) => v.col.visible),
  );
  const baseTotalWidth = $derived(
    ROW_NUM_WIDTH + visibleCols.reduce((s, v) => s + v.col.width, 0),
  );
  // On wide screens, spread leftover space across columns so the table
  // fills the window. Disabled as soon as the user resizes a column.
  let containerW = $state(0);
  let distribute = $state(true);
  const displayCols = $derived.by(() => {
    const extra = distribute ? containerW - baseTotalWidth : 0;
    const baseSum = visibleCols.reduce((s, v) => s + v.col.width, 0) || 1;
    return visibleCols.map((v) => ({
      ...v,
      dWidth: extra > 0 ? Math.round(v.col.width + (extra * v.col.width) / baseSum) : v.col.width,
    }));
  });
  const totalWidth = $derived(
    ROW_NUM_WIDTH + displayCols.reduce((s, v) => s + v.dWidth, 0),
  );
  /** Frozen prefix cells: sticky left offsets from real display widths (+ row-number width). */
  const frozenCells = $derived.by(() => {
    const frozen = new Set(effectiveFrozenIds(dataset.columns, frozenColumnIds));
    const map = new Map<string, { left: number; isLast: boolean }>();
    let left = ROW_NUM_WIDTH;
    for (const { col, dWidth } of displayCols) {
      if (!frozen.has(col.id)) break;
      map.set(col.id, { left, isLast: false });
      left += dWidth;
    }
    const last = [...map.keys()].at(-1);
    if (last) map.get(last)!.isLast = true;
    return map;
  });

  const stats = $derived(computeStats(dataset));

  const inconsistentCells = $derived.by(() => {
    const set = new Set<string>();
    dataset.columns.forEach((col, ci) => {
      if (col.type === 'text') return;
      for (let ri = 0; ri < dataset.rows.length; ri++) {
        const v = dataset.rows[ri]?.[ci] ?? '';
        if (v.trim() === '') continue;
        const ok =
          col.type === 'number' || col.type === 'currency'
            ? parseNumber(v) !== null
            : col.type === 'date'
              ? parseDate(v) !== null
              : parseBoolean(v) !== null;
        if (!ok) set.add(`${ri}:${ci}`);
      }
    });
    return set;
  });

  const emptyColumnIds = $derived.by(() => {
    const ids = new Set<string>();
    dataset.columns.forEach((col, ci) => {
      if (dataset.rows.every((r) => (r[ci] ?? '').trim() === '')) ids.add(col.id);
    });
    return ids;
  });

  /* ---------------- virtualization ---------------- */
  let scrollEl = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!scrollEl) return;
    const el = scrollEl;
    containerW = el.clientWidth;
    const ro = new ResizeObserver(() => {
      containerW = el.clientWidth;
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  const virtualizer = createVirtualizer({
    count: viewRows.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  $effect(() => {
    const count = viewRows.length;
    get(virtualizer).setOptions({
      count,
      getScrollElement: () => scrollEl,
      estimateSize: () => ROW_HEIGHT,
      overscan: 12,
    });
  });
  const virtualItems = $derived($virtualizer.getVirtualItems());
  const virtualTotal = $derived($virtualizer.getTotalSize());

  /* ---------------- persistence signal (debounce + status live in App) ---------------- */
  let firstPersistSignal = true;
  $effect(() => {
    void dataset;
    // Skip the mount-time run: opening a sheet is not a change.
    if (firstPersistSignal) {
      firstPersistSignal = false;
      return;
    }
    // untrack: scheduleSave reads App workbook state — subscribing this
    // effect to it would re-trigger on every App render (update loop).
    untrack(() => onDidChange());
  });

  /* ---------------- per-sheet scroll position ---------------- */
  let scrollRowIndex = $state(viewState.scrollRowIndex);
  $effect(() => {
    const first = virtualItems[0]?.index;
    if (first !== undefined && first !== scrollRowIndex) scrollRowIndex = first;
  });
  // Restore scroll position once, when this sheet mounts with a saved position.
  $effect(() => {
    const target = untrack(() => scrollRowIndex);
    if (target > 0) get(virtualizer).scrollToIndex(target, { align: 'start' });
  });

  /* ---------------- undo/redo (per-sheet stacks live in viewState) ---------------- */
  let history = $state<string[]>(viewState.history);
  let redoStack = $state<string[]>(viewState.redoStack);
  function snapshot(): string {
    return JSON.stringify({ columns: dataset.columns, rows: dataset.rows });
  }
  function pushHistory() {
    const r = pushHistorySnapshot(history, redoStack, snapshot());
    history = r.history;
    redoStack = r.redoStack;
  }
  function applySnapshotString(snap: string) {
    const parsed = JSON.parse(snap) as { columns: Column[]; rows: string[][] };
    setDataset({ ...dataset, columns: parsed.columns, rows: parsed.rows });
  }
  function undo() {
    const r = undoSnapshotStep(history, redoStack, snapshot());
    if (!r.restored) return;
    history = r.history;
    redoStack = r.redoStack;
    applySnapshotString(r.restored);
    notify(t('editor.toastUndone'));
  }
  function redo() {
    const r = redoSnapshotStep(history, redoStack, snapshot());
    if (!r.restored) return;
    history = r.history;
    redoStack = r.redoStack;
    applySnapshotString(r.restored);
    notify(t('editor.toastRedone'));
  }

  /* ---------------- keyboard shortcuts (context-aware, input-safe) ---------------- */
  let searchInput = $state<HTMLInputElement | null>(null);

  function isTypingContext(e: KeyboardEvent): boolean {
    const el = e.target as HTMLElement | null;
    return !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
  }

  /** Closes the topmost overlay; returns true when something was closed. */
  function closeTopOverlay(): boolean {
    if (colMenu) { closeColMenu(); return true; }
    if (confirm) { confirm = null; return true; }
    if (templatesOpen) { templatesOpen = false; return true; }
    if (profilesOpen) { profilesOpen = false; return true; }
    if (exportOpen && !exporting) { exportOpen = false; return true; }
    if (inspectorTab) { closeInspector(); return true; }
    if (showDuplicates) { showDuplicates = false; return true; }
    if (showSplitMerge) { showSplitMerge = false; return true; }
    if (showGroup) { showGroup = false; return true; }
    if (showFindReplace) { showFindReplace = false; return true; }
    if (showFilters) { showFilters = false; return true; }
    if (cleanOpen) { cleanOpen = false; return true; }
    return false;
  }

  $effect(() => {
    const handler = (e: KeyboardEvent) => {
      // Cell editing owns the keyboard entirely (its input handles Escape/Enter).
      if (editing) return;
      if (e.key === 'Escape') {
        if (closeTopOverlay()) e.preventDefault();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // Find/export are safe to trigger from inside a text field (they don't edit text).
      if (mod && key === 'f') {
        e.preventDefault();
        searchInput?.focus();
        searchInput?.select();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        exportOpen = true;
        return;
      }
      // Undo/redo must never hijack native text-field undo while typing.
      if (isTypingContext(e)) return;
      if (!mod) return;
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  /* ---------------- drag & drop files onto the worksheet ---------------- */
  let dragCounter = $state(0);
  const draggingFiles = $derived(dragCounter > 0);
  function dragHasFiles(e: DragEvent): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }


  /* ---------------- column operations ---------------- */
  function setColumns(columns: Column[], rows: string[][] = dataset.rows) {
    setDataset({ ...dataset, columns, rows });
  }

  function renameColumn(id: string, label: string) {
    const clean = label.trim();
    if (!clean) return;
    pushHistory();
    setColumns(dataset.columns.map((c) => (c.id === id ? { ...c, label: clean } : c)));
  }

  function moveColumn(fromId: string, toId: string) {
    if (fromId === toId) return;
    const from = dataset.columns.findIndex((c) => c.id === fromId);
    const to = dataset.columns.findIndex((c) => c.id === toId);
    if (from < 0 || to < 0) return;
    pushHistory();
    const cols = [...dataset.columns];
    const [moved] = cols.splice(from, 1);
    cols.splice(to, 0, moved!);
    const order = cols.map((c) => dataset.columns.indexOf(c));
    const rows = dataset.rows.map((r) => order.map((oi) => r[oi] ?? ''));
    setColumns(cols, rows);
  }

  function moveColumnBy(id: string, dir: 1 | -1) {
    const i = dataset.columns.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= dataset.columns.length) return;
    const target = dataset.columns[j]!;
    moveColumn(id, target.id);
  }

  function removeColumn(id: string) {
    const idx = dataset.columns.findIndex((c) => c.id === id);
    if (idx < 0) return;
    pushHistory();
    const cols = dataset.columns.filter((c) => c.id !== id);
    const rows = dataset.rows.map((r) => r.filter((_, i) => i !== idx));
    filters = filters.filter((f) => f.columnId !== id);
    sorts = sorts.filter((s) => s.columnId !== id);
    setColumns(cols, rows);
  }

  function duplicateColumn(id: string) {
    const idx = dataset.columns.findIndex((c) => c.id === id);
    if (idx < 0) return;
    pushHistory();
    const src = dataset.columns[idx]!;
    const copy: Column = { ...src, id: uid(), label: uniqueCopyLabel(dataset.columns.map((c) => c.label), src.label) };
    const cols = [...dataset.columns];
    cols.splice(idx + 1, 0, copy);
    const rows = dataset.rows.map((r) => {
      const nr = [...r];
      nr.splice(idx + 1, 0, r[idx] ?? '');
      return nr;
    });
    setColumns(cols, rows);
  }

  /** Changes a column's type through the transform engine (values untouched, no coercion). */
  function changeColumnType(id: string, to: DataType) {
    if (dataset.columns.find((c) => c.id === id)?.type === to) return;
    pushHistory();
    const r = applyTransform(dataset, { kind: 'changeType', columnId: id, to }, getLocale());
    if (!r.error) setDataset(r.dataset);
  }

  function clearColumn(id: string) {
    const col = dataset.columns.find((c) => c.id === id);
    if (!col) return;
    confirm = {
      title: t('contextmenu.clearConfirmTitle'),
      message: t('contextmenu.clearConfirmMsg', { label: col.label }),
      confirmLabel: t('contextmenu.clearConfirmBtn'),
      danger: true,
      action: () => {
        pushHistory();
        const r = clearColumnValues(dataset, id, getLocale());
        if (!r.error) {
          setDataset(r.dataset);
          notify(t('editor.toastColumnCleared', { label: col.label }));
        }
      },
    };
  }

  /* ---------------- column context menu (Phase D) ---------------- */
  let colMenu = $state<{ colId: string; x: number; y: number } | null>(null);
  let colMenuTypeOpen = $state(false);
  let colMenuActive = $state(0);
  let colMenuEl = $state<HTMLElement | null>(null);

  interface ColMenuItem {
    id: string;
    label: string;
    action?: () => void;
    danger?: boolean;
    disabled?: boolean;
    checked?: boolean;
    expandable?: boolean;
    indent?: boolean;
  }

  const colMenuItems: ColMenuItem[] = $derived.by(() => {
    if (!colMenu) return [];
    const col = dataset.columns.find((c) => c.id === colMenu!.colId);
    if (!col) return [];
    const items: ColMenuItem[] = [
      {
        id: 'rename', label: t('editor.renameAria'),
        action: () => { renamingId = col.id; renameValue = col.label; },
      },
      { id: 'duplicate', label: t('editor.duplicateTitle'), action: () => duplicateColumn(col.id) },
      { id: 'clear', label: t('contextmenu.clear'), action: () => clearColumn(col.id) },
      { id: 'type', label: t('contextmenu.type'), expandable: true, action: () => (colMenuTypeOpen = !colMenuTypeOpen) },
    ];
    if (colMenuTypeOpen) {
      for (const dt of ['text', 'number', 'currency', 'date', 'boolean'] as DataType[]) {
        items.push({
          id: `type:${dt}`,
          label: t(`types.${dt}` as TranslationKey),
          indent: true,
          checked: col.type === dt,
          action: () => changeColumnType(col.id, dt),
        });
      }
    }
    items.push(
      {
        id: 'freezeThrough',
        label:
          dataset.columns.filter((c) => c.visible).findIndex((c) => c.id === col.id) === 0
            ? t('contextmenu.freeze')
            : t('contextmenu.freezeThrough'),
        action: () => onFrozenChange(freezeThroughColumn(dataset.columns, frozenColumnIds, col.id)),
      },
      ...(effectiveFrozenIds(dataset.columns, frozenColumnIds).length > 0
        ? [{ id: 'unfreeze', label: t('contextmenu.unfreeze'), action: () => onFrozenChange([]) }]
        : []),
      {
        id: 'visibility',
        label: col.visible ? t('editor.hideColumnTitle') : t('editor.showColumnTitle'),
        action: () => setColumns(dataset.columns.map((c) => (c.id === col.id ? { ...c, visible: !c.visible } : c))),
      },
      {
        id: 'delete', label: t('editor.removeTitle'), danger: true,
        action: () =>
          (confirm = {
            title: t('editor.removeTitle'),
            message: t('editor.removeColumnMsg', { label: col.label }),
            confirmLabel: t('editor.removeTitle'),
            danger: true,
            action: () => removeColumn(col.id),
          }),
      },
    );
    return items;
  });

  function openColMenu(colId: string, clientX: number, clientY: number) {
    const MENU_W = 224;
    const MENU_H = 360;
    colMenu = {
      colId,
      x: Math.max(8, Math.min(clientX, window.innerWidth - MENU_W - 8)),
      y: Math.max(8, Math.min(clientY, window.innerHeight - MENU_H - 8)),
    };
    colMenuTypeOpen = false;
    colMenuActive = 0;
  }

  function closeColMenu(returnFocus = true) {
    const colId = colMenu?.colId;
    colMenu = null;
    colMenuTypeOpen = false;
    if (returnFocus && colId) {
      document.getElementById(`col-menu-btn-${colId}`)?.focus();
    }
  }

  function activateMenuItem(item: ColMenuItem) {
    if (item.disabled) return;
    if (item.expandable) {
      item.action?.();
      return;
    }
    const action = item.action;
    closeColMenu(false);
    action?.();
  }

  function onColMenuKeydown(e: KeyboardEvent) {
    const enabled = colMenuItems.map((item, i) => ({ item, i })).filter((x) => !x.item.disabled);
    if (enabled.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const pos = enabled.findIndex((x) => x.i === colMenuActive);
      const nextPos =
        e.key === 'ArrowDown'
          ? (pos + 1) % enabled.length
          : (pos - 1 + enabled.length) % enabled.length;
      colMenuActive = enabled[nextPos]!.i;
      colMenuEl?.querySelectorAll<HTMLElement>('[data-menu-item]')[colMenuActive]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      const item = colMenuItems[colMenuActive];
      if (item) {
        e.preventDefault();
        e.stopPropagation();
        activateMenuItem(item);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeColMenu();
    }
  }

  $effect(() => {
    if (colMenu) {
      // Focus the first item once the menu mounts.
      queueMicrotask(() => {
        colMenuEl?.querySelectorAll<HTMLElement>('[data-menu-item]')[colMenuActive]?.focus();
      });
    }
  });

  function startResize(e: MouseEvent, colId: string) {
    e.preventDefault();
    e.stopPropagation();
    distribute = false;
    const col = dataset.columns.find((c) => c.id === colId);
    if (!col) return;
    const startX = e.clientX;
    const startW = col.width;
    const onMove = (ev: MouseEvent) => {
      const w = Math.min(520, Math.max(72, startW + (ev.clientX - startX)));
      setDataset({
        ...dataset,
        columns: dataset.columns.map((c) => (c.id === colId ? { ...c, width: w } : c)),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  /* ---------------- sorting ---------------- */
  function toggleSort(colId: string, multi: boolean) {
    if (!multi) {
      const existing = sorts.find((s) => s.columnId === colId);
      if (!existing) sorts = [{ columnId: colId, dir: 'asc' }];
      else if (existing.dir === 'asc') sorts = [{ columnId: colId, dir: 'desc' }];
      else sorts = [];
      return;
    }
    const i = sorts.findIndex((s) => s.columnId === colId);
    if (i < 0) sorts = [...sorts, { columnId: colId, dir: 'asc' }];
    else if (sorts[i]!.dir === 'asc') sorts = sorts.map((s, si) => (si === i ? { ...s, dir: 'desc' as const } : s));
    else sorts = sorts.filter((_, si) => si !== i);
  }
  function sortIndex(colId: string): number {
    return sorts.findIndex((s) => s.columnId === colId);
  }

  /* ---------------- filtering ---------------- */
  const opLabel = (op: FilterOp): string => t(`ops.${op}` as TranslationKey);
  function opsForType(type: DataType): FilterOp[] {
    if (type === 'number' || type === 'currency')
      return ['contains', 'equals', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'];
    if (type === 'date') return ['before', 'after', 'equals', 'empty', 'notEmpty'];
    if (type === 'boolean') return ['equals', 'empty', 'notEmpty'];
    return ['contains', 'equals', 'notContains', 'empty', 'notEmpty'];
  }
  function defaultOp(type: DataType): FilterOp {
    if (type === 'number' || type === 'currency') return 'gt';
    if (type === 'date') return 'after';
    if (type === 'boolean') return 'equals';
    return 'contains';
  }
  function addFilter() {
    const col = visibleCols[0]?.col ?? dataset.columns[0];
    if (!col) return;
    filters = [...filters, { columnId: col.id, op: defaultOp(col.type), value: '' }];
    showFilters = true;
  }
  function updateFilter(i: number, patch: Partial<ColumnFilter>) {
    filters = filters.map((f, fi) => (fi === i ? { ...f, ...patch } : f));
  }
  function columnById(id: string): Column | undefined {
    return dataset.columns.find((c) => c.id === id);
  }

  /* ---------------- cell editing ---------------- */
  function startEdit(row: number, col: number) {
    editing = { row, col, value: dataset.rows[row]?.[col] ?? '' };
  }
  function commitEdit() {
    if (!editing) return;
    const { row, col, value } = editing;
    editing = null;
    const current = dataset.rows[row]?.[col] ?? '';
    if (value === current) return;
    pushHistory();
    const rows = dataset.rows.slice();
    const r = [...(rows[row] ?? [])];
    r[col] = value;
    rows[row] = r;
    setDataset({ ...dataset, rows });
  }

  /* ---------------- cleaning ---------------- */
  function untrimmedCount(): number {
    let n = 0;
    for (const r of dataset.rows) for (const c of r) if (c !== c.trim()) n++;
    return n;
  }
  /**
   * Applies transformation steps after a confirmation dialog that
   * previews per-step affected counts and any incompatibilities.
   * The preview runs the sequence on the current dataset; confirming
   * applies exactly that computed result under one undo snapshot.
   */
  function requestApplySteps(steps: TransformStep[], title: string, confirmLabel: string) {
    cleanOpen = false;
    const preview = applyTransformSequence(dataset, steps, getLocale());
    const lines = preview.results
      .map(
        (r, i) =>
          `${i + 1}. ${describeTransform(r.step, dataset, getLocale())}${r.error ? ` — skipped: ${r.error}` : ` (${fc(r.affected)} changed)`}. `,
      )
      .join(' ');
    const errorCount = preview.results.filter((r) => r.error).length;
    confirm = {
      title,
      message:
        t('editor.applyStepsIntro', { lines }) +
        (errorCount > 0 ? t('editor.applyStepsSkipped', { count: errorCount }) : ''),
      // Fase 6: generic preview over the exact computed result. Skipped
      // steps stay a non-blocking warning (legacy apply-with-skips behaviour);
      // row identity is auto (aligned only for same-shape in-place edits).
      preview: buildPreviewModel({
        before: dataset,
        after: preview.dataset,
        title,
        description: lines,
        operation: 'transform',
        warnings: errorCount > 0
          ? [{ level: 'warning', message: t('editor.applyStepsSkipped', { count: errorCount }) }]
          : [],
      }),
      confirmLabel,
      action: () => {
        pushHistory();
        setDataset(preview.dataset);
        const ids = new Set(preview.dataset.columns.map((c) => c.id));
        filters = filters.filter((f) => ids.has(f.columnId));
        sorts = sorts.filter((s) => ids.has(s.columnId));
        if (highlight && !ids.has(dataset.columns[highlight.col]?.id ?? '')) highlight = null;
        notify(t('editor.toastStepsDone', { title }));
      },
    };
  }

  /**
   * Duplicate Finder apply (0.4.0 Fase 1): the dialog already previewed
   * the exact result; applying it is precisely one undo step. Columns
   * are unchanged, so filters/sorts stay valid; the row highlight is
   * cleared because row indexes shift after removal.
   */
  function applyDuplicateRemoval(next: Dataset, removedCount: number) {
    pushHistory();
    setDataset(next);
    highlight = null;
    showDuplicates = false;
    notify(t('dup.toastRemoved', { count: fc(removedCount) }));
  }

  /**
   * Split/Merge dialog apply (0.4.0 Fase 2): receives the exact dataset
   * the dialog previewed; applying is precisely one undo step. Filters,
   * sorts and the highlight are pruned when their column disappeared.
   */
  function applySplitMerge(next: Dataset) {
    pushHistory();
    setDataset(next);
    const ids = new Set(next.columns.map((c) => c.id));
    filters = filters.filter((f) => ids.has(f.columnId));
    sorts = sorts.filter((s) => ids.has(s.columnId));
    if (highlight && !ids.has(dataset.columns[highlight.col]?.id ?? '')) highlight = null;
    showSplitMerge = false;
    notify(t('editor.toastStepsDone', { title: t('sm.title') }));
  }

  /**
   * Group & aggregate apply (0.4.0 Fase 3). New-sheet path delegates to the
   * parent workbook (source sheet untouched). Replace path keeps sheet
   * identity (dataset id/name) and is exactly one undo step.
   */
  function applyGroupNewSheet(name: string, result: Dataset) {
    const finalName = onAddSheet?.(name, result) ?? name;
    showGroup = false;
    notify(t('grp.toastSheetAdded', { name: finalName }));
  }

  function applyGroupReplace(result: Dataset) {
    const highlightedId = highlight ? (dataset.columns[highlight.col]?.id ?? '') : '';
    pushHistory();
    setDataset({ ...result, id: dataset.id, name: dataset.name });
    const ids = new Set(result.columns.map((c) => c.id));
    filters = filters.filter((f) => ids.has(f.columnId));
    sorts = sorts.filter((s) => ids.has(s.columnId));
    if (highlight && !ids.has(highlightedId)) highlight = null;
    showGroup = false;
    notify(t('grp.toastReplaced'));
  }

  /**
   * Recipe apply (0.4.0 Fase 5): the panel previewed the exact result
   * (all-or-nothing run); applying is precisely one undo step. Filters,
   * sorts and the highlight are pruned when their column disappeared.
   */
  function applyRecipeResult(next: Dataset, recipeName: string) {
    const highlightedId = highlight ? (dataset.columns[highlight.col]?.id ?? '') : '';
    pushHistory();
    setDataset(next);
    const ids = new Set(next.columns.map((c) => c.id));
    filters = filters.filter((f) => ids.has(f.columnId));
    sorts = sorts.filter((s) => ids.has(s.columnId));
    if (highlight && !ids.has(highlightedId)) highlight = null;
    closeInspector();
    notify(t('recipe.toastApplied', { name: recipeName }));
  }

  function requestCleanOps(ops: CleanOpKind[], title: string, confirmLabel: string) {
    requestApplySteps(ops.map(cleanOpToStep), title, confirmLabel);
  }

  function requestClean(kind: CleanOpKind) {
    const titles: Record<CleanOpKind, { title: string; confirmLabel: string }> = {
      emptyRows: { title: t('clean.emptyRows'), confirmLabel: t('clean.emptyRows') },
      duplicates: { title: t('clean.duplicates'), confirmLabel: t('clean.removeDuplicatesBtn') },
      trim: { title: t('clean.trim'), confirmLabel: t('clean.trim') },
      names: { title: t('clean.names'), confirmLabel: t('clean.names') },
      emptyCols: { title: t('clean.emptyCols'), confirmLabel: t('clean.emptyCols') },
    };
    const entry = titles[kind];
    requestCleanOps([kind], entry.title, entry.confirmLabel);
  }

  /* ---------------- find & replace ---------------- */
  function navigateToCell(ref: CellRef) {
    const viewIdx = viewRows.indexOf(ref.row);
    if (viewIdx < 0) {
      notify(t('editor.toastMatchHidden'), 'info');
      return;
    }
    highlight = { ...ref };
    get(virtualizer).scrollToIndex(viewIdx, { align: 'center' });
  }

  function replaceOneCell(ref: CellRef, find: string, replace: string, caseSensitive: boolean) {
    const current = dataset.rows[ref.row]?.[ref.col] ?? '';
    const next = replaceInCell(current, find, replace, caseSensitive);
    if (next === current) return;
    pushHistory();
    const rows = dataset.rows.slice();
    const r = [...(rows[ref.row] ?? [])];
    r[ref.col] = next;
    rows[ref.row] = r;
    setDataset({ ...dataset, rows });
  }

  function replaceAllCells(
    find: string,
    replace: string,
    columnIndex: number | undefined,
    caseSensitive: boolean,
  ): number {
    const matches = findCells(dataset.rows, { find, columnIndex, caseSensitive });
    if (matches.length === 0) return 0;
    pushHistory();
    const byRow = new Map<number, number[]>();
    for (const m of matches) {
      const arr = byRow.get(m.row) ?? [];
      arr.push(m.col);
      byRow.set(m.row, arr);
    }
    const rows = dataset.rows.slice();
    for (const [ri, cols] of byRow) {
      const r = [...(rows[ri] ?? [])];
      for (const ci of cols) r[ci] = replaceInCell(r[ci] ?? '', find, replace, caseSensitive);
      rows[ri] = r;
    }
    setDataset({ ...dataset, rows });
    notify(t('editor.toastReplaced', { find, count: fc(matches.length) }));
    return matches.length;
  }

  /* ---------------- filter presets ---------------- */
  function saveCurrentPreset() {
    const preset = createPreset(presetName, { search, filters, sorts });
    presets = addPreset(presets, preset);
    selectedPresetId = preset.id;
    presetName = '';
    notify(t('editor.toastPresetSaved', { name: preset.name }));
  }

  function applyPreset(id: string) {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    search = preset.search;
    filters = preset.filters.map((f) => ({ ...f }));
    sorts = preset.sorts.map((s) => ({ ...s }));
    notify(t('editor.toastPresetApplied', { name: preset.name }));
  }

  /* ---------------- cleaning profiles ---------------- */
  function saveNewProfile(name: string, steps: TransformStep[]) {
    const profile = createProfile(name, steps);
    profiles = addProfile(profiles, profile);
    notify(t('editor.toastProfileSaved', { name: profile.name }));
  }

  /* ---------------- export ---------------- */
  /** First representative export rows per sheet for the wizard preview (references only). */
  function previewRowsForSheet(sheet: (typeof workbookSheets)[number]): string[][] {
    if (sheet.id === activeSheetId) {
      return exportSelection('view').rows.slice(0, 8);
    }
    const cols = sheet.dataset.columns
      .map((col, idx) => ({ col, idx }))
      .filter((v) => v.col.visible);
    return sheet.dataset.rows
      .slice(0, 8)
      .map((r) => cols.map((v) => r[v.idx] ?? ''));
  }

  function exportSelection(mode: 'view' | 'all'): { columns: Column[]; rows: string[][] } {
    if (mode === 'view') {
      const cols = visibleCols;
      return {
        columns: cols.map((v) => v.col),
        rows: viewRows.map((ri) => cols.map((v) => dataset.rows[ri]?.[v.idx] ?? '')),
      };
    }
    return { columns: dataset.columns, rows: dataset.rows };
  }

  /** Builds the worksheet payloads for an XLSX/JSON export per the dialog's scope choices. */
  function sheetsForExport(
    config: ExportConfig,
  ): { name: string; columns: Column[]; rows: string[][]; source?: SheetSourceMetadata }[] {
    const selected =
      config.sheetScope === 'workbook'
        ? workbookSheets
        : config.sheetScope === 'active'
          ? workbookSheets.filter((s) => s.id === activeSheetId)
          : workbookSheets.filter((s) => config.selectedSheetIds.includes(s.id));
    return selected.map((sheet) => {
      const isActive = sheet.id === activeSheetId;
      if (config.mode === 'view' && isActive) {
        const sel = exportSelection('view');
        return {
          name:
            config.sheetScope === 'active' && config.format === 'xlsx'
              ? config.excel.sheetName
              : sheet.name,
          columns: sel.columns,
          rows: sel.rows,
          ...(sheet.source ? { source: sheet.source } : {}),
        };
      }
      if (config.mode === 'view') {
        // Other sheets: visible columns, all rows (their filters live in their own view state).
        const cols = sheet.dataset.columns
          .map((col, idx) => ({ col, idx }))
          .filter((v) => v.col.visible);
        return {
          name: sheet.name,
          columns: cols.map((v) => v.col),
          rows: sheet.dataset.rows.map((r) => cols.map((v) => r[v.idx] ?? '')),
          ...(sheet.source ? { source: sheet.source } : {}),
        };
      }
      return {
        name: sheet.name,
        columns: sheet.dataset.columns,
        rows: sheet.dataset.rows,
        ...(sheet.source ? { source: sheet.source } : {}),
      };
    });
  }

  async function handleExport(config: ExportConfig) {
    exporting = true;
    exportProgress = null;
    exportAbort = new AbortController();
    try {
      const sel = exportSelection(config.mode);
      let exportedRows = sel.rows.length;
      let templateWarningCount = 0;
      let exportWarnings: string[] = [];
      if (config.format === 'xlsx') {
        let sheets: { name: string; columns: Column[]; rows: string[][] }[];
        const tpl = config.templateId ? exportTemplates.find((t) => t.id === config.templateId) : undefined;
        if (tpl) {
          const resolution = resolveExportTemplate(
            tpl,
            workbookSheets.map((s) => ({ name: s.name, columns: s.dataset.columns })),
          );
          templateWarningCount = resolution.warnings.length;
          sheets = templateSheetsToExport(resolution, (sheetName) => {
            const sheet = workbookSheets.find((s) => s.name === sheetName)!;
            return sheet.id === activeSheetId && tpl.rowMode === 'view'
              ? viewRows.map((ri) => sheet.dataset.rows[ri]!)
              : sheet.dataset.rows;
          });
        } else {
          sheets = sheetsForExport(config);
        }
        exportedRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
        const blob = await buildXlsxWorkbookBlob(sheets, config.excel, (p) => (exportProgress = p));
        downloadBlob(blob, config.fileName);
      } else if (config.format === 'json') {
        // Fase 3: JSON export via the shared adapter (scope/view rules
        // come from sheetsForExport; provenance defaults live there).
        const sheets = sheetsForExport(config);
        exportedRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
        const blob = await new JsonExportAdapter().build(
          sheets,
          {
            format: 'json',
            pretty: config.jsonPretty,
            ...(config.jsonEmptyAs !== 'auto' ? { emptyAs: config.jsonEmptyAs } : {}),
            multiSheet: sheets.length > 1 ? 'keyed-object' : 'active',
            flattenSeparator: config.jsonSeparator,
            locale: getLocale(),
          },
          { onWarning: (m) => exportWarnings.push(m), signal: exportAbort.signal },
        );
        downloadBlob(blob, config.fileName);
      } else if (config.format === 'xml') {
        // Fase 4: XML export via the shared adapter (lazy-loaded so
        // fast-xml-parser stays out of the initial bundle).
        const sheets = sheetsForExport(config);
        exportedRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
        const { XmlExportAdapter } = await import('../lib/formats/xml-adapter.js');
        const blob = await new XmlExportAdapter().build(
          sheets,
          {
            format: 'xml',
            ...(config.xmlRoot ? { rootElement: config.xmlRoot } : {}),
            ...(config.xmlRecord ? { recordElement: config.xmlRecord } : {}),
            pretty: config.xmlPretty,
            ...(config.xmlEmptyAs !== 'auto' ? { emptyAs: config.xmlEmptyAs } : {}),
            flattenSeparator: config.xmlSeparator,
            locale: getLocale(),
          },
          { onWarning: (m) => exportWarnings.push(m), signal: exportAbort.signal },
        );
        downloadBlob(blob, config.fileName);
      } else if (config.format === 'ods') {
        // Fase 5: ODS export via the shared adapter (lazy-loaded;
        // worksheet scope/view rules come from sheetsForExport).
        const sheets = sheetsForExport(config);
        exportedRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
        const { OdsExportAdapter } = await import('../lib/formats/ods-adapter.js');
        const blob = await new OdsExportAdapter().build(sheets, { format: 'ods', locale: getLocale() }, {
          signal: exportAbort.signal,
          onProgress: (p) => {
            exportProgress = {
              rowsDone: p.done,
              totalRows: p.total,
              sheetName: p.label,
            };
          },
        });
        downloadBlob(blob, config.fileName);
      } else if (config.format === 'csv' || config.format === 'tsv') {
        // Fase 7: delimited multi-sheet handling — explicit user choice,
        // never silent merging or dropping. Single resolved sheet (or
        // 'single' mode) exports exactly one file; 'separate' downloads
        // one uniquely-named file per sheet; 'zip' packs them (fflate).
        const sheets = sheetsForExport(config);
        exportedRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
        const isCsv = config.format === 'csv';
        const buildOne = async (sheet: (typeof sheets)[number]) => {
          if (isCsv) {
            return new CsvExportAdapter().build([sheet], {
              format: 'csv',
              locale: getLocale(),
              delimiter: config.csvDelimiter,
              includeHeader: config.includeHeader,
            });
          }
          return new TsvExportAdapter().build([sheet], {
            format: 'tsv',
            locale: getLocale(),
            includeHeader: config.includeHeader,
          });
        };
        const base = config.fileName.replace(/\.[^.]+$/, '') || 'dataflow-export';
        const ext = isCsv ? '.csv' : '.tsv';
        if (sheets.length <= 1 || config.csvMultiMode === 'single') {
          const activeName = workbookSheets.find((s) => s.id === activeSheetId)?.name;
          const sheet =
            sheets.find((s) => s.name === activeName) ?? sheets[0]!;
          exportedRows = sheet.rows.length;
          downloadBlob(await buildOne(sheet), config.fileName);
        } else if (config.csvMultiMode === 'zip') {
          const files: Record<string, ReturnType<typeof strToU8>> = {};
          const used = new Set<string>();
          for (const sheet of sheets) {
            const text = await (await buildOne(sheet)).text();
            let entryName = `${sanitizeSheetName(sheet.name)}${ext}`;
            let n = 2;
            while (used.has(entryName)) entryName = `${sanitizeSheetName(sheet.name)}-${n++}${ext}`;
            used.add(entryName);
            files[entryName] = strToU8(text);
          }
          const zipped = zipSync(files, { level: 6 });
          downloadBlob(
            new Blob([zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer], {
              type: 'application/zip',
            }),
            `${base}.zip`,
          );
        } else {
          const used = new Set<string>();
          for (const sheet of sheets) {
            let fileName = `${base}-${sanitizeSheetName(sheet.name)}${ext}`;
            let n = 2;
            while (used.has(fileName)) fileName = `${base}-${sanitizeSheetName(sheet.name)}-${n++}${ext}`;
            used.add(fileName);
            downloadBlob(await buildOne(sheet), fileName);
          }
        }
      }
      exportOpen = false;
      notify(
        t('editor.toastExported', { name: config.fileName, count: exportedRows }) +
          (templateWarningCount > 0
            ? t('editor.toastTemplateSkipped', { count: templateWarningCount })
            : '') +
          (exportWarnings.length > 0 ? ` ${exportWarnings.join(' ')}` : ''),
      );
    } catch (err) {
      if (err instanceof ExportCancelledError || err instanceof ImportCancelledError) {
        notify(t('editor.toastExportCancelled'), 'info');
      } else {
        console.error(err);
        notify(t('editor.toastExportFailed'), 'error');
      }
    } finally {
      exporting = false;
      exportProgress = null;
    }
  }

  function typeIcon(type: DataType) {
    if (type === 'number') return Hash;
    if (type === 'currency') return DollarSign;
    if (type === 'date') return Calendar;
    if (type === 'boolean') return ToggleLeft;
    return Type;
  }

  function clearView() {
    search = '';
    filters = [];
    sorts = [];
  }

  /** Focus an input as soon as it mounts and select its text (cell/rename editing). */
  function focusAndSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<div
  class="relative flex h-full flex-col"
  ondragenter={(e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragCounter++;
  }}
  ondragover={(e) => {
    if (dragHasFiles(e)) e.preventDefault();
  }}
  ondragleave={(e) => {
    if (!dragHasFiles(e)) return;
    dragCounter = Math.max(0, dragCounter - 1);
  }}
  ondrop={(e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragCounter = 0;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) onDropFiles(files);
  }}
>
  {#if draggingFiles}
    <div
      class="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accentsoft/80"
      data-testid="drop-overlay"
    >
      <p class="px-6 text-center text-base font-semibold text-fg">{t('dnd.dropHint')}</p>
    </div>
  {/if}

  <!-- Toolbar (Fase 2): één rij, groepen Bewerken / Transformeren / Inspecteren, Export
       rechts gepind. Tool-labels alleen ≥2xl zichtbaar (aria-label altijd aanwezig),
       zodat de rij ook op 1440px niet wrapt. -->
  <div class="relative border-b border-line bg-surface">
    <div
      class="flex flex-wrap items-center gap-1.5 px-3 py-1.5 sm:px-4 lg:flex-nowrap"
      data-testid="editor-toolbar"
    >
      <button
        class="{TB} text-muted hover:bg-surface2 hover:text-fg"
        onclick={onClose}
        title={t('editor.newFileTitle')}
        aria-label={t('editor.newFile')}
      >
        <ChevronLeft size={17} /> <span class="hidden md:inline">{t('editor.newFile')}</span>
      </button>
      <div class="hidden min-w-0 shrink-0 md:block">
        <p class="max-w-36 truncate text-sm leading-tight font-semibold text-fg" title={dataset.name}>{dataset.name}</p>
        <p class="hidden text-xs leading-tight text-faint xl:block">
          {t('editor.rowsOf', { shown: fc(viewRows.length), total: fc(dataset.rows.length), count: dataset.rows.length })}
        </p>
      </div>

      <div class="relative min-w-36 flex-1 sm:max-w-xs lg:max-w-md">
        <Search size={16} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
        <input
          type="search"
          bind:this={searchInput}
          bind:value={search}
          placeholder={t('editor.searchPh')}
          class="w-full rounded-control border border-line bg-surface py-1.5 pr-3 pl-8 text-sm text-fg placeholder:text-faint hover:border-line-strong"
          aria-label={t('editor.searchAria')}
          data-testid="global-search"
        />
      </div>

      <span class="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden="true"></span>
      <!-- Bewerken -->
      <button
        class={tbToggle(showFindReplace)}
        onclick={() => (showFindReplace = !showFindReplace)}
        aria-pressed={showFindReplace}
        aria-label={t('editor.replace')}
        title={t('editor.replaceTitle')}
        data-testid="findreplace-toggle"
      >
        <Replace size={15} /> <span class="hidden 2xl:inline">{t('editor.replace')}</span>
      </button>
      <IconButton label={t('editor.undoAria')} title={t('editor.undoTitle')} onclick={undo} disabled={history.length === 0}>
        <Undo2 size={16} />
      </IconButton>
      <IconButton label={t('editor.redoAria')} title={t('editor.redoTitle')} onclick={redo} disabled={redoStack.length === 0} data-testid="redo-button">
        <Redo2 size={16} />
      </IconButton>

      <span class="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden="true"></span>
      <!-- Transformeren -->
      <button
        class={tbToggle(inspectorTab === 'transform')}
        onclick={() => toggleInspector('transform')}
        aria-pressed={inspectorTab === 'transform'}
        aria-label={t('editor.transform')}
        title={t('editor.transformTitle')}
        data-testid="transform-toggle"
      >
        <SlidersHorizontal size={15} /> <span class="hidden 2xl:inline">{t('editor.transform')}</span>
      </button>
      <button
        class="{TB} text-muted hover:bg-surface2 hover:text-fg"
        onclick={() => (showDuplicates = true)}
        aria-label={t('dup.openButton')}
        title={t('dup.openTitle')}
        data-testid="dup-open"
      >
        <Copy size={15} /> <span class="hidden 2xl:inline">{t('dup.openButton')}</span>
      </button>
      <button
        class={tbToggle(showSplitMerge)}
        onclick={() => (showSplitMerge = !showSplitMerge)}
        aria-pressed={showSplitMerge}
        aria-label={t('sm.openButton')}
        title={t('sm.openTitle')}
        data-testid="sm-open"
      >
        <Scissors size={15} /> <span class="hidden 2xl:inline">{t('sm.openButton')}</span>
      </button>
      <button
        class={tbToggle(showGroup)}
        onclick={() => (showGroup = !showGroup)}
        aria-pressed={showGroup}
        aria-label={t('grp.openButton')}
        title={t('grp.openTitle')}
        data-testid="grp-open"
      >
        <Group size={15} /> <span class="hidden 2xl:inline">{t('grp.openButton')}</span>
      </button>
      <div class="relative shrink-0">
        <button
          class="{TB} text-muted hover:bg-surface2 hover:text-fg"
          onclick={() => (cleanOpen = !cleanOpen)}
          aria-haspopup="menu"
          aria-expanded={cleanOpen}
          aria-label={t('editor.cleanUp')}
          data-testid="clean-toggle"
        >
          <Wand2 size={15} /> <span class="hidden lg:inline">{t('editor.cleanUp')}</span> <ChevronDown size={14} />
        </button>
        <Menu open={cleanOpen} onClose={() => (cleanOpen = false)} align="right" widthClass="w-64">
          <MenuItem onclick={() => requestClean('emptyRows')}>
            {#snippet trailing()}<span>{fc(stats.emptyRows)}</span>{/snippet}
            {t('clean.emptyRows')}
          </MenuItem>
          <MenuItem onclick={() => requestClean('duplicates')}>
            {#snippet trailing()}<span>{fc(stats.duplicateRows)}</span>{/snippet}
            {t('clean.duplicates')}
          </MenuItem>
          <MenuItem onclick={() => requestClean('trim')}>
            {#snippet trailing()}<span>{fc(untrimmedCount())}</span>{/snippet}
            {t('clean.trim')}
          </MenuItem>
          <MenuItem onclick={() => requestClean('names')}>{t('clean.names')}</MenuItem>
          <MenuItem onclick={() => requestClean('emptyCols')}>
            {#snippet trailing()}<span>{stats.emptyColumns.length}</span>{/snippet}
            {t('clean.emptyCols')}
          </MenuItem>
          {#if profiles.length > 0}
            <div class="my-1 border-t border-line"></div>
            <p class="px-3 pt-1 pb-0.5 text-xs font-semibold tracking-wide text-faint uppercase">{t('editor.profilesHeading')}</p>
            {#each profiles as p (p.id)}
              <MenuItem onclick={() => requestApplySteps(p.steps, p.name, t('editor.applyProfile'))}>
                {#snippet trailing()}<span>{t('editor.profileSteps', { count: p.steps.length })}</span>{/snippet}
                <span class="truncate">{p.name}</span>
              </MenuItem>
            {/each}
          {/if}
          <div class="my-1 border-t border-line"></div>
          <MenuItem onclick={() => { cleanOpen = false; profilesOpen = true; }}>
            {t('editor.cleaningProfilesMenu')}
          </MenuItem>
        </Menu>
      </div>

      <span class="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden="true"></span>
      <!-- Inspecteren -->
      <button
        class={tbToggle(showFilters || filters.length > 0)}
        onclick={() => (showFilters = !showFilters)}
        aria-pressed={showFilters}
        aria-label={t('editor.filters')}
        data-testid="filters-toggle"
      >
        <Filter size={15} /> <span class="hidden 2xl:inline">{t('editor.filters')}</span>
        {#if filters.length}<span class="rounded-full bg-accent px-1.5 text-xs font-bold text-accentfg">{filters.length}</span>{/if}
      </button>
      <button
        class={tbToggle(inspectorTab === 'columns')}
        onclick={() => toggleInspector('columns')}
        aria-pressed={inspectorTab === 'columns'}
        aria-label={t('editor.columns')}
        data-testid="columns-toggle"
      >
        <LayoutGrid size={15} /> <span class="hidden 2xl:inline">{t('editor.columns')}</span>
      </button>
      <button
        class={tbToggle(inspectorTab === 'quality')}
        onclick={() => toggleInspector('quality')}
        aria-pressed={inspectorTab === 'quality'}
        aria-label={t('quality.openAria')}
        title={t('quality.openAria')}
        data-testid="quality-toggle"
      >
        <ClipboardCheck size={15} /> <span class="hidden 2xl:inline">{t('quality.title')}</span>
        {#if qualityReport && qualityReport.issueCount > 0}
          <span class="rounded-full bg-warning px-1.5 text-xs font-bold text-warningsoft">{qualityReport.issueCount}</span>
        {/if}
      </button>
      <button
        class={tbToggle(inspectorTab === 'recipes')}
        onclick={() => toggleInspector('recipes')}
        aria-pressed={inspectorTab === 'recipes'}
        aria-label={t('recipe.openButton')}
        title={t('recipe.openTitle')}
        data-testid="recipe-open"
      >
        <ChefHat size={15} /> <span class="hidden 2xl:inline">{t('recipe.openButton')}</span>
      </button>
      <button
        class="{TB} text-muted hover:bg-surface2 hover:text-fg"
        onclick={() => (joinOpen = true)}
        aria-label={t('join.title')}
        data-testid="editor-join"
      >
        <GitMerge size={15} /> <span class="hidden 2xl:inline">{t('join.title')}</span>
      </button>
      {#if activeSource?.apiConnectionId}
        <button
          class="{TB} text-muted hover:bg-surface2 hover:text-fg"
          onclick={openRefresh}
          aria-label={t('refresh.button')}
          data-testid="editor-refresh-api"
        >
          <RefreshCw size={15} /> <span class="hidden 2xl:inline">{t('refresh.button')}</span>
        </button>
      {/if}

      <div class="ml-auto shrink-0">
        <Button
          variant="primary"
          size="sm"
          onclick={() => (exportOpen = true)}
          disabled={exporting}
          aria-label={t('editor.export')}
          data-testid="export-open"
        >
          <Download size={15} /> {t('editor.export')}
        </Button>
      </div>
    </div>

    {#if showFilters || showFindReplace}
      <div
        class="absolute inset-x-0 top-full z-40 flex max-h-[60vh] flex-col overflow-y-auto border-b border-line bg-surface shadow-raised animate-fade-up"
      >
  <!-- Filters panel -->
  {#if showFilters}
        <div class="bg-surface2 px-3 py-3 sm:px-4">
      {#if filters.length === 0}
        <p class="text-sm text-muted">{t('editor.noFilters')}</p>
      {:else}
        <div class="flex flex-wrap items-center gap-2">
          {#each filters as f, i (i)}
            {@const col = columnById(f.columnId)}
            <div class="flex flex-wrap items-center gap-1.5 rounded-control border border-line bg-surface px-2 py-1.5">
              <select
                class="max-w-36 rounded-control border border-line bg-surface px-1.5 py-1 text-sm text-fg"
                value={f.columnId}
                onchange={(e) => {
                  const id = (e.currentTarget as HTMLSelectElement).value;
                  const c = columnById(id);
                  updateFilter(i, { columnId: id, op: c ? defaultOp(c.type) : 'contains', value: '' });
                }}
                aria-label={t('editor.filterColumnAria')}
              >
                {#each dataset.columns as c (c.id)}
                  <option value={c.id}>{c.label}</option>
                {/each}
              </select>
              <select
                class="rounded-control border border-line bg-surface px-1.5 py-1 text-sm text-fg"
                value={f.op}
                onchange={(e) => updateFilter(i, { op: (e.currentTarget as HTMLSelectElement).value as FilterOp })}
                aria-label={t('editor.filterConditionAria')}
              >
                {#each opsForType(col?.type ?? 'text') as op (op)}
                  <option value={op}>{opLabel(op)}</option>
                {/each}
              </select>
              {#if f.op !== 'empty' && f.op !== 'notEmpty'}
                <input
                  class="w-36 rounded-control border border-line bg-surface px-2 py-1 text-sm text-fg"
                  type={col?.type === 'date' ? 'date' : col?.type === 'number' || col?.type === 'currency' ? 'number' : 'text'}
                  step="any"
                  bind:value={f.value}
                  placeholder={col?.type === 'boolean' ? t('editor.filterBoolPh') : t('editor.filterValuePh')}
                  aria-label={t('editor.filterValueAria')}
                />
              {/if}
              <button class="rounded-control p-1 text-faint hover:bg-dangersoft hover:text-danger" onclick={() => (filters = filters.filter((_, fi) => fi !== i))} aria-label={t('editor.removeFilterAria')}>
                <X size={14} />
              </button>
            </div>
          {/each}
        </div>
      {/if}
      <div class="mt-2.5 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onclick={addFilter}>
          <Plus size={14} /> {t('editor.addFilter')}
        </Button>
        {#if filters.length > 0}
          <Button variant="secondary" size="sm" onclick={() => (filters = [])}>
            <Eraser size={14} /> {t('editor.clearFilters')}
          </Button>
        {/if}
      </div>

      <!-- View presets (stored in this browser) -->
      <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span class="text-xs font-semibold tracking-wide text-faint uppercase">{t('editor.viewPresets')}</span>
        <input
          bind:value={presetName}
          placeholder={t('editor.presetNamePh')}
          class="w-56 rounded-control border border-line bg-surface px-2.5 py-1.5 text-sm text-fg"
          aria-label={t('editor.presetNameAria')}
          data-testid="preset-name"
        />
        <Button variant="secondary" size="sm" onclick={saveCurrentPreset} data-testid="preset-save">
          {t('editor.savePreset')}
        </Button>
        {#if presets.length > 0}
          <select bind:value={selectedPresetId} class="max-w-48 rounded-control border border-line bg-surface px-2 py-1.5 text-sm text-fg" aria-label={t('editor.savedPresetAria')} data-testid="preset-select">
            <option value="">{t('editor.choosePreset')}</option>
            {#each presets as p (p.id)}
              <option value={p.id}>{p.name}</option>
            {/each}
          </select>
          <Button variant="primary" size="sm" disabled={!selectedPresetId} onclick={() => applyPreset(selectedPresetId)} data-testid="preset-apply">
            {t('common.apply')}
          </Button>
          <button
            class="rounded-control border border-line bg-surface p-1.5 text-faint hover:bg-dangersoft hover:text-danger disabled:opacity-40"
            disabled={!selectedPresetId}
            onclick={() => { presets = removePreset(presets, selectedPresetId); selectedPresetId = ''; notify(t('editor.toastPresetDeleted'), 'info'); }}
            aria-label={t('editor.deletePresetAria')}
          >
            <Trash2 size={14} />
          </button>
        {/if}
      </div>
    </div>
  {/if}

  {#if showFindReplace}
    <FindReplace
      rows={dataset.rows}
      columns={dataset.columns}
      onClose={() => (showFindReplace = false)}
      onNavigate={navigateToCell}
      onReplaceOne={replaceOneCell}
      onReplaceAll={replaceAllCells}
    />
  {/if}

      </div>
    {/if}
  </div>

  <!-- Table area -->
  <div class="relative flex min-h-0 flex-1">
    <div class="flex min-w-0 flex-1 flex-col">
      {#if dataset.rows.length === 0}
        <div class="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
          <p class="text-base font-medium text-fg">{t('editor.noDataTitle')}</p>
          <p class="max-w-sm text-sm text-muted">{t('editor.noDataText')}</p>
        </div>
      {:else if viewRows.length === 0}
        <div class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p class="text-base font-medium text-fg">{t('editor.noMatchTitle')}</p>
          <p class="max-w-sm text-sm text-muted">{t('editor.noMatchText')}</p>
          <button class="rounded-control bg-accent px-4 py-2 text-sm font-medium text-accentfg hover:opacity-90" onclick={clearView}>
            {t('editor.clearSearchFilters')}
          </button>
        </div>
      {:else}
        <div bind:this={scrollEl} class="min-h-0 flex-1 overflow-auto" data-testid="data-table" onscroll={() => { if (colMenu) closeColMenu(false); }}>
          <div style="width: {totalWidth}px; min-width: 100%;">
            <!-- Header -->
            <div class="sticky top-0 z-20 flex border-b border-line-strong bg-surface2 shadow-headerrule">
              <div
                class="sticky left-0 z-30 flex shrink-0 items-center justify-center border-r border-line bg-surface2 text-xs font-medium text-faint"
                style="width: {ROW_NUM_WIDTH}px; min-width: {ROW_NUM_WIDTH}px;"
              >
                #
              </div>
              {#each displayCols as { col, dWidth } (col.id)}
                {@const Icon = typeIcon(col.type)}
                {@const si = sortIndex(col.id)}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                  class="group relative shrink-0 border-r border-line select-none {frozenCells.has(col.id) ? 'sticky z-30 bg-surface2' : ''} {frozenCells.get(col.id)?.isLast ? 'shadow-frozenedge' : ''} {highlightColId === col.id ? 'shadow-cellselected' : ''}"
                  style="width: {dWidth}px; min-width: {dWidth}px;{frozenCells.has(col.id) ? ` left: ${frozenCells.get(col.id)!.left}px;` : ''}"
                  draggable={renamingId !== col.id}
                  ondragstart={() => (dragColId = col.id)}
                  ondragend={() => (dragColId = null)}
                  ondragover={(e) => e.preventDefault()}
                  ondrop={(e) => { e.preventDefault(); if (dragColId) moveColumn(dragColId, col.id); }}
                  oncontextmenu={(e) => { e.preventDefault(); openColMenu(col.id, e.clientX, e.clientY); }}
                >
                  {#if renamingId === col.id}
                    <input
                      class="w-full bg-surface px-2 py-2 text-sm font-semibold text-fg outline-2 outline-accent"
                      use:focusAndSelect
                      bind:value={renameValue}
                      onblur={() => { renameColumn(col.id, renameValue); renamingId = null; }}
                      onkeydown={(e) => {
                        if (e.key === 'Enter') renameColumn(col.id, renameValue);
                        if (e.key === 'Enter' || e.key === 'Escape') renamingId = null;
                      }}
                      aria-label={t('editor.renameAria')}
                    />
                  {:else}
                    <button
                      class="flex w-full items-center gap-1.5 px-2.5 py-2.5 text-left"
                      onclick={(e) => toggleSort(col.id, e.shiftKey)}
                      ondblclick={() => { renamingId = col.id; renameValue = col.label; }}
                      title={t('editor.colHeaderTitle', { label: col.label, type: t(`types.${col.type}` as TranslationKey) })}
                    >
                      <Icon size={13} class="shrink-0 text-faint" />
                      <span class="truncate text-sm font-semibold {col.type === 'text' ? 'text-fg' : 'text-fg'}">{col.label}</span>
                      {#if filters.some((f) => f.columnId === col.id)}
                        <Filter size={12} class="shrink-0 fill-accent text-accent" />
                      {/if}
                      {#if si >= 0}
                        <span class="ml-auto inline-flex shrink-0 items-center gap-0.5 text-accent">
                          {#if sorts[si]?.dir === 'asc'}<ArrowUp size={13} />{:else}<ArrowDown size={13} />{/if}
                          {#if sorts.length > 1}<span class="text-[10px] font-bold">{si + 1}</span>{/if}
                        </span>
                      {/if}
                    </button>
                  {/if}
                  <button
                    id={`col-menu-btn-${col.id}`}
                    class="absolute top-1/2 right-2.5 z-10 -translate-y-1/2 rounded p-0.5 text-faint opacity-0 transition-opacity hover:bg-surface3 hover:text-fg focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                    onclick={(e) => {
                      e.stopPropagation();
                      const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                      openColMenu(col.id, rect.left, rect.bottom + 4);
                    }}
                    oncontextmenu={(e) => e.preventDefault()}
                    aria-label={t('contextmenu.buttonAria', { label: col.label })}
                    title={t('editor.columns')}
                    data-testid="column-menu-button"
                  >
                    <ChevronDown size={13} />
                  </button>
                  <div
                    class="absolute top-0 right-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    onmousedown={(e) => startResize(e, col.id)}
                    role="presentation"
                    title={t('editor.resizeTitle')}
                  ></div>
                </div>
              {/each}
            </div>

            <!-- Virtual rows -->
            <div class="relative" style="height: {virtualTotal}px;">
              {#each virtualItems as vi (vi.key)}
                {@const rowIdx = viewRows[vi.index]!}
                {@const row = dataset.rows[rowIdx] ?? []}
                <div
                  class="absolute top-0 left-0 flex border-b border-line {vi.index % 2 === 1 ? 'bg-surface2/50' : 'bg-surface'}"
                  style="transform: translateY({vi.start}px); height: {ROW_HEIGHT}px; width: {totalWidth}px;"
                >
                  <div
                    class="sticky left-0 z-10 flex shrink-0 items-center justify-end border-r border-line pr-2 text-xs text-faint {vi.index % 2 === 1 ? 'bg-surface2' : 'bg-surface'}"
                    style="width: {ROW_NUM_WIDTH}px; min-width: {ROW_NUM_WIDTH}px;"
                  >
                    {fc(rowIdx + 1)}
                  </div>
                  {#each displayCols as { col, idx, dWidth } (col.id)}
                    {@const raw = row[idx] ?? ''}
                    {@const isEditing = editing?.row === rowIdx && editing?.col === idx}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div
                      class="flex shrink-0 items-center overflow-hidden border-r border-line px-2.5 text-sm {frozenCells.has(col.id) ? 'sticky z-10' : ''} {frozenCells.has(col.id) ? (vi.index % 2 === 1 ? 'bg-surface2' : 'bg-surface') : ''} {frozenCells.get(col.id)?.isLast ? 'shadow-frozenedge' : ''} {inconsistentCells.has(`${rowIdx}:${idx}`) ? 'bg-warningsoft' : ''} {highlight?.row === rowIdx && highlight?.col === idx ? 'bg-accentsoft shadow-cellselected' : ''}"
                      style="width: {dWidth}px; min-width: {dWidth}px;{frozenCells.has(col.id) ? ` left: ${frozenCells.get(col.id)!.left}px;` : ''}"
                      title={raw}
                      ondblclick={() => startEdit(rowIdx, idx)}
                    >
                      {#if isEditing && editing}
                        <input
                          class="cell-input"
                          use:focusAndSelect
                          bind:value={editing.value}
                          onblur={commitEdit}
                          onkeydown={(e) => {
                            if (e.key === 'Enter') commitEdit();
                            if (e.key === 'Escape') editing = null;
                          }}
                          aria-label={t('editor.editCellAria', { label: col.label })}
                        />
                      {:else if raw.trim() === ''}
                        <span class="text-faint">—</span>
                      {:else}
                        <span class="truncate {col.type === 'number' || col.type === 'currency' ? 'tabular-nums' : ''}">
                          {formatCell(raw, col.type, col.currencySymbol, col.percent, getLocaleTag(), t('editor.yes'), t('editor.no'))}
                        </span>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/each}
            </div>
          </div>
        </div>
      {/if}

      <!-- Overview / status bar -->
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-surface px-3 py-2 text-xs text-muted sm:px-4">
        {#if saveStatus}
          <span class="inline-flex items-center gap-1" data-testid="save-status-bar" data-status={saveStatus.status} role="status">
            {#if saveStatus.status === 'saved'}
              <Check size={13} class="text-success" />
              {saveStatus.lastSavedAt
                ? t('save.savedAt', { time: new Date(saveStatus.lastSavedAt).toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit' }) })
                : t('save.saved')}
            {:else if saveStatus.status === 'dirty'}
              <CircleDashed size={13} /> {t('save.dirty')}
            {:else if saveStatus.status === 'saving'}
              <Loader2 size={13} class="animate-spin" /> {t('save.saving')}
            {:else if saveStatus.status === 'session'}
              <CircleDashed size={13} /> {t('save.sessionOnly')}
            {:else}
              <AlertCircle size={13} class="text-danger" /> {t('save.failed')}
            {/if}
          </span>
          <span class="h-4 w-px bg-line" aria-hidden="true"></span>
        {/if}
        <span><strong class="font-semibold text-fg">{fc(viewRows.length)}</strong> {t('editor.shownCount')}</span>
        <span>{t('home.rows', { count: fc(stats.totalRows) })} · {t('home.columns', { count: fc(stats.totalColumns) })}</span>
        <span>{t('editor.emptyCells', { count: stats.emptyCells })}</span>
        {#if stats.duplicateRows > 0}<span class="text-warning">{t('editor.duplicateRows', { count: stats.duplicateRows })}</span>{/if}
        {#if stats.emptyRows > 0}<span class="text-warning">{t('editor.emptyRows', { count: stats.emptyRows })}</span>{/if}
        {#if stats.emptyColumns.length > 0}<span class="text-warning">{t('editor.emptyColumns', { count: stats.emptyColumns.length })}</span>{/if}
        {#if qualityReport && qualityReport.issueCount > 0}
          <button
            class="inline-flex items-center gap-1 font-medium text-warning hover:underline"
            onclick={() => openInspector('quality')}
            data-testid="quality-chip"
          >
            <AlertTriangle size={12} /> {t('quality.issues', { count: qualityReport.issueCount })}
          </button>
        {/if}
        <span class="ml-auto hidden items-center gap-2 lg:flex">
          {#each ['text', 'number', 'currency', 'date', 'boolean'] as const as dt (dt)}
            {#if stats.typeCounts[dt] > 0}
              <span class="rounded-full bg-surface2 px-2 py-0.5 font-medium text-fg">{fc(stats.typeCounts[dt])} {t(`types.${dt}` as TranslationKey)}</span>
            {/if}
          {/each}
          {#if filters.length > 0}<span class="rounded-full bg-accentsoft px-2 py-0.5 font-medium text-fg">{t('editor.filtersActive', { count: filters.length })}</span>{/if}
          {#if sorts.length > 0}<span class="rounded-full bg-accentsoft px-2 py-0.5 font-medium text-fg">{t('editor.sortLevels', { count: sorts.length })}</span>{/if}
        </span>
      </div>
    </div>

    {#if inspectorTab}
      <DrawerPanel
        title={inspectorTitle}
        ariaLabel={inspectorTitle}
        onClose={closeInspector}
        widthClass="w-96"
        testId="inspector-panel"
        bodyClass="flex min-h-0 flex-1 flex-col"
      >
        {#snippet header()}
          <div class="flex items-center gap-1 border-b border-line px-2 py-2">
            <h2 class="sr-only">{inspectorTitle}</h2>
            <div class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {#each inspectorTabs as tab (tab.id)}
                <button
                  class="shrink-0 rounded-control px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors {inspectorTab === tab.id ? "bg-accentsoft text-fg" : "text-muted hover:bg-surface2 hover:text-fg"}"
                  onclick={() => openInspector(tab.id)}
                  aria-pressed={inspectorTab === tab.id}
                  data-testid="inspector-tab-{tab.id}"
                >
                  {tab.label}
                </button>
              {/each}
            </div>
            <IconButton label={inspectorTab === "transform" ? t("panel.closeAria") : t("common.close")} onclick={closeInspector} data-testid="inspector-close"><X size={16} /></IconButton>
          </div>
        {/snippet}
        {#if inspectorTab === "quality"}
          <div class="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-testid="quality-panel">
          {#if !qualityReport}
            <p class="text-sm text-muted">{t('common.loading')}</p>
          {:else if qualityGroups.length === 0}
            <p class="flex items-center gap-2 text-sm text-success"><Check size={15} /> {t('quality.clean')}</p>
          {:else}
            {#if qualityReport.sampled}
              <p class="mb-3 text-xs text-muted">{t('quality.sampledNote', { count: fc(qualityReport.scannedRows) })}</p>
            {/if}
            {#snippet findingRows(certain: boolean)}
              {#each qualityGroups as g (g.q.columnId)}
                {@const rows = g.findings.filter((f) => f.certain === certain)}
                {#if rows.length > 0}
                  <button
                    class="mt-3 mb-1 flex w-full items-center gap-2 text-left text-sm font-semibold text-fg hover:text-accent"
                    onclick={() => selectQualityColumn(g.q.columnId)}
                    data-testid="quality-column-{g.q.columnId}"
                  >
                    <span class="min-w-0 flex-1 truncate">{g.q.label}</span>
                    <span class="rounded-full bg-surface2 px-2 py-0.5 text-[11px] font-medium text-muted">{t(`types.${g.q.type}` as TranslationKey)}</span>
                  </button>
                  {#each rows as f (f.kind)}
                    {@const act = qualityAction(f)}
                    <div class="flex items-center gap-2 py-1 pl-3 text-sm">
                      <span class="h-2 w-2 shrink-0 rounded-full {f.certain ? 'bg-warning' : 'border border-accent bg-transparent'}" aria-hidden="true"></span>
                      <span class="min-w-0 flex-1 text-muted">
                        {t(QUALITY_KIND_KEYS[f.kind])}
                        <span class="whitespace-nowrap font-medium text-fg">{fc(f.count)}</span>
                        {#if qualityReport && qualityReport.scannedRows > 0}
                          <span class="whitespace-nowrap text-xs text-faint">({fc(Math.round((f.count / qualityReport.scannedRows) * 100))}%)</span>
                        {/if}
                      </span>
                      {#if act}
                        <button class="shrink-0 text-xs font-medium text-accent hover:underline" onclick={act.run}>{act.label}</button>
                      {/if}
                    </div>
                  {/each}
                {/if}
              {/each}
            {/snippet}
            <h3 class="text-xs font-semibold tracking-wide text-faint uppercase">{t('quality.factsNote')}</h3>
            {@render findingRows(true)}
            <h3 class="mt-4 text-xs font-semibold tracking-wide text-faint uppercase">{t('quality.likelyNote')}</h3>
            {@render findingRows(false)}
          {/if}
          </div>
        {:else if inspectorTab === "columns"}
          <div class="flex min-h-0 flex-1 flex-col">
            <div class="min-h-0 flex-1 overflow-y-auto p-2">
          {#each dataset.columns as col, ci (col.id)}
            {@const Icon = typeIcon(col.type)}
            <div class="rounded-control border border-transparent p-2 {emptyColumnIds.has(col.id) ? 'bg-warningsoft/60' : 'hover:border-line hover:bg-surface2'}">
              <div class="flex items-center gap-1.5">
                <button
                  class="rounded-control p-1.5 {col.visible ? 'text-accent' : 'text-faint hover:bg-surface3'}"
                  onclick={() => setColumns(dataset.columns.map((c) => (c.id === col.id ? { ...c, visible: !c.visible } : c)))}
                  title={col.visible ? t('editor.hideColumnTitle') : t('editor.showColumnTitle')}
                  aria-label={col.visible ? t('editor.hideAria', { label: col.label }) : t('editor.showAria', { label: col.label })}
                >
                  {#if col.visible}<Eye size={16} />{:else}<EyeOff size={16} />{/if}
                </button>
                <Icon size={14} class="shrink-0 text-faint" />
                <input
                  class="min-w-0 flex-1 rounded-control border border-line bg-surface px-2 py-1 text-sm font-medium text-fg"
                  value={col.label}
                  onchange={(e) => renameColumn(col.id, (e.currentTarget as HTMLInputElement).value)}
                  aria-label={t('editor.columnNameAria')}
                />
              </div>
              <div class="mt-1.5 flex items-center gap-1.5 pl-8">
                <select
                  class="rounded-control border border-line bg-surface px-1.5 py-1 text-xs text-fg"
                  value={col.type}
                  onchange={(e) => changeColumnType(col.id, (e.currentTarget as HTMLSelectElement).value as DataType)}
                  aria-label={t('editor.columnTypeAria')}
                >
                  {#each ['text', 'number', 'currency', 'date', 'boolean'] as const as dt (dt)}
                    <option value={dt}>{t(`types.${dt}` as TranslationKey)}</option>
                  {/each}
                </select>
                <span class="text-[11px] text-faint">{t(`types.${col.type}` as TranslationKey)}</span>
                <span class="ml-auto flex items-center gap-0.5">
                  <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg disabled:opacity-30" disabled={ci === 0} onclick={() => moveColumnBy(col.id, -1)} title={t('editor.moveLeftTitle')} aria-label={t('editor.moveLeftAria', { label: col.label })}>‹</button>
                  <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg disabled:opacity-30" disabled={ci === dataset.columns.length - 1} onclick={() => moveColumnBy(col.id, 1)} title={t('editor.moveRightTitle')} aria-label={t('editor.moveRightAria', { label: col.label })}>›</button>
                  <button class="rounded p-1 text-muted hover:bg-surface3 hover:text-fg" onclick={() => duplicateColumn(col.id)} title={t('editor.duplicateTitle')} aria-label={t('editor.duplicateAria', { label: col.label })}><Copy size={13} /></button>
                  <button class="rounded p-1 text-muted hover:bg-dangersoft hover:text-danger" onclick={() => confirm = { title: t('editor.removeTitle'), message: t('editor.removeColumnMsg', { label: col.label }), confirmLabel: t('editor.removeTitle'), danger: true, action: () => removeColumn(col.id) }} title={t('editor.removeTitle')} aria-label={t('editor.removeAria', { label: col.label })}><Trash2 size={13} /></button>
                </span>
              </div>
              {#if emptyColumnIds.has(col.id)}
                <p class="mt-1 pl-8 text-[11px] text-warning">{t('editor.emptyColumnNote')}</p>
              {/if}
            </div>
          {/each}
            </div>
            <p class="border-t border-line px-4 py-2.5 text-xs text-faint">{t('editor.savedNote')}</p>
          </div>
        {/if}
        <!-- Review M1: Transform/Recipes blijven gemount (verborgen) zolang de
             inspector open is — drafts/pipelines overleven óók Quality/Columns-wissels.
             Een nieuwe preset remount TransformPanel via transformSeed. -->
          {#if transformEverOpened}
          <div class={inspectorTab === "transform" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            {#key transformSeed}
              <TransformPanel
                embedded
                {dataset}
                {profiles}
                initialSteps={transformPreset ?? undefined}
                onClose={closeInspector}
                onApplySteps={(steps, title) => requestApplySteps(steps, title, t("editor.applyTransformations"))}
                onSaveProfile={saveNewProfile}
                onDeleteProfile={(id) => (profiles = removeProfile(profiles, id))}
                onRenameProfile={(id, name) => (profiles = renameProfile(profiles, id, name))}
                onDuplicateProfile={(id) => (profiles = duplicateProfile(profiles, id))}
              />
            {/key}
          </div>
          {/if}
          {#if recipesEverOpened}
          <div class={inspectorTab === "recipes" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <RecipesPanel
              embedded
              {dataset}
              {recipes}
              onClose={closeInspector}
              onRecipesChange={(list) => (recipes = list)}
              onApply={applyRecipeResult}
            />
          </div>
          {/if}
      </DrawerPanel>
    {/if}

    {#if showDuplicates}
      <DuplicateFinder
        {dataset}
        onClose={() => (showDuplicates = false)}
        onApply={applyDuplicateRemoval}
      />
    {/if}

    {#if showSplitMerge}
      <SplitMergeDialog
        {dataset}
        onClose={() => (showSplitMerge = false)}
        onApply={applySplitMerge}
      />
    {/if}

    {#if showGroup}
      <GroupAggregateDialog
        {dataset}
        onClose={() => (showGroup = false)}
        onApplyNewSheet={applyGroupNewSheet}
        onApplyReplace={applyGroupReplace}
      />
    {/if}

    <!-- Columns panel -->
  </div>
</div>

{#if colMenu}
  {@const menuCol = dataset.columns.find((c) => c.id === colMenu!.colId)}
  <div class="fixed inset-0 z-40" role="presentation" onclick={() => closeColMenu(false)}></div>
  <div
    bind:this={colMenuEl}
    class="fixed z-50 w-56 rounded-modal border border-line bg-surface p-1.5 shadow-overlay animate-pop-in"
    style="left: {colMenu.x}px; top: {colMenu.y}px"
    role="menu"
    aria-label={menuCol ? t('contextmenu.buttonAria', { label: menuCol.label }) : undefined}
    onkeydown={onColMenuKeydown}
    data-testid="column-context-menu"
  >
    {#each colMenuItems as item, i (item.id)}
      {#if item.id === 'unfreeze' || item.id === 'delete'}
        <div class="my-1 border-t border-line"></div>
      {/if}
      <button
        role="menuitem"
        data-menu-item
        tabindex={i === colMenuActive ? 0 : -1}
        disabled={item.disabled}
        class="flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-sm {item.indent ? 'pl-7' : ''} {item.danger ? 'text-danger hover:bg-dangersoft' : 'text-fg hover:bg-surface2'} disabled:cursor-not-allowed disabled:opacity-40"
        onclick={() => activateMenuItem(item)}
        onmouseenter={() => (colMenuActive = i)}
      >
        {#if item.checked}<Check size={13} class="shrink-0 text-accent" />{:else}<span class="w-[13px] shrink-0"></span>{/if}
        <span class="min-w-0 flex-1 truncate">{item.label}</span>
        {#if item.expandable}
          <ChevronDown size={13} class="shrink-0 text-faint transition-transform {colMenuTypeOpen ? 'rotate-180' : ''}" />
        {/if}
      </button>
    {/each}
  </div>
{/if}

{#if joinOpen}
  <JoinDialog
    sheets={workbookSheets}
    initialLeftId={activeSheetId}
    onCommit={applyJoin}
    onClose={() => (joinOpen = false)}
  />
{/if}

{#if refreshOpen && refreshConnection}
  <RefreshDialog
    connection={refreshConnection}
    currentLabels={dataset.columns.map((c) => c.label)}
    currentRows={dataset.rows}
    currentHash={activeSource?.apiGridHash}
    onApply={applyApiRefresh}
    onClose={() => (refreshOpen = false)}
  />
{/if}

{#if confirm?.preview}
  <PreviewDialog
    model={confirm.preview}
    applyLabel={confirm.confirmLabel}
    onCancel={() => (confirm = null)}
    onApply={() => { const a = confirm?.action; confirm = null; a?.(); }}
  />
{:else}
  <Dialog
    open={confirm !== null}
    title={confirm?.title ?? ''}
    confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
    danger={confirm?.danger ?? false}
    onConfirm={() => { const a = confirm?.action; confirm = null; a?.(); }}
    onCancel={() => (confirm = null)}
  >
    <p>{confirm?.message ?? ''}</p>
  </Dialog>
{/if}

<ProfilesDialog
  open={profilesOpen}
  {profiles}
  onClose={() => (profilesOpen = false)}
  onApply={(p) => { profilesOpen = false; requestApplySteps(p.steps, p.name, t('editor.applyProfile')); }}
  onDelete={(id) => (profiles = removeProfile(profiles, id))}
  onRename={(id, name) => (profiles = renameProfile(profiles, id, name))}
  onDuplicate={(id) => (profiles = duplicateProfile(profiles, id))}
  onOpenBuilder={() => { profilesOpen = false; openInspector('transform'); }}
/>

<ExportWizard
  open={exportOpen}
  defaultName={dataset.name}
  viewRows={viewRows.length}
  totalRows={dataset.rows.length}
  viewColumns={visibleCols.length}
  totalColumns={dataset.columns.length}
  sheets={workbookSheets.map((s) => ({
    id: s.id,
    name: s.name,
    rows: s.dataset.rows.length,
    columns: s.dataset.columns,
    previewRows: previewRowsForSheet(s),
    ...(s.source ? { source: s.source } : {}),
  }))}
  {activeSheetId}
  templates={exportTemplates}
  initialTemplateId={exportTemplateId}
  exporting={exporting}
  progress={exportProgress}
  onClose={() => (exportOpen = false)}
  onExport={handleExport}
  onCancelExport={() => {
    exportAbort?.abort();
    cancelXlsxExport();
  }}
  onSaveTemplate={(tpl) => (exportTemplates = saveExportTemplate(exportTemplates, tpl))}
  onManageTemplates={() => (templatesOpen = true)}
/>

<TemplatesDialog
  open={templatesOpen}
  templates={exportTemplates}
  onClose={() => (templatesOpen = false)}
  onUse={(id) => {
    templatesOpen = false;
    exportTemplateId = id;
    exportOpen = true;
  }}
  onRename={(id, name) => (exportTemplates = renameExportTemplate(exportTemplates, id, name))}
  onDuplicate={(id) => (exportTemplates = duplicateExportTemplate(exportTemplates, id))}
  onDelete={(id) => (exportTemplates = removeExportTemplate(exportTemplates, id))}
/>
