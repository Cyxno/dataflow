<script lang="ts">
  import { AlertTriangle, Download, FileSpreadsheet, FileText, X } from 'lucide-svelte';
  import {
    DEFAULT_EXCEL_OPTIONS,
    exportSizeForSheets,
    type ExcelExportOptions,
    type XlsxProgress,
  } from '../lib/excel';
  import { formatCount } from '../lib/format';
  import { getLocale, getLocaleTag, t } from '../lib/i18n.svelte';
  import {
    resolveExportTemplate,
    templateFromWorkbook,
    type ExportTemplate,
  } from '../lib/export-templates';
  import type { Column, SheetSourceMetadata } from '../lib/types';

  export interface ExportConfig {
    format: 'xlsx' | 'csv' | 'tsv' | 'json' | 'xml' | 'ods';
    mode: 'view' | 'all';
    fileName: string;
    excel: ExcelExportOptions;
    csvDelimiter: string;
    /** Delimited formats only (0.5.0 Fase 2): write the header row. Default true. */
    includeHeader: boolean;
    /** CSV/TSV with several resolved worksheets (0.5.0 Fase 7): how to handle them. */
    csvMultiMode: 'single' | 'separate' | 'zip';
    /** JSON only (0.5.0 Fase 3). `jsonEmptyAs: 'auto'` defers to provenance. */
    jsonPretty: boolean;
    jsonEmptyAs: 'auto' | 'omit' | 'null' | 'empty-string';
    jsonSeparator: string;
    /** XML only (0.5.0 Fase 4). Empty strings defer to source/defaults. */
    xmlRoot: string;
    xmlRecord: string;
    xmlPretty: boolean;
    xmlEmptyAs: 'auto' | 'omit' | 'empty';
    xmlSeparator: string;
    /** Which worksheets to include (all formats, 0.5.0 Fase 7; templates override for XLSX). */
    sheetScope: 'workbook' | 'active' | 'selected';
    selectedSheetIds: string[];
    /** Export template to apply instead of the scope/rows above (XLSX only). */
    templateId: string | null;
  }

  export interface ExportSheetInfo {
    id: string;
    name: string;
    rows: number;
    columns: Column[];
    source?: SheetSourceMetadata;
    /** First representative export rows (references only, capped by the editor). */
    previewRows?: string[][];
  }

  interface Props {
    open: boolean;
    defaultName: string;
    viewRows: number;
    totalRows: number;
    viewColumns: number;
    totalColumns: number;
    sheets: ExportSheetInfo[];
    activeSheetId: string;
    templates?: ExportTemplate[];
    initialTemplateId?: string | null;
    exporting?: boolean;
    progress?: XlsxProgress | null;
    onClose: () => void;
    onExport: (config: ExportConfig) => void;
    onCancelExport?: () => void;
    onSaveTemplate?: (template: ExportTemplate) => void;
    onManageTemplates?: () => void;
  }
  let {
    open,
    defaultName,
    viewRows,
    totalRows,
    viewColumns,
    totalColumns,
    sheets,
    activeSheetId,
    templates = [],
    initialTemplateId = null,
    exporting = false,
    progress = null,
    onClose,
    onExport,
    onCancelExport,
    onSaveTemplate,
    onManageTemplates,
  }: Props = $props();

  let format = $state<'xlsx' | 'csv' | 'tsv' | 'json' | 'xml' | 'ods'>('xlsx');
  let mode = $state<'view' | 'all'>('view');
  let sheetScope = $state<'workbook' | 'active' | 'selected'>('active');
  let selectedIds = $state<Set<string>>(new Set());
  let baseName = $state(defaultName.replace(/\.[^.]+$/, ''));
  let excel = $state<ExcelExportOptions>({ ...DEFAULT_EXCEL_OPTIONS });
  let csvDelimiterChoice = $state(',');
  let csvCustomChar = $state('');
  let includeHeader = $state(true);
  // ZIP is the default: browsers block unprompted sequential downloads,
  // which would silently drop files in 'separate' mode.
  let csvMultiMode = $state<'single' | 'separate' | 'zip'>('zip');
  let jsonPretty = $state(true);
  let jsonEmptyAs = $state<'auto' | 'omit' | 'null' | 'empty-string'>('auto');
  let jsonSeparator = $state('.');
  let xmlRoot = $state('');
  let xmlRecord = $state('');
  let xmlPretty = $state(true);
  let xmlEmptyAs = $state<'auto' | 'omit' | 'empty'>('auto');
  let xmlSeparator = $state('.');

  let selectedTemplateId = $state<string | null>(null);
  let saveTemplateName = $state('');
  let fileNameInput = $state<HTMLInputElement | null>(null);
  let dialogEl = $state<HTMLElement | null>(null);
  let prevFocus: HTMLElement | null = null;

  const selectedTemplate = $derived(templates.find((t) => t.id === selectedTemplateId) ?? null);
  const templateResolution = $derived(
    selectedTemplate
      ? resolveExportTemplate(
          selectedTemplate,
          sheets.map((s) => ({ name: s.name, columns: s.columns })),
          getLocale(),
        )
      : null,
  );

  function applyTemplateSelection(id: string | null) {
    selectedTemplateId = id;
    if (!id) return;
    const tpl = templates.find((t) => t.id === id);
    if (!tpl) return;
    excel = { ...tpl.options };
    mode = tpl.rowMode;
    if (!saveTemplateName) saveTemplateName = tpl.name;
  }

  function saveAsTemplate() {
    if (!onSaveTemplate) return;
    const tpl = templateFromWorkbook(
      saveTemplateName,
      sheets.map((s) => ({ name: s.name, columns: s.columns })),
      excel,
      mode,
    );
    if (selectedTemplateId) tpl.id = selectedTemplateId;
    onSaveTemplate(tpl);
    selectedTemplateId = tpl.id;
  }

  // Reset defaults each time the dialog opens; focus the file name.
  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      baseName = defaultName.replace(/\.[^.]+$/, '');
      sheetScope = sheets.length > 1 ? 'workbook' : 'active';
      selectedIds = new Set(sheets.map((s) => s.id));
      csvMultiMode = 'zip';
      selectedTemplateId = initialTemplateId ?? null;
      if (selectedTemplateId) applyTemplateSelection(selectedTemplateId);
      prevFocus = document.activeElement as HTMLElement | null;
      // XML defaults follow the active sheet's provenance when present.
      const activeSheet = sheets.find((s) => s.id === activeSheetId);
      xmlRoot = activeSheet?.source?.rootElement ?? '';
      xmlRecord = activeSheet?.source?.recordElement ?? '';
      fileNameInput?.focus();
    }
    if (!open && wasOpen) prevFocus?.focus?.();
    wasOpen = open;
  });

  // Focus trap while the wizard is open (Fase 8): Tab cycles inside.
  $effect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogEl) return;
      const items = [
        ...dialogEl.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });

  // Escape closes the wizard, or cancels a running export.
  $effect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (exporting) onCancelExport?.();
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ext = $derived(
    format === 'xlsx'
      ? '.xlsx'
      : format === 'tsv'
        ? '.tsv'
        : format === 'json'
          ? '.json'
          : format === 'xml'
            ? '.xml'
            : format === 'ods'
              ? '.ods'
              : '.csv',
  );
  const rowCount = $derived(mode === 'view' ? viewRows : totalRows);
  const selectedSheets = $derived(
    sheetScope === 'workbook'
      ? sheets
      : sheetScope === 'active'
        ? sheets.filter((s) => s.id === activeSheetId)
        : sheets.filter((s) => selectedIds.has(s.id)),
  );
  const isDelimited = $derived(format === 'csv' || format === 'tsv');
  const expectedFileCount = $derived(
    isDelimited && selectedSheets.length > 1 && csvMultiMode === 'separate'
      ? selectedSheets.length
      : 1,
  );
  const overviewWarnings = $derived.by(() => {
    const w: Array<
      | 'export.csvEncodingNote'
      | 'export.csvMultiWarning'
      | 'export.csvSingleSheetWarning'
      | 'export.jsonKeyedNote'
      | 'export.jsonSourceNote'
      | 'export.xmlDefaultsNote'
      | 'export.odsUnsupported'
    > = [];
    if (isDelimited) {
      w.push('export.csvEncodingNote');
      if (selectedSheets.length > 1) w.push('export.csvMultiWarning');
      if (selectedSheets.length > 1 && csvMultiMode === 'single') w.push('export.csvSingleSheetWarning');
    }
    if (format === 'json' && selectedSheets.length > 1) w.push('export.jsonKeyedNote');
    if (format === 'json' && selectedSheets.some((s) => s.source?.format === 'json')) {
      w.push('export.jsonSourceNote');
    }
    if (format === 'xml' && !selectedSheets.some((s) => s.source?.format === 'xml')) {
      w.push('export.xmlDefaultsNote');
    }
    if (format === 'ods') w.push('export.odsUnsupported');
    return w;
  });
  const previewSheet = $derived(selectedSheets[0] ?? null);
  const previewColumns = $derived(
    previewSheet ? previewSheet.columns.filter((c) => c.visible) : [],
  );
  const size = $derived(
    format !== 'xlsx' && format !== 'json' && format !== 'xml' && format !== 'ods'
      ? 'normal'
      : templateResolution
        ? exportSizeForSheets(
            templateResolution.sheets.map((rs) => ({
              rows:
                selectedTemplate?.rowMode === 'view' &&
                sheets.find((s) => s.name === rs.sheetName)?.id === activeSheetId
                  ? viewRows
                  : (sheets.find((s) => s.name === rs.sheetName)?.rows ?? 0),
              columns: rs.columns.length,
            })),
          )
        : exportSizeForSheets(
            selectedSheets.map((s) => ({
              rows: mode === 'view' && s.id === activeSheetId ? viewRows : s.rows,
              columns: mode === 'view' && s.id === activeSheetId ? viewColumns : s.columns.length,
            })),
          ),
  );
  const exportRowTotal = $derived(
    templateResolution && selectedTemplate
      ? templateResolution.sheets.reduce((sum, rs) => {
          const src = sheets.find((s) => s.name === rs.sheetName);
          return sum + (selectedTemplate.rowMode === 'view' && src?.id === activeSheetId ? viewRows : (src?.rows ?? 0));
        }, 0)
      : selectedSheets.reduce(
          (sum, s) => sum + (mode === 'view' && s.id === activeSheetId ? viewRows : s.rows),
          0,
        ),
  );

  function toggleSheet(id: string, checked: boolean) {
    const next = new Set(selectedIds);
    if (checked) next.add(id);
    else next.delete(id);
    selectedIds = next;
  }
  const progressPct = $derived(
    progress && progress.totalRows > 0 ? Math.min(100, Math.round((progress.rowsDone / progress.totalRows) * 100)) : 0,
  );

  function submit() {
    onExport({
      format,
      mode,
      fileName: `${baseName.trim() || 'sheetslicer-export'}${ext}`,
      excel: { ...excel },
      csvDelimiter:
        csvDelimiterChoice === '__custom__'
          ? csvCustomChar.length === 1
            ? csvCustomChar
            : ','
          : csvDelimiterChoice,
      includeHeader,
      csvMultiMode,
      jsonPretty,
      jsonEmptyAs,
      jsonSeparator: jsonSeparator.length === 1 ? jsonSeparator : '.',
      xmlRoot: xmlRoot.trim(),
      xmlRecord: xmlRecord.trim(),
      xmlPretty,
      xmlEmptyAs,
      xmlSeparator: xmlSeparator.length === 1 ? xmlSeparator : '.',
      sheetScope,
      selectedSheetIds: [...selectedIds],
      templateId: format === 'xlsx' ? selectedTemplateId : null,
    });
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-2 sm:p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget && !exporting) onClose(); }}
  >
    <div bind:this={dialogEl} class="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label={t('export.exportBtn')}>
      <div class="flex shrink-0 items-center justify-between px-5 pt-4 pb-1">
        <h2 class="text-base font-semibold text-fg">{t('export.title')}</h2>
        {#if !exporting}
          <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label={t('common.close')}>
            <X size={17} />
          </button>
        {/if}
      </div>

      <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-3 text-sm">
        <!-- Destination: rows + worksheet scope (all formats, Fase 7) -->
        <fieldset>
          <legend class="mb-2 font-medium text-fg">{t('export.destination')}</legend>
          <div class="space-y-1.5">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={mode} value="view" class="accent-accent" disabled={!!selectedTemplate} />
              {t('export.viewOnly')}
              <span class="text-xs text-muted">{t('export.viewOnlyHint', { count: formatCount(viewRows, getLocaleTag()) })}</span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={mode} value="all" class="accent-accent" disabled={!!selectedTemplate} />
              {t('export.allData')}
              <span class="text-xs text-muted">{t('export.allDataHint', { count: formatCount(totalRows, getLocaleTag()) })}</span>
            </label>
          </div>
          {#if sheets.length > 1 && !selectedTemplate}
            <div class="mt-3 space-y-1.5">
              <p class="font-medium text-fg">{t('export.sheetsQuestion')}</p>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="workbook" class="accent-accent" data-testid="scope-workbook" />
                {t('export.scopeWorkbook')}
                <span class="text-xs text-muted">{t('export.scopeWorkbookHint', { count: formatCount(sheets.length, getLocaleTag()) })}</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="active" class="accent-accent" data-testid="scope-active" />
                {t('export.scopeActive')}
                <span class="text-xs text-muted">(“{sheets.find((s) => s.id === activeSheetId)?.name}”)</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="selected" class="accent-accent" data-testid="scope-selected" />
                {t('export.scopeSelected')}
              </label>
            </div>
            {#if sheetScope === 'selected'}
              <div class="mt-2 max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-line bg-surface p-2" data-testid="sheet-picker">
                {#each sheets as s (s.id)}
                  <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-fg hover:bg-surface2">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(s.id)}
                      onchange={(e) => toggleSheet(s.id, (e.currentTarget as HTMLInputElement).checked)}
                      class="h-4 w-4 accent-accent"
                    />
                    <span class="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                    <span class="shrink-0 text-xs text-muted">{t('home.rows', { count: formatCount(s.rows, getLocaleTag()) })} · {t('home.columns', { count: formatCount(s.columns.length, getLocaleTag()) })}</span>
                  </label>
                {/each}
              </div>
            {/if}
            <p class="mt-1.5 text-xs text-muted">{t('export.scopeNote')}</p>
            {#if isDelimited && selectedSheets.length > 1}
              <div class="mt-3 space-y-1.5">
                <p class="font-medium text-fg">{t('export.csvMultiMode')}</p>
                <label class="flex cursor-pointer items-center gap-2 text-fg">
                  <input type="radio" bind:group={csvMultiMode} value="separate" class="accent-accent" data-testid="export-csv-multi-separate" />
                  {t('export.csvMultiSeparate')}
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-fg">
                  <input type="radio" bind:group={csvMultiMode} value="zip" class="accent-accent" data-testid="export-csv-multi-zip" />
                  {t('export.csvMultiZip')}
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-fg">
                  <input type="radio" bind:group={csvMultiMode} value="single" class="accent-accent" data-testid="export-csv-multi-single" />
                  {t('export.csvMultiSingle')}
                </label>
              </div>
            {/if}
          {/if}
        </fieldset>

        <!-- Format -->
        <fieldset>
          <legend class="mb-2 font-medium text-fg">{t('export.format')}</legend>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'xlsx' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="xlsx" class="accent-accent" />
              <FileSpreadsheet size={17} class="text-accent" />
              <span class="min-w-0"><span class="block font-medium text-fg">Excel (.xlsx)</span><span class="block text-xs text-muted">{t('export.xlsxSub')}</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'csv' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="csv" class="accent-accent" />
              <FileText size={17} class="text-muted" />
              <span class="min-w-0"><span class="block font-medium text-fg">CSV (.csv)</span><span class="block text-xs text-muted">{t('export.csvSub')}</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'tsv' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="tsv" class="accent-accent" />
              <FileText size={17} class="text-muted" />
              <span class="min-w-0"><span class="block font-medium text-fg">TSV (.tsv)</span><span class="block text-xs text-muted">{t('export.tsvSub')}</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'json' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="json" class="accent-accent" />
              <FileText size={17} class="text-muted" />
              <span class="min-w-0"><span class="block font-medium text-fg">JSON (.json)</span><span class="block text-xs text-muted">{t('export.jsonSub')}</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'xml' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="xml" class="accent-accent" />
              <FileText size={17} class="text-muted" />
              <span class="min-w-0"><span class="block font-medium text-fg">XML (.xml)</span><span class="block text-xs text-muted">{t('export.xmlSub')}</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'ods' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="ods" class="accent-accent" />
              <FileSpreadsheet size={17} class="text-muted" />
              <span class="min-w-0"><span class="block font-medium text-fg">ODS (.ods)</span><span class="block text-xs text-muted">{t('export.odsSub')}</span></span>
            </label>
          </div>
        </fieldset>

        <!-- Export template (XLSX) -->
        {#if format === 'xlsx'}
          <fieldset>
            <legend class="mb-2 font-medium text-fg">{t('export.template')}</legend>
            <div class="flex flex-wrap items-center gap-2">
              <select
                value={selectedTemplateId ?? ''}
                onchange={(e) => applyTemplateSelection((e.currentTarget as HTMLSelectElement).value || null)}
                class="min-w-44 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                aria-label={t('export.template')}
                data-testid="export-template-select"
              >
                <option value="">{t('export.templateNone')}</option>
                {#each templates as t (t.id)}
                  <option value={t.id}>{t.name}</option>
                {/each}
              </select>
              <button
                class="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
                onclick={() => onManageTemplates?.()}
                data-testid="export-template-manage"
              >
                {t('export.templateManage')}
              </button>
            </div>
            {#if selectedTemplate && templateResolution}
              <div class="mt-2 rounded-lg bg-surface2 p-3 text-xs" data-testid="template-preview">
                <p class="font-medium text-fg">
                  {t('export.templateMeta', {
                    worksheets: t('home.sheets', { count: templateResolution.sheets.length }),
                    columns: t('home.columns', {
                      count: formatCount(
                        templateResolution.sheets.reduce((s, sh) => s + sh.columns.length, 0),
                        getLocaleTag(),
                      ),
                    }),
                    rowMode: selectedTemplate.rowMode === 'view' ? t('templates.rowModeView') : t('templates.rowModeAll'),
                  })}
                </p>
                <ul class="mt-1 space-y-0.5 text-muted">
                  {#each templateResolution.sheets as sh (sh.sheetName)}
                    <li>{t('export.templateSheetLine', { name: sh.sheetName, columns: sh.columns.map((c) => c.label).join(', ') || t('export.noColumns') })}</li>
                  {/each}
                </ul>
                {#each templateResolution.warnings as w (w)}
                  <p class="mt-1 flex items-center gap-1.5 text-warning"><AlertTriangle size={12} /> {w}</p>
                {/each}
                <p class="mt-1 text-muted">{t('export.templateNote')}</p>
              </div>
            {/if}
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <input
                bind:value={saveTemplateName}
                placeholder={selectedTemplate ? selectedTemplate.name : t('export.templateNamePh')}
                class="min-w-40 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                aria-label={t('export.templateNameAria')}
                data-testid="export-template-name"
              />
              <button
                class="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
                onclick={saveAsTemplate}
                data-testid="export-template-save"
              >
                {selectedTemplate ? t('export.templateUpdate') : t('export.templateSaveAs')}
              </button>
            </div>
          </fieldset>
        {/if}

        {#if size !== 'normal'}
          <div
            class="flex gap-2 rounded-lg border px-3 py-2.5 text-xs {size === 'huge'
              ? 'border-danger/40 bg-dangersoft text-danger'
              : 'border-warning/40 bg-warningsoft text-warning'}"
            role="status"
            data-testid="export-size-warning"
          >
            <AlertTriangle size={15} class="mt-0.5 shrink-0" />
            <p>
              {#if size === 'huge'}
                {t('export.hugeWarning', { count: formatCount(exportRowTotal, getLocaleTag()) })}
              {:else}
                {t('export.largeWarning', { count: formatCount(exportRowTotal, getLocaleTag()) })}
              {/if}
            </p>
          </div>
        {/if}

        {#if exporting}
          <div data-testid="export-progress">
            <div class="h-2 overflow-hidden rounded-full bg-surface3" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressPct} aria-label={t('export.building')}>
              <div class="h-full bg-accent transition-[width] duration-200" style="width: {progressPct}%"></div>
            </div>
            <p class="mt-1.5 text-xs text-muted">
              {#if progress && progress.sheetName}
                {t('export.progressSheet', { index: (progress.sheetIndex ?? 0) + 1, total: progress.totalSheets ?? 1, name: progress.sheetName, done: formatCount(progress.rowsDone, getLocaleTag()), all: formatCount(progress.totalRows, getLocaleTag()) })}
              {:else}
                {progress ? `${t('export.building')} ${t('export.progressRows', { done: formatCount(progress.rowsDone, getLocaleTag()), all: formatCount(progress.totalRows, getLocaleTag()) })}` : `${t('export.building')} ${t('export.starting')}`}
              {/if}
            </p>
          </div>
        {/if}

        {#if format === 'xlsx'}
          <div class="space-y-3 rounded-lg bg-surface2 p-3">
            {#if !selectedTemplate && (sheets.length <= 1 || sheetScope === 'active')}
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.worksheetName')}</span>
                <input bind:value={excel.sheetName} maxlength="31" class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" />
              </label>
            {:else}
              <p class="text-xs text-muted">{t('export.keepTabNames')}</p>
            {/if}
            <div class="grid grid-cols-2 gap-2">
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.styledHeaders} class="h-4 w-4 accent-accent" /> {t('export.styledHeader')}</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.bandedRows} class="h-4 w-4 accent-accent" /> {t('export.bandedRows')}</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.freezeHeader} class="h-4 w-4 accent-accent" /> {t('export.freezeHeader')}</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.autoFilter} class="h-4 w-4 accent-accent" /> {t('export.autoFilter')}</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.autoWidths} class="h-4 w-4 accent-accent" /> {t('export.fitWidths')}</label>
            </div>
          </div>
        {:else if format === 'json'}
          <div class="space-y-3 rounded-lg bg-surface2 p-3">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="checkbox" bind:checked={jsonPretty} class="h-4 w-4 accent-accent" data-testid="export-json-pretty" />
              {t('export.jsonPretty')}
            </label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.jsonEmptyAs')}</span>
                <select bind:value={jsonEmptyAs} class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg" data-testid="export-json-empty">
                  <option value="auto">{t('export.jsonEmptyAuto')}</option>
                  <option value="omit">{t('export.jsonEmptyOmit')}</option>
                  <option value="null">{t('export.jsonEmptyNull')}</option>
                  <option value="empty-string">{t('export.jsonEmptyString')}</option>
                </select>
              </label>
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.nestingSeparator')}</span>
                <input
                  bind:value={jsonSeparator}
                  maxlength="1"
                  class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg"
                  data-testid="export-json-separator"
                  aria-label={t('export.nestingSeparator')}
                />
              </label>
            </div>
          </div>
        {:else if format === 'xml'}
          <div class="space-y-3 rounded-lg bg-surface2 p-3">
            <div class="grid grid-cols-2 gap-2">
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.xmlRoot')}</span>
                <input
                  bind:value={xmlRoot}
                  class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg"
                  data-testid="export-xml-root"
                  aria-label={t('export.xmlRoot')}
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.xmlRecord')}</span>
                <input
                  bind:value={xmlRecord}
                  class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg"
                  data-testid="export-xml-record"
                  aria-label={t('export.xmlRecord')}
                />
              </label>
            </div>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="checkbox" bind:checked={xmlPretty} class="h-4 w-4 accent-accent" data-testid="export-xml-pretty" />
              {t('export.xmlPretty')}
            </label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.xmlEmptyAs')}</span>
                <select bind:value={xmlEmptyAs} class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg" data-testid="export-xml-empty">
                  <option value="auto">{t('export.xmlEmptyAuto')}</option>
                  <option value="omit">{t('export.xmlEmptyOmit')}</option>
                  <option value="empty">{t('export.xmlEmptyElement')}</option>
                </select>
              </label>
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">{t('export.nestingSeparator')}</span>
                <input
                  bind:value={xmlSeparator}
                  maxlength="1"
                  class="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-fg"
                  data-testid="export-xml-separator"
                  aria-label={t('export.nestingSeparator')}
                />
              </label>
            </div>
          </div>
        {:else if format === 'tsv'}
          <div class="space-y-2">
            <p class="text-sm text-muted">{t('export.tsvDelimiterFixed')}</p>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="checkbox" bind:checked={includeHeader} class="h-4 w-4 accent-accent" data-testid="export-include-header" />
              {t('export.includeHeader')}
            </label>
          </div>
        {:else if format === 'csv'}
          <div class="space-y-2">
            <label class="block">
              <span class="mb-1 block font-medium text-fg">{t('export.separator')}</span>
              <div class="flex items-center gap-2">
                <select bind:value={csvDelimiterChoice} class="rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="export-csv-delimiter">
                  <option value=",">{t('delim.comma')}</option>
                  <option value=";">{t('delim.semicolon')}</option>
                  <option value={'\t'}>{t('delim.tab')}</option>
                  <option value="__custom__">{t('export.customDelimiter')}</option>
                </select>
                {#if csvDelimiterChoice === '__custom__'}
                  <input bind:value={csvCustomChar} maxlength="1" class="w-14 rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="export-csv-custom" aria-label={t('export.customDelimiter')} />
                {/if}
              </div>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="checkbox" bind:checked={includeHeader} class="h-4 w-4 accent-accent" data-testid="export-include-header" />
              {t('export.includeHeader')}
            </label>
          </div>
        {/if}

        <!-- Overview (Fase 7): file name, scope, warnings, preview -->
        <div class="space-y-3 rounded-lg border border-line bg-surface2 p-3" data-testid="export-overview">
          <label class="block">
            <span class="mb-1 block font-medium text-fg">{t('export.fileName')}</span>
            <div class="flex items-center gap-1">
              <input bind:this={fileNameInput} bind:value={baseName} class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="export-filename" />
              <span class="text-muted">{ext}</span>
            </div>
          </label>
          <p class="text-xs text-muted" role="status">
            {t('export.expectedFiles', { count: formatCount(expectedFileCount, getLocaleTag()) })}
            · {t('export.rowsWill', { count: formatCount(exportRowTotal, getLocaleTag()) })}
          </p>
          <ul class="space-y-0.5 text-xs text-muted">
            {#each selectedSheets as s (s.id)}
              <li><span class="font-medium text-fg">{s.name}</span> · {t('home.rows', { count: formatCount(s.id === activeSheetId && mode === 'view' ? viewRows : s.rows, getLocaleTag()) })} · {t('home.columns', { count: formatCount(s.columns.length, getLocaleTag()) })}</li>
            {/each}
          </ul>
          {#each overviewWarnings as w (w)}
            <p class="flex items-center gap-1.5 text-xs text-warning" role="status">
              <AlertTriangle size={12} class="shrink-0" /> {t(w)}
            </p>
          {/each}
          {#if previewSheet && previewColumns.length > 0}
            <div>
              <p class="mb-1 text-xs font-medium text-muted">{t('export.previewTitle')} · {previewSheet.name}</p>
              <div class="max-h-44 overflow-auto rounded-lg border border-line bg-surface" data-testid="export-preview">
                <table class="min-w-full border-collapse text-xs">
                  <thead>
                    <tr class="bg-surface2">
                      {#each previewColumns as c (c.id)}
                        <th class="border-b border-line px-2 py-1.5 text-left font-semibold whitespace-nowrap text-fg">{c.label}</th>
                      {/each}
                    </tr>
                  </thead>
                  <tbody>
                    {#each (previewSheet.previewRows ?? []).slice(0, 8) as row, ri (ri)}
                      <tr>
                        {#each previewColumns as c, ci (c.id)}
                          <td class="max-w-40 truncate border-b border-line px-2 py-1 whitespace-nowrap text-fg">{row[ci] ?? ''}</td>
                        {/each}
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            </div>
          {/if}
        </div>
      </div>

      <div class="flex shrink-0 items-center justify-between px-5 py-4">
        <span class="text-xs text-muted">{t('export.rowsWill', { count: formatCount(exportRowTotal, getLocaleTag()) })}</span>
        <div class="flex gap-2">
          {#if exporting}
            <button class="rounded-lg border border-danger/50 bg-surface px-4 py-2 text-sm font-medium text-danger hover:bg-dangersoft" onclick={() => onCancelExport?.()} data-testid="export-cancel">
              {t('export.cancelExport')}
            </button>
          {:else}
            <button class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2" onclick={onClose}>{t('common.cancel')}</button>
            <button
              class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              onclick={submit}
              disabled={sheetScope === 'selected' && selectedIds.size === 0}
              data-testid="export-confirm"
            >
              <Download size={16} /> {t('export.exportBtn')}
            </button>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
