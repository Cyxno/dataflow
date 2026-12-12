/**
 * Visual transformation engine (0.3 Phase E) — pure functions over
 * Dataset, independent of any UI. Every step is previewable (apply to
 * a copy, compare) and reversible through the Editor's undo snapshots.
 * Values are never coerced silently: unparseable values pass through
 * unchanged and simply don't count as affected.
 *
 * Memory: row-mapping transforms copy only rows whose values actually
 * change; unchanged rows are shared by reference with the input.
 */
import {
  detectCurrencySymbol,
  normalizeColumnNames,
  parseDate,
  parseNumber,
  removeDuplicateRows,
  removeEmptyRows,
  replaceInCell,
  trimWhitespace,
} from './data-engine.js';
import type { Column, DataType, Dataset } from './types.js';
import { translate, type Locale } from './i18n.js';
import type { TranslationKey } from './locales/en.js';
import { uid } from './types.js';

/* ------------------------------------------------------------------ */
/* Step definitions                                                    */
/* ------------------------------------------------------------------ */

export type DatePart = 'year' | 'month' | 'day';

export type TransformStep =
  // Cleaning (generalizes the 0.2 cleaning profiles)
  | { kind: 'removeEmptyRows' }
  | { kind: 'removeDuplicates'; keyColumnIds?: string[] }
  | { kind: 'trimWhitespace' }
  | { kind: 'normalizeWhitespace' }
  | { kind: 'normalizeColumnNames' }
  | { kind: 'removeEmptyColumns' }
  // Text
  | { kind: 'upperCase'; columnId: string }
  | { kind: 'lowerCase'; columnId: string }
  | { kind: 'replaceText'; columnId: string; find: string; replace: string; caseSensitive: boolean }
  | { kind: 'stripPrefix'; columnId: string; text: string }
  | { kind: 'stripSuffix'; columnId: string; text: string }
  | { kind: 'extractBefore'; columnId: string; delimiter: string }
  | { kind: 'extractAfter'; columnId: string; delimiter: string }
  // Columns
  | { kind: 'splitColumn'; columnId: string; delimiter: string; into: number }
  | { kind: 'mergeColumns'; columnIds: string[]; separator: string; newLabel: string }
  | { kind: 'renameColumn'; columnId: string; label: string }
  | { kind: 'moveColumn'; columnId: string; toIndex: number }
  | { kind: 'changeType'; columnId: string; to: DataType }
  // Numeric
  | { kind: 'roundNumber'; columnId: string; decimals: number }
  | { kind: 'setDecimalPrecision'; columnId: string; decimals: number }
  | { kind: 'removeThousands'; columnId: string }
  | { kind: 'convertDecimalSeparator'; columnId: string; to: ',' | '.' }
  | { kind: 'convertPercent'; columnId: string; mode: 'toPercent' | 'toFraction' }
  // Dates
  | { kind: 'dateReformat'; columnId: string; format: string }
  | { kind: 'normalizeDates'; columnId: string }
  | { kind: 'extractDatePart'; columnId: string; part: DatePart };

export interface TransformResult {
  dataset: Dataset;
  /** Changed cells (or rows removed/added for structural ops). */
  affected: number;
  /** Plain-language incompatibility, e.g. missing column. Dataset is unchanged when set. */
  error?: string;
}

const err = (dataset: Dataset, message: string): TransformResult => ({ dataset, affected: 0, error: message });

function colIndex(dataset: Dataset, columnId: string): number {
  return dataset.columns.findIndex((c) => c.id === columnId);
}

/** Maps one column's values; copies only rows whose value changes. */
function mapColumn(
  dataset: Dataset,
  idx: number,
  fn: (value: string) => string,
): TransformResult {
  let affected = 0;
  const rows = dataset.rows.map((row) => {
    const before = row[idx] ?? '';
    const after = fn(before);
    if (after === before) return row;
    affected++;
    const copy = [...row];
    copy[idx] = after;
    return copy;
  });
  return { dataset: affected ? { ...dataset, rows } : dataset, affected };
}

/** Plain decimal string without grouping, trailing zeros trimmed. */
function plainNumber(n: number): string {
  return String(Math.round(n * 1e10) / 1e10);
}

function withCurrencyPrefix(original: string, formatted: string, col: Column): string {
  if (col.type !== 'currency') return formatted;
  const sym = col.currencySymbol ?? detectCurrencySymbol(original);
  return sym ? `${sym}${formatted}` : formatted;
}

