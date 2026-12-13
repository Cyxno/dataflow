/**
 * Pure API request planner (0.6.0 Fase C, ADR-0002/0003/0004/0007).
 *
 * Deterministic, no network, no DOM, no storage: URL policy, limits
 * resolution, auth-header assembly, pagination state machines, HTTP
 * error classification and secret redaction. The executor
 * (`execute.ts`) feeds these functions live responses; unit tests feed
 * them fixtures. Nothing here may log or persist anything.
 */
import { splitPath } from '../formats/flatten.js';
import {
  ApiFetchError,
  DEFAULT_API_LIMITS,
  type ApiAuthSpec,
  type ApiHeaderSpec,
  type ApiImportConfig,
  type ApiLimits,
  type NextPageResult,
  type PageInfo,
  type PageState,
  type PaginationSpec,
  type PlannedRequest,
} from './types.js';

/* ------------------------------------------------------------------ */
/* URL policy (ADR-0002)                                               */
/* ------------------------------------------------------------------ */

export function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

export interface ValidatedApiUrl {
  /** Normalized URL string (fragment stripped). */
  url: string;
  /** scheme+host+port, e.g. `https://api.example.com:8443`. */
  origin: string;
  isLoopback: boolean;
}

/**
 * Validate a user-entered API URL against the ADR-0002 policy:
 * https everywhere; http only for loopback hosts; no userinfo;
 * fragment stripped (never sent, never persisted).
 */
export function validateApiUrl(raw: string): ValidatedApiUrl {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ApiFetchError('invalid-url', 'The URL could not be parsed.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new ApiFetchError(
      'userinfo-not-allowed',
      'URLs with embedded credentials are not supported — use the authentication fields instead.',
    );
  }
  const loopback = isLoopbackHostname(url.hostname);
  if (url.protocol === 'http:') {
    if (!loopback) {
      throw new ApiFetchError(
        'insecure-url',
        'Only HTTPS endpoints are allowed (HTTP is permitted only for localhost development).',
      );
    }
  } else if (url.protocol !== 'https:') {
    throw new ApiFetchError('invalid-url', 'Only http(s) URLs are supported.');
  }
  url.hash = '';
  return { url: url.toString(), origin: url.origin, isLoopback: loopback };
}

/* ------------------------------------------------------------------ */
/* Limits (ADR-0007)                                                   */
/* ------------------------------------------------------------------ */

const HARD_LIMIT_KEYS = ['maxResponseBytes', 'maxTotalBytes', 'maxRecords'] as const;

/**
 * Merge caller overrides over the ADR-0007 defaults. Hard caps
 * (bytes/records) are not raisable; timeout/pages/warnRecords are
 * configurable within validated ranges. Anything else fails closed.
 */
export function resolveApiLimits(partial?: Partial<ApiLimits>): ApiLimits {
  const out: ApiLimits = { ...DEFAULT_API_LIMITS };
  if (!partial) return out;
  for (const key of HARD_LIMIT_KEYS) {
    const v = partial[key];
    if (v !== undefined && v !== DEFAULT_API_LIMITS[key]) {
      throw new ApiFetchError(
        'invalid-config',
        `Limit ${key} is a hard safety cap and cannot be changed.`,
      );
    }
  }
  if (partial.timeoutMs !== undefined) {
    if (!Number.isFinite(partial.timeoutMs) || partial.timeoutMs < 5_000 || partial.timeoutMs > 120_000) {
      throw new ApiFetchError('invalid-config', 'timeoutMs must be between 5000 and 120000.');
    }
    out.timeoutMs = Math.floor(partial.timeoutMs);
  }
  if (partial.maxPages !== undefined) {
    if (!Number.isInteger(partial.maxPages) || partial.maxPages < 1 || partial.maxPages > 500) {
      throw new ApiFetchError('invalid-config', 'maxPages must be an integer between 1 and 500.');
    }
    out.maxPages = partial.maxPages;
  }
  if (partial.warnRecords !== undefined) {
    if (!Number.isInteger(partial.warnRecords) || partial.warnRecords < 0 || partial.warnRecords > out.maxRecords) {
      throw new ApiFetchError('invalid-config', 'warnRecords must be between 0 and maxRecords.');
    }
    out.warnRecords = partial.warnRecords;
  }
  if (partial.maxRetries !== undefined) {
    if (!Number.isInteger(partial.maxRetries) || partial.maxRetries < 0 || partial.maxRetries > 3) {
      throw new ApiFetchError('invalid-config', 'maxRetries must be an integer between 0 and 3.');
    }
    out.maxRetries = partial.maxRetries;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Headers & auth assembly (ADR-0004)                                  */
/* ------------------------------------------------------------------ */

const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** Names fetch forbids or the planner refuses outright (case-insensitive). */
const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'cookie',
  'origin',
  'referer',
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'expect',
  'via',
  'pragma',
]);

export function assertValidHeader(name: string, value: string): void {
  if (!HEADER_NAME_RE.test(name) || FORBIDDEN_HEADERS.has(name.toLowerCase())) {
    throw new ApiFetchError('invalid-config', `Header name is not allowed: ${name || '(empty)'}`);
  }
  if (/[\r\n\0]/.test(value)) {
    throw new ApiFetchError('invalid-config', `Header value for ${name} contains illegal characters.`);
  }
}

