/**
 * Display formatting for cell values (editor table). Raw values stay
 * untouched. The optional `locale` is a BCP-47 tag (from the active
 * UI language via i18n); omitted = runtime default locale.
 */
import { parseBoolean, parseDate, parseNumber } from './data-engine.js';
import type { DataType } from './types.js';

export function formatCell(
  value: string,
  type: DataType,
  currencySymbol?: string,
  percent?: boolean,
  locale?: string,
  yesLabel: string = 'Yes',
  noLabel: string = 'No',
): string {
  const v = (value ?? '').trim();
  if (v === '') return '';
  if (type === 'currency') {
    const n = parseNumber(v);
    if (n === null) return value;
    return `${currencySymbol ?? '€'}${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (type === 'number') {
    const n = parseNumber(v);
    if (n === null) return value;
    if (percent) return `${(n * 100).toLocaleString(locale, { maximumFractionDigits: 2 })}%`;
    return n.toLocaleString(locale, { maximumFractionDigits: 6 });
  }
  if (type === 'date') {
    const d = parseDate(v);
    if (!d) return value;
    return d.toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  if (type === 'boolean') {
    const b = parseBoolean(v);
    if (b === null) return value;
    return b ? yesLabel : noLabel;
  }
  return value;
}

export function formatCount(n: number, locale?: string): string {
  return n.toLocaleString(locale);
}

export function plural(n: number, singular: string, pluralForm?: string): string {
  return n === 1 ? singular : (pluralForm ?? `${singular}s`);
}
