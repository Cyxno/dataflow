/**
 * Data-quality analysis for the active worksheet (0.3.1 Phase E).
 *
 * Pure, read-only: never mutates the dataset, never copies rows
 * (Map keys reference existing strings). Findings split into:
 *  - facts (certain): empty cells, whitespace-only cells, duplicate
 *    values, leading/trailing spaces;
 *  - indications (likely): unparseable dates in date-like columns,
 *    mixed date formats, unparseable numbers in numeric columns,
 *    values deviating from the column's dominant type, case variants.
 *
 * Large datasets: scanning stops at MAX_SCAN_ROWS and the report is
 * flagged `sampled` so the UI can say so honestly.
 */
import { parseBoolean, parseDate, parseNumber } from './data-engine.js';
import type { Column, Dataset, DataType } from './types.js';

export const QUALITY_SCAN_CAP = 250_000;

export interface ColumnQuality {
  columnId: string;
  label: string;
  type: DataType;
  /** '' exactly. Certainty: fact. */
  emptyCells: number;
  /** Non-empty but whitespace-only. Fact. */
  whitespaceCells: number;
  /** Distinct non-empty values occurring more than once. Fact. */
  duplicateValues: number;
  /** Extra occurrences beyond the first (Σ count−1). Fact. */
  duplicateOccurrences: number;
  uniqueValues: number;
  /** value !== trim(value) with non-empty trim. Fact. */
  paddedCells: number;
  /** Date-like columns: non-empty values parseDate cannot parse. Indication. */
  invalidDates: number;
  /** Date-like columns: parseable values not in the dominant format. Indication. */
  mixedDateFormats: number;
  /** Numeric columns: non-empty values parseNumber cannot parse. Indication. */
  inconsistentNumbers: number;
  /** Values deviating from the column's declared type. Indication. */
  deviatingValues: number;
  /** Distinct values that have a differently-cased sibling. Indication. */
  caseVariantValues: number;
}

export interface QualityReport {
  columns: ColumnQuality[];
  scannedRows: number;
  totalRows: number;
  sampled: boolean;
  /** Total finding count across fact categories (for the status chip). */
  issueCount: number;
}

function dateSignature(v: string): string {
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return 'iso';
  if (/^\d{4}\/\d{2}\/\d{2}/.test(s)) return 'ymd-slash';
  if (s.includes('/')) return 'slash';
  if (/^\d{1,2}-\d{1,2}-\d{4}/.test(s)) return 'dash-dmy';
  if (/^\d{1,2}\.\d{1,2}\.\d{4}/.test(s)) return 'dot';
  return 'other';
}

function dominantKinds(values: string[]): { numericDominant: boolean; dateDominant: boolean } {
  let num = 0;
  let date = 0;
  let n = 0;
  for (const v of values) {
    if (v.trim() === '') continue;
    n++;
    if (parseNumber(v) !== null) num++;
    else if (parseDate(v) !== null) date++;
    if (n >= 200) break;
  }
  if (n === 0) return { numericDominant: false, dateDominant: false };
  return { numericDominant: num / n >= 0.6, dateDominant: date / n >= 0.6 && num / n < 0.2 };
}