export function formatDateWithTokens(d: Date, format: string): string {
  const pad = (n: number, l = 2) => String(n).padStart(l, '0');
  // Excel-style contextual rule: "mm" means minutes only when an hour
  // token is present; otherwise (dd/mm/yyyy) it means month — matching
  // what users writing European date formats expect.
  const hasTime = /H/.test(format);
  const values: Record<string, string> = {
    yyyy: String(d.getUTCFullYear()),
    yy: pad(d.getUTCFullYear() % 100),
    MM: pad(d.getUTCMonth() + 1),
    M: String(d.getUTCMonth() + 1),
    dd: pad(d.getUTCDate()),
    d: String(d.getUTCDate()),
    HH: pad(d.getUTCHours()),
    H: String(d.getUTCHours()),
    mm: pad(hasTime ? d.getUTCMinutes() : d.getUTCMonth() + 1),
    m: String(hasTime ? d.getUTCMinutes() : d.getUTCMonth() + 1),
    ss: pad(d.getUTCSeconds()),
    s: String(d.getUTCSeconds()),
  };
  return format.replace(/yyyy|yy|MM|M|dd|d|HH|H|mm|m|ss|s/g, (t) => values[t] ?? t);
}

/* ------------------------------------------------------------------ */
/* Apply one step                                                      */
/* ------------------------------------------------------------------ */

