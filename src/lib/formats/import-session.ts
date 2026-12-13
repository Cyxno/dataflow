/**
 * Import routing classification (0.5.0 Fase 6) — pure and testable.
 *
 * Decides, before any parsing, whether a set of dropped/picked files
 * goes to the CSV merge wizard (several delimited files that should
 * be combined column-wise), to the Unified Import Wizard (everything
 * else supported), or is refused. Format detection proper lives in
 * `detect.ts`; this only routes by name/MIME so the merge decision
 * never has to read a single byte.
 */

export interface ImportFileMeta {
  name: string;
  type?: string;
}

export type ImportRoute = 'merge' | 'wizard' | 'invalid';

export interface ImportClassification {
  route: ImportRoute;
  /** Supported files (original order preserved). */
  supported: ImportFileMeta[];
  invalidCount: number;
}

export const DELIMITED_EXTENSIONS = ['.csv', '.txt', '.tsv', '.tab'] as const;

export function isDelimitedFile(file: ImportFileMeta): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type ?? '').toLowerCase();
  return (
    DELIMITED_EXTENSIONS.some((ext) => name.endsWith(ext)) ||
    type.includes('csv') ||
    type.includes('tab-separated') ||
    type === 'text/plain'
  );
}

export function isSupportedImportFile(file: ImportFileMeta): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type ?? '').toLowerCase();
  if (isDelimitedFile(file)) return true;
  if (name.endsWith('.json') || type === 'application/json') return true;
  if (name.endsWith('.xml') || type === 'text/xml' || type === 'application/xml') return true;
  if (name.endsWith('.ods') || type === 'application/vnd.oasis.opendocument.spreadsheet') return true;
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm') || type.includes('spreadsheetml')) return true;
  return false;
}

/**
 * Routing rules (Fase 6 §4):
 *  - ≥2 files, ALL delimited → 'merge' (column-wise combine wizard;
 *    structures are never auto-combined across formats).
 *  - ≥1 supported file (any mix) → 'wizard' (sheets imported
 *    separately / appended, never merged across formats).
 *  - nothing supported → 'invalid'.
 */
export function classifyImportFiles(files: readonly ImportFileMeta[]): ImportClassification {
  const supported = files.filter(isSupportedImportFile);
  const invalidCount = files.length - supported.length;
  if (supported.length >= 2 && supported.every(isDelimitedFile)) {
    return { route: 'merge', supported, invalidCount };
  }
  if (supported.length > 0) {
    return { route: 'wizard', supported, invalidCount };
  }
  return { route: 'invalid', supported, invalidCount };
}
