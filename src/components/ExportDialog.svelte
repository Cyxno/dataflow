<script lang="ts">
  import { AlertTriangle, Download, FileSpreadsheet, FileText, X } from 'lucide-svelte';
  import {
    DEFAULT_EXCEL_OPTIONS,
    exportSizeForSheets,
    type ExcelExportOptions,
    type XlsxProgress,
  } from '../lib/excel';
  import { formatCount } from '../lib/format';
  import {
    resolveExportTemplate,
    templateFromWorkbook,
    type ExportTemplate,
  } from '../lib/export-templates';
  import type { Column } from '../lib/types';

  export interface ExportConfig {
    format: 'xlsx' | 'csv';
    mode: 'view' | 'all';
    fileName: string;
    excel: ExcelExportOptions;
    csvDelimiter: string;
    /** Which worksheets to include (XLSX only; CSV always exports the active sheet). */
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

  let format = $state<'xlsx' | 'csv'>('xlsx');
  let mode = $state<'view' | 'all'>('view');
  let sheetScope = $state<'workbook' | 'active' | 'selected'>('active');
  let selectedIds = $state<Set<string>>(new Set());
  let baseName = $state(defaultName.replace(/\.[^.]+$/, ''));
  let excel = $state<ExcelExportOptions>({ ...DEFAULT_EXCEL_OPTIONS });
  let csvDelimiter = $state(',');

  let selectedTemplateId = $state<string | null>(null);
  let saveTemplateName = $state('');

  const selectedTemplate = $derived(templates.find((t) => t.id === selectedTemplateId) ?? null);
  const templateResolution = $derived(
    selectedTemplate
      ? resolveExportTemplate(
          selectedTemplate,
          sheets.map((s) => ({ name: s.name, columns: s.columns })),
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

  // Reset defaults each time the dialog opens.
  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      baseName = defaultName.replace(/\.[^.]+$/, '');
      sheetScope = sheets.length > 1 ? 'workbook' : 'active';
      selectedIds = new Set(sheets.map((s) => s.id));
      selectedTemplateId = initialTemplateId ?? null;
      if (selectedTemplateId) applyTemplateSelection(selectedTemplateId);
    }
    wasOpen = open;
  });

  const ext = $derived(format === 'xlsx' ? '.xlsx' : '.csv');
  const rowCount = $derived(mode === 'view' ? viewRows : totalRows);
  const selectedSheets = $derived(
    sheetScope === 'workbook'
      ? sheets
      : sheetScope === 'active'
        ? sheets.filter((s) => s.id === activeSheetId)
        : sheets.filter((s) => selectedIds.has(s.id)),
  );
  const size = $derived(
    format !== 'xlsx'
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
      csvDelimiter,
      sheetScope,
      selectedSheetIds: [...selectedIds],
      templateId: format === 'xlsx' ? selectedTemplateId : null,
    });
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    role="presentation"
    onclick={(e) => { if (e.target === e.currentTarget && !exporting) onClose(); }}
  >
    <div class="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-card animate-pop-in" role="dialog" aria-modal="true" aria-label="Export">
      <div class="flex shrink-0 items-center justify-between px-5 pt-4 pb-1">
        <h2 class="text-base font-semibold text-fg">Export your spreadsheet</h2>
        {#if !exporting}
          <button class="rounded-md p-1 text-muted hover:bg-surface2 hover:text-fg" onclick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        {/if}
      </div>

      <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-3 text-sm">
        <!-- Format -->
        <fieldset>
          <legend class="mb-2 font-medium text-fg">File format</legend>
          <div class="grid grid-cols-2 gap-2">
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'xlsx' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="xlsx" class="accent-accent" />
              <FileSpreadsheet size={17} class="text-accent" />
              <span><span class="block font-medium text-fg">Excel (.xlsx)</span><span class="block text-xs text-muted">Professionally formatted</span></span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 {format === 'csv' ? 'border-accent bg-accentsoft' : 'border-line hover:bg-surface2'}">
              <input type="radio" bind:group={format} value="csv" class="accent-accent" />
              <FileText size={17} class="text-muted" />
              <span><span class="block font-medium text-fg">CSV (.csv)</span><span class="block text-xs text-muted">Plain data, comma separated</span></span>
            </label>
          </div>
        </fieldset>

        <!-- Export template (XLSX) -->
        {#if format === 'xlsx'}
          <fieldset>
            <legend class="mb-2 font-medium text-fg">Export template</legend>
            <div class="flex flex-wrap items-center gap-2">
              <select
                value={selectedTemplateId ?? ''}
                onchange={(e) => applyTemplateSelection((e.currentTarget as HTMLSelectElement).value || null)}
                class="min-w-44 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                aria-label="Export template"
                data-testid="export-template-select"
              >
                <option value="">None — use the settings below</option>
                {#each templates as t (t.id)}
                  <option value={t.id}>{t.name}</option>
                {/each}
              </select>
              <button
                class="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
                onclick={() => onManageTemplates?.()}
                data-testid="export-template-manage"
              >
                Manage…
              </button>
            </div>
            {#if selectedTemplate && templateResolution}
              <div class="mt-2 rounded-lg bg-surface2 p-3 text-xs" data-testid="template-preview">
                <p class="font-medium text-fg">
                  {templateResolution.sheets.length} worksheet{templateResolution.sheets.length === 1 ? '' : 's'} ·
                  {formatCount(templateResolution.sheets.reduce((s, sh) => s + sh.columns.length, 0))} columns ·
                  {selectedTemplate.rowMode === 'view' ? 'current-view rows' : 'all rows'}
                </p>
                <ul class="mt-1 space-y-0.5 text-muted">
                  {#each templateResolution.sheets as sh (sh.sheetName)}
                    <li>“{sh.sheetName}”: {sh.columns.map((c) => c.label).join(', ') || 'no columns'}</li>
                  {/each}
                </ul>
                {#each templateResolution.warnings as w (w)}
                  <p class="mt-1 flex items-center gap-1.5 text-warning"><AlertTriangle size={12} /> {w}</p>
                {/each}
                <p class="mt-1 text-muted">The template decides worksheets, columns and formats below — your workbook itself is not changed.</p>
              </div>
            {/if}
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <input
                bind:value={saveTemplateName}
                placeholder={selectedTemplate ? selectedTemplate.name : 'Template name'}
                class="min-w-40 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                aria-label="Template name to save"
                data-testid="export-template-name"
              />
              <button
                class="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface2"
                onclick={saveAsTemplate}
                data-testid="export-template-save"
              >
                {selectedTemplate ? 'Update template' : 'Save as template'}
              </button>
            </div>
          </fieldset>
        {/if}

        <!-- Rows -->
        <fieldset>
          <legend class="mb-2 font-medium text-fg">Which rows?</legend>
          <div class="space-y-1.5">
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={mode} value="view" class="accent-accent" disabled={!!selectedTemplate} />
              Current view only
              <span class="text-xs text-muted">({formatCount(viewRows)} rows matching your search & filters; visible columns only)</span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input type="radio" bind:group={mode} value="all" class="accent-accent" disabled={!!selectedTemplate} />
              All data
              <span class="text-xs text-muted">({formatCount(totalRows)} rows, all columns)</span>
            </label>
          </div>
        </fieldset>

        <!-- Worksheets (XLSX multi-sheet) -->
        {#if format === 'xlsx' && sheets.length > 1 && !selectedTemplate}
          <fieldset>
            <legend class="mb-2 font-medium text-fg">Which worksheets?</legend>
            <div class="space-y-1.5">
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="workbook" class="accent-accent" data-testid="scope-workbook" />
                Entire workbook
                <span class="text-xs text-muted">({sheets.length} worksheets)</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="active" class="accent-accent" data-testid="scope-active" />
                Active worksheet only
                <span class="text-xs text-muted">(“{sheets.find((s) => s.id === activeSheetId)?.name}”)</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 text-fg">
                <input type="radio" bind:group={sheetScope} value="selected" class="accent-accent" data-testid="scope-selected" />
                Selected worksheets…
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
                    <span class="shrink-0 text-xs text-muted">{formatCount(s.rows)} rows · {s.columns.length} cols</span>
                  </label>
                {/each}
              </div>
            {/if}
            <p class="mt-1.5 text-xs text-muted">
              “Current view” rows apply to the active worksheet; other worksheets export all their rows.
            </p>
          </fieldset>
        {:else if format === 'csv' && sheets.length > 1}
          <p class="text-xs text-muted">CSV exports the active worksheet only. Use Excel (.xlsx) to export the whole workbook.</p>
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
                This is a very large export ({formatCount(exportRowTotal)} rows). It may use a lot of memory and take a
                while — consider exporting the current view instead.
              {:else}
                This is a large export ({formatCount(exportRowTotal)} rows). Generation runs in the background, but it
                may still take a moment.
              {/if}
            </p>
          </div>
        {/if}

        {#if exporting}
          <div data-testid="export-progress">
            <div class="h-2 overflow-hidden rounded-full bg-surface3">
              <div class="h-full bg-accent transition-[width] duration-200" style="width: {progressPct}%"></div>
            </div>
            <p class="mt-1.5 text-xs text-muted">
              {#if progress && progress.sheetName}
                Sheet {(progress.sheetIndex ?? 0) + 1} of {progress.totalSheets ?? 1} — “{progress.sheetName}”:
                {formatCount(progress.rowsDone)} / {formatCount(progress.totalRows)} rows
              {:else}
                Building your file… {progress ? `${formatCount(progress.rowsDone)} / ${formatCount(progress.totalRows)} rows` : 'starting…'}
              {/if}
            </p>
          </div>
        {/if}

        <!-- File name -->
        <label class="block">
          <span class="mb-1 block font-medium text-fg">File name</span>
          <div class="flex items-center gap-1">
            <input bind:value={baseName} class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" data-testid="export-filename" />
            <span class="text-muted">{ext}</span>
          </div>
        </label>

        {#if format === 'xlsx'}
          <div class="space-y-3 rounded-lg bg-surface2 p-3">
            {#if !selectedTemplate && (sheets.length <= 1 || sheetScope === 'active')}
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-muted">Worksheet name</span>
                <input bind:value={excel.sheetName} maxlength="31" class="w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg" />
              </label>
            {:else}
              <p class="text-xs text-muted">Worksheets keep their tab names in this export.</p>
            {/if}
            <div class="grid grid-cols-2 gap-2">
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.styledHeaders} class="h-4 w-4 accent-accent" /> Styled header row</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.bandedRows} class="h-4 w-4 accent-accent" /> Alternating row colours</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.freezeHeader} class="h-4 w-4 accent-accent" /> Freeze header row</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.autoFilter} class="h-4 w-4 accent-accent" /> Add filter buttons</label>
              <label class="flex cursor-pointer items-center gap-2 text-fg"><input type="checkbox" bind:checked={excel.autoWidths} class="h-4 w-4 accent-accent" /> Fit column widths</label>
            </div>
          </div>
        {:else}
          <label class="block">
            <span class="mb-1 block font-medium text-fg">Separator</span>
            <select bind:value={csvDelimiter} class="rounded-lg border border-line bg-surface px-3 py-2 text-fg">
              <option value=",">Comma ( , )</option>
              <option value=";">Semicolon ( ; )</option>
              <option value="\t">Tab</option>
            </select>
          </label>
        {/if}
      </div>

      <div class="flex shrink-0 items-center justify-between px-5 py-4">
        <span class="text-xs text-muted">{formatCount(format === 'xlsx' ? exportRowTotal : rowCount)} rows will be exported</span>
        <div class="flex gap-2">
          {#if exporting}
            <button class="rounded-lg border border-danger/50 bg-surface px-4 py-2 text-sm font-medium text-danger hover:bg-dangersoft" onclick={() => onCancelExport?.()} data-testid="export-cancel">
              Cancel export
            </button>
          {:else}
            <button class="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-surface2" onclick={onClose}>Cancel</button>
            <button
              class="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accentfg shadow-pop hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              onclick={submit}
              disabled={format === 'xlsx' && sheetScope === 'selected' && selectedIds.size === 0}
              data-testid="export-confirm"
            >
              <Download size={16} /> Export
            </button>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
