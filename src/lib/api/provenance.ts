/**
 * API provenance helpers (0.6.0 Fase C, ADR-0001/0005).
 *
 * API sheets keep `format: 'json'`; these helpers build the flat,
 * additive provenance fields that ride along in `SheetSourceMetadata`
 * and persist inside the workbook record. Nothing secret-shaped may
 * ever be passed in: `origin` is scheme+host+port only, and
 * `connectionId` is an opaque reference.
 */
import type { SheetSourceMetadata } from '../types.js';

/** Fields of `SheetSourceMetadata` that describe an API fetch. */
export interface ApiProvenanceFields {
  apiOrigin: string;
  apiFetchedAt: number;
  apiConnectionId?: string;
  apiGridHash: string;
}

/**
 * Canonical grid hash for refresh edit-detection (ADR-0001 domain):
 * FNV-1a 32-bit over `labels.join(US) + RS + rows.join(RS)` with
 * US = \u001f (unit separator) between cells and RS = \u001e (record
 * separator) between label-row and rows. Iterates UTF-16 code units;
 * returns 8-char lowercase hex. Deterministic across runs/platforms.
 */
export function computeApiGridHash(labels: readonly string[], rows: readonly (readonly string[])[]): string {
  const canonical =
    labels.join('\u001f') + '\u001e' + rows.map((row) => row.join('\u001f')).join('\u001e');
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (canonical.charCodeAt(i) >> 8) & 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** True when a sheet's current grid still equals the imported grid. */
export function apiGridUnchanged(
  labels: readonly string[],
  rows: readonly (readonly string[])[],
  expectedHash: string | undefined,
): boolean {
  if (expectedHash === undefined || expectedHash === '') return false;
  return computeApiGridHash(labels, rows) === expectedHash;
}

/**
 * Build the provenance fields for a freshly fetched API sheet.
 * `origin` must already be origin-only (scheme+host+port) — callers
 * pass `new URL(url).origin` from the planner's validated URL.
 */
export function buildApiProvenance(input: {
  origin: string;
  fetchedAt: number;
  connectionId?: string;
  labels: readonly string[];
  rows: readonly (readonly string[])[];
}): ApiProvenanceFields {
  const fields: ApiProvenanceFields = {
    apiOrigin: input.origin,
    apiFetchedAt: Math.floor(input.fetchedAt),
    apiGridHash: computeApiGridHash(input.labels, input.rows),
  };
  if (input.connectionId) fields.apiConnectionId = input.connectionId;
  return fields;
}

/** Merge API provenance fields onto an existing source object (pure). */
export function withApiProvenance(
  source: SheetSourceMetadata,
  fields: ApiProvenanceFields,
): SheetSourceMetadata {
  return { ...source, ...fields };
}
