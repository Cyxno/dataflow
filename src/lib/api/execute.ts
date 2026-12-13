/**
 * API fetch executor (0.6.0 Fase C, ADR-0002/0003/0007).
 *
 * The only IO shell for API imports: injectable fetch, composed
 * timeout+cancel signals, stream-counted byte caps (never full
 * materialization before the check), redirect/origin enforcement,
 * bounded 429/503 retries, and pagination driven by the pure planner.
 * Throws only `ApiFetchError` with secret-free messages; `excerpt`
 * fields are always redacted (ADR-0004). Returns parsed page bodies —
 * importing them into sheets is the caller's (Fase D wizard's) job.
 */
import {
  buildRequest,
  classifyHttpError,
  countPageRecords,
  extractRecords,
  initialPageState,
  nextPage,
  redactSecrets,
  resolveApiLimits,
} from './planner.js';
import {
  ApiFetchError,
  type ApiImportConfig,
  type ApiLimits,
  type PageState,
  type PlannedRequest,
} from './types.js';

/** Minimal structural slice of the fetch Response the executor needs. */
export interface ApiFetchResponseLike {
  status: number;
  url?: string;
  headers: { get(name: string): string | null };
  body?: ReadableStream<Uint8Array> | null;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  text?: () => Promise<string>;
}

export type ApiFetchImpl = (
  url: string,
  init: {
    method: string;
    headers: Headers;
    body?: string;
    signal: AbortSignal;
    credentials: 'omit';
  },
) => Promise<ApiFetchResponseLike>;

export interface ApiExecutorDeps {
  fetchImpl?: ApiFetchImpl;
  sleepImpl?: (ms: number, signal: AbortSignal) => Promise<void>;
  nowImpl?: () => number;
}

export interface ApiFetchPage {
  url: string;
  body: unknown;
  recordsCount: number;
}

export interface ApiFetchResult {
  pages: ApiFetchPage[];
  totalBytes: number;
  totalRecords: number;
  fetchedAt: number;
  origin: string;
  /** True when totalRecords exceeded the warn threshold. */
  warned: boolean;
}

interface AdapterLikeHooks {
  signal?: AbortSignal;
  onProgress?: (p: { done: number; total: number; label?: string }) => void;
  onWarning?: (message: string) => void;
}

const DEFAULT_SLEEP = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new ApiFetchError('cancelled', 'The request was cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ApiFetchError('cancelled', 'The request was cancelled.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

/**
 * Read a response body under byte caps. Prefers streaming
 * (`body.getReader()`) with per-chunk counting + abort; falls back to
 * `arrayBuffer()`/`text()` where no reader exists (still cap-checked,
 * but after materialization — browsers always take the reader path).
 * `signal` abort surfaces as kind `cancelled` (caller remaps timeouts).
 */
export async function readBodyWithCap(
  res: ApiFetchResponseLike,
  opts: { maxResponseBytes: number; maxTotalRemaining: number; signal?: AbortSignal | undefined },
): Promise<{ bytes: Uint8Array; byteLength: number }> {
  const checkLength = (n: number) => {
    if (n > opts.maxResponseBytes) {
      throw new ApiFetchError('response-too-large', 'A single API response exceeded the size limit.');
    }
    if (n > opts.maxTotalRemaining) {
      throw new ApiFetchError('total-too-large', 'The total size of all API responses exceeded the limit.');
    }
  };

  const clRaw = res.headers.get('content-length');
  if (clRaw) {
    const cl = Number(clRaw);
    if (Number.isFinite(cl) && cl >= 0) checkLength(cl);
  }

  const body = res.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    // Wire the caller's signal straight into the reader: a pending
    // read() must settle promptly on abort (timeout or UI cancel),
    // otherwise a headers-then-trickle server hangs the import.
    const onSignalAbort = () => {
      reader.cancel().catch(() => undefined);
    };
    opts.signal?.addEventListener('abort', onSignalAbort, { once: true });
    try {
      for (;;) {
        if (opts.signal?.aborted) {
          throw new ApiFetchError('cancelled', 'The request was cancelled.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > opts.maxResponseBytes) {
            await reader.cancel().catch(() => undefined);
            throw new ApiFetchError(
              'response-too-large',
              'A single API response exceeded the size limit.',
            );
          }
          if (total > opts.maxTotalRemaining) {
            await reader.cancel().catch(() => undefined);
            throw new ApiFetchError(
              'total-too-large',
              'The total size of all API responses exceeded the limit.',
            );
          }
          chunks.push(value);
        }
      }
    } catch (e) {
      if (e instanceof ApiFetchError) throw e;
      if (opts.signal?.aborted) {
        throw new ApiFetchError('cancelled', 'The request was cancelled.');
      }
      throw new ApiFetchError('body-read-error', 'The API response could not be read completely.');
    } finally {
      opts.signal?.removeEventListener('abort', onSignalAbort);
      reader.releaseLock?.();
    }
    // A cancel-driven reader.cancel() resolves read() as done — that is
    // an abort, not a complete body.
    if (opts.signal?.aborted) {
      throw new ApiFetchError('cancelled', 'The request was cancelled.');
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.byteLength;
    }
    return { bytes, byteLength: total };
  }

  let buf: ArrayBuffer;
  if (typeof res.arrayBuffer === 'function') {
    buf = await res.arrayBuffer();
  } else if (typeof res.text === 'function') {
    buf = new TextEncoder().encode(await res.text()).buffer;
  } else {
    throw new ApiFetchError('body-read-error', 'The API response has no readable body.');
  }
  const bytes = new Uint8Array(buf);
  checkLength(bytes.byteLength);
  return { bytes, byteLength: bytes.byteLength };
}

