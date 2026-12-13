/**
 * CSV/TSV delimited adapters (0.5.0 Fase 1–2) — thin contract wrappers
 * around the existing `csv.ts` PapaParse engine; no parser is
 * duplicated. CSV behaviour is byte-for-byte the 0.4.0 behaviour: same
 * PapaParse config (incl. needed-only quoting, verified in Fase 2),
 * same BOM/delimiter/header heuristics, same formula-injection
 * sanitisation on export. TSV (`tsv-adapter.ts`) subclasses these
 * classes with a fixed tab delimiter.
 */
import { buildCsvString, guessHasHeader, parseCsvText, splitHeader } from '../csv.js';
import { translate, type Locale } from '../i18n.js';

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
  /** Absent = `guessHasHeader` heuristic (existing behaviour). */
  hasHeader?: boolean;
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
  if (o.locale !== undefined) {
    if (o.locale !== 'en' && o.locale !== 'nl' && o.locale !== 'de' && o.locale !== 'fr') {
      throw new FormatImportError(tr('adapter.delimitedLocale', { format: formatLabel }));
    }
    out.locale = o.locale;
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
    return fileName.replace(new RegExp(`\\.(${suffixes})$`, 'i'), '') || 'SheetSlicer data';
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
    const text = input.text ?? (input.bytes ? new TextDecoder().decode(input.bytes) : undefined);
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
    const hasHeader = opts.hasHeader ?? guessHasHeader(parsed.rows);
    const split = splitHeader(parsed.rows, hasHeader);
    const name = this.baseName(input.fileName);
    hooks?.onProgress?.({ done: 1, total: 1, label: name });
    return {
      format: this.id,
      sheets: [
        {
          name,
          labels: split.labels,
          dataRows: split.dataRows,
          source: { format: this.id },
        },
      ],
      warnings: [...parsed.warnings],
      failedSheets: [],
      totalCells: split.dataRows.length * Math.max(1, split.labels.length),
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