export function applyTransform(dataset: Dataset, step: TransformStep, locale: Locale = 'en'): TransformResult {
  const tr = (key: TranslationKey, params?: Record<string, string | number>) => translate(locale, key, params);
  switch (step.kind) {
    case 'removeEmptyRows': {
      const rows = removeEmptyRows(dataset.rows);
      return { dataset: { ...dataset, rows }, affected: dataset.rows.length - rows.length };
    }
    case 'removeDuplicates': {
      let keyIdx: number[] | undefined;
      if (step.keyColumnIds && step.keyColumnIds.length > 0) {
        keyIdx = [];
        for (const id of step.keyColumnIds) {
          const i = colIndex(dataset, id);
          if (i < 0) return err(dataset, tr('transform.keyColumnMissing'));
          keyIdx.push(i);
        }
      }
      const rows = removeDuplicateRows(dataset.rows, keyIdx);
      return { dataset: { ...dataset, rows }, affected: dataset.rows.length - rows.length };
    }
    case 'trimWhitespace': {
      const rows = trimWhitespace(dataset.rows);
      let affected = 0;
      rows.forEach((r, i) => {
        if (r !== dataset.rows[i]) affected++;
      });
      return { dataset: { ...dataset, rows }, affected };
    }
    case 'normalizeWhitespace': {
      let affected = 0;
      const rows = dataset.rows.map((row) => {
        let changed = false;
        const copy = row.map((v) => {
          const nv = (v ?? '').trim().replace(/\s+/g, ' ');
          if (nv !== v) changed = true;
          return nv;
        });
        if (changed) affected++;
        return changed ? copy : row;
      });
      return { dataset: { ...dataset, rows }, affected };
    }
    case 'normalizeColumnNames': {
      const labels = normalizeColumnNames(dataset.columns.map((c) => c.label));
      const changed = labels.filter((l, i) => l !== dataset.columns[i]!.label).length;
      return {
        dataset: { ...dataset, columns: dataset.columns.map((c, i) => ({ ...c, label: labels[i]! })) },
        affected: changed,
      };
    }
    case 'removeEmptyColumns': {
      const keep = dataset.columns
        .map((c, i) => (dataset.rows.every((r) => (r[i] ?? '').trim() === '') ? -1 : i))
        .filter((i) => i >= 0);
      if (keep.length === dataset.columns.length) return { dataset, affected: 0 };
      return {
        dataset: {
          ...dataset,
          columns: keep.map((i) => dataset.columns[i]!),
          rows: dataset.rows.map((r) => keep.map((i) => r[i] ?? '')),
        },
        affected: dataset.columns.length - keep.length,
      };
    }
  }

  if (step.kind === 'mergeColumns') {
    const idxs: number[] = [];
    for (const id of step.columnIds) {
      const i = colIndex(dataset, id);
      if (i < 0) return err(dataset, tr('transform.mergeMissing'));
      idxs.push(i);
    }
    if (idxs.length < 2) return err(dataset, tr('transform.mergeTooFew'));
    const firstIdx = Math.min(...idxs);
    const newCol: Column = {
      id: uid(),
      label: step.newLabel.trim() || 'Combined',
      type: 'text',
      visible: dataset.columns[idxs[0]!]?.visible ?? true,
      width: 180,
    };
    const keepAll = dataset.columns.map((c, i) => i).filter((i) => !idxs.includes(i));
    const insertAt = keepAll.filter((i) => i < firstIdx).length;
    const columns = [...keepAll.map((i) => dataset.columns[i]!)];
    columns.splice(insertAt, 0, newCol);
    const rows = dataset.rows.map((row) => {
      const merged = idxs.map((i) => row[i] ?? '').join(step.separator);
      const out = keepAll.map((i) => row[i] ?? '');
      out.splice(insertAt, 0, merged);
      return out;
    });
    return { dataset: { ...dataset, columns, rows }, affected: dataset.rows.length };
  }

  // Remaining steps target exactly one column.
  const needsColumn = (s: TransformStep): s is Extract<TransformStep, { columnId: string }> =>
    'columnId' in s;
  if (!needsColumn(step)) return err(dataset, tr('transform.needsColumn'));

  const idx = colIndex(dataset, step.columnId);
  if (idx < 0) return err(dataset, tr('transform.missingColumn'));
  const col = dataset.columns[idx]!;

  switch (step.kind) {
    case 'upperCase':
      return mapColumn(dataset, idx, (v) => v.toUpperCase());
    case 'lowerCase':
      return mapColumn(dataset, idx, (v) => v.toLowerCase());
    case 'replaceText':
      if (step.find === '') return err(dataset, tr('transform.enterFind'));
      return mapColumn(dataset, idx, (v) => replaceInCell(v, step.find, step.replace, step.caseSensitive));
    case 'stripPrefix': {
      const text = step.text;
      if (text === '') return err(dataset, tr('transform.enterPrefix'));
      return mapColumn(dataset, idx, (v) => (v.startsWith(text) ? v.slice(text.length) : v));
    }
    case 'stripSuffix': {
      const text = step.text;
      if (text === '') return err(dataset, tr('transform.enterSuffix'));
      return mapColumn(dataset, idx, (v) => (v.endsWith(text) ? v.slice(0, v.length - text.length) : v));
    }
    case 'extractBefore': {
      if (step.delimiter === '') return err(dataset, tr('transform.enterDelimiter'));
      return mapColumn(dataset, idx, (v) => {
        const at = v.indexOf(step.delimiter);
        return at < 0 ? v : v.slice(0, at);
      });
    }
    case 'extractAfter': {
      if (step.delimiter === '') return err(dataset, tr('transform.enterDelimiter'));
      return mapColumn(dataset, idx, (v) => {
        const at = v.indexOf(step.delimiter);
        return at < 0 ? '' : v.slice(at + step.delimiter.length);
      });
    }
    case 'splitColumn': {
      if (step.delimiter === '') return err(dataset, tr('transform.enterDelimiter'));
      if (step.into < 2) return err(dataset, tr('transform.splitTooFew'));
      const newCols: Column[] = Array.from({ length: step.into }, (_, i) => ({
        id: uid(),
        label: `${col.label} ${i + 1}`,
        type: 'text' as const,
        visible: col.visible,
        width: col.width,
      }));
      const columns = [
        ...dataset.columns.slice(0, idx),
        ...newCols,
        ...dataset.columns.slice(idx + 1),
      ].map((c, i, arr) => ({ ...c, label: normalizeColumnNames(arr.map((x) => x.label))[i]! }));
      let affected = 0;
      const rows = dataset.rows.map((row) => {
        const value = row[idx] ?? '';
        const parts = value.split(step.delimiter);
        const cells = Array.from({ length: step.into }, (_, i) =>
          i < step.into - 1 ? (parts[i] ?? '') : parts.slice(i).join(step.delimiter),
        );
        if (cells.some((c) => c !== '')) affected++;
        return [...row.slice(0, idx), ...cells, ...row.slice(idx + 1)];
      });
      return { dataset: { ...dataset, columns, rows }, affected };
    }
    case 'renameColumn': {
      const labels = dataset.columns.map((c, i) => (i === idx ? step.label : c.label));
      const normalized = normalizeColumnNames(labels);
      return {
        dataset: { ...dataset, columns: dataset.columns.map((c, i) => ({ ...c, label: normalized[i]! })) },
        affected: normalized[idx] !== col.label ? 1 : 0,
      };
    }
    case 'moveColumn': {
      const to = Math.max(0, Math.min(dataset.columns.length - 1, step.toIndex));
      if (to === idx) return { dataset, affected: 0 };
      const cols = [...dataset.columns];
      const [moved] = cols.splice(idx, 1);
      cols.splice(to, 0, moved!);
      const order = cols.map((c) => dataset.columns.indexOf(c));
      return {
        dataset: { ...dataset, columns: cols, rows: dataset.rows.map((r) => order.map((oi) => r[oi] ?? '')) },
        affected: 1,
      };
    }
    case 'changeType': {
      const next: Column = { ...col, type: step.to };
      if (step.to !== 'currency') delete next.currencySymbol;
      else if (!next.currencySymbol) {
        const sample = dataset.rows.map((r) => r[idx] ?? '').find((v) => v.trim() !== '');
        next.currencySymbol = (sample ? detectCurrencySymbol(sample) : undefined) ?? '€';
      }
      if (step.to !== 'number') delete next.percent;
      if (step.to === 'number') delete next.currencySymbol;
      return { dataset: { ...dataset, columns: dataset.columns.map((c, i) => (i === idx ? next : c)) }, affected: 1 };
    }
    case 'roundNumber': {
      const factor = 10 ** step.decimals;
      return mapColumn(dataset, idx, (v) => {
        const n = parseNumber(v);
        if (n === null) return v;
        return withCurrencyPrefix(v, plainNumber(Math.round(n * factor) / factor), col);
      });
    }
    case 'setDecimalPrecision': {
      const d = Math.max(0, Math.min(10, Math.floor(step.decimals)));
      return mapColumn(dataset, idx, (v) => {
        const n = parseNumber(v);
        if (n === null) return v;
        return withCurrencyPrefix(v, n.toFixed(d), col);
      });
    }
    case 'removeThousands': {
      return mapColumn(dataset, idx, (v) => {
        const n = parseNumber(v);
        if (n === null) return v;
        return withCurrencyPrefix(v, plainNumber(n), col);
      });
    }
    case 'convertDecimalSeparator': {
      return mapColumn(dataset, idx, (v) => {
        const n = parseNumber(v);
        if (n === null) return v;
        const plain = plainNumber(n);
        return withCurrencyPrefix(v, step.to === ',' ? plain.replace('.', ',') : plain, col);
      });
    }
    case 'convertPercent': {
      return mapColumn(dataset, idx, (v) => {
        const n = parseNumber(v);
        if (n === null || v.trim() === '') return v;
        return step.mode === 'toPercent' ? `${plainNumber(n * 100)}%` : plainNumber(n);
      });
    }
    case 'dateReformat': {
      const fmt = step.format.trim();
      if (fmt === '') return err(dataset, tr('transform.enterDateFormat'));
      return mapColumn(dataset, idx, (v) => {
        const d = parseDate(v);
        return d ? formatDateWithTokens(d, fmt) : v;
      });
    }
    case 'normalizeDates': {
      return mapColumn(dataset, idx, (v) => {
        const d = parseDate(v);
        if (!d) return v;
        const iso = d.toISOString();
        const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
        return midnight ? iso.slice(0, 10) : iso.slice(0, 19);
      });
    }
    case 'extractDatePart': {
      return mapColumn(dataset, idx, (v) => {
        const d = parseDate(v);
        if (!d) return v;
        if (step.part === 'year') return String(d.getUTCFullYear());
        if (step.part === 'month') return String(d.getUTCMonth() + 1);
        return String(d.getUTCDate());
      });
    }
    default:
      return err(dataset, tr('transform.unsupported'));
  }
}

