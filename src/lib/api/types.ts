/**
 * API Data Sources contracts (0.6.0 Fase C, ADR-0003/0004/0007).
 *
 * Pure types + the error taxonomy shared by the planner
 * (`planner.ts`, no IO) and the executor (`execute.ts`, injectable
 * fetch). Nothing in this module touches the network, storage, or DOM.
 */

/** HTTP methods the planner can build. The Fase C executor runs GET
 *  only; POST assembly exists here so Fase E adds no contract change. */
export type ApiMethod = 'GET' | 'POST';

export interface ApiHeaderSpec {
  name: string;
  value: string;
  /** Secret values never persist (ADR-0004) and are always redacted. */
  secret: boolean;
}

export type ApiAuthSpec =
  | { kind: 'none' }
  | { kind: 'bearer'; token: string }
  | { kind: 'api-key'; header: string; value: string }
  | { kind: 'basic'; username: string; password: string }
  | { kind: 'custom'; headers: ApiHeaderSpec[] };

export type PaginationSpec =
  | { kind: 'none' }
  | { kind: 'page'; pageParam: string; sizeParam?: string; pageSize?: number; startPage?: number }
  | { kind: 'offset'; offsetParam: string; limitParam: string; pageSize: number }
  | { kind: 'cursor'; cursorParam: string; cursorPath: string; initialCursor?: string }
  | { kind: 'next-link'; bodyNextPath?: string };

/** Resource bounds (ADR-0007). Hard caps are not user-raisable. */
export interface ApiLimits {
  /** Per-response byte cap, stream-counted while reading. */
  maxResponseBytes: number;
  /** Total bytes across the whole import. */
  maxTotalBytes: number;
  /** Hard record cap for one import. */
  maxRecords: number;
  /** Record count at which the UI warns (effective < maxRecords). */
  warnRecords: number;
  /** Maximum number of paginated requests. */
  maxPages: number;
  /** Per-request timeout. */
  timeoutMs: number;
  /** Retries for 429/503 with Retry-After. */
  maxRetries: number;
  /** Upper bound for a single Retry-After wait. */
  retryCapMs: number;
}

export const DEFAULT_API_LIMITS: Readonly<ApiLimits> = Object.freeze({
  maxResponseBytes: 50 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  maxRecords: 250_000,
  warnRecords: 100_000,
  maxPages: 100,
  timeoutMs: 30_000,
  maxRetries: 3,
  retryCapMs: 30_000,
});

export interface ApiImportConfig {
  url: string;
  method?: ApiMethod;
  /** Extra query parameters merged into every request (page params win). */
  query?: Readonly<Record<string, string>>;
  /** Standalone custom headers (in addition to the auth preset). */
  headers?: readonly ApiHeaderSpec[];
  auth?: ApiAuthSpec;
  /** POST JSON body (assembled by the planner; executed from Fase E). */
  bodyJson?: unknown;
  pagination?: PaginationSpec;
  /**
   * Dot path to the records array inside each page body (''/omitted =
   * the body itself). Used for record counting and pagination
   * termination; the wizard passes the JSON import root choice here.
   */
  recordsPath?: string;
  /** Subset of limits a caller may tune (validated in the planner). */
  limits?: Partial<ApiLimits>;
  /**
   * Origin the user confirmed in the wizard (ADR-0002). When set, the
   * executor refuses requests/redirects/next-links to any other origin.
   */
  expectedOrigin?: string;
}

export type ApiErrorKind =
  | 'invalid-url'
  | 'insecure-url'
  | 'userinfo-not-allowed'
  | 'invalid-config'
  | 'unsupported-method'
  | 'origin-not-confirmed'
  | 'origin-changed'
  | 'timeout'
  | 'cancelled'
  | 'network'
  | 'http-status'
  | 'rate-limited'
  | 'response-too-large'
  | 'total-too-large'
  | 'too-many-records'
  | 'too-many-pages'
  | 'pagination-loop'
  | 'invalid-json'
  | 'invalid-pagination'
  | 'body-read-error';

/**
 * The only error type the API layer throws. Messages are static,
 * secret-free templates with at most numeric/structural parameters —
 * raw bodies and header values must pass through `redactSecrets`
 * before ever being attached (field `excerpt` is pre-redacted).
 */
export class ApiFetchError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly excerpt?: string;

  constructor(
    kind: ApiErrorKind,
    message: string,
    extra?: { status?: number | undefined; retryAfterMs?: number | undefined; excerpt?: string | undefined },
  ) {
    super(message);
    this.name = 'ApiFetchError';
    this.kind = kind;
    if (extra?.status !== undefined) this.status = extra.status;
    if (extra?.retryAfterMs !== undefined) this.retryAfterMs = extra.retryAfterMs;
    if (extra?.excerpt !== undefined) this.excerpt = extra.excerpt;
  }
}

/** A fully-built request ready for the executor (signal added there). */
export interface PlannedRequest {
  url: string;
  origin: string;
  method: ApiMethod;
  headers: ReadonlyArray<readonly [string, string]>;
  body?: string;
  /** Secret values + their base64 forms, for redaction (ADR-0004). */
  secrets: readonly string[];
}

/** Pagination loop state (pure data, produced/consumed by the planner). */
export interface PageState {
  /** 1-based index of the page about to be fetched. */
  page: number;
  /** Offset for offset-based pagination. */
  offset: number;
  /** Cursor value for cursor-based pagination (undefined = first page). */
  cursor?: string | undefined;
  /** Absolute next-link URL for next-link pagination. */
  nextUrl?: string | undefined;
}

export interface PageInfo {
  /** Number of records extracted from this page's body. */
  recordsCount: number;
  /** Parsed JSON body of this page. */
  body: unknown;
  /** Raw `Link` response header, when present. */
  linkHeader: string | null;
}

export type NextPageResult =
  | { done: true }
  | { done: false; state: PageState; signature: string };