function assertNoControlChars(value: string, what: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new ApiFetchError('invalid-config', `${what} contains illegal characters.`);
  }
}

/**
 * Assemble request headers + the secret list (for redaction) from the
 * auth preset and extra custom headers. Order: auth first, then custom
 * in given order (duplicates preserved, fetch semantics apply).
 */
export function assembleHeaders(
  auth: ApiAuthSpec | undefined,
  extra: readonly ApiHeaderSpec[] | undefined,
): { headers: Array<readonly [string, string]>; secrets: string[] } {
  const headers: Array<readonly [string, string]> = [];
  const secrets: string[] = [];
  const push = (name: string, value: string, secret: boolean) => {
    assertValidHeader(name, value);
    headers.push([name, value] as const);
    if (secret && value !== '') secrets.push(value);
  };

  const spec: ApiAuthSpec = auth ?? { kind: 'none' };
  switch (spec.kind) {
    case 'none':
      break;
    case 'bearer': {
      assertNoControlChars(spec.token, 'Bearer token');
      if (spec.token.trim() === '') {
        throw new ApiFetchError('invalid-config', 'Bearer token is empty.');
      }
      push('Authorization', `Bearer ${spec.token}`, false);
      secrets.push(spec.token);
      break;
    }
    case 'api-key': {
      assertNoControlChars(spec.value, 'API key value');
      if (spec.value === '') throw new ApiFetchError('invalid-config', 'API key value is empty.');
      push(spec.header, spec.value, true);
      break;
    }
    case 'basic': {
      assertNoControlChars(spec.username, 'Basic username');
      assertNoControlChars(spec.password, 'Basic password');
      if (spec.username === '') throw new ApiFetchError('invalid-config', 'Basic username is empty.');
      // UTF-8-safe base64 (btoa alone throws on non-Latin1 input).
      const bytes = new TextEncoder().encode(`${spec.username}:${spec.password}`);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      const encoded = btoa(binary);
      push('Authorization', `Basic ${encoded}`, false);
      if (spec.password !== '') secrets.push(spec.password);
      secrets.push(encoded);
      break;
    }
    case 'custom': {
      for (const h of spec.headers) push(h.name, h.value, h.secret);
      break;
    }
  }
  for (const h of extra ?? []) push(h.name, h.value, h.secret);
  return { headers, secrets };
}

/* ------------------------------------------------------------------ */
/* Redaction (ADR-0004)                                                */
/* ------------------------------------------------------------------ */

