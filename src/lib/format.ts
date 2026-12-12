/** Display formatting for cell values (editor table). Raw values stay untouched. */
import { parseBoolean, parseDate, parseNumber } from './data-engine.js';
import type { DataType } from './types.js';

export function formatCell(value: string, type: DataType, currencySymbol?: string, percent?: boolean): string {
  const v = (value ?? '').trim();
  if (v === '') return '';
  if (type === 'currency') {
    const n = parseNumber(v);
    if (n === null) return value;
    return `${currencySymbol ?? '€'}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (type === 'number') {
    const n = parseNumber(v);
    if (n === null) return value;
    if (percent) return `${(n * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    return n.toLocaleString(undefined, { maximumFractionDigits: 6 });
  }
  if (type === 'date') {
    const d = parseDate(v);
    if (!d) return value;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  if (type === 'boolean') {
    const b = parseBoolean(v);
    if (b === null) return value;
    return b ? 'Yes' : 'No';
  }
  return value;
}

export function formatCount(n: number): string {
  return n.toLocaleString();
}

export function plural(n: number, singular: string, pluralForm?: string): string {
  return n === 1 ? singular : (pluralForm ?? `${singular}s`);
}