function analyzeColumn(col: Column, rows: string[][], colIdx: number, scanRows: number): ColumnQuality {
  let emptyCells = 0;
  let whitespaceCells = 0;
  let paddedCells = 0;
  let invalidDates = 0;
  let inconsistentNumbers = 0;
  let deviatingValues = 0;

  const counts = new Map<string, number>();
  const caseGroups = new Map<string, Set<string>>();
  const fmtCounts = new Map<string, number>();

  const isNumericType = col.type === 'number' || col.type === 'currency';
  const sample: string[] = [];
  for (let r = 0; r < scanRows; r++) sample.push(rows[r]?.[colIdx] ?? '');
  const { numericDominant, dateDominant } = dominantKinds(sample);
  const numericLike = isNumericType || numericDominant;
  const dateLike = col.type === 'date' || dateDominant;

  for (let r = 0; r < scanRows; r++) {
    const v = rows[r]?.[colIdx] ?? '';
    if (v === '') {
      emptyCells++;
      continue;
    }
    const trimmed = v.trim();
    if (trimmed === '') {
      whitespaceCells++;
      continue;
    }
    if (v !== trimmed) paddedCells++;
    counts.set(v, (counts.get(v) ?? 0) + 1);
    const lower = v.toLowerCase();
    let forms = caseGroups.get(lower);
    if (!forms) {
      forms = new Set();
      caseGroups.set(lower, forms);
    }
    forms.add(v);

    if (dateLike) {
      if (parseDate(v) === null) invalidDates++;
      else {
        const sig = dateSignature(v);
        fmtCounts.set(sig, (fmtCounts.get(sig) ?? 0) + 1);
      }
    }
    if (numericLike && parseNumber(v) === null) inconsistentNumbers++;
    if (col.type !== 'text') {
      const ok = isNumericType
        ? parseNumber(v) !== null
        : col.type === 'date'
          ? parseDate(v) !== null
          : col.type === 'boolean'
            ? parseBoolean(v) !== null
            : true;
      if (!ok) deviatingValues++;
    }
  }

  let duplicateValues = 0;
  let duplicateOccurrences = 0;
  for (const c of counts.values()) {
    if (c > 1) {
      duplicateValues++;
      duplicateOccurrences += c - 1;
    }
  }
  let caseVariantValues = 0;
  for (const forms of caseGroups.values()) {
    if (forms.size > 1) caseVariantValues += forms.size;
  }

  let mixedDateFormats = 0;
  if (fmtCounts.size > 1) {
    let dominant = 0;
    for (const c of fmtCounts.values()) if (c > dominant) dominant = c;
    let parseable = 0;
    for (const c of fmtCounts.values()) parseable += c;
    mixedDateFormats = parseable - dominant;
  }

  return {
    columnId: col.id,
    label: col.label,
    type: col.type,
    emptyCells,
    whitespaceCells,
    duplicateValues,
    duplicateOccurrences,
    uniqueValues: counts.size,
    paddedCells,
    invalidDates,
    mixedDateFormats,
    inconsistentNumbers,
    deviatingValues,
    caseVariantValues,
  };
}

export function computeQuality(dataset: Dataset, maxScanRows: number = QUALITY_SCAN_CAP): QualityReport {
  const totalRows = dataset.rows.length;
  const scannedRows = Math.min(totalRows, maxScanRows);
  const columns = dataset.columns.map((col, i) => analyzeColumn(col, dataset.rows, i, scannedRows));
  let issueCount = 0;
  for (const q of columns) {
    issueCount +=
      q.emptyCells + q.whitespaceCells + q.duplicateOccurrences + q.paddedCells +
      q.invalidDates + q.mixedDateFormats + q.inconsistentNumbers;
  }
  return { columns, scannedRows, totalRows, sampled: totalRows > scannedRows, issueCount };
}

/**
 * Chunked variant: analyzes one column per macrotask so the UI stays
 * responsive on huge datasets. Returns false when aborted mid-way
 * (stale token — caller discards partial results).
 */
export async function computeQualityChunked(
  dataset: Dataset,
  isStale: () => boolean,
  maxScanRows: number = QUALITY_SCAN_CAP,
): Promise<QualityReport | null> {
  const totalRows = dataset.rows.length;
  const scannedRows = Math.min(totalRows, maxScanRows);
  const columns: ColumnQuality[] = [];
  for (let i = 0; i < dataset.columns.length; i++) {
    if (isStale()) return null;
    columns.push(analyzeColumn(dataset.columns[i]!, dataset.rows, i, scannedRows));
    if (i < dataset.columns.length - 1) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  if (isStale()) return null;
  let issueCount = 0;
  for (const q of columns) {
    issueCount +=
      q.emptyCells + q.whitespaceCells + q.duplicateOccurrences + q.paddedCells +
      q.invalidDates + q.mixedDateFormats + q.inconsistentNumbers;
  }
  return { columns, scannedRows, totalRows, sampled: totalRows > scannedRows, issueCount };
}

/** Findings worth showing for one column (non-zero categories only). */
export interface QualityFinding {
  kind:
    | 'empty' | 'whitespace' | 'padded' | 'duplicates'
    | 'invalidDates' | 'mixedDateFormats' | 'numbers' | 'deviating' | 'caseVariants';
  columnId: string;
  count: number;
  /** true = established fact; false = likely/indication. */
  certain: boolean;
}

export function columnFindings(q: ColumnQuality): QualityFinding[] {
  const out: QualityFinding[] = [];
  const add = (kind: QualityFinding['kind'], count: number, certain: boolean) => {
    if (count > 0) out.push({ kind, columnId: q.columnId, count, certain });
  };
  add('empty', q.emptyCells, true);
  add('whitespace', q.whitespaceCells, true);
  add('padded', q.paddedCells, true);
  add('duplicates', q.duplicateOccurrences, true);
  add('invalidDates', q.invalidDates, false);
  add('mixedDateFormats', q.mixedDateFormats, false);
  add('numbers', q.inconsistentNumbers, false);
  add('deviating', q.deviatingValues, false);
  add('caseVariants', q.caseVariantValues, false);
  return out;
}
