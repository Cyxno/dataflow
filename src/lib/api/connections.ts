/**
 * Saved API connection configurations (0.6.0 Fase C, ADR-0004).
 *
 * Non-secret configuration only, in the house profile-store idiom
 * (capped JSON array in localStorage, tolerant load, silent quota
 * catch). Secrets are never persisted here: secret headers store
 * name+kind only, auth specs store no values, and URLs with
 * secret-shaped query parameters are rejected at save time rather
 * than silently stripped. At fetch time `toExecutorConfig` merges in
 * session-only secret values supplied by the caller.
 */
import { uid } from '../types.js';
import { assertValidHeader, resolveApiLimits, validateApiUrl } from './planner.js';
import {
  ApiFetchError,
  type ApiAuthSpec,
  type ApiImportConfig,
  type ApiLimits,
  type PaginationSpec,
} from './types.js';

const KEY = 'sheetslicer-api-connections-v1';
const MAX_CONNECTIONS = 30;

export interface StoredConnectionHeader {
  name: string;
  kind: 'literal' | 'secret';
  /** Present only for literal headers; secret values are never stored. */
  value?: string;
}

export type StoredAuthSpec =
  | { kind: 'none' }
  | { kind: 'bearer' }
  | { kind: 'api-key'; header: string }
  | { kind: 'basic'; username: string };

export interface ApiConnection {
  id: string;
  name: string;
  version: 1;
  createdAt: number;
  updatedAt: number;
  /** Validated URL (scheme/host policy applied, fragment stripped). */
  url: string;
  method: 'GET' | 'POST';
  query: Record<string, string>;
  headers: StoredConnectionHeader[];
  auth: StoredAuthSpec;
  pagination?: PaginationSpec;
  recordsPath?: string;
  limits?: { timeoutMs?: number; maxPages?: number; warnRecords?: number };
  /** Origin the user confirmed for this connection (ADR-0002). */
  expectedOrigin?: string;
  /** JSON import options captured with the connection (Fase F refresh/recipe reuse). */
  rootPath?: string;
  arrayHandling?: 'json-string' | 'expand-safe' | 'separate-sheet';
  separator?: string;
  /** Maintenance metadata (Fase F): last fetch attempt outcome. */
  lastFetchAt?: number;
  lastFetchOk?: boolean;
}

export type ApiConnectionInput = Omit<ApiConnection, 'id' | 'version' | 'createdAt' | 'updatedAt'>;

/** Query parameter names that look like credentials (ADR-0004 save policy). */
export const SECRET_QUERY_PARAM_RE = /key|token|secret|auth|password|passwd|credential|signature|sig/i;

/* ------------------------------------------------------------------ */
/* Validation (save-time; also reused as load-time sanitizer)          */
/* ------------------------------------------------------------------ */

function isRecord(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

const AUTH_ALLOWED_KEYS: Record<StoredAuthSpec['kind'], readonly string[]> = {
  none: ['kind'],
  bearer: ['kind'],
  'api-key': ['kind', 'header'],
  basic: ['kind', 'username'],
};

/**
 * Allowlist projection for the stored auth object (Fase E §4): build a
 * fresh object from known non-secret fields only. Any extra property
 * (smuggled token/password/value, nested objects) is a validation
 * ERROR — never silently stripped — so callers learn the stored shape
 * can never carry secrets. TypeScript types are not a trust boundary.
 */
export function projectStoredAuth(
  raw: unknown,
): { ok: true; value: StoredAuthSpec } | { ok: false; error: string } {
  if (!isRecord(raw) || typeof raw.kind !== 'string') {
    return { ok: false, error: 'Authentication configuration is invalid.' };
  }
  const allowed = AUTH_ALLOWED_KEYS[raw.kind as StoredAuthSpec['kind']];
  if (!allowed) {
    return { ok: false, error: `Unknown authentication kind: ${raw.kind}` };
  }
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      return {
        ok: false,
        error: `Authentication field "${key}" is not allowed in saved connections — secrets are never stored.`,
      };
    }
  }
  switch (raw.kind) {
    case 'none':
      return { ok: true, value: { kind: 'none' } };
    case 'bearer':
      return { ok: true, value: { kind: 'bearer' } };
    case 'api-key': {
      const header =
        typeof raw.header === 'string' && raw.header !== '' ? raw.header : 'X-API-Key';
      try {
        assertValidHeader(header, 'x');
      } catch {
        return { ok: false, error: `API key header name is not allowed: ${header}` };
      }
      return { ok: true, value: { kind: 'api-key', header } };
    }
    case 'basic': {
      const username = typeof raw.username === 'string' ? raw.username : '';
      if (/[\r\n\0]/.test(username)) {
        return { ok: false, error: 'Basic username contains illegal characters.' };
      }
      return { ok: true, value: { kind: 'basic', username } };
    }
    default:
      return { ok: false, error: 'Authentication configuration is invalid.' };
  }
}