/**
 * Empties one column's values (the column itself is kept) — used by the
 * column context menu (Phase D). One logical operation: affected is the
 * number of cells that had content. Copy-on-change rows only.
 */
export function clearColumnValues(dataset: Dataset, columnId: string, locale: Locale = 'en'): TransformResult {
  const idx = colIndex(dataset, columnId);
  if (idx < 0) {
    return err(dataset, translate(locale, 'transform.missingColumn'));
  }
  let affected = 0;
  const rows = dataset.rows.map((row) => {
    if ((row[idx] ?? '') === '') return row;
    affected++;
    const copy = [...row];
    copy[idx] = '';
    return copy;
  });
  return { dataset: { ...dataset, rows }, affected };
}

/**
 * Applies steps in order. Steps that error are skipped and reported;
 * later steps still run on the result of the successful ones.
 */
export function applyTransformSequence(
  dataset: Dataset,
  steps: TransformStep[],
  locale: Locale = 'en',
): { dataset: Dataset; results: (TransformResult & { step: TransformStep })[] } {
  let current = dataset;
  const results: (TransformResult & { step: TransformStep })[] = [];
  for (const step of steps) {
    const r = applyTransform(current, step, locale);
    results.push({ ...r, step });
    current = r.dataset;
  }
  return { dataset: current, results };
}

