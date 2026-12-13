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
import { guessHasHeader, splitHeader } from '../csv.js';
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
  /** Absent = per-sheet header guess (XLSX preview semantics). */
  hasHeader?: boolean;
}

function validateOdsOptions(raw: unknown): OdsParseOptions {
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError('ODS import options must be an object.');
  }
  const o = raw as Record<string, unknown>;
  const out: OdsParseOptions = {};
  if (o.includeSheets !== undefined) {
    if (
      !Array.isArray(o.includeSheets) ||
      o.includeSheets.some((s) => typeof s !== 'string')
    ) {
      throw new FormatImportError('ODS includeSheets must be an array of worksheet names.');
    }
    out.includeSheets = o.includeSheets as string[];
  }
  if (o.hasHeader !== undefined) {
    if (typeof o.hasHeader !== 'boolean') {
      throw new FormatImportError('ODS hasHeader option must be true or false.');
    }
    out.hasHeader = o.hasHeader;
  }
  return out;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.ods$/i, '') || 'SheetSlicer data';
}

function toBytes(input: ParseInput): Uint8Array {
  if (input.data) return input.data;
  if (input.bytes) return new Uint8Array(input.bytes);
  throw new FormatImportError('ODS import needs file bytes.');
}

function sheetResult(
  raw: OdsSheetRaw,
  hasHeader: boolean,
): ImportSheetResult {
  const split = splitHeader(raw.rows, hasHeader);
  const source: SheetSourceMetadata = {
    format: 'ods',
    formulaCells: raw.formulaCells,
    formulaWithoutValue: raw.formulaWithoutValue,
    mergedCells: raw.mergedCells,
  };
  // columnHints align with the FULL raw grid; splitHeader consumes
  // row 0 as labels when hasHeader — hints stay per label column.
  const columnTypes = split.labels.map((_, ci) => raw.columnHints[ci]);
  return {
    name: raw.name,
    labels: split.labels,
    dataRows: split.dataRows,
    columnTypes,
    source,
    stats: {
      formulaCells: raw.formulaCells,
      formulaWithoutValue: raw.formulaWithoutValue,
      mergedCells: raw.mergedCells,
    },
  };
}

export class OdsImportAdapter implements ImportAdapter {
  readonly id = 'ods' as const;
  readonly labelKey = 'format.ods';
  readonly extensions = ['.ods'] as const;
  readonly mimeTypes = ['application/vnd.oasis.opendocument.spreadsheet'] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const data = new Uint8Array(input.bytes);
    const parts = await extractOdsParts(data);
    const names = listOdsSheets(parts.contentXml);
    if (names.length === 0) {
      throw new FormatImportError(
        'This OpenDocument spreadsheet contains no worksheets to import.',
      );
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
    const data = toBytes(input);
    const parts = await extractOdsParts(data, hooks);
    throwIfAborted(hooks?.signal);

    const raws = parseOdsContentXml(parts.contentXml, parts.stylesXml, hooks);
    const warnings: string[] = [];
    const selected =
      opts.includeSheets !== undefined
        ? raws.filter((r) => opts.includeSheets!.includes(r.name))
        : raws;
    if (selected.length === 0) {
      throw new FormatImportError('None of the selected worksheets exist in this ODS file.');
    }
    const formulaCells = selected.reduce((s, r) => s + r.formulaCells, 0);
    const formulaNoValue = selected.reduce((s, r) => s + r.formulaWithoutValue, 0);
    const merged = selected.reduce((s, r) => s + r.mergedCells, 0);
    if (formulaCells > 0) {
      warnings.push(
        `${formulaCells.toLocaleString()} formula cell${formulaCells === 1 ? '' : 's'} found — the last calculated values were imported; formulas themselves are not preserved.`,
      );
    }
    if (formulaNoValue > 0) {
      warnings.push(
        `${formulaNoValue.toLocaleString()} formula cell${formulaNoValue === 1 ? ' has' : 's have'} no cached value and ${formulaNoValue === 1 ? 'was' : 'were'} imported as empty.`,
      );
    }
    if (merged > 0) {
      warnings.push(
        `${merged.toLocaleString()} merged range${merged === 1 ? '' : 's'} found — values were kept in the top-left cell; merges are not preserved on export.`,
      );
    }

    return {
      format: 'ods',
      sheets: selected.map((raw) =>
        sheetResult(raw, opts.hasHeader ?? guessHasHeader(raw.rows)),
      ),
      warnings,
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
      throw new FormatExportError('ODS export needs at least one worksheet.');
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