/** Replace every occurrence of each secret (longest first) with `***`. */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  const ordered = [...secrets].filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
  for (const secret of ordered) {
    out = out.split(secret).join('***');
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Dot-path walking (records + cursor/next extraction)                 */
/* ------------------------------------------------------------------ */

/** Walk a dot path with hasOwnProperty semantics; undefined when absent. */
export function getByDotPath(root: unknown, path: string): unknown {
  if (path === '') return root;
  let cur: unknown = root;
  for (const segment of splitPath(path)) {
    if (cur == null || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else {
      if (!Object.prototype.hasOwnProperty.call(cur, segment)) return undefined;
      cur = (cur as Record<string, unknown>)[segment];
    }
  }
  return cur;
}

/** Records array at `recordsPath` ('' = body root), or null when not an array. */
export function extractRecords(body: unknown, recordsPath = ''): unknown[] | null {
  const at = recordsPath === '' ? body : getByDotPath(body, recordsPath);
  return Array.isArray(at) ? at : null;
}

/** Record count for cap/pagination decisions (nonarray body counts as 1). */
export function countPageRecords(body: unknown, recordsPath = ''): number {
  const records = extractRecords(body, recordsPath);
  if (records) return records.length;
  return body == null ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* Pagination state machines (pure)                                    */
/* ------------------------------------------------------------------ */

export function initialPageState(spec: PaginationSpec): PageState {
  switch (spec.kind) {
    case 'page':
      return { page: spec.startPage ?? 1, offset: 0 };
    case 'offset':
      return { page: 1, offset: 0 };
    case 'cursor':
      return { page: 1, offset: 0, cursor: spec.initialCursor };
    case 'next-link':
      return { page: 1, offset: 0 };
    case 'none':
      return { page: 1, offset: 0 };
  }
}

/** Query params for fetching `state` under `spec`. */
export function pageParams(spec: PaginationSpec, state: PageState): Record<string, string> {
  switch (spec.kind) {
    case 'none':
    case 'next-link':
      return {};
    case 'page': {
      const params: Record<string, string> = { [spec.pageParam]: String(state.page) };
      if (spec.sizeParam && spec.pageSize !== undefined) {
        params[spec.sizeParam] = String(spec.pageSize);
      }
      return params;
    }
    case 'offset':
      return { [spec.offsetParam]: String(state.offset), [spec.limitParam]: String(spec.pageSize) };
    case 'cursor':
      return state.cursor !== undefined ? { [spec.cursorParam]: state.cursor } : {};
  }
}

/** Extract `rel="next"` target from a Link header value, if present. */
export function parseLinkNext(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const m = part.match(/<([^>]*)>\s*;\s*rel="?next"?/i);
    if (m && m[1]) return m[1];
  }
  return null;
}

/**
 * Decide the follow-up page after `info` was fetched as `state`.
 * `signature` identifies the *next* page for loop detection by the
 * executor (repeated signature ⇒ pagination loop).
 */
export function nextPage(
  spec: PaginationSpec,
  state: PageState,
  info: PageInfo,
): NextPageResult {
  switch (spec.kind) {
    case 'none':
      return { done: true };
    case 'page': {
      if (info.recordsCount === 0) return { done: true };
      if (spec.pageSize !== undefined && info.recordsCount < spec.pageSize) return { done: true };
      const nextPageNum = state.page + 1;
      return {
        done: false,
        state: { page: nextPageNum, offset: state.offset },
        signature: `page:${nextPageNum}`,
      };
    }
    case 'offset': {
      if (info.recordsCount < spec.pageSize) return { done: true };
      const offset = state.offset + info.recordsCount;
      return {
        done: false,
        state: { page: state.page + 1, offset },
        signature: `offset:${offset}`,
      };
    }
    case 'cursor': {
      const cursor = getByDotPath(info.body, spec.cursorPath);
      if (cursor === undefined || cursor === null || cursor === '') return { done: true };
      const cursorStr = String(cursor);
      if (cursorStr === state.cursor) return { done: true };
      return {
        done: false,
        state: { page: state.page + 1, offset: state.offset, cursor: cursorStr },
        signature: `cursor:${cursorStr}`,
      };
    }
    case 'next-link': {
      let nextUrl: string | null = parseLinkNext(info.linkHeader);
      if (!nextUrl && spec.bodyNextPath) {
        const v = getByDotPath(info.body, spec.bodyNextPath);
        nextUrl = typeof v === 'string' && v !== '' ? v : null;
      }
      if (!nextUrl) return { done: true };
      return {
        done: false,
        state: { page: state.page + 1, offset: state.offset, nextUrl },
        signature: `next:${nextUrl}`,
      };
    }
  }
}

/* ------------------------------------------------------------------ */
/* HTTP error classification                                           */
/* ------------------------------------------------------------------ */

export interface ClassifiedHttpError {
  kind: 'rate-limited' | 'http-status';
  retryAfterMs: number | null;
}

/** Parse a Retry-After header (delta-seconds or HTTP-date) to ms. */
export function parseRetryAfterMs(header: string | null, nowMs: number): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const when = Date.parse(trimmed);
  if (Number.isFinite(when)) return Math.max(0, when - nowMs);
  return null;
}

export function classifyHttpError(
  status: number,
  headers: { get(name: string): string | null },
  nowMs: number,
): ClassifiedHttpError {
  if (status === 429 || status === 503) {
    return { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(headers.get('retry-after'), nowMs) };
  }
  return { kind: 'http-status', retryAfterMs: null };
}

/* ------------------------------------------------------------------ */
/* Request building                                                    */
/* ------------------------------------------------------------------ */

/**
 * Build the concrete request for one page. Pure: same inputs always
 * produce the same output. The executor adds the AbortSignal.
 * `expectedOrigin` (wizard-confirmed) is checked by the executor, not
 * here — the planner only guarantees a validated absolute URL.
 */
export function buildRequest(
  config: ApiImportConfig,
  pageState?: PageState,
): PlannedRequest {
  const validated = validateApiUrl(config.url);
  const spec: PaginationSpec = config.pagination ?? { kind: 'none' };
  const state = pageState ?? initialPageState(spec);
  const { headers, secrets } = assembleHeaders(config.auth, config.headers);

  const url = new URL(validated.url);
  for (const [k, v] of Object.entries(config.query ?? {})) {
    assertNoControlChars(k, 'Query parameter name');
    assertNoControlChars(v, `Query parameter ${k} value`);
    url.searchParams.set(k, v);
  }
  if (!(spec.kind === 'next-link' && state.nextUrl)) {
    for (const [k, v] of Object.entries(pageParams(spec, state))) {
      url.searchParams.set(k, v);
    }
  }
  const finalUrl = spec.kind === 'next-link' && state.nextUrl ? state.nextUrl : url.toString();
  let finalOrigin: string;
  try {
    finalOrigin = new URL(finalUrl).origin;
  } catch {
    throw new ApiFetchError('invalid-pagination', 'The API returned an invalid next-page URL.');
  }

  const method = config.method ?? 'GET';
  const planned: PlannedRequest = {
    url: finalUrl,
    origin: finalOrigin,
    method,
    headers,
    secrets,
  };
  if (method === 'POST') {
    planned.body = config.bodyJson === undefined ? '' : JSON.stringify(config.bodyJson);
    if (!headers.some(([n]) => n.toLowerCase() === 'content-type')) {
      planned.headers = [...headers, ['Content-Type', 'application/json'] as const];
    }
  }
  return planned;
}