/* ------------------------------------------------------------------ */
/* Catalog (UI metadata — the builder renders forms from this)         */
/* ------------------------------------------------------------------ */

export type TransformParamType = 'column' | 'columns' | 'text' | 'number' | 'select' | 'boolean';

export interface TransformParamDef {
  key: string;
  labelKey: TranslationKey;
  type: TransformParamType;
  options?: { value: string; label: string }[];
  default?: string | number | boolean;
  placeholder?: string;
}

export interface TransformCatalogEntry {
  kind: TransformStep['kind'];
  group: 'Text' | 'Columns' | 'Numbers' | 'Dates' | 'Cleaning';
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  params: TransformParamDef[];
}

const COL = (key = 'columnId'): TransformParamDef => ({ key, labelKey: 'panel.column', type: 'column' });

export const TRANSFORM_CATALOG: TransformCatalogEntry[] = [
  { kind: 'upperCase', group: 'Text', labelKey: 'cat.upperCase.label', descriptionKey: 'cat.upperCase.desc', params: [COL()] },
  { kind: 'lowerCase', group: 'Text', labelKey: 'cat.lowerCase.label', descriptionKey: 'cat.lowerCase.desc', params: [COL()] },
  { kind: 'replaceText', group: 'Text', labelKey: 'cat.replaceText.label', descriptionKey: 'cat.replaceText.desc', params: [
    COL(),
    { key: 'find', labelKey: 'panel.find', type: 'text' },
    { key: 'replace', labelKey: 'find.replacePh', type: 'text' },
    { key: 'caseSensitive', labelKey: 'find.matchCase', type: 'boolean' },
  ] },
  { kind: 'stripPrefix', group: 'Text', labelKey: 'cat.stripPrefix.label', descriptionKey: 'cat.stripPrefix.desc', params: [
    COL(), { key: 'text', labelKey: 'panel.prefixToRemove', type: 'text' },
  ] },
  { kind: 'stripSuffix', group: 'Text', labelKey: 'cat.stripSuffix.label', descriptionKey: 'cat.stripSuffix.desc', params: [
    COL(), { key: 'text', labelKey: 'panel.suffixToRemove', type: 'text' },
  ] },
  { kind: 'extractBefore', group: 'Text', labelKey: 'cat.extractBefore.label', descriptionKey: 'cat.extractBefore.desc', params: [
    COL(), { key: 'delimiter', labelKey: 'panel.delimiter', type: 'text', placeholder: 'e.g. -' },
  ] },
  { kind: 'extractAfter', group: 'Text', labelKey: 'cat.extractAfter.label', descriptionKey: 'cat.extractAfter.desc', params: [
    COL(), { key: 'delimiter', labelKey: 'panel.delimiter', type: 'text', placeholder: 'e.g. -' },
  ] },
  { kind: 'splitColumn', group: 'Columns', labelKey: 'cat.splitColumn.label', descriptionKey: 'cat.splitColumn.desc', params: [
    COL(),
    { key: 'delimiter', labelKey: 'panel.delimiter', type: 'text', placeholder: 'e.g. ; or -' },
    { key: 'into', labelKey: 'panel.splitInto', type: 'number', default: 2 },
  ] },
  { kind: 'mergeColumns', group: 'Columns', labelKey: 'cat.mergeColumns.label', descriptionKey: 'cat.mergeColumns.desc', params: [
    { key: 'columnIds', labelKey: 'panel.columnsToMerge', type: 'columns' },
    { key: 'separator', labelKey: 'panel.separatorBetween', type: 'text', default: ' ' },
    { key: 'newLabel', labelKey: 'panel.newColumnName', type: 'text', default: 'Combined' },
  ] },
  { kind: 'renameColumn', group: 'Columns', labelKey: 'cat.renameColumn.label', descriptionKey: 'cat.renameColumn.desc', params: [
    COL(), { key: 'label', labelKey: 'panel.newName', type: 'text' },
  ] },
  { kind: 'moveColumn', group: 'Columns', labelKey: 'cat.moveColumn.label', descriptionKey: 'cat.moveColumn.desc', params: [
    COL(), { key: 'toIndex', labelKey: 'panel.position', type: 'number', default: 1 },
  ] },
  { kind: 'changeType', group: 'Columns', labelKey: 'cat.changeType.label', descriptionKey: 'cat.changeType.desc', params: [
    COL(),
    { key: 'to', labelKey: 'panel.typeParam', type: 'select', options: [
      { value: 'text', label: 'Text' }, { value: 'number', label: 'Number' },
      { value: 'currency', label: 'Currency' }, { value: 'date', label: 'Date' },
      { value: 'boolean', label: 'Yes / No' },
    ] },
  ] },
  { kind: 'roundNumber', group: 'Numbers', labelKey: 'cat.roundNumber.label', descriptionKey: 'cat.roundNumber.desc', params: [
    COL(), { key: 'decimals', labelKey: 'panel.decimalPlaces', type: 'number', default: 0 },
  ] },
  { kind: 'setDecimalPrecision', group: 'Numbers', labelKey: 'cat.setDecimalPrecision.label', descriptionKey: 'cat.setDecimalPrecision.desc', params: [
    COL(), { key: 'decimals', labelKey: 'panel.decimalPlaces', type: 'number', default: 2 },
  ] },
  { kind: 'removeThousands', group: 'Numbers', labelKey: 'cat.removeThousands.label', descriptionKey: 'cat.removeThousands.desc', params: [COL()] },
  { kind: 'convertDecimalSeparator', group: 'Numbers', labelKey: 'cat.convertDecimalSeparator.label', descriptionKey: 'cat.convertDecimalSeparator.desc', params: [
    COL(),
    { key: 'to', labelKey: 'panel.separatorUse', type: 'select', options: [
      { value: ',', label: 'Comma (,)' }, { value: '.', label: 'Dot (.)' },
    ] },
  ] },
  { kind: 'convertPercent', group: 'Numbers', labelKey: 'cat.convertPercent.label', descriptionKey: 'cat.convertPercent.desc', params: [
    COL(),
    { key: 'mode', labelKey: 'panel.convertParam', type: 'select', options: [
      { value: 'toPercent', label: 'Fraction → percent' },
      { value: 'toFraction', label: 'Percent → fraction' },
    ] },
  ] },
  { kind: 'dateReformat', group: 'Dates', labelKey: 'cat.dateReformat.label', descriptionKey: 'cat.dateReformat.desc', params: [
    COL(), { key: 'format', labelKey: 'panel.formatParam', type: 'text', placeholder: 'dd/mm/yyyy' },
  ] },
  { kind: 'normalizeDates', group: 'Dates', labelKey: 'cat.normalizeDates.label', descriptionKey: 'cat.normalizeDates.desc', params: [COL()] },
  { kind: 'extractDatePart', group: 'Dates', labelKey: 'cat.extractDatePart.label', descriptionKey: 'cat.extractDatePart.desc', params: [
    COL(),
    { key: 'part', labelKey: 'panel.partParam', type: 'select', options: [
      { value: 'year', label: 'Year' }, { value: 'month', label: 'Month' }, { value: 'day', label: 'Day' },
    ] },
  ] },
  { kind: 'trimWhitespace', group: 'Cleaning', labelKey: 'cat.trimWhitespace.label', descriptionKey: 'cat.trimWhitespace.desc', params: [] },
  { kind: 'normalizeWhitespace', group: 'Cleaning', labelKey: 'cat.normalizeWhitespace.label', descriptionKey: 'cat.normalizeWhitespace.desc', params: [] },
  { kind: 'removeEmptyRows', group: 'Cleaning', labelKey: 'cat.removeEmptyRows.label', descriptionKey: 'cat.removeEmptyRows.desc', params: [] },
  { kind: 'removeDuplicates', group: 'Cleaning', labelKey: 'cat.removeDuplicates.label', descriptionKey: 'cat.removeDuplicates.desc', params: [] },
  { kind: 'removeEmptyColumns', group: 'Cleaning', labelKey: 'cat.removeEmptyColumns.label', descriptionKey: 'cat.removeEmptyColumns.desc', params: [] },
  { kind: 'normalizeColumnNames', group: 'Cleaning', labelKey: 'cat.normalizeColumnNames.label', descriptionKey: 'cat.normalizeColumnNames.desc', params: [] },
];

