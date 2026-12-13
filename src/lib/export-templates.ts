/**
 * Export templates (0.3 Phase F) — reusable, local export blueprints.
 *
 * A template captures, per worksheet (matched by name): ordered
 * columns with visibility, widths and format overrides; plus the
 * shared writer options and row mode. Templates are matched against
 * whatever workbook is open at export time — by column id when the
 * id still exists, otherwise by label (exact → case-insensitive →
 * normalized). Anything unmatched is reported in plain language and
 * skipped; templates never modify the workbook itself.
 *
 * Storage: localStorage only, like presets/profiles.
 */
import { normalizeLabelForMatch } from './merge.js';
import type { XlsxSheetExport, XlsxWriteOptions } from './xlsx-writer.js';
import { DEFAULT_WRITE_OPTIONS } from './xlsx-writer.js';
import type { Column, DataType } from './types.js';
import { uid } from './types.js';
import { sanitizeSheetName } from './workbook.js';
import { translate, type Locale } from './i18n.js';

export interface ExportTemplateColumn {
  label: string;
  columnId?: string;
  visible: boolean;
  width?: number;
  type?: DataType;
  currencySymbol?: string;
  percent?: boolean;
  formatCode?: string;
}

export interface ExportTemplateSheet {
  sheetName: string;
  columns: ExportTemplateColumn[];
}

export interface ExportTemplate {
  id: string;
  name: string;
  sheets: ExportTemplateSheet[];
  options: XlsxWriteOptions;
  rowMode: 'view' | 'all';
  createdAt: number;
  updatedAt: number;
}

const KEY = 'sheetslicer-export-templates-v1'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.
const MAX_TEMPLATES = 30;

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

export function loadExportTemplates(): ExportTemplate[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is ExportTemplate =>
        t != null &&
        typeof t === 'object' &&
        typeof (t as ExportTemplate).id === 'string' &&
        typeof (t as ExportTemplate).name === 'string' &&
        Array.isArray((t as ExportTemplate).sheets),
    );
  } catch {
    return [];
  }
}

function persist(templates: ExportTemplate[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(templates.slice(0, MAX_TEMPLATES)));
  } catch {
    /* storage unavailable — templates are a convenience */
  }
}

export function saveExportTemplate(templates: ExportTemplate[], template: ExportTemplate): ExportTemplate[] {
  const exists = templates.some((t) => t.id === template.id);
  const next = exists
    ? templates.map((t) => (t.id === template.id ? { ...template, updatedAt: Date.now() } : t))
    : [{ ...template, createdAt: template.createdAt || Date.now(), updatedAt: Date.now() }, ...templates].slice(0, MAX_TEMPLATES);
  persist(next);
  return next;
}

export function removeExportTemplate(templates: ExportTemplate[], id: string): ExportTemplate[] {
  const next = templates.filter((t) => t.id !== id);
  persist(next);
  return next;
}

export function renameExportTemplate(templates: ExportTemplate[], id: string, name: string): ExportTemplate[] {
  const next = templates.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name, updatedAt: Date.now() } : t));
  persist(next);
  return next;
}