function validatePagination(raw: unknown): PaginationSpec | undefined | null {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) return null;
  const str = (k: string) => (typeof raw[k] === 'string' && raw[k] !== '' ? (raw[k] as string) : undefined);
  const num = (k: string) => (typeof raw[k] === 'number' && Number.isFinite(raw[k]) ? (raw[k] as number) : undefined);
  switch (raw.kind) {
    case 'none':
      return { kind: 'none' };
    case 'page': {
      const pageParam = str('pageParam');
      if (!pageParam) return null;
      const sizeParam = str('sizeParam');
      const pageSize = num('pageSize');
      const startPage = num('startPage');
      return {
        kind: 'page',
        pageParam,
        ...(sizeParam ? { sizeParam } : {}),
        ...(pageSize !== undefined ? { pageSize } : {}),
        ...(startPage !== undefined ? { startPage } : {}),
      };
    }
    case 'offset': {
      const offsetParam = str('offsetParam');
      const limitParam = str('limitParam');
      const pageSize = num('pageSize');
      if (!offsetParam || !limitParam || pageSize === undefined) return null;
      return { kind: 'offset', offsetParam, limitParam, pageSize };
    }
    case 'cursor': {
      const cursorParam = str('cursorParam');
      const cursorPath = str('cursorPath');
      if (!cursorParam || !cursorPath) return null;
      const initialCursor = str('initialCursor');
      return { kind: 'cursor', cursorParam, cursorPath, ...(initialCursor ? { initialCursor } : {}) };
    }
    case 'next-link': {
      const bodyNextPath = str('bodyNextPath');
      return { kind: 'next-link', ...(bodyNextPath ? { bodyNextPath } : {}) };
    }
    default:
      return null;
  }
}

/**
 * Validate a connection definition for saving. Returns field errors
 * (never throws for user input). Secret header values are dropped,
 * secret-shaped query params are rejected, fragments stripped.
 */
