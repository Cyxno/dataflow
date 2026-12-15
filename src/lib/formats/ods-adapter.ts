/**
 * ODS import/export adapter (0.5.0 Fase 5) — hand-rolled on fflate
 * (see ods-import.ts / ods-writer.ts). Registered lazily like XML so
 * the ODS engine stays out of the initial bundle.
 *
 * Import shape mirrors the XLSX adapter: probe lists worksheets from
 * `content.xml`; parse imports all (or the named subset) preserving
 * sheet names/order, with per-sheet formula/merge diagnostics and
 * per-column type hints so string cells like "00123" stay text.
 * Export writes a spec-shaped ODF package (mimetype first, stored),
 * generated chunk-wise with progress + abort support.
 */
import type { SheetSourceMetadata } from '../types.js';
import { translate, type Locale } from '../i18n.js';
import {
  analyzeGrid,
  applySmartDetection,
  resolveSmartSelection,
  smartImportWarnings,
  summarizeDetection,
  validateSmartSelection,
  type SmartParseSelection,
} from './smart-import.js';

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }
function localeOf(raw: unknown): Locale { const l = (raw as { locale?: unknown } | null)?.locale; return l === 'nl' || l === 'de' || l === 'fr' ? l : 'en'; }
import {
  extractOdsParts,
  listOdsSheets,
  parseOdsContentXml,
  type OdsSheetRaw,
} from './ods-import.js';
import { generateOds } from './ods-writer.js';
import {
  FormatExportError,
  FormatImportError,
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

export interface OdsParseOptions {
  /** Absent = all worksheets. Names match probe sheet names exactly. */
  includeSheets?: string[];
  /**
   * Legacy: true = header at first content row, false = no header.
   * Absent = Smart Import Detection (0.8.0). `headerRow` wins.
   */
  hasHeader?: boolean;
  /** Smart detection override: 1-based row, `0` = no header. */
  headerRow?: number;
  /** Smart detection: which detected block (table) to import per sheet. */
  blockIndex?: number;
  locale?: Locale;
}

function validateOdsOptions(raw: unknown): OdsParseOptions {
  const locale = localeOf(raw);
  const tr = makeTr(locale);
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError(tr('adapter.odsOptionsObject'));
  }
  const o = raw as Record<string, unknown>;
  const out: OdsParseOptions = {};
  if (o.locale !== undefined) out.locale = locale;
  if (o.includeSheets !== undefined) {
    if (
      !Array.isArray(o.includeSheets) ||
      o.includeSheets.some((s) => typeof s !== 'string')
    ) {
      throw new FormatImportError(tr('adapter.odsIncludeSheetsType'));
    }
    out.includeSheets = o.includeSheets as string[];
  }
  if (o.hasHeader !== undefined) {
    if (typeof o.hasHeader !== 'boolean') {
      throw new FormatImportError(tr('adapter.odsHasHeaderType'));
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

function baseName(fileName: string): string {
  return fileName.replace(/\.ods$/i, '') || 'DataFlow data';
}

function toBytes(input: ParseInput, locale: Locale = 'en'): Uint8Array {
  if (input.data) return input.data;
  if (input.bytes) return new Uint8Array(input.bytes);
  throw new FormatImportError(makeTr(locale)('adapter.odsNeedBytes'));
}

function sheetResult(
  raw: OdsSheetRaw,
  selection: SmartParseSelection,
  blockIndex = 0,
  detection = analyzeGrid(raw.rows, { mergedRanges: raw.mergedRanges }),
): ImportSheetResult {
  const applied = applySmartDetection(raw.rows, detection, {
    ...resolveSmartSelection(selection),
    blockIndex,
  });
  const source: SheetSourceMetadata = {
    format: 'ods',
    formulaCells: raw.formulaCells,
    formulaWithoutValue: raw.formulaWithoutValue,
    mergedCells: raw.mergedCells,
  };
  // columnHints align with the FULL raw grid; remap through the
  // block's column window so hints stay per label column.
  const block = applied.block;
  const columnTypes = applied.labels.map((_, ci) =>
    block ? raw.columnHints[block.firstCol + ci] : raw.columnHints[ci],
  );
  return {
    name: raw.name,
    labels: applied.labels,
    dataRows: applied.dataRows,
    columnTypes,
    source,
    stats: {
      formulaCells: raw.formulaCells,
      formulaWithoutValue: raw.formulaWithoutValue,
      mergedCells: raw.mergedCells,
    },
    detection: summarizeDetection(detection, blockIndex, applied.usedHeaderRow),
  };
}

export class OdsImportAdapter implements ImportAdapter {
  readonly id = 'ods' as const;
  readonly labelKey = 'format.ods';
  readonly extensions = ['.ods'] as const;
  readonly mimeTypes = ['application/vnd.oasis.opendocument.spreadsheet'] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const locale: Locale = input.locale ?? 'en';
    const data = new Uint8Array(input.bytes);
    const parts = await extractOdsParts(data, undefined, locale);
    const names = listOdsSheets(parts.contentXml, locale);
    if (names.length === 0) {
      throw new FormatImportError(makeTr(locale)('adapter.odsNoSheets'));
    }
    return {
      format: 'ods',
      displayName: baseName(input.fileName),
      sheets: names.map((name) => ({ name })),
      warnings: [],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateOdsOptions(input.options);
    const locale: Locale = opts.locale ?? 'en';
    const tr = makeTr(locale);
    const fmt = (n: number) => new Intl.NumberFormat(locale).format(n);
    const data = toBytes(input, locale);
    const parts = await extractOdsParts(data, hooks, locale);
    throwIfAborted(hooks?.signal);

    const raws = parseOdsContentXml(parts.contentXml, parts.stylesXml, hooks, locale);
    const warnings: string[] = [];
    const selected =
      opts.includeSheets !== undefined
        ? raws.filter((r) => opts.includeSheets!.includes(r.name))
        : raws;
    if (selected.length === 0) {
      throw new FormatImportError(tr('adapter.odsNoSheetsSelected'));
    }
    const formulaCells = selected.reduce((s, r) => s + r.formulaCells, 0);
    const formulaNoValue = selected.reduce((s, r) => s + r.formulaWithoutValue, 0);
    const merged = selected.reduce((s, r) => s + r.mergedCells, 0);
    if (formulaCells > 0) {
      warnings.push(
        tr('adapter.odsFormulaFound', { count: formulaCells === 1 ? 1 : fmt(formulaCells) }),
      );
    }
    if (formulaNoValue > 0) {
      warnings.push(
        tr('adapter.odsFormulaNoCache', { count: formulaNoValue === 1 ? 1 : fmt(formulaNoValue) }),
      );
    }
    if (merged > 0) {
      warnings.push(
        tr('adapter.odsMerged', { count: merged === 1 ? 1 : fmt(merged) }),
      );
    }

    const selection: SmartParseSelection = {
      ...(opts.hasHeader !== undefined ? { hasHeader: opts.hasHeader } : {}),
      ...(opts.headerRow !== undefined ? { headerRow: opts.headerRow } : {}),
      ...(opts.blockIndex !== undefined ? { blockIndex: opts.blockIndex } : {}),
    };
    const sheets: ImportSheetResult[] = [];
    for (const raw of selected) {
      const detection = analyzeGrid(raw.rows, { mergedRanges: raw.mergedRanges });
      const bad = validateSmartSelection(selection, detection);
      if (bad === 'blockIndex') throw new FormatImportError(tr('adapter.smartBlockMissing'));
      if (bad === 'headerRow') throw new FormatImportError(tr('adapter.smartHeaderRow'));
      if (selection.blockIndex === undefined && detection.blocks.length > 1) {
        // Separate tables never merge silently: one result per block.
        detection.blocks.forEach((block, bi) => {
          const result = sheetResult(raw, selection, bi, detection);
          result.name = bi === 0 ? raw.name : `${raw.name} (${bi + 1})`;
          sheets.push(result);
        });
      } else {
        sheets.push(sheetResult(raw, selection, selection.blockIndex ?? 0, detection));
      }
    }
    return {
      format: 'ods',
      sheets,
      // ODS already warns about merges itself (adapter.odsMerged).
      warnings: [...warnings, ...smartImportWarnings(sheets, locale, { merged: false })],
      failedSheets: [],
      totalCells: selected.reduce(
        (sum, r) => sum + r.rows.length * Math.max(1, r.rows[0]?.length ?? 0),
        0,
      ),
    };
  }
}

export class OdsExportAdapter implements ExportAdapter {
  readonly id = 'ods' as const;
  readonly fileExtension = '.ods';
  readonly mimeType = 'application/vnd.oasis.opendocument.spreadsheet';
  readonly supportsMultiSheet = true;

  async build(
    sheets: Parameters<ExportAdapter['build']>[0],
    _options: ExportOptionsFor<'ods'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    if (sheets.length === 0) {
      throw new FormatExportError(makeTr(_options.locale ?? 'en')('adapter.odsExportNeedsSheet'));
    }
    const bytes = await generateOds(sheets, hooks);
    throwIfAborted(hooks?.signal);
    return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: this.mimeType,
    });
  }
}

/** Lazily registers ODS adapters (mirrors the XML lazy pattern). */
export async function ensureOdsAdaptersRegistered(): Promise<void> {
  const {
    hasImportAdapter,
    hasExportAdapter,
    registerImportAdapter,
    registerExportAdapter,
  } = await import('./registry.js');
  if (!hasImportAdapter('ods')) registerImportAdapter(new OdsImportAdapter());
  if (!hasExportAdapter('ods')) registerExportAdapter(new OdsExportAdapter());
}
