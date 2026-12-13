/**
 * CSV import/export adapter (0.5.0 Fase 1) — a thin contract wrapper
 * around the existing `csv.ts` engine. Behaviour is byte-for-byte the
 * 0.4.0 behaviour: same PapaParse config, same BOM/delimiter/header
 * heuristics, same formula-injection sanitisation on export. The TSV
 * adapter (Fase 2) reuses this class with a fixed tab delimiter; it is
 * deliberately NOT registered yet.
 */
import { buildCsvString, guessHasHeader, parseCsvText, splitHeader } from '../csv.js';
import type { Locale } from '../i18n.js';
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

function validateCsvOptions(raw: unknown): CsvParseOptions {
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError('CSV import options must be an object.');
  }
  const o = raw as Record<string, unknown>;
  const out: CsvParseOptions = {};
  if (o.delimiter !== undefined) {
    if (typeof o.delimiter !== 'string' || o.delimiter.length !== 1) {
      throw new FormatImportError('CSV delimiter must be a single character.');
    }
    out.delimiter = o.delimiter;
  }
  if (o.hasHeader !== undefined) {
    if (typeof o.hasHeader !== 'boolean') {
      throw new FormatImportError('CSV hasHeader option must be true or false.');
    }
    out.hasHeader = o.hasHeader;
  }
  if (o.locale !== undefined) {
    if (o.locale !== 'en' && o.locale !== 'nl' && o.locale !== 'de' && o.locale !== 'fr') {
      throw new FormatImportError('CSV locale option must be one of en, nl, de, fr.');
    }
    out.locale = o.locale;
  }
  return out;
}

export class CsvImportAdapter implements ImportAdapter {
  readonly id = 'csv' as const;
  readonly labelKey = 'format.csv';
  readonly extensions = ['.csv', '.txt'] as const;
  readonly mimeTypes = ['text/csv', 'text/plain'] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const name = input.fileName.replace(/\.(csv|txt)$/i, '') || 'SheetSlicer data';
    return {
      format: 'csv',
      displayName: name,
      sheets: [{ name }],
      warnings: [],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateCsvOptions(input.options);
    const text = input.text ?? (input.bytes ? new TextDecoder().decode(input.bytes) : undefined);
    if (text === undefined) {
      throw new FormatImportError('CSV import needs file text or bytes.');
    }
    const parsed = parseCsvText(text, {
      ...(opts.delimiter !== undefined ? { delimiter: opts.delimiter } : {}),
      ...(opts.locale !== undefined ? { locale: opts.locale } : {}),
    });
    throwIfAborted(hooks?.signal);
    if (parsed.errors.length > 0) {
      throw new FormatImportError(parsed.errors.join(' '));
    }
    const hasHeader = opts.hasHeader ?? guessHasHeader(parsed.rows);
    const split = splitHeader(parsed.rows, hasHeader);
    const name = input.fileName.replace(/\.(csv|txt)$/i, '') || 'SheetSlicer data';
    hooks?.onProgress?.({ done: 1, total: 1, label: name });
    return {
      format: 'csv',
      sheets: [
        {
          name,
          labels: split.labels,
          dataRows: split.dataRows,
          source: { format: 'csv' },
        },
      ],
      warnings: [...parsed.warnings],
      failedSheets: [],
      totalCells: split.dataRows.length * Math.max(1, split.labels.length),
    };
  }
}

export class CsvExportAdapter implements ExportAdapter {
  readonly id = 'csv' as const;
  readonly fileExtension = '.csv';
  readonly mimeType = 'text/csv;charset=utf-8';
  readonly supportsMultiSheet = false;

  async build(
    sheets: Parameters<ExportAdapter['build']>[0],
    options: ExportOptionsFor<'csv'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    if (sheets.length === 0) {
      throw new FormatExportError('CSV export needs at least one worksheet.');
    }
    if (sheets.length > 1) {
      // Matches 0.4.0 semantics (CSV exports the active sheet); the
      // unified dialog (Fase 7) prevents reaching this by construction.
      throw new FormatExportError(
        'CSV can only contain one worksheet. Export the active sheet or use XLSX/ODS for the whole workbook.',
      );
    }
    const sheet = sheets[0]!;
    const delimiter = options.delimiter ?? ',';
    if (delimiter.length !== 1) {
      throw new FormatExportError('CSV delimiter must be a single character.');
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
