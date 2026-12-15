/**
 * XLSX import/export adapter (0.5.0 Fase 1) — wraps the existing
 * purpose-built engines WITHOUT replacing them:
 *  - import: `xlsx-import.ts` (fflate + XML tokenizer, cached formula
 *    values, per-sheet error isolation in import-all mode),
 *  - export: `excel.ts` facade → `xlsx-writer.ts` (worker, progress,
 *    cancel) — the hand-rolled Export Engine 2.0 stays authoritative.
 *
 * Header handling mirrors `XlsxPreview`: single-sheet mode uses one
 * explicit/guessed `hasHeader`; import-all guesses per sheet so a
 * 1-row sheet cannot lose its only row to a shared guess.
 */
import { translate, type Locale } from '../i18n.js';
import {
  analyzeGrid,
  applySmartDetection,
  resolveSmartSelection,
  smartImportWarnings,
  summarizeDetection,
  validateSmartSelection,
  type SmartDetection,
  type SmartParseSelection,
} from './smart-import.js';

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }
function localeOf(raw: unknown): Locale { const l = (raw as { locale?: unknown } | null)?.locale; return l === 'nl' || l === 'de' || l === 'fr' ? l : 'en'; }
import {
  buildXlsxWorkbookBlob,
  cancelXlsxExport,
  DEFAULT_EXCEL_OPTIONS,
  type ExcelExportOptions,
} from '../excel.js';
import {
  listXlsxSheets,
  parseXlsxSheet,
  parseXlsxWorkbook,
  XlsxImportError,
  type ParsedSheet,
} from '../xlsx-import.js';
import {
  FormatExportError,
  FormatImportError,
  ImportCancelledError,
  throwIfAborted,
  type AdapterHooks,
  type ExportAdapter,
  type ExportOptionsFor,
  type FormatFileInput,
  type ImportAdapter,
  type ImportResult,
  type ImportSheetResult,
  type ParseInput,
  type ProbeResult,
} from './types.js';

export interface XlsxParseOptions {
  locale?: Locale;
  mode?: 'single' | 'all';
  /** Worksheet target for single mode (from `probe`); absent = first sheet. */
  target?: string;
  /**
   * Legacy: true = header at the first content row, false = no header.
   * Absent = Smart Import Detection (0.8.0). `headerRow` wins over this.
   */
  hasHeader?: boolean;
  /** Smart detection override: 1-based sheet row, `0` = no header. */
  headerRow?: number;
  /** Smart detection: which detected block (table) to import. */
  blockIndex?: number;
}

function validateXlsxOptions(raw: unknown): XlsxParseOptions {
  const locale = localeOf(raw);
  const tr = makeTr(locale);
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError(tr('adapter.xlsxOptionsObject'));
  }
  const o = raw as Record<string, unknown>;
  const out: XlsxParseOptions = {};
  if (o.locale !== undefined) out.locale = locale;
  if (o.mode !== undefined) {
    if (o.mode !== 'single' && o.mode !== 'all') {
      throw new FormatImportError(tr('adapter.xlsxMode'));
    }
    out.mode = o.mode;
  }
  if (o.target !== undefined) {
    if (typeof o.target !== 'string' || o.target === '') {
      throw new FormatImportError(tr('adapter.xlsxTarget'));
    }
    out.target = o.target;
  }
  if (o.hasHeader !== undefined) {
    if (typeof o.hasHeader !== 'boolean') {
      throw new FormatImportError(tr('adapter.xlsxHasHeader'));
    }
    out.hasHeader = o.hasHeader;
  }
  if (o.headerRow !== undefined) {
    if (typeof o.headerRow !== 'number' || !Number.isInteger(o.headerRow) || o.headerRow < 0) {
      throw new FormatImportError(tr('adapter.smartHeaderRow'));
    }
    out.headerRow = o.headerRow;
  }
  if (o.blockIndex !== undefined) {
    if (typeof o.blockIndex !== 'number' || !Number.isInteger(o.blockIndex) || o.blockIndex < 0) {
      throw new FormatImportError(tr('adapter.smartBlockIndex'));
    }
    out.blockIndex = o.blockIndex;
  }
  return out;
}

