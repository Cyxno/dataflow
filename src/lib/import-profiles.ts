/**
 * CSV import profiles (0.3.1 Phase F) — local, versioned, tolerant.
 *
 * A profile captures the effective import settings for a recurring
 * file shape: delimiter (auto or a fixed single character), header
 * presence, text encoding (only browser-supported labels),
 * decimal/thousands separators and a date format pattern.
 *
 * Application semantics (see applyImportProfileRows): numeric and
 * date cells are NORMALIZED at import time when the profile fixes
 * those separators/format — '1.234,56' → '1234.56',
 * '15/01/2024' (dd/mm/yyyy) → '2024-01-15' — so downstream type
 * detection and export see canonical values. Without a profile (or
 * with 'auto' fields) the existing heuristic behaviour is untouched.
 *
 * Storage follows the presets pattern: JSON in localStorage, loaded
 * tolerantly (invalid entries dropped, fields coerced), never fatal.
 */
import { uid } from './types.js';

export type DecimalSeparator = 'auto' | ',' | '.';
export type ThousandsSeparator = 'auto' | '.' | ',' | ' ' | '';

export const SUPPORTED_ENCODINGS = ['utf-8', 'windows-1252', 'iso-8859-1'] as const;

export interface ImportProfileSettings {
  /**
   * Delimited format this profile was captured for (0.5.0 Fase 2).
   * Optional and additive: profiles stored by 0.4.0 have no such field
   * and behave exactly as before (delimiter-driven). TSV profiles fix
   * the tab delimiter; CSV profiles leave detection to `delimiter`.
   */
  format?: 'csv' | 'tsv';
  /** 'auto' (detect) or a single delimiter character. */
  delimiter: string;
  /** null = auto-guess per file. */
  hasHeader: boolean | null;
  encoding: string;
  decimalSeparator: DecimalSeparator;
  thousandsSeparator: ThousandsSeparator;
  /** '' = auto/heuristic; otherwise a token pattern (yyyy MM dd HH mm ss). */
  dateFormat: string;
}

export interface ImportProfile extends ImportProfileSettings {
  id: string;
  name: string;
  version: 1;
  createdAt: number;
}

const KEY = 'sheetslicer-import-profiles-v1'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.
const MAX_PROFILES = 30;

