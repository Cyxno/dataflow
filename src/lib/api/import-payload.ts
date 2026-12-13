/**
 * API payload assembly + JSON parse bridge (0.6.0 Fase D, ADR-0001/0005).
 *
 * Turns executor pages (`ApiFetchPage[]`) into the text payload the
 * existing `JsonImportAdapter` parses — reusing its root selection,
 * flattening modes and provenance wholesale (no duplicated JSON
 * machinery), then attaches API provenance fields per sheet.
 */
import { JsonImportAdapter, jsonRootCandidates } from '../formats/json-adapter.js';
import type { AdapterHooks, ImportResult } from '../formats/types.js';
import type { ApiFetchPage } from './execute.js';
import { extractRecords } from './planner.js';
import { buildApiProvenance } from './provenance.js';
import { ApiFetchError } from './types.js';

export interface AssembledApiPayload {
  /** JSON text ready for `JsonImportAdapter.parse`. */
  text: string;
  recordsCount: number;
  multiPage: boolean;
}

/**
 * Assemble executor pages into one JSON text payload.
 * Single page: the body verbatim (adapter root resolution applies).
 * Multiple pages: records (at `recordsPath`) concatenated into one
 * array — a page without a records array there is a hard error,
 * never a silent skip (atomicity, ADR-0005).
 */
export function assembleApiPayload(pages: readonly ApiFetchPage[], recordsPath = ''): AssembledApiPayload {
  if (pages.length === 0) {
    throw new ApiFetchError('invalid-pagination', 'No pages were fetched.');
  }
  const first = pages[0]!;
  if (pages.length === 1) {
    return { text: JSON.stringify(first.body), recordsCount: first.recordsCount, multiPage: false };
  }
  const records: unknown[] = [];
  for (const page of pages) {
    const extracted = extractRecords(page.body, recordsPath);
    if (!extracted) {
      throw new ApiFetchError(
        'invalid-pagination',
        'A paginated response did not contain a records array at the configured path.',
      );
    }
    records.push(...extracted);
  }
  return { text: JSON.stringify(records), recordsCount: records.length, multiPage: true };
}

/** Root-path candidates for a single-page body ('' = root). */
export function apiRootCandidates(firstPageBody: unknown): string[] {
  return jsonRootCandidates(firstPageBody);
}

export interface ApiParseOptions {
  rootPath?: string;
  arrayHandling?: 'json-string' | 'expand-safe' | 'separate-sheet';
  separator?: string;
  locale?: string;
}

/** Parse an assembled payload with the existing JSON adapter. */
export async function parseApiPayload(
  assembled: AssembledApiPayload,
  options: ApiParseOptions = {},
  hooks?: AdapterHooks,
): Promise<ImportResult> {
  const adapter = new JsonImportAdapter();
  return adapter.parse(
    {
      fileName: 'api.json',
      text: assembled.text,
      options: {
        ...(assembled.multiPage ? { rootPath: '' } : {}),
        ...(options.rootPath !== undefined ? { rootPath: options.rootPath } : {}),
        ...(options.arrayHandling !== undefined ? { arrayHandling: options.arrayHandling } : {}),
        ...(options.separator !== undefined ? { separator: options.separator } : {}),
        ...(options.locale !== undefined ? { locale: options.locale } : {}),
      },
    },
    hooks,
  );
}

/**
 * Attach API provenance (origin/fetchedAt/connection/hash) to every
 * sheet of a parse result. Hash is computed per sheet from its final
 * labels+rows (ADR-0001 domain), so refresh edit-detection compares
 * like with like. Pure: returns a new result object.
 */
export function applyApiProvenance(
  result: ImportResult,
  input: { origin: string; fetchedAt: number; connectionId?: string },
): ImportResult {
  return {
    ...result,
    sheets: result.sheets.map((sheet) => {
      const fields = buildApiProvenance({
        origin: input.origin,
        fetchedAt: input.fetchedAt,
        ...(input.connectionId ? { connectionId: input.connectionId } : {}),
        labels: sheet.labels,
        rows: sheet.dataRows,
      });
      return { ...sheet, source: { ...(sheet.source ?? { format: 'json' as const }), ...fields } };
    }),
  };
}