interface RequestOutcome {
  body: unknown;
  finalUrl: string;
  linkHeader: string | null;
  bytesRead: number;
}

/**
 * Execute one planned request with timeout composition and bounded
 * 429/503 retries. Returns the parsed JSON body. `secrets` are used
 * only for redaction of excerpts.
 */
async function executeSingleRequest(
  planned: PlannedRequest,
  args: {
    limits: ApiLimits;
    hooks?: AdapterLikeHooks | undefined;
    deps: Required<Pick<ApiExecutorDeps, 'fetchImpl' | 'sleepImpl' | 'nowImpl'>>;
    maxTotalRemaining: number;
    expectedOrigin: string;
  },
): Promise<RequestOutcome> {
  const { limits, hooks, deps } = args;

  for (let attempt = 0; ; attempt++) {
    if (hooks?.signal?.aborted) {
      throw new ApiFetchError('cancelled', 'The request was cancelled.');
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limits.timeoutMs);
    const onExternalAbort = () => controller.abort();
    hooks?.signal?.addEventListener('abort', onExternalAbort, { once: true });

    // One controller + timer per attempt covers fetch AND body read:
    // a headers-then-trickle server must hit the same timeout/cancel
    // as a hanging fetch. The finally cleanup also runs on retry
    // `continue`, so timers/listeners never leak across attempts.
    try {
      let res: ApiFetchResponseLike;
      try {
        res = await deps.fetchImpl(planned.url, {
          method: planned.method,
          headers: new Headers(planned.headers.map(([k, v]) => [k, v] as [string, string])),
          ...(planned.body !== undefined ? { body: planned.body } : {}),
          signal: controller.signal,
          credentials: 'omit',
        });
      } catch (e) {
        if (e instanceof ApiFetchError) throw e;
        if (hooks?.signal?.aborted) {
          throw new ApiFetchError('cancelled', 'The request was cancelled.');
        }
        if (timedOut) {
          throw new ApiFetchError('timeout', 'The API did not respond within the time limit.');
        }
        // TypeError from fetch (CORS, DNS, mixed content, CSP) lands here:
        // the browser deliberately hides the reason — say exactly that.
        throw new ApiFetchError(
          'network',
          'The request could not be completed. The API may be unreachable, may refuse browser connections (CORS), or may be blocked by this site\'s security policy.',
        );
      }

      // Redirect origin check — on headers, before any body read.
      const finalUrl = res.url && res.url !== '' ? res.url : planned.url;
      let finalOrigin = '';
      try {
        finalOrigin = new URL(finalUrl).origin;
      } catch {
        finalOrigin = '';
      }
      if (finalOrigin !== args.expectedOrigin) {
        await res.body?.cancel?.().catch(() => undefined);
        throw new ApiFetchError(
          'origin-changed',
          'The API redirected to a different origin than the one confirmed. Refusing to follow.',
        );
      }

      if (res.status < 200 || res.status >= 300) {
        const classified = classifyHttpError(res.status, res.headers, deps.nowImpl());
        // POST is never retried automatically (no idempotency guarantee,
        // ADR-0003/Fase E §5): only GET retries on 429/503.
        if (classified.kind === 'rate-limited' && planned.method === 'GET' && attempt < limits.maxRetries) {
          const waitMs = Math.min(
            classified.retryAfterMs ?? 1000 * 2 ** attempt,
            limits.retryCapMs,
          );
          await res.body?.cancel?.().catch(() => undefined);
          try {
            await deps.sleepImpl(waitMs, hooks?.signal ?? new AbortController().signal);
          } catch (e) {
            if (e instanceof ApiFetchError) throw e;
            throw new ApiFetchError('cancelled', 'The request was cancelled.');
          }
          continue;
        }
        const excerpt = await readErrorExcerpt(res, planned.secrets, controller.signal).catch(
          () => undefined,
        );
        if (classified.kind === 'rate-limited') {
          throw new ApiFetchError(
            'rate-limited',
            planned.method === 'POST'
              ? `The API rate-limited the request (HTTP ${res.status}). POST requests are never retried automatically.`
              : `The API rate-limited the request (HTTP ${res.status}) and retries were exhausted.`,
            { status: res.status, retryAfterMs: classified.retryAfterMs ?? undefined, excerpt },
          );
        }
        throw new ApiFetchError(
          'http-status',
          `The API responded with HTTP ${res.status}.`,
          { status: res.status, excerpt },
        );
      }

      // Success: stream-read under caps, guarded by the SAME attempt
      // controller/timer (aborting it cancels the reader mid-body).
      let read: { bytes: Uint8Array; byteLength: number };
      try {
        read = await readBodyWithCap(res, {
          maxResponseBytes: limits.maxResponseBytes,
          maxTotalRemaining: args.maxTotalRemaining,
          signal: controller.signal,
        });
      } catch (e) {
        await res.body?.cancel?.().catch(() => undefined);
        if (e instanceof ApiFetchError && e.kind === 'cancelled') {
          if (timedOut) {
            throw new ApiFetchError('timeout', 'The API did not respond within the time limit.');
          }
          throw e;
        }
        throw e;
      }

      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder().decode(read.bytes)) as unknown;
      } catch {
        throw new ApiFetchError('invalid-json', 'The API response was not valid JSON.');
      }
      return {
        body,
        finalUrl,
        linkHeader: res.headers.get('link'),
        bytesRead: read.byteLength,
      };
    } finally {
      clearTimeout(timer);
      hooks?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function readErrorExcerpt(
  res: ApiFetchResponseLike,
  secrets: readonly string[],
  signal?: AbortSignal,
): Promise<string | undefined> {
  try {
    const { bytes } = await readBodyWithCap(res, {
      maxResponseBytes: 8192,
      maxTotalRemaining: 8192,
      signal,
    });
    // Redact BEFORE slicing: slicing first could leave a partial
    // secret fragment that no longer matches the redaction needle.
    return redactSecrets(new TextDecoder().decode(bytes), secrets).slice(0, 500);
  } catch {
    return undefined;
  }
}

/**
 * Fetch all pages of an API import with caps, retries, cancellation
 * and origin enforcement (ADR-0002/0003/0007). Atomic: either the
 * complete ordered page set is returned, or an `ApiFetchError` is
 * thrown and nothing is imported. GET and JSON POST (Fase E); POST is
 * never retried. Redirects follow fetch semantics (301/302 POST→GET
 * without body; 307/308 preserve) subject to the origin check.
 */
/** Enforce the request-body size bound before anything is sent (ADR-0007 envelope). */
export function assertBodyWithinCap(body: string | undefined, capBytes: number): void {
  if (body === undefined) return;
  if (new TextEncoder().encode(body).byteLength > capBytes) {
    throw new ApiFetchError('invalid-config', 'The request body exceeds the size limit.');
  }
}

export async function executeApiImport(
  config: ApiImportConfig,
  hooks?: AdapterLikeHooks,
  deps: ApiExecutorDeps = {},
): Promise<ApiFetchResult> {
  const limits = resolveApiLimits(config.limits);
  const spec = config.pagination ?? { kind: 'none' as const };
  const recordsPath = config.recordsPath ?? '';
  const resolvedDeps = {
    // Arrow wrapper: a detached `globalThis.fetch` reference throws
    // "Illegal invocation" in browsers when called unbound.
    fetchImpl: deps.fetchImpl ?? ((url, init) => globalThis.fetch(url, init) as ReturnType<ApiFetchImpl>),
    sleepImpl: deps.sleepImpl ?? DEFAULT_SLEEP,
    nowImpl: deps.nowImpl ?? (() => Date.now()),
  };

  const firstPlanned = buildRequest(config);
  assertBodyWithinCap(firstPlanned.body, limits.maxResponseBytes);
  const origin = firstPlanned.origin;
  if (config.expectedOrigin !== undefined && config.expectedOrigin !== origin) {
    throw new ApiFetchError(
      'origin-not-confirmed',
      'The request origin does not match the confirmed origin.',
    );
  }
  const secrets = firstPlanned.secrets;

  const pages: ApiFetchPage[] = [];
  const firstRecordCounts = new Map<string, number>();
  let totalBytes = 0;
  let totalRecords = 0;
  let state: PageState = initialPageState(spec);
  const seenSignatures = new Set<string>([`start:${spec.kind}`]);

  for (let pageIndex = 1; ; pageIndex++) {
    if (pageIndex > limits.maxPages) {
      throw new ApiFetchError(
        'too-many-pages',
        `Pagination exceeded the maximum of ${limits.maxPages} pages.`,
      );
    }
    if (hooks?.signal?.aborted) {
      throw new ApiFetchError('cancelled', 'The request was cancelled.');
    }
    const planned = pageIndex === 1 ? firstPlanned : buildRequest(config, state);
    if (planned.origin !== origin) {
      throw new ApiFetchError(
        'origin-changed',
        'Pagination tried to continue on a different origin than the confirmed one. Refusing to follow.',
      );
    }

    const outcome = await executeSingleRequest(planned, {
      limits,
      hooks,
      deps: resolvedDeps,
      maxTotalRemaining: limits.maxTotalBytes - totalBytes,
      expectedOrigin: origin,
    });
    totalBytes += outcome.bytesRead;

    const recordsCount = countPageRecords(outcome.body, recordsPath);
    totalRecords += recordsCount;
    if (totalRecords > limits.maxRecords) {
      throw new ApiFetchError(
        'too-many-records',
        `The import exceeded the maximum of ${limits.maxRecords} records.`,
      );
    }
    // First-record loop guard (ADR-0007): a misbehaving endpoint that
    // ignores page parameters returns the same first record forever.
    const firstRecords = extractRecords(outcome.body, recordsPath);
    if (firstRecords && firstRecords.length > 0) {
      const sig = JSON.stringify(firstRecords[0]);
      if (sig !== undefined) {
        const n = (firstRecordCounts.get(sig) ?? 0) + 1;
        firstRecordCounts.set(sig, n);
        if (n >= 3) {
          throw new ApiFetchError(
            'pagination-loop',
            'Pagination kept returning the same first record. Aborting the import.',
          );
        }
      }
    }
    pages.push({ url: outcome.finalUrl, body: outcome.body, recordsCount });
    hooks?.onProgress?.({
      done: totalRecords,
      total: limits.maxRecords,
      label: `page ${pageIndex}`,
    });

    const next = nextPage(spec, state, {
      recordsCount,
      body: outcome.body,
      linkHeader: outcome.linkHeader,
    });
    if (next.done) break;
    if (seenSignatures.has(next.signature)) {
      throw new ApiFetchError(
        'pagination-loop',
        'Pagination returned to an already-seen page. Aborting the import.',
      );
    }
    seenSignatures.add(next.signature);
    state = next.state;
  }

  return {
    pages,
    totalBytes,
    totalRecords,
    fetchedAt: resolvedDeps.nowImpl(),
    origin,
    warned: totalRecords > limits.warnRecords,
  };
}
