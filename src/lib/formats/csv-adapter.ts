/**
 * CSV/TSV delimited adapters (0.5.0 Fase 1–2) — thin contract wrappers
 * around the existing `csv.ts` PapaParse engine; no parser is
 * duplicated. CSV behaviour is byte-for-byte the 0.4.0 behaviour: same
 * PapaParse config (incl. needed-only quoting, verified in Fase 2),
 * same BOM/delimiter/header heuristics, same formula-injection
 * sanitisation on export. TSV (`tsv-adapter.ts`) subclasses these
 * classes with a fixed tab delimiter.
 */
import { buildCsvString, parseCsvText } from '../csv.js';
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
import { decodeCsvBytes, SUPPORTED_ENCODINGS } from '../import-profiles.js';

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }
function localeOf(raw: unknown): Locale { const l = (raw as { locale?: unknown } | null)?.locale; return l === 'nl' || l === 'de' || l === 'fr' ? l : 'en'; }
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
  type ParseInput,
  type ProbeResult,
} from './types.js';

export interface CsvParseOptions {
  /** Explicit delimiter; absent = auto-detect (existing heuristic). */
  delimiter?: string;
  /**
   * Legacy: true = header at the first content row, false = no header.
   * Absent = Smart Import Detection (0.8.0). `headerRow` wins.
   */
  hasHeader?: boolean;
  /** Smart detection override: 1-based row in the file, `0` = none. */
  headerRow?: number;
  /** Smart detection: which detected block (table) to import. */
  blockIndex?: number;
  /** Byte encoding when `bytes` (not `text`) is given; default utf-8. */
  encoding?: string;
  locale?: Locale;
}