export const DEFAULT_IMPORT_SETTINGS: ImportProfileSettings = {
  delimiter: 'auto',
  hasHeader: null,
  encoding: 'utf-8',
  decimalSeparator: 'auto',
  thousandsSeparator: 'auto',
  dateFormat: '',
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Coerces unknown input into valid settings (unknown fields → defaults). */
export function sanitizeSettings(raw: unknown): ImportProfileSettings {
  const r = (raw ?? {}) as Partial<Record<string, unknown>>;
  const delimiter =
    r.delimiter === 'auto' || (typeof r.delimiter === 'string' && r.delimiter.length === 1)
      ? (r.delimiter as string)
      : 'auto';
  const hasHeader = r.hasHeader === true || r.hasHeader === false ? r.hasHeader : null;
  const encoding =
    typeof r.encoding === 'string' && (SUPPORTED_ENCODINGS as readonly string[]).includes(r.encoding)
      ? r.encoding
      : 'utf-8';
  const decimalSeparator: DecimalSeparator =
    r.decimalSeparator === ',' || r.decimalSeparator === '.' ? r.decimalSeparator : 'auto';
  const thousandsSeparator: ThousandsSeparator =
    r.thousandsSeparator === '.' ||
    r.thousandsSeparator === ',' ||
    r.thousandsSeparator === ' ' ||
    r.thousandsSeparator === ''
      ? (r.thousandsSeparator as ThousandsSeparator)
      : 'auto';
  const dateFormat =
    typeof r.dateFormat === 'string' && r.dateFormat.length <= 32 ? r.dateFormat : '';
  const out: ImportProfileSettings = {
    delimiter,
    hasHeader,
    encoding,
    decimalSeparator,
    thousandsSeparator,
    dateFormat,
  };
  // Additive (0.5.0): only set when valid, so 0.4.0-shaped settings
  // round-trip without gaining a key.
  if (r.format === 'csv' || r.format === 'tsv') out.format = r.format;
  return out;
}

export function parseStoredProfiles(raw: string | null): ImportProfile[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ImportProfile[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (typeof e.name !== 'string' || e.name.trim() === '') continue;
      out.push({
        id: typeof e.id === 'string' && e.id !== '' ? e.id : uid(),
        name: e.name,
        version: 1,
        createdAt: typeof e.createdAt === 'number' ? e.createdAt : Date.now(),
        ...sanitizeSettings(e),
      });
      if (out.length >= MAX_PROFILES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function loadImportProfiles(): ImportProfile[] {
  try {
    return parseStoredProfiles(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function persist(profiles: ImportProfile[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profiles.slice(0, MAX_PROFILES)));
  } catch {
    /* storage full/unavailable — profiles are a convenience */
  }
}

export function createImportProfile(name: string, settings: ImportProfileSettings): ImportProfile {
  return {
    id: uid(),
    name: name.trim() || 'Import profile',
    version: 1,
    createdAt: Date.now(),
    ...sanitizeSettings(settings),
  };
}

export function addImportProfile(list: ImportProfile[], profile: ImportProfile): ImportProfile[] {
  const next = [...list.slice(0, MAX_PROFILES - 1), profile];
  persist(next);
  return next;
}

export function removeImportProfile(list: ImportProfile[], id: string): ImportProfile[] {
  const next = list.filter((p) => p.id !== id);
  persist(next);
  return next;
}

export function renameImportProfile(list: ImportProfile[], id: string, name: string): ImportProfile[] {
  const trimmed = name.trim();
  if (!trimmed) return list;
  const next = list.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
  persist(next);
  return next;
}

export function duplicateImportProfile(list: ImportProfile[], id: string): ImportProfile[] {
  const src = list.find((p) => p.id === id);
  if (!src) return list;
  const copy: ImportProfile = {
    ...src,
    id: uid(),
    name: `${src.name} copy`,
    createdAt: Date.now(),
  };
  const next = [...list, copy];
  persist(next);
  return next;
}

/** Decodes raw bytes with the requested encoding label (falls back to UTF-8). */
export function decodeCsvBytes(bytes: ArrayBuffer, encoding: string): string {
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/**
 * Normalizes one numeric string under explicit separators.
 * Returns the canonical form ('1234.56') or null when the value does
 * not match the expected numeric shape under those separators.
 */
export function normalizeNumericString(
  value: string,
  decimal: DecimalSeparator,
  thousands: ThousandsSeparator,
): string | null {
  if (decimal === 'auto') return null;
  let v = value.trim();
  if (v === '') return null;
  const dec = escapeRegExp(decimal);
  let intPart: string;
  if (thousands === 'auto') {
    // No fixed thousands separator: accept plain digits or either common grouping.
    if (!new RegExp(`^[+-]?(?:\\d{1,3}(?:[.,\\s]\\d{3})+|\\d+)(?:${dec}\\d+)?$`).test(v)) return null;
    intPart = v.replace(/[.,\s]/g, '');
    // Rebuild: strip everything except digits/sign/dot-decimal by re-parsing shapes.
    const m = v.match(/^([+-]?)([\d.,\s]+)$/);
    if (!m) return null;
    const sign = m[1] ?? '';
    const body = (m[2] ?? '').replace(/[\s]/g, '');
    const decIdx = body.lastIndexOf(decimal);
    if (decIdx >= 0) {
      const ip = body.slice(0, decIdx).replace(/[.,]/g, '');
      const fp = body.slice(decIdx + 1).replace(/[.,]/g, '');
      if (!/^\d+$/.test(ip) || !/^\d+$/.test(fp)) return null;
      return `${sign}${ip}.${fp}`;
    }
    const digits = body.replace(/[.,]/g, '');
    return /^\d+$/.test(digits) ? `${sign}${digits}` : null;
  }
  const thou = thousands === '' ? null : thousands === ' ' ? '[ \\u00a0]' : escapeRegExp(thousands);
  const intPattern = thou === null ? '\\d+' : `(?:\\d{1,3}(?:${thou}\\d{3})+|\\d+)`;
  if (!new RegExp(`^[+-]?${intPattern}(?:${dec}\\d+)?$`).test(v)) return null;
  if (thou !== null) v = v.replace(new RegExp(thou, 'g'), '');
  if (decimal !== '.') v = v.replace(decimal, '.');
  return v;
}

const DATE_TOKEN_RE = /yyyy|MM|dd|HH|mm|ss/g;

/** Normalizes one date string under a token pattern to ISO (or ISO datetime). Null when it doesn't match. */
export function normalizeDateString(value: string, pattern: string): string | null {
  if (!pattern) return null;
  const v = value.trim();
  const parts: string[] = [];
  let last = 0;
  const groups: string[] = [];
  for (const m of pattern.matchAll(DATE_TOKEN_RE)) {
    parts.push(escapeRegExp(pattern.slice(last, m.index)));
    const tok = m[0]!;
    groups.push(tok);
    parts.push(tok === 'yyyy' ? '(\\d{4})' : '(\\d{2})');
    last = m.index + tok.length;
  }
  parts.push(escapeRegExp(pattern.slice(last)));
  const match = new RegExp(`^${parts.join('')}$`).exec(v);
  if (!match) return null;
  const get = (tok: string) => {
    const i = groups.indexOf(tok);
    return i >= 0 ? match[i + 1]! : '';
  };
  const year = get('yyyy');
  // Contextual like the transform date formatter: an 'mm' token before
  // any 'HH' is the month; an 'mm' after 'HH' is minutes.
  const idxHH = groups.indexOf('HH');
  const monthAt = (tok: string) => {
    let i = groups.indexOf(tok);
    if (i < 0) return '';
    if (tok === 'mm' && idxHH >= 0 && i > idxHH) {
      // this occurrence is minutes — look for an earlier 'mm'
      const earlier = groups.findIndex((g, gi) => g === 'mm' && gi < idxHH);
      i = earlier;
    }
    return i >= 0 ? match[i + 1]! : '';
  };
  const month = get('MM') || monthAt('mm');
  const day = get('dd');
  if (!year || !month || !day) return null;
  const mo = Number(month);
  const dy = Number(day);
  if (mo < 1 || mo > 12 || dy < 1 || dy > 31) return null;
  const base = `${year}-${month}-${day}`;
  const hh = get('HH');
  if (!hh) return base;
  const minutesIdx = groups.findIndex((g, gi) => g === 'mm' && gi > idxHH);
  const mm = minutesIdx >= 0 ? match[minutesIdx + 1]! : '00';
  const ss = get('ss');
  return ss ? `${base}T${hh}:${mm}:${ss}` : `${base}T${hh}:${mm}`;
}

/**
 * Applies profile normalization to data rows (header row excluded by
 * the caller): dates first (when a pattern is set), then numerics.
 * Copy-on-change per row; untouched when nothing matches.
 */
export function applyImportProfileRows(rows: string[][], settings: ImportProfileSettings): string[][] {
  const doNumeric = settings.decimalSeparator !== 'auto';
  const doDates = settings.dateFormat !== '';
  if (!doNumeric && !doDates) return rows;
  return rows.map((row) => {
    let changed = false;
    const next = row.map((cell) => {
      if (doDates) {
        const d = normalizeDateString(cell, settings.dateFormat);
        if (d !== null && d !== cell) {
          changed = true;
          return d;
        }
      }
      if (doNumeric) {
        const n = normalizeNumericString(cell, settings.decimalSeparator, settings.thousandsSeparator);
        if (n !== null && n !== cell) {
          changed = true;
          return n;
        }
      }
      return cell;
    });
    return changed ? next : row;
  });
}