export function duplicateExportTemplate(templates: ExportTemplate[], id: string): ExportTemplate[] {
  const src = templates.find((t) => t.id === id);
  if (!src) return templates;
  const copy: ExportTemplate = {
    ...src,
    id: uid(),
    name: `${src.name} copy`,
    sheets: src.sheets.map((s) => ({ ...s, columns: s.columns.map((c) => ({ ...c })) })),
    options: { ...src.options },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const next = [copy, ...templates].slice(0, MAX_TEMPLATES);
  persist(next);
  return next;
}

/* ------------------------------------------------------------------ */
/* Builders + resolution                                               */
/* ------------------------------------------------------------------ */

/** Captures a template from the workbook's current column layout + dialog options. */
export function templateFromWorkbook(
  name: string,
  sheets: { name: string; columns: Column[] }[],
  options: XlsxWriteOptions,
  rowMode: 'view' | 'all',
): ExportTemplate {
  const now = Date.now();
  return {
    id: uid(),
    name: name.trim() || 'Untitled template',
    sheets: sheets.map((s) => ({
      sheetName: sanitizeSheetName(s.name),
      columns: s.columns.map((c) => ({
        label: c.label,
        columnId: c.id,
        visible: c.visible,
        width: c.width,
        type: c.type,
        ...(c.currencySymbol ? { currencySymbol: c.currencySymbol } : {}),
        ...(c.percent ? { percent: true } : {}),
        ...(c.formatCode ? { formatCode: c.formatCode } : {}),
      })),
    })),
    options: { ...options },
    rowMode,
    createdAt: now,
    updatedAt: now,
  };
}

export interface ResolvedTemplateSheet {
  sheetName: string;
  /** Effective export columns (format overrides applied). */
  columns: Column[];
  /** Index into the source sheet's columns for each exported column. */
  sourceIndexes: number[];
}

export interface TemplateResolution {
  sheets: ResolvedSheet[];
  warnings: string[];
}

interface ResolvedSheet {
  sheetName: string;
  columns: Column[];
  sourceIndexes: number[];
}

function matchColumn(
  tcol: ExportTemplateColumn,
  columns: Column[],
): number {
  if (tcol.columnId) {
    const byId = columns.findIndex((c) => c.id === tcol.columnId);
    if (byId >= 0) return byId;
  }
  const exact = columns.findIndex((c) => c.label === tcol.label);
  if (exact >= 0) return exact;
  const ci = columns.findIndex((c) => c.label.toLowerCase() === tcol.label.toLowerCase());
  if (ci >= 0) return ci;
  const norm = normalizeLabelForMatch(tcol.label);
  return columns.findIndex((c) => normalizeLabelForMatch(c.label) === norm);
}

/**
 * Resolves a template against the current workbook's sheets/columns.
 * Sheets match by sanitized name (case-insensitive); columns by id,
 * then label. Missing sheets/columns produce warnings and are skipped.
 */
export function resolveExportTemplate(
  template: ExportTemplate,
  workbookSheets: { name: string; columns: Column[] }[],
  locale: Locale = 'en',
): TemplateResolution {
  const warnings: string[] = [];
  const sheets: ResolvedSheet[] = [];

  for (const tsheet of template.sheets) {
    const wanted = sanitizeSheetName(tsheet.sheetName).toLowerCase();
    const actual = workbookSheets.find((s) => sanitizeSheetName(s.name).toLowerCase() === wanted);
    if (!actual) {
      warnings.push(translate(locale, 'tplwarn.sheetMissing', { name: tsheet.sheetName }));
      continue;
    }
    const columns: Column[] = [];
    const sourceIndexes: number[] = [];
    const used = new Set<number>();
    for (const tcol of tsheet.columns) {
      if (!tcol.visible) continue;
      const idx = matchColumn(tcol, actual.columns);
      if (idx < 0) {
        warnings.push(translate(locale, 'tplwarn.columnMissing', { label: tcol.label, sheet: actual.name }));
        continue;
      }
      if (used.has(idx)) {
        warnings.push(translate(locale, 'tplwarn.columnDup', { label: tcol.label, sheet: actual.name }));
        continue;
      }
      used.add(idx);
      const base = actual.columns[idx]!;
      const effective: Column = { ...base, width: tcol.width ?? base.width, type: tcol.type ?? base.type };
      if (tcol.type === 'text' || tcol.type === 'date' || tcol.type === 'boolean') {
        delete effective.currencySymbol;
      } else if (tcol.currencySymbol) {
        effective.currencySymbol = tcol.currencySymbol;
      } else if (tcol.type) {
        delete effective.currencySymbol;
      }
      if (tcol.percent !== undefined) effective.percent = tcol.percent;
      else if (tcol.type && tcol.type !== 'number') delete effective.percent;
      if (tcol.formatCode) effective.formatCode = tcol.formatCode;
      columns.push(effective);
      sourceIndexes.push(idx);
    }
    sheets.push({ sheetName: actual.name, columns, sourceIndexes });
  }
  return { sheets, warnings };
}

/**
 * Builds writer-ready sheet payloads from a resolution + row provider.
 * `rowsFor(sheetIndex)` returns the (already column-mapped later) full
 * rows for that sheet; values are picked by sourceIndexes here.
 */
export function templateSheetsToExport(
  resolution: TemplateResolution,
  rowsFor: (sheetName: string) => string[][],
): XlsxSheetExport[] {
  return resolution.sheets.map((s) => ({
    name: s.sheetName,
    columns: s.columns,
    rows: rowsFor(s.sheetName).map((r) => s.sourceIndexes.map((i) => r[i] ?? '')),
  }));
}

export { DEFAULT_WRITE_OPTIONS };
