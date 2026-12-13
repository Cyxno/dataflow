/**
 * CSV import/export built on PapaParse.
 * Handles BOM, quoted fields, , ; and tab delimiters with auto-detection.
 */
import Papa from 'papaparse';
import { dedupeLabels, sanitizeForSpreadsheet } from './data-engine.js';
import type { Column } from './types.js';
import { translate, type Locale } from './i18n.js';

export interface ParseResult {
  /** All rows including a possible header row as row 0. */
  rows: string[][];
  delimiter: string;
  /** Human-readable, plain-language warnings. */
  warnings: string[];
  errors: string[];
}

/** Guess the delimiter by scoring candidate parses of a small sample. */
export function detectDelimiter(text: string): string {
  const sample = text.replace(/^\uFEFF/, '').slice(0, 8192);
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const parsed = Papa.parse<string[]>(sample, {
      delimiter: delim,
      header: false,
      skipEmptyLines: true,
      preview: 10,
    });
    const counts = parsed.data.map((r) => r.length).filter((n) => n > 1);
    if (counts.length === 0) continue;
    const mode = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 1;
    const consistent = counts.filter((n) => n === mode).length;
    const score = consistent * 100 + mode;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

export function parseCsvText(
  text: string,
  opts: { delimiter?: string; locale?: Locale } = {},
): ParseResult {
  const locale: Locale = opts.locale ?? 'en';
  const clean = text.replace(/^\uFEFF/, '');
  const delimiter = opts.delimiter ?? detectDelimiter(clean);
  const warnings: string[] = [];
  const errors: string[] = [];

  const parsed = Papa.parse<string[]>(clean, {
    delimiter,
    header: false,
    skipEmptyLines: false,
    dynamicTyping: false,
  });

  for (const e of parsed.errors) {
    if (e.code === 'TooManyFields' || e.code === 'TooFewFields') {
      if (warnings.length < 3) {
        warnings.push(
          translate(locale, 'csv.raggedLine', { line: (e.row ?? 0) + 1 }),
        );
      }
    } else if (warnings.length < 3) {
      warnings.push(translate(locale, 'csv.lineProblem', { line: (e.row ?? 0) + 1, message: e.message }));
    }
  }

  // Drop trailing fully-empty lines produced by a final newline.
  let rows = parsed.data.map((r) => r.map((c) => (c == null ? '' : String(c))));
  while (rows.length > 0 && rows[rows.length - 1]!.every((c) => c.trim() === '')) rows.pop();

  if (rows.length === 0) {
    errors.push(translate(locale, 'csv.emptyFile'));
    return { rows, delimiter, warnings, errors };
  }

  // NB: never Math.max(...rows) — spreading 250k+ rows overflows the call stack.
  let width = 0;
  for (const r of rows) if (r.length > width) width = r.length;
  if (width <= 1 && rows.length > 1) {
    warnings.push(
      translate(locale, 'csv.oneColumn'),
    );
  }
  rows = rows.map((r) => {
    if (r.length === width) return r;
    const padded = [...r];
    while (padded.length < width) padded.push('');
    return padded.slice(0, width);
  });

  return { rows, delimiter, warnings, errors };
}

/**
 * Guess whether the first row is a header: it is text-y/non-numeric while
 * the row below contains numbers or dates, or its cells are all unique labels.
 */
export function guessHasHeader(rows: string[][]): boolean {
  if (rows.length < 2) return false;
  const first = rows[0]!;
  const second = rows[1]!;
  const allText = first.every((c) => c.trim() !== '' && !/^-?[\d.,\s%€$£]+$/.test(c.trim()));
  const unique = new Set(first.map((c) => c.trim().toLowerCase())).size === first.length;
  const secondHasData = second.some((c) => /^-?[\d.,\s%€$£]+$/.test(c.trim()) || /^\d{4}-\d{2}-\d{2}/.test(c.trim()));
  return allText && unique && (secondHasData || first.some((c) => /[a-zA-Z]/.test(c)));
}

export interface BuildDatasetInput {
  rows: string[][];
  hasHeader: boolean;
  fileName: string;
}

/** Turn parsed rows into header labels + data rows. */
export function splitHeader(
  rows: string[][],
  hasHeader: boolean,
): { labels: string[]; dataRows: string[][] } {
  if (!hasHeader || rows.length === 0) {
    const width = rows[0]?.length ?? 0;
    return {
      labels: dedupeLabels(Array.from({ length: width }, (_, i) => `Column ${i + 1}`)),
      dataRows: rows,
    };
  }
  const raw = rows[0]!.map((c, i) => (c.trim() === '' ? `Column ${i + 1}` : c));
  return { labels: dedupeLabels(raw), dataRows: rows.slice(1) };
}

/**
 * Serialise selected columns/rows to CSV text (formula-injection safe).
 * `includeHeader` (0.5.0 Fase 1, default true = 0.4.0 behaviour exactly)
 * allows header-less TSV/CSV output via the format adapters.
 */
export function buildCsvString(
  columns: Column[],
  rows: string[][],
  opts: { delimiter?: string; includeHeader?: boolean } = {},
): string {
  const includeHeader = opts.includeHeader ?? true;
  const data = [
    ...(includeHeader ? [columns.map((c) => c.label)] : []),
    ...rows.map((row) =>
      columns.map((_, ci) => sanitizeForSpreadsheet(row[ci] ?? '')),
    ),
  ];
  return Papa.unparse(data, {
    delimiter: opts.delimiter ?? ',',
    newline: '\r\n',
    quotes: false,
  });
}

export function delimiterName(d: string): string {
  return d === '\t' ? 'Tab' : d === ';' ? 'Semicolon ( ; )' : d === '|' ? 'Pipe ( | )' : 'Comma ( , )';
}
