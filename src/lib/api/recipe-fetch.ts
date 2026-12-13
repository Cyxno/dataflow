/**
 * Async API fetch for recipe `apiFetch` steps (0.6.0 Fase F, ADR-0006).
 *
 * The recipe references a saved connection **by id only**; secrets are
 * supplied by the caller at run time (memory-only prompt) and merged
 * into the executor config here. POST connections are refused —
 * refresh/replay never executes POST automatically.
 */
import { loadApiConnections, toExecutorConfig } from './connections.js';
import { executeApiImport, type ApiExecutorDeps } from './execute.js';
import { applyApiProvenance, assembleApiPayload, parseApiPayload } from './import-payload.js';
import { ApiFetchError } from './types.js';
import type { ImportSheetResult } from '../formats/types.js';

export interface ApiRecipeSecrets {
  authSecret?: string | undefined;
  headerSecrets?: Readonly<Record<string, string>>;
}

export type ApiRecipeFetchOutcome =
  | {
      ok: true;
      sheet: ImportSheetResult;
      origin: string;
      fetchedAt: number;
    }
  | { ok: false; reason: 'missing-connection' | 'post-refused' };

export async function fetchApiRecipeSheet(
  params: { connectionId: string; sheetName?: string },
  secrets: ApiRecipeSecrets,
  hooks?: { signal?: AbortSignal; locale?: string },
  deps: ApiExecutorDeps = {},
): Promise<ApiRecipeFetchOutcome> {
  const connection = loadApiConnections().find((c) => c.id === params.connectionId);
  if (!connection) return { ok: false, reason: 'missing-connection' };
  if (connection.method === 'POST') return { ok: false, reason: 'post-refused' };

  const config = toExecutorConfig(connection, secrets);
  const result = await executeApiImport(config, hooks?.signal ? { signal: hooks.signal } : undefined, deps);
  const assembled = assembleApiPayload(result.pages, connection.recordsPath ?? '');
  const parsed = await parseApiPayload(assembled, {
    ...(connection.rootPath !== undefined ? { rootPath: connection.rootPath } : {}),
    ...(connection.arrayHandling !== undefined ? { arrayHandling: connection.arrayHandling } : {}),
    ...(connection.separator !== undefined ? { separator: connection.separator } : {}),
    ...(hooks?.locale !== undefined ? { locale: hooks.locale } : {}),
  });
  const stamped = applyApiProvenance(parsed, {
    origin: result.origin,
    fetchedAt: result.fetchedAt,
    connectionId: connection.id,
  });
  const sheet =
    params.sheetName !== undefined
      ? stamped.sheets.find((s) => s.name === params.sheetName)
      : stamped.sheets[0];
  if (!sheet) {
    throw new ApiFetchError(
      'invalid-pagination',
      params.sheetName !== undefined
        ? `Sheet "${params.sheetName}" was not found in the API response.`
        : 'The API response contained no sheets to import.',
    );
  }
  return { ok: true, sheet, origin: result.origin, fetchedAt: result.fetchedAt };
}

/** True when a stored connection needs secret input before fetching. */
export function connectionNeedsSecrets(connection: {
  auth: { kind: string };
  headers: readonly { kind: string }[];
}): boolean {
  return (
    connection.auth.kind !== 'none' || connection.headers.some((h) => h.kind === 'secret')
  );
}
