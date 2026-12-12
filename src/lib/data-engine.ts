/**
 * Pure data engine: type detection, filtering, sorting, cleaning, stats.
 * No UI or framework imports — everything here is unit-tested directly.
 */
import type {
  Column,
  ColumnFilter,
  DataType,
  Dataset,
  DatasetStats,
  ViewOptions,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Value parsing helpers                                               */
/* ------------------------------------------------------------------ */

const PERCENT_RE = /^-?[\d.,]+\s*%$/;
const NUMBER_RE = /^-?(\d{1,3}([.,\s]\d{3})*([.,]\d+)?|\d+([.,]\d+)?)$/;

/** Parse a numeric string handling both 1,234.56 and 1.234,56 conventions. */
export function parseNumber(raw: string): number | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (s === '') return null;
  const wasPercent = PERCENT_RE.test(s);
  s = s.replace(/%$/, '').trim();
  // Strip currency symbols and letters used as currency codes.
  s = s.replace(/([€$£¥₹]|USD|EUR|GBP|CHF|JPY|PLN|SEK|NOK|DKK|CZK|HUF)/gi, '').trim();
  s = s.replace(/\s/g, '');
  if (s === '' || s === '-' || s === '+') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // whichever separator comes last is the decimal separator
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    const after = s.slice(lastComma + 1);
    // "1,234" with exactly 3 trailing digits and no other context: thousands.
    if (after.length === 3 && /^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return wasPercent ? n / 100 : n;
}

export function parseDate(raw: string): Date | null {
  const s = String(raw).trim();
  if (s === '') return null;
  // ISO date / datetime
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const d = new Date(
      Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)),
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // dd-mm-yyyy, dd.mm.yyyy, dd/mm/yyyy (European) and yyyy/mm/dd
  m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})$/);
  if (m) {
    let year = +m[3]!;
    if (year < 100) year += 2000;
    const a = +m[1]!;
    const b = +m[2]!;
    // Prefer day-first (common in CSV exports); swap if month would be > 12.
    const [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b];
    const d = new Date(Date.UTC(year, month - 1, day));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // "12 Jan 2024", "Jan 12, 2024", etc. — only if it contains a month name,
  // to avoid Date.parse guessing on arbitrary text.
  if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function parseBoolean(raw: string): boolean | null {
  const s = String(raw).trim().toLowerCase();
  if (s === 'true' || s === 'yes' || s === 'ja' || s === '1') return true;
  if (s === 'false' || s === 'no' || s === 'nee' || s === '0') return false;
  return null;
}

export function detectCurrencySymbol(value: string): string | undefined {
  const m = value.match(/([€$£¥₹])/) ?? value.match(/(USD|EUR|GBP|CHF|JPY)/i);
  if (!m) return undefined;
  const code: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CHF: 'CHF ', JPY: '¥' };
  return code[m[1]!.toUpperCase()] ?? m[1];
}

/** Detect the data type of a column from a sample of its values. */
export function detectType(values: string[]): { type: DataType; currencySymbol?: string; percent?: boolean } {
  const sample = values.filter((v) => v != null && String(v).trim() !== '').slice(0, 500);
  if (sample.length === 0) return { type: 'text' };

  const isBool = sample.every((v) => {
    const s = v.trim().toLowerCase();
    return s === 'true' || s === 'false' || s === 'yes' || s === 'no';
  });
  if (isBool) return { type: 'boolean' };

  const allNumber = sample.every((v) => parseNumber(v) !== null && NUMBER_RE.test(stripCurrency(v).trim().replace(/\s/g, '')) || parseNumber(v) !== null);
  const allNumeric = sample.every((v) => parseNumber(v) !== null);
  if (allNumeric && allNumber) {
    const hasCurrency = sample.some((v) => /[€$£¥₹]|\b(USD|EUR|GBP|CHF|JPY)\b/i.test(v));
    const allPercent = sample.every((v) => PERCENT_RE.test(v.trim()));
    if (hasCurrency) {
      const sym = sample.map(detectCurrencySymbol).find(Boolean);
      return sym ? { type: 'currency', currencySymbol: sym } : { type: 'currency', currencySymbol: '€' };
    }
    return allPercent ? { type: 'number', percent: true } : { type: 'number' };
  }

  const allDate = sample.every((v) => parseDate(v) !== null);
  if (allDate) return { type: 'date' };

  return { type: 'text' };
}