/** Smart-selection options shared by the XLSX parse paths. */
function smartOpts(opts: XlsxParseOptions): SmartParseSelection {
  return {
    ...(opts.hasHeader !== undefined ? { hasHeader: opts.hasHeader } : {}),
    ...(opts.headerRow !== undefined ? { headerRow: opts.headerRow } : {}),
    ...(opts.blockIndex !== undefined ? { blockIndex: opts.blockIndex } : {}),
  };
}

function sheetBase(
  name: string,
  parsed: ParsedSheet,
  labels: string[],
  dataRows: string[][],
  blockIndex: number,
  detection: ReturnType<typeof analyzeGrid>,
  usedHeaderRow?: number | null,
): ImportSheetResult {
  return {
    name,
    labels,
    dataRows,
    source: {
      format: 'xlsx',
      formulaCells: parsed.formulaCells,
      formulaWithoutValue: parsed.formulaWithoutValue,
    },
    stats: {
      formulaCells: parsed.formulaCells,
      formulaWithoutValue: parsed.formulaWithoutValue,
      errorCells: parsed.errorCells,
      mergedCells: parsed.mergedRanges.length,
    },
    detection: summarizeDetection(detection, blockIndex, usedHeaderRow),
  };
}

/**
 * Single-sheet conversion: the chosen block (default: first) becomes
 * the one result; its detection summary rides along for the preview.
 */
function assertValidSmartSelection(
  opts: XlsxParseOptions,
  detection: SmartDetection,
  locale: Locale,
): void {
  const bad = validateSmartSelection(smartOpts(opts), detection);
  if (bad === 'blockIndex') throw new FormatImportError(makeTr(locale)('adapter.smartBlockMissing'));
  if (bad === 'headerRow') throw new FormatImportError(makeTr(locale)('adapter.smartHeaderRow'));
}

function toSheetResult(
  name: string,
  parsed: ParsedSheet,
  opts: XlsxParseOptions,
  locale: Locale = 'en',
): ImportSheetResult {
  const detection = analyzeGrid(parsed.rows, {
    mergedRanges: parsed.mergedRanges,
    styledCells: parsed.styledEmptyCells,
  });
  assertValidSmartSelection(opts, detection, locale);
  const applied = applySmartDetection(parsed.rows, detection, resolveSmartSelection(smartOpts(opts)));
  return sheetBase(name, parsed, applied.labels, applied.dataRows, opts.blockIndex ?? 0, detection, applied.usedHeaderRow);
}

/**
 * Import-all conversion: every detected block becomes its own sheet
 * result (first keeps the sheet name, later ones get a `(2)` suffix)
 * so separate tables are never silently merged into one dataset.
 * An explicit blockIndex collapses back to a single result.
 */
function toSheetResults(
  name: string,
  parsed: ParsedSheet,
  opts: XlsxParseOptions,
  locale: Locale = 'en',
): ImportSheetResult[] {
  const detection = analyzeGrid(parsed.rows, {
    mergedRanges: parsed.mergedRanges,
    styledCells: parsed.styledEmptyCells,
  });
  assertValidSmartSelection(opts, detection, locale);
  if (opts.blockIndex !== undefined || detection.blocks.length <= 1) {
    return [toSheetResult(name, parsed, opts, locale)];
  }
  return detection.blocks.map((block, i) => {
    const applied = applySmartDetection(parsed.rows, detection, {
      ...resolveSmartSelection(smartOpts(opts)),
      blockIndex: i,
    });
    void block;
    return sheetBase(
      i === 0 ? name : `${name} (${i + 1})`,
      parsed,
      applied.labels,
      applied.dataRows,
      i,
      detection,
      applied.usedHeaderRow,
    );
  });
}

function toBytes(input: ParseInput, locale: Locale = 'en'): Uint8Array {
  if (input.data) return input.data;
  if (input.bytes) return new Uint8Array(input.bytes);
  throw new FormatImportError(makeTr(locale)('adapter.xlsxNeedBytes'));
}