function validateCsvOptions(raw: unknown, formatLabel: string): CsvParseOptions {
  const locale = localeOf(raw);
  const tr = makeTr(locale);
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError(tr('adapter.delimitedOptionsObject', { format: formatLabel }));
  }
  const o = raw as Record<string, unknown>;
  const out: CsvParseOptions = {};
  if (o.delimiter !== undefined) {
    if (typeof o.delimiter !== 'string' || o.delimiter.length !== 1) {
      throw new FormatImportError(tr('adapter.delimitedDelimiter', { format: formatLabel }));
    }
    out.delimiter = o.delimiter;
  }
  if (o.hasHeader !== undefined) {
    if (typeof o.hasHeader !== 'boolean') {
      throw new FormatImportError(tr('adapter.delimitedHasHeader', { format: formatLabel }));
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
  if (o.locale !== undefined) {
    if (o.locale !== 'en' && o.locale !== 'nl' && o.locale !== 'de' && o.locale !== 'fr') {
      throw new FormatImportError(tr('adapter.delimitedLocale', { format: formatLabel }));
    }
    out.locale = o.locale;
  }
  if (o.encoding !== undefined) {
    if (typeof o.encoding !== 'string' || !(SUPPORTED_ENCODINGS as readonly string[]).includes(o.encoding)) {
      throw new FormatImportError(tr('adapter.smartEncoding'));
    }
    out.encoding = o.encoding;
  }
  return out;
}

/** Shared delimited-text import behaviour (CSV auto-detect, TSV fixed tab). */
export abstract class DelimitedImportAdapter implements ImportAdapter {
  abstract readonly id: ImportAdapter['id'];
  abstract readonly labelKey: string;
  abstract readonly extensions: readonly string[];
  abstract readonly mimeTypes: readonly string[];
  /** Delimiter used when options do not specify one (undefined = auto-detect). */
  protected abstract readonly defaultDelimiter: string | undefined;
  /** Upper-case format name for error messages ('CSV' / 'TSV'). */
  protected abstract readonly formatLabel: string;

  private baseName(fileName: string): string {
    const suffixes = this.extensions.map((e) => e.slice(1)).join('|');
    return fileName.replace(new RegExp(`\\.(${suffixes})$`, 'i'), '') || 'DataFlow data';
  }

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const name = this.baseName(input.fileName);
    return {
      format: this.id,
      displayName: name,
      sheets: [{ name }],
      warnings: [],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateCsvOptions(input.options, this.formatLabel);
    const text =
      input.text ??
      (input.bytes ? decodeCsvBytes(input.bytes, opts.encoding ?? 'utf-8') : undefined);
    if (text === undefined) {
      throw new FormatImportError(makeTr(opts.locale ?? 'en')('adapter.delimitedNeedText', { format: this.formatLabel }));
    }
    const delimiter = opts.delimiter ?? this.defaultDelimiter;
    const parsed = parseCsvText(text, {
      ...(delimiter !== undefined ? { delimiter } : {}),
      ...(opts.locale !== undefined ? { locale: opts.locale } : {}),
    });
    throwIfAborted(hooks?.signal);
    if (parsed.errors.length > 0) {
      throw new FormatImportError(parsed.errors.join(' '));
    }
    const name = this.baseName(input.fileName);
    const selection: SmartParseSelection = {
      ...(opts.hasHeader !== undefined ? { hasHeader: opts.hasHeader } : {}),
      ...(opts.headerRow !== undefined ? { headerRow: opts.headerRow } : {}),
      ...(opts.blockIndex !== undefined ? { blockIndex: opts.blockIndex } : {}),
    };
    const detection = analyzeGrid(parsed.rows);
    const bad = validateSmartSelection(selection, detection);
    if (bad === 'blockIndex') {
      throw new FormatImportError(makeTr(opts.locale ?? 'en')('adapter.smartBlockMissing'));
    }
    if (bad === 'headerRow') {
      throw new FormatImportError(makeTr(opts.locale ?? 'en')('adapter.smartHeaderRow'));
    }
    const applied = applySmartDetection(parsed.rows, detection, resolveSmartSelection(selection));
    hooks?.onProgress?.({ done: 1, total: 1, label: name });
    // Multiple detected tables never merge silently: without an
    // explicit blockIndex each block becomes its own sheet result.
    const expandBlocks = selection.blockIndex === undefined && detection.blocks.length > 1;
    const blocksToEmit = expandBlocks ? detection.blocks.map((b) => b.index) : [applied.block?.index ?? 0];
    const sheets = blocksToEmit.map((bi) => {
      const a = bi === (applied.block?.index ?? 0)
        ? applied
        : applySmartDetection(parsed.rows, detection, { ...resolveSmartSelection(selection), blockIndex: bi });
      return {
        name: bi === 0 ? name : `${name} (${bi + 1})`,
        labels: a.labels,
        dataRows: a.dataRows,
        source: { format: this.id },
        detection: summarizeDetection(detection, bi, a.usedHeaderRow),
      };
    });
    return {
      format: this.id,
      sheets,
      warnings: [...parsed.warnings, ...smartImportWarnings(sheets, opts.locale ?? 'en')],
      failedSheets: [],
      totalCells: sheets.reduce((s, sh) => s + sh.dataRows.length * Math.max(1, sh.labels.length), 0),
    };
  }
}

export class CsvImportAdapter extends DelimitedImportAdapter {
  readonly id = 'csv' as const;
  readonly labelKey = 'format.csv';
  readonly extensions = ['.csv', '.txt'] as const;
  readonly mimeTypes = ['text/csv', 'text/plain'] as const;
  protected readonly defaultDelimiter: string | undefined = undefined;
  protected readonly formatLabel: string = 'CSV';
}

/** Shared delimited-text export behaviour (CSV selectable, TSV fixed tab). */
export abstract class DelimitedExportAdapter implements ExportAdapter {
  abstract readonly id: ExportAdapter['id'];
  abstract readonly fileExtension: string;
  abstract readonly mimeType: string;
  readonly supportsMultiSheet = false;
  protected abstract readonly formatLabel: string;

  /** Effective delimiter for one build (options may be CSV- or TSV-shaped). */
  protected abstract delimiterFor(
    options: ExportOptionsFor<'csv'> | ExportOptionsFor<'tsv'>,
  ): string;

  async build(
    sheets: Parameters<ExportAdapter['build']>[0],
    options: ExportOptionsFor<'csv'> | ExportOptionsFor<'tsv'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    const tr = makeTr(options.locale ?? 'en');
    if (sheets.length === 0) {
      throw new FormatExportError(tr('adapter.delimitedExportNeedsSheet', { format: this.formatLabel }));
    }
    if (sheets.length > 1) {
      // Matches 0.4.0 semantics (delimited formats export one sheet);
      // the unified dialog (Fase 7) prevents reaching this by construction.
      throw new FormatExportError(
        tr('adapter.delimitedMultiSheet', { format: this.formatLabel }),
      );
    }
    const sheet = sheets[0]!;
    const delimiter = this.delimiterFor(options);
    if (delimiter.length !== 1) {
      throw new FormatExportError(tr('adapter.delimitedDelimiter', { format: this.formatLabel }));
    }
    const text = buildCsvString(sheet.columns, sheet.rows, {
      delimiter,
      includeHeader: options.includeHeader ?? true,
    });
    throwIfAborted(hooks?.signal);
    hooks?.onProgress?.({ done: sheet.rows.length, total: sheet.rows.length, label: sheet.name });
    return new Blob([text], { type: this.mimeType });
  }
}

export class CsvExportAdapter extends DelimitedExportAdapter {
  readonly id = 'csv' as const;
  readonly fileExtension = '.csv';
  readonly mimeType = 'text/csv;charset=utf-8';
  protected readonly formatLabel: string = 'CSV';

  protected delimiterFor(
    options: ExportOptionsFor<'csv'> | ExportOptionsFor<'tsv'>,
  ): string {
    return ('delimiter' in options ? options.delimiter : undefined) ?? ',';
  }
}