function stripCurrency(v: string): string {
  return v.replace(/([€$£¥₹]|USD|EUR|GBP|CHF|JPY)/gi, '');
}

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

export function compareValues(a: string, b: string, type: DataType): number {
  const ea = a == null || String(a).trim() === '';
  const eb = b == null || String(b).trim() === '';
  if (ea && eb) return 0;
  if (ea) return 1; // empties always last
  if (eb) return -1;
  if (type === 'number' || type === 'currency') {
    const na = parseNumber(a);
    const nb = parseNumber(b);
    if (na !== null && nb !== null) return na - nb;
  } else if (type === 'date') {
    const da = parseDate(a);
    const db = parseDate(b);
    if (da && db) return da.getTime() - db.getTime();
  } else if (type === 'boolean') {
    const ba = parseBoolean(a);
    const bb = parseBoolean(b);
    if (ba !== null && bb !== null) return Number(ba) - Number(bb);
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/* ------------------------------------------------------------------ */
/* View: filtering + search + sorting → row indices (no row copies)   */
/* ------------------------------------------------------------------ */

export function applyView(dataset: Dataset, view: ViewOptions): number[] {
  const colIndex = new Map(dataset.columns.map((c, i) => [c.id, i]));
  const visibleIdx = dataset.columns.map((c, i) => (c.visible ? i : -1)).filter((i) => i >= 0);
  const search = view.search.trim().toLowerCase();

  const matchesFilter = (row: string[], f: ColumnFilter): boolean => {
    const idx = colIndex.get(f.columnId);
    if (idx === undefined) return true;
    const col = dataset.columns[idx]!;
    const cell = row[idx] ?? '';
    const op = f.op;
    if (op === 'empty') return cell.trim() === '';
    if (op === 'notEmpty') return cell.trim() !== '';
    if (op === 'contains') return cell.toLowerCase().includes(f.value.toLowerCase());
    if (op === 'notContains') return !cell.toLowerCase().includes(f.value.toLowerCase());
    if (op === 'equals') {
      if (col.type === 'number' || col.type === 'currency') {
        const a = parseNumber(cell); const b = parseNumber(f.value);
        return a !== null && b !== null ? a === b : cell.trim().toLowerCase() === f.value.trim().toLowerCase();
      }
      return cell.trim().toLowerCase() === f.value.trim().toLowerCase();
    }
    if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      const a = parseNumber(cell); const b = parseNumber(f.value);
      if (a === null || b === null) return false;
      return op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b;
    }
    if (op === 'before' || op === 'after') {
      const a = parseDate(cell); const b = parseDate(f.value);
      if (!a || !b) return false;
      return op === 'before' ? a.getTime() < b.getTime() : a.getTime() > b.getTime();
    }
    return true;
  };

  let indices: number[] = [];
  for (let i = 0; i < dataset.rows.length; i++) {
    const row = dataset.rows[i]!;
    if (search) {
      const hit = visibleIdx.some((ci) => (row[ci] ?? '').toLowerCase().includes(search));
      if (!hit) continue;
    }
    if (view.filters.length && !view.filters.every((f) => matchesFilter(row, f))) continue;
    indices.push(i);
  }

  if (view.sorts.length) {
    const specs = view.sorts
      .map((s) => ({ idx: colIndex.get(s.columnId), type: dataset.columns[colIndex.get(s.columnId) ?? -1]?.type ?? 'text' as DataType, dir: s.dir }))
      .filter((s) => s.idx !== undefined);
    indices.sort((ia, ib) => {
      for (const s of specs) {
        const c = compareValues(dataset.rows[ia]![s.idx!] ?? '', dataset.rows[ib]![s.idx!] ?? '', s.type);
        if (c !== 0) {
          // Keep empties last regardless of direction.
          const ea = (dataset.rows[ia]![s.idx!] ?? '').trim() === '';
          const eb = (dataset.rows[ib]![s.idx!] ?? '').trim() === '';
          if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1;
          return s.dir === 'asc' ? c : -c;
        }
      }
      return ia - ib; // stable
    });
  }
  return indices;
}

/* ------------------------------------------------------------------ */
/* Cleaning operations (pure — return new rows, never mutate input)    */
/* ------------------------------------------------------------------ */

export function isEmptyRow(row: string[]): boolean {
  return row.every((c) => (c ?? '').trim() === '');
}

export function removeEmptyRows(rows: string[][]): string[][] {
  return rows.filter((r) => !isEmptyRow(r));
}

export function removeDuplicateRows(rows: string[][], colIndexes?: number[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const row of rows) {
    const key = (colIndexes?.length ? colIndexes.map((i) => row[i] ?? '') : row).join('\u0001');
    if (!seen.has(key)) {
      seen.add(key);
      out.push(row);
    }
  }
  return out;
}

export function trimWhitespace(rows: string[][]): string[][] {
  return rows.map((r) => r.map((c) => (c ?? '').trim()));
}

export function normalizeColumnNames(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label, i) => {
    let base = label.trim().replace(/\s+/g, ' ').replace(/[\u0000-\u001f]/g, '');
    if (base === '') base = `Column ${i + 1}`;
    // Collapse repeated spaces and trim trailing dots/spaces from messy headers.
    base = base.replace(/\.+$/, '').trim();
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

export function dedupeLabels(labels: string[]): string[] {
  return normalizeColumnNames(labels);
}

/* ------------------------------------------------------------------ */
/* Stats                                                               */
/* ------------------------------------------------------------------ */

export function computeStats(dataset: Dataset): DatasetStats {
  const typeCounts: Record<DataType, number> = { text: 0, number: 0, currency: 0, date: 0, boolean: 0 };
  for (const c of dataset.columns) typeCounts[c.type]++;

  let emptyCells = 0;
  let emptyRows = 0;
  const colEmpty = dataset.columns.map(() => true);
  const seen = new Set<string>();
  let duplicateRows = 0;

  for (const row of dataset.rows) {
    if (isEmptyRow(row)) emptyRows++;
    const key = row.join('\u0001');
    if (seen.has(key)) duplicateRows++;
    else seen.add(key);
    row.forEach((cell, ci) => {
      if ((cell ?? '').trim() === '') emptyCells++;
      else if (colEmpty[ci] !== undefined) colEmpty[ci] = false;
    });
  }

  const emptyColumns = dataset.columns.filter((_, i) => colEmpty[i]).map((c) => c.label);
  return {
    totalRows: dataset.rows.length,
    totalColumns: dataset.columns.length,
    emptyCells,
    duplicateRows,
    emptyRows,
    emptyColumns,
    typeCounts,
  };
}

/** Values whose detected type is inconsistent within a column (first such cell). */
export function findInconsistentValue(column: Column, rows: string[][], colIndex: number): string | null {
  if (column.type === 'text') return null;
  for (const row of rows) {
    const v = row[colIndex] ?? '';
    if (v.trim() === '') continue;
    const ok =
      column.type === 'number' || column.type === 'currency'
        ? parseNumber(v) !== null
        : column.type === 'date'
          ? parseDate(v) !== null
          : column.type === 'boolean'
            ? parseBoolean(v) !== null
            : true;
    if (!ok) return v;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Find & Replace                                                      */
/* ------------------------------------------------------------------ */

export interface CellRef {
  row: number;
  col: number;
}

export interface FindOptions {
  find: string;
  /** Restrict to one column index; undefined = all columns. */
  columnIndex?: number | undefined;
  caseSensitive?: boolean | undefined;
}

/** Finds all cells containing `find` (substring), in reading order. */
export function findCells(rows: string[][], opts: FindOptions): CellRef[] {
  const needle = opts.caseSensitive ? opts.find : opts.find.toLowerCase();
  if (needle === '') return [];
  const out: CellRef[] = [];
  const colFrom = Math.max(0, opts.columnIndex ?? 0);
  const colTo = opts.columnIndex === undefined ? Number.POSITIVE_INFINITY : opts.columnIndex;
  rows.forEach((row, ri) => {
    const end = Math.min(row.length - 1, colTo);
    for (let ci = colFrom; ci <= end; ci++) {
      const v = row[ci] ?? '';
      if ((opts.caseSensitive ? v : v.toLowerCase()).includes(needle)) out.push({ row: ri, col: ci });
    }
  });
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replaces every occurrence of `find` inside a single cell value. */
export function replaceInCell(value: string, find: string, replace: string, caseSensitive: boolean): string {
  if (find === '') return value;
  if (caseSensitive) return value.split(find).join(replace);
  return value.replace(new RegExp(escapeRegExp(find), 'gi'), replace);
}

/** Neutralise spreadsheet formula injection for text cells. */
export function sanitizeForSpreadsheet(value: string): string {
  const s = String(value ?? '');
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
}

export { type Column };