export class XlsxImportAdapter implements ImportAdapter {
  readonly id = 'xlsx' as const;
  readonly labelKey = 'format.xlsx';
  readonly extensions = ['.xlsx', '.xlsm'] as const;
  readonly mimeTypes = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const locale: Locale = input.locale ?? 'en';
    let sheets;
    try {
      const bytes =
        input.bytes.byteLength > 0 ? new Uint8Array(input.bytes) : undefined;
      if (!bytes) throw new FormatImportError(makeTr(locale)('adapter.xlsxNeedBytes'));
      sheets = listXlsxSheets(bytes, locale);
    } catch (err) {
      if (err instanceof XlsxImportError) throw new FormatImportError(err.message);
      throw err;
    }
    return {
      format: 'xlsx',
      displayName: input.fileName.replace(/\.(xlsx|xlsm)$/i, '') || 'DataFlow data',
      sheets: sheets.map((s) => ({ name: s.name, target: s.target })),
      warnings: [],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateXlsxOptions(input.options);
    const locale: Locale = opts.locale ?? 'en';
    const tr = makeTr(locale);
    const data = toBytes(input, locale);
    const mode = opts.mode ?? 'all';
    try {
      if (mode === 'single') {
        const listed = listXlsxSheets(data, locale);
        const target = opts.target ?? listed[0]?.target;
        if (!target) throw new FormatImportError(tr('adapter.xlsxNoSheets'));
        await Promise.resolve(); // yield once, matching XlsxPreview's paint-friendly load
        throwIfAborted(hooks?.signal);
        const parsed = parseXlsxSheet(data, target, locale);
        const name = listed.find((s) => s.target === target)?.name ?? 'Sheet';
        const sheet = toSheetResult(name, parsed, opts, locale);
        hooks?.onProgress?.({ done: 1, total: 1, label: name });
        return {
          format: 'xlsx',
          sheets: [sheet],
          warnings: smartImportWarnings([sheet], locale),
          failedSheets: [],
          totalCells: sheet.dataRows.length * Math.max(1, sheet.labels.length),
        };
      }
      const workbook = await parseXlsxWorkbook(data, {
        locale,
        onProgress: (done, total, currentName) => {
          if (hooks?.signal?.aborted) throw new ImportCancelledError();
          hooks?.onProgress?.({ done, total, label: currentName });
        },
      });
      throwIfAborted(hooks?.signal);
      const sheets = workbook.sheets.flatMap((s) => toSheetResults(s.name, s.parsed, opts, locale));
      return {
        format: 'xlsx',
        sheets,
        warnings: smartImportWarnings(sheets, locale),
        failedSheets: workbook.errors.map((e) => ({ name: e.name, message: e.message })),
        totalCells: workbook.totalCells,
      };
    } catch (err) {
      if (err instanceof XlsxImportError) throw new FormatImportError(err.message);
      throw err;
    }
  }
}

export class XlsxExportAdapter implements ExportAdapter {
  readonly id = 'xlsx' as const;
  readonly fileExtension = '.xlsx';
  readonly mimeType =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  readonly supportsMultiSheet = true;

  async build(
    sheets: Parameters<ExportAdapter['build']>[0],
    options: ExportOptionsFor<'xlsx'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    if (sheets.length === 0) {
      throw new FormatExportError('XLSX export needs at least one worksheet.');
    }
    const excel: ExcelExportOptions = options.excel ?? { ...DEFAULT_EXCEL_OPTIONS };
    const onAbort = () => cancelXlsxExport();
    hooks?.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await buildXlsxWorkbookBlob(sheets, excel, (p) => {
        // Cancellation is handled by the abort listener above
        // (cancelXlsxExport terminates the worker and rejects);
        // progress callbacks must not throw into the worker handler.
        hooks?.onExportProgress?.(p);
        hooks?.onProgress?.({
          done: p.rowsDone,
          total: p.totalRows,
          label: p.sheetName,
        });
      });
    } finally {
      hooks?.signal?.removeEventListener('abort', onAbort);
    }
  }
}