/* ------------------------------------------------------------------ */
/* Descriptions (plain language, for dialogs and profile lists)        */
/* ------------------------------------------------------------------ */

export function describeTransform(step: TransformStep, dataset?: Dataset, locale: Locale = 'en'): string {
  const tr = (key: TranslationKey, params?: Record<string, string | number>) => translate(locale, key, params);
  const labelOf = (id: string) => dataset?.columns.find((c) => c.id === id)?.label ?? 'column';
  switch (step.kind) {
    case 'removeEmptyRows': return tr('transform.removeEmptyRows');
    case 'removeDuplicates':
      return step.keyColumnIds?.length ? tr('transform.removeDuplicatesKeys') : tr('transform.removeDuplicates');
    case 'trimWhitespace': return tr('transform.trimWhitespace');
    case 'normalizeWhitespace': return tr('transform.normalizeWhitespace');
    case 'normalizeColumnNames': return tr('transform.normalizeColumnNames');
    case 'removeEmptyColumns': return tr('transform.removeEmptyColumns');
    case 'upperCase': return tr('transform.upperCase', { column: labelOf(step.columnId) });
    case 'lowerCase': return tr('transform.lowerCase', { column: labelOf(step.columnId) });
    case 'replaceText': return tr('transform.replaceText', { find: step.find, replace: step.replace, column: labelOf(step.columnId) });
    case 'stripPrefix': return tr('transform.stripPrefix', { text: step.text, column: labelOf(step.columnId) });
    case 'stripSuffix': return tr('transform.stripSuffix', { text: step.text, column: labelOf(step.columnId) });
    case 'extractBefore': return tr('transform.extractBefore', { delimiter: step.delimiter, column: labelOf(step.columnId) });
    case 'extractAfter': return tr('transform.extractAfter', { delimiter: step.delimiter, column: labelOf(step.columnId) });
    case 'splitColumn': return tr('transform.splitColumn', { column: labelOf(step.columnId), delimiter: step.delimiter, into: step.into });
    case 'mergeColumns': return tr('transform.mergeColumns', { count: step.columnIds.length, label: step.newLabel });
    case 'renameColumn': return tr('transform.renameColumn', { column: labelOf(step.columnId), label: step.label });
    case 'moveColumn': return tr('transform.moveColumn', { column: labelOf(step.columnId), position: step.toIndex + 1 });
    case 'changeType': return tr('transform.changeType', { column: labelOf(step.columnId), type: tr(`types.${step.to}` as TranslationKey) });
    case 'roundNumber': return tr('transform.roundNumber', { column: labelOf(step.columnId), decimals: step.decimals, count: step.decimals });
    case 'setDecimalPrecision': return tr('transform.setDecimalPrecision', { column: labelOf(step.columnId), decimals: step.decimals, count: step.decimals });
    case 'removeThousands': return tr('transform.removeThousands', { column: labelOf(step.columnId) });
    case 'convertDecimalSeparator': return tr('transform.convertDecimalSeparator', { to: step.to, column: labelOf(step.columnId) });
    case 'convertPercent':
      return step.mode === 'toPercent'
        ? tr('transform.convertToPercent', { column: labelOf(step.columnId) })
        : tr('transform.convertToFraction', { column: labelOf(step.columnId) });
    case 'dateReformat': return tr('transform.dateReformat', { column: labelOf(step.columnId), format: step.format });
    case 'normalizeDates': return tr('transform.normalizeDates', { column: labelOf(step.columnId) });
    case 'extractDatePart': return tr('transform.extractDatePart', { part: tr(`transform.part.${step.part}` as TranslationKey), column: labelOf(step.columnId) });
  }
}