export function validateApiConnection(
  input: ApiConnectionInput,
): { ok: true; value: ApiConnectionInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  const name = input.name.trim();
  if (name === '') errors.push('Connection name is required.');
  if (name.length > 80) errors.push('Connection name is too long (max 80 characters).');

  let url = '';
  try {
    url = validateApiUrl(input.url).url;
  } catch (e) {
    errors.push(e instanceof ApiFetchError ? e.message : 'The URL is invalid.');
  }
  if (url !== '') {
    const parsed = new URL(url);
    for (const paramName of parsed.searchParams.keys()) {
      if (SECRET_QUERY_PARAM_RE.test(paramName)) {
        errors.push(
          `Query parameter "${paramName}" looks like a credential and cannot be saved in a connection. Use header authentication instead.`,
        );
      }
    }
    for (const [k, v] of Object.entries(input.query ?? {})) {
      if (/[\r\n\0]/.test(k) || /[\r\n\0]/.test(v)) {
        errors.push(`Query parameter "${k}" contains illegal characters.`);
      }
      if (SECRET_QUERY_PARAM_RE.test(k)) {
        errors.push(
          `Query parameter "${k}" looks like a credential and cannot be saved in a connection. Use header authentication instead.`,
        );
      }
    }
  }

  const headers: StoredConnectionHeader[] = [];
  for (const h of input.headers ?? []) {
    try {
      assertValidHeader(h.name, h.kind === 'literal' ? (h.value ?? '') : 'x');
    } catch (e) {
      errors.push(e instanceof ApiFetchError ? e.message : `Header ${h.name} is invalid.`);
      continue;
    }
    headers.push(
      h.kind === 'secret'
        ? { name: h.name, kind: 'secret' }
        : { name: h.name, kind: 'literal', value: h.value ?? '' },
    );
  }

  const pagination = validatePagination(input.pagination);
  if (pagination === null) errors.push('Pagination configuration is invalid.');

  const projectedAuth = projectStoredAuth(input.auth);
  if (!projectedAuth.ok) errors.push(projectedAuth.error);

  let limits: ApiConnection['limits'];
  if (input.limits !== undefined) {
    try {
      resolveApiLimits(input.limits);
      // Rebuild from known keys only — unknown limit fields never persist.
      limits = {};
      if (input.limits.timeoutMs !== undefined) limits.timeoutMs = input.limits.timeoutMs;
      if (input.limits.maxPages !== undefined) limits.maxPages = input.limits.maxPages;
      if (input.limits.warnRecords !== undefined) limits.warnRecords = input.limits.warnRecords;
    } catch (e) {
      errors.push(e instanceof ApiFetchError ? e.message : 'Limits are invalid.');
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const value: ApiConnectionInput = {
    name,
    url,
    method: input.method,
    query: { ...(input.query ?? {}) },
    headers,
    auth: projectedAuth.ok ? projectedAuth.value : { kind: 'none' },
  };
  if (pagination !== undefined && pagination !== null) value.pagination = pagination;
  if (input.recordsPath) value.recordsPath = input.recordsPath;
  if (limits) value.limits = limits;
  if (input.expectedOrigin) value.expectedOrigin = input.expectedOrigin;
  // Import options + maintenance metadata: copied only when well-formed
  // (field-wise tolerance — a malformed optional never sinks the entry).
  if (typeof input.rootPath === 'string') value.rootPath = input.rootPath;
  if (
    input.arrayHandling === 'json-string' ||
    input.arrayHandling === 'expand-safe' ||
    input.arrayHandling === 'separate-sheet'
  ) {
    value.arrayHandling = input.arrayHandling;
  }
  if (typeof input.separator === 'string' && input.separator.length === 1) {
    value.separator = input.separator;
  }
  if (typeof input.lastFetchAt === 'number' && Number.isFinite(input.lastFetchAt) && input.lastFetchAt >= 0) {
    value.lastFetchAt = Math.floor(input.lastFetchAt);
  }
  if (typeof input.lastFetchOk === 'boolean') value.lastFetchOk = input.lastFetchOk;
  return { ok: true, value };
}

/* ------------------------------------------------------------------ */
/* Storage (house profile-store idiom)                                 */
/* ------------------------------------------------------------------ */

/** Tolerant parse: invalid entries dropped, secret values stripped defensively. */
export function parseStoredApiConnections(raw: string | null): ApiConnection[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: ApiConnection[] = [];
  for (const entry of parsed) {
    if (!isRecord(entry) || entry.version !== 1) continue;
    const candidate: ApiConnectionInput = {
      name: typeof entry.name === 'string' ? entry.name : '',
      url: typeof entry.url === 'string' ? entry.url : '',
      method: entry.method === 'POST' ? 'POST' : 'GET',
      query: isRecord(entry.query)
        ? Object.fromEntries(
            Object.entries(entry.query).filter(([, v]) => typeof v === 'string'),
          ) as Record<string, string>
        : {},
      headers: Array.isArray(entry.headers)
        ? entry.headers.filter(
            (h): h is StoredConnectionHeader =>
              isRecord(h) &&
              typeof h.name === 'string' &&
              (h.kind === 'literal' || h.kind === 'secret'),
          )
        : [],
      auth: (entry.auth as StoredAuthSpec | undefined) ?? { kind: 'none' },
    };
    if (entry.pagination !== undefined) candidate.pagination = entry.pagination as PaginationSpec;
    if (typeof entry.recordsPath === 'string') candidate.recordsPath = entry.recordsPath;
    if (isRecord(entry.limits)) candidate.limits = entry.limits as NonNullable<ApiConnection['limits']>;
    if (typeof entry.expectedOrigin === 'string') candidate.expectedOrigin = entry.expectedOrigin;
    if (typeof entry.rootPath === 'string') candidate.rootPath = entry.rootPath;
    if (
      entry.arrayHandling === 'json-string' ||
      entry.arrayHandling === 'expand-safe' ||
      entry.arrayHandling === 'separate-sheet'
    ) {
      candidate.arrayHandling = entry.arrayHandling;
    }
    if (typeof entry.separator === 'string') candidate.separator = entry.separator;
    if (typeof entry.lastFetchAt === 'number') candidate.lastFetchAt = entry.lastFetchAt;
    if (typeof entry.lastFetchOk === 'boolean') candidate.lastFetchOk = entry.lastFetchOk;
    const validated = validateApiConnection(candidate);
    if (!validated.ok) continue;
    out.push({
      id: typeof entry.id === 'string' && entry.id !== '' ? entry.id : uid(),
      version: 1,
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
      updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
      ...validated.value,
    });
    if (out.length >= MAX_CONNECTIONS) break;
  }
  return out;
}

export function loadApiConnections(): ApiConnection[] {
  try {
    return parseStoredApiConnections(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

/**
 * Persist-path projection (ADR-0004 enforcement at the chokepoint):
 * every connection is re-validated before it can reach storage —
 * secret header values are stripped, secret-shaped query params and
 * any other invalid shape drop the entry entirely. Callers cannot
 * persist secrets by constructing objects directly.
 */
function sanitizeForPersist(c: ApiConnection): ApiConnection | null {
  const validated = validateApiConnection({
    name: c.name,
    url: c.url,
    method: c.method,
    query: c.query,
    headers: c.headers,
    auth: c.auth,
    ...(c.pagination !== undefined ? { pagination: c.pagination } : {}),
    ...(c.recordsPath ? { recordsPath: c.recordsPath } : {}),
    ...(c.limits ? { limits: c.limits } : {}),
    ...(c.expectedOrigin ? { expectedOrigin: c.expectedOrigin } : {}),
    ...(c.rootPath !== undefined ? { rootPath: c.rootPath } : {}),
    ...(c.arrayHandling !== undefined ? { arrayHandling: c.arrayHandling } : {}),
    ...(c.separator !== undefined ? { separator: c.separator } : {}),
    ...(c.lastFetchAt !== undefined ? { lastFetchAt: c.lastFetchAt } : {}),
    ...(c.lastFetchOk !== undefined ? { lastFetchOk: c.lastFetchOk } : {}),
  });
  if (!validated.ok) return null;
  return { ...validated.value, id: c.id, version: 1, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

function persist(connections: ApiConnection[]): ApiConnection[] {
  const clean = connections
    .map(sanitizeForPersist)
    .filter((c): c is ApiConnection => c !== null)
    .slice(0, MAX_CONNECTIONS);
  try {
    localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    /* storage full/unavailable — connections are a convenience, not critical */
  }
  return clean;
}

export function createApiConnection(input: ApiConnectionInput): ApiConnection {
  const now = Date.now();
  return { id: uid(), version: 1, createdAt: now, updatedAt: now, ...input };
}

export function addApiConnection(list: ApiConnection[], connection: ApiConnection): ApiConnection[] {
  return persist([connection, ...list]);
}

export function removeApiConnection(list: ApiConnection[], id: string): ApiConnection[] {
  return persist(list.filter((c) => c.id !== id));
}

export function renameApiConnection(list: ApiConnection[], id: string, name: string): ApiConnection[] {
  return persist(list.map((c) => (c.id === id ? { ...c, name, updatedAt: Date.now() } : c)));
}

/** Replace a connection by id (used when re-saving an edited connection). */
export function upsertApiConnection(list: ApiConnection[], connection: ApiConnection): ApiConnection[] {
  const exists = list.some((c) => c.id === connection.id);
  const next = exists
    ? list.map((c) => (c.id === connection.id ? connection : c))
    : [connection, ...list];
  return persist(next);
}

/** Record a fetch attempt outcome (Fase F status display). */
export function touchApiConnection(
  list: ApiConnection[],
  id: string,
  ok: boolean,
  at: number = Date.now(),
): ApiConnection[] {
  return persist(
    list.map((c) => (c.id === id ? { ...c, lastFetchAt: Math.floor(at), lastFetchOk: ok, updatedAt: Math.floor(at) } : c)),
  );
}

/* ------------------------------------------------------------------ */
/* Executor config mapping (session secrets merged at fetch time)      */
/* ------------------------------------------------------------------ */

/**
 * Build the executor config for a saved connection, merging in
 * session-only secret values. Secret header values come from
 * `headerSecrets` keyed by header name; absent values stay empty
 * (the planner's auth assembly validates at fetch time).
 */
export function toExecutorConfig(
  connection: ApiConnection,
  session: { authSecret?: string | undefined; headerSecrets?: Readonly<Record<string, string>> } = {},
): ApiImportConfig {
  let auth: ApiAuthSpec;
  switch (connection.auth.kind) {
    case 'bearer':
      auth = { kind: 'bearer', token: session.authSecret ?? '' };
      break;
    case 'api-key':
      auth = { kind: 'api-key', header: connection.auth.header, value: session.authSecret ?? '' };
      break;
    case 'basic':
      auth = {
        kind: 'basic',
        username: connection.auth.username,
        password: session.authSecret ?? '',
      };
      break;
    case 'none':
      auth = { kind: 'none' };
  }
  const headers = connection.headers.map((h) =>
    h.kind === 'secret'
      ? { name: h.name, value: session.headerSecrets?.[h.name] ?? '', secret: true }
      : { name: h.name, value: h.value ?? '', secret: false },
  );
  const limits: Partial<ApiLimits> = { ...connection.limits };
  return {
    url: connection.url,
    method: connection.method,
    query: connection.query,
    headers,
    auth,
    ...(connection.pagination ? { pagination: connection.pagination } : {}),
    ...(connection.recordsPath ? { recordsPath: connection.recordsPath } : {}),
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(connection.expectedOrigin ? { expectedOrigin: connection.expectedOrigin } : {}),
  };
}
