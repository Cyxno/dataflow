import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeApiImport, readBodyWithCap, type ApiFetchResponseLike } from './execute.js';
import { ApiFetchError, type ApiImportConfig } from './types.js';

const enc = new TextEncoder();

interface FakeCall {
  url: string;
  method: string;
  headers: Headers;
  body?: unknown;
}

function fakeResponse(opts: {
  status?: number;
  bodyText?: string;
  chunks?: string[];
  headers?: Record<string, string>;
  url?: string;
  noStream?: boolean;
}): ApiFetchResponseLike {
  const status = opts.status ?? 200;
  const map = new Map(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const text = opts.bodyText ?? '';
  const parts = opts.chunks ?? [text];
  let pulled = 0;
  const body =
    opts.noStream === true
      ? null
      : new ReadableStream<Uint8Array>({
          pull(controller) {
            const part = parts[pulled++];
            if (part === undefined) {
              controller.close();
            } else {
              controller.enqueue(enc.encode(part));
            }
            return Promise.resolve();
          },
        });
  return {
    status,
    url: opts.url ?? '',
    headers: { get: (n: string) => map.get(n.toLowerCase()) ?? null },
    body,
    arrayBuffer: async () => enc.encode(text).buffer as ArrayBuffer,
    text: async () => text,
  };
}

function fakeFetch(handler: (call: FakeCall, n: number) => ApiFetchResponseLike | Promise<ApiFetchResponseLike>) {
  const calls: FakeCall[] = [];
  const fetchImpl = async (url: string, init: { method: string; headers: Headers; body?: string }) => {
    const call: FakeCall = { url, method: init.method, headers: init.headers, body: init.body };
    calls.push(call);
    return handler(call, calls.length);
  };
  return { fetchImpl, calls };
}

async function expectKind(promise: Promise<unknown>, kind: string): Promise<ApiFetchError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiFetchError);
    expect((e as ApiFetchError).kind).toBe(kind);
    return e as ApiFetchError;
  }
  throw new Error(`expected rejection with kind ${kind}`);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('executeApiImport — default fetch binding (browser regression)', () => {
  it('calls the default fetch as a method (detached fetch throws Illegal invocation in browsers)', async () => {
    const original = globalThis.fetch;
    let receiverOk = false;
    (globalThis as { fetch: unknown }).fetch = function (this: unknown) {
      receiverOk = this === globalThis;
      if (!receiverOk) throw new TypeError('Failed to execute \'fetch\' on \'Window\': Illegal invocation');
      return Promise.resolve(fakeResponse({ bodyText: '[1]', url: 'https://api.test/x' }));
    };
    try {
      const result = await executeApiImport({ url: 'https://api.test/x' });
      expect(result.totalRecords).toBe(1);
      expect(receiverOk).toBe(true);
    } finally {
      (globalThis as { fetch: unknown }).fetch = original;
    }
  });
});

describe('executeApiImport — success paths', () => {
  it('single GET: auth header sent, records counted via recordsPath, progress reported', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      fakeResponse({ bodyText: JSON.stringify({ data: [{ id: 1 }, { id: 2 }] }), url: 'https://api.test/items' }),
    );
    const progress: Array<{ done: number; total: number }> = [];
    const result = await executeApiImport(
      {
        url: 'https://api.test/items',
        recordsPath: 'data',
        auth: { kind: 'bearer', token: 'sekret123' },
      },
      { onProgress: (p) => progress.push(p) },
      { fetchImpl },
    );
    expect(result.pages).toHaveLength(1);
    expect(result.totalRecords).toBe(2);
    expect(result.origin).toBe('https://api.test');
    expect(result.warned).toBe(false);
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer sekret123');
    expect(progress[0]?.done).toBe(2);
  });

  it('page pagination: follows until short page, bodies in order', async () => {
    const pages = [JSON.stringify({ items: [1, 2] }), JSON.stringify({ items: [3, 4] }), JSON.stringify({ items: [5] })];
    const { fetchImpl, calls } = fakeFetch((_c, n) => fakeResponse({ bodyText: pages[n - 1]!, url: 'https://api.test/x' }));
    const result = await executeApiImport(
      {
        url: 'https://api.test/x',
        recordsPath: 'items',
        pagination: { kind: 'page', pageParam: 'page', pageSize: 2 },
      },
      undefined,
      { fetchImpl },
    );
    expect(result.pages.map((p) => p.recordsCount)).toEqual([2, 2, 1]);
    expect(result.totalRecords).toBe(5);
    expect(calls).toHaveLength(3);
    expect(new URL(calls[2]!.url).searchParams.get('page')).toBe('3');
  });

  it('cursor pagination follows body cursor then terminates', async () => {
    const bodies = [
      JSON.stringify({ items: [1], meta: { next: 'c2' } }),
      JSON.stringify({ items: [2], meta: { next: null } }),
    ];
    const { fetchImpl, calls } = fakeFetch((_c, n) => fakeResponse({ bodyText: bodies[n - 1]!, url: 'https://api.test/x' }));
    const result = await executeApiImport(
      {
        url: 'https://api.test/x',
        recordsPath: 'items',
        pagination: { kind: 'cursor', cursorParam: 'after', cursorPath: 'meta.next' },
      },
      undefined,
      { fetchImpl },
    );
    expect(result.totalRecords).toBe(2);
    expect(new URL(calls[1]!.url).searchParams.get('after')).toBe('c2');
  });

  it('next-link header is followed', async () => {
    const { fetchImpl, calls } = fakeFetch((_c, n) =>
      n === 1
        ? fakeResponse({
            bodyText: '[1]',
            url: 'https://api.test/x',
            headers: { link: '<https://api.test/x?p=2>; rel="next"' },
          })
        : fakeResponse({ bodyText: '[2]', url: 'https://api.test/x?p=2' }),
    );
    const result = await executeApiImport(
      { url: 'https://api.test/x', pagination: { kind: 'next-link' } },
      undefined,
      { fetchImpl },
    );
    expect(result.totalRecords).toBe(2);
    expect(calls[1]?.url).toBe('https://api.test/x?p=2');
  });

  it('warnRecords flag flips above threshold', async () => {
    const { fetchImpl } = fakeFetch(() => fakeResponse({ bodyText: '[1,2,3]', url: 'https://api.test/x' }));
    const result = await executeApiImport(
      { url: 'https://api.test/x', limits: { warnRecords: 2 } },
      undefined,
      { fetchImpl },
    );
    expect(result.warned).toBe(true);
  });
});

describe('executeApiImport — origin & redirect enforcement (ADR-0002)', () => {
  it('expectedOrigin mismatch refuses before any fetch', async () => {
    const { fetchImpl, calls } = fakeFetch(() => fakeResponse({ bodyText: '[]' }));
    await expectKind(
      executeApiImport(
        { url: 'https://api.test/x', expectedOrigin: 'https://other.test' },
        undefined,
        { fetchImpl },
      ),
      'origin-not-confirmed',
    );
    expect(calls).toHaveLength(0);
  });

  it('redirect to a different origin aborts before body import', async () => {
    const { fetchImpl } = fakeFetch(() =>
      fakeResponse({ bodyText: '{"ok":true}', url: 'https://evil.test/steal' }),
    );
    await expectKind(
      executeApiImport({ url: 'https://api.test/x' }, undefined, { fetchImpl }),
      'origin-changed',
    );
  });

  it('next-link to a different origin aborts before following', async () => {
    const { fetchImpl, calls } = fakeFetch((_c, n) =>
      n === 1
        ? fakeResponse({
            bodyText: '[1]',
            url: 'https://api.test/x',
            headers: { link: '<https://evil.test/x>; rel="next"' },
          })
        : fakeResponse({ bodyText: '[2]', url: 'https://evil.test/x' }),
    );
    await expectKind(
      executeApiImport({ url: 'https://api.test/x', pagination: { kind: 'next-link' } }, undefined, { fetchImpl }),
      'origin-changed',
    );
    expect(calls).toHaveLength(1);
  });
});

describe('executeApiImport — HTTP errors, retry, redaction', () => {
  it('404 becomes http-status with redacted excerpt', async () => {
    const { fetchImpl } = fakeFetch(() =>
      fakeResponse({ status: 404, bodyText: 'not found for token sekret123', url: 'https://api.test/x' }),
    );
    const err = await expectKind(
      executeApiImport(
        { url: 'https://api.test/x', auth: { kind: 'bearer', token: 'sekret123' } },
        undefined,
        { fetchImpl },
      ),
      'http-status',
    );
    expect(err.status).toBe(404);
    expect(err.excerpt).toContain('***');
    expect(err.excerpt).not.toContain('sekret123');
    expect(err.message).not.toContain('sekret123');
  });

  it('429 with Retry-After retries then succeeds (sleep injected)', async () => {
    const sleeps: number[] = [];
    const { fetchImpl, calls } = fakeFetch((_c, n) =>
      n < 3
        ? fakeResponse({ status: 429, headers: { 'retry-after': '0' }, bodyText: 'slow down', url: 'https://api.test/x' })
        : fakeResponse({ bodyText: '[1]', url: 'https://api.test/x' }),
    );
    const result = await executeApiImport(
      { url: 'https://api.test/x' },
      undefined,
      { fetchImpl, sleepImpl: async (ms) => { sleeps.push(ms); } },
    );
    expect(result.totalRecords).toBe(1);
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([0, 0]);
  });

  it('429 exhaustion throws rate-limited', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      fakeResponse({ status: 429, headers: { 'retry-after': '0' }, bodyText: 'slow', url: 'https://api.test/x' }),
    );
    const err = await expectKind(
      executeApiImport(
        { url: 'https://api.test/x', limits: { maxRetries: 1 } },
        undefined,
        { fetchImpl, sleepImpl: async () => undefined },
      ),
      'rate-limited',
    );
    expect(err.status).toBe(429);
    expect(calls).toHaveLength(2); // initial + 1 retry
  });

  it('network TypeError maps to network kind without leaking secrets', async () => {
    const fetchImpl = async () => {
      throw new TypeError('Failed to fetch');
    };
    const err = await expectKind(
      executeApiImport(
        { url: 'https://api.test/x', auth: { kind: 'bearer', token: 'sekret123' } },
        undefined,
        { fetchImpl: fetchImpl as never },
      ),
      'network',
    );
    expect(err.message).not.toContain('sekret123');
  });

  it('invalid JSON body → invalid-json', async () => {
    const { fetchImpl } = fakeFetch(() => fakeResponse({ bodyText: '<html>oops</html>', url: 'https://api.test/x' }));
    await expectKind(executeApiImport({ url: 'https://api.test/x' }, undefined, { fetchImpl }), 'invalid-json');
  });

  it('POST sends JSON body with content type and imports the response (Fase E)', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      fakeResponse({ bodyText: '[{"id":1}]', url: 'https://api.test/search' }),
    );
    const result = await executeApiImport(
      { url: 'https://api.test/search', method: 'POST', bodyJson: { q: 'x', paginate: false } },
      undefined,
      { fetchImpl },
    );
    expect(result.totalRecords).toBe(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toBe('{"q":"x","paginate":false}');
    expect(calls[0]?.headers.get('content-type')).toBe('application/json');
  });

  it('POST is never retried on 429 (no idempotency guarantee)', async () => {
    const sleeps: number[] = [];
    const { fetchImpl, calls } = fakeFetch(() =>
      fakeResponse({ status: 429, headers: { 'retry-after': '0' }, bodyText: 'slow', url: 'https://api.test/search' }),
    );
    const err = await expectKind(
      executeApiImport(
        { url: 'https://api.test/search', method: 'POST', bodyJson: { q: 'x' } },
        undefined,
        {
          fetchImpl,
          sleepImpl: async (ms) => {
            sleeps.push(ms);
          },
        },
      ),
      'rate-limited',
    );
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    expect(err.message).toContain('never retried');
  });

  it('assertBodyWithinCap rejects oversized bodies (small-cap seam)', async () => {
    const { assertBodyWithinCap } = await import('./execute.js');
    expect(() => assertBodyWithinCap('12345', 10)).not.toThrow();
    expect(() => assertBodyWithinCap('12345678901', 10)).toThrowError(
      expect.objectContaining({ kind: 'invalid-config' }),
    );
    expect(() => assertBodyWithinCap(undefined, 10)).not.toThrow();
  });
});

describe('executeApiImport — caps & loops (ADR-0007)', () => {
  it('record cap: 250001 records in one page aborts', async () => {
    const big = JSON.stringify(Array.from({ length: 250_001 }, (_, i) => i));
    const { fetchImpl } = fakeFetch(() => fakeResponse({ bodyText: big, url: 'https://api.test/x' }));
    await expectKind(executeApiImport({ url: 'https://api.test/x' }, undefined, { fetchImpl }), 'too-many-records');
  });

  it('page cap: maxPages override stops pagination', async () => {
    const { fetchImpl, calls } = fakeFetch((_c, n) =>
      fakeResponse({ bodyText: JSON.stringify([{ n }]), url: 'https://api.test/x' }),
    );
    await expectKind(
      executeApiImport(
        {
          url: 'https://api.test/x',
          pagination: { kind: 'page', pageParam: 'page', pageSize: 1 },
          limits: { maxPages: 2 },
        },
        undefined,
        { fetchImpl },
      ),
      'too-many-pages',
    );
    expect(calls).toHaveLength(2);
  });

  it('pagination loop (next-link ping-pong) is detected', async () => {
    const byUrl = new Map<string, string>([
      ['https://api.test/a', '<https://api.test/b>; rel="next"'],
      ['https://api.test/b', '<https://api.test/a>; rel="next"'],
    ]);
    const { fetchImpl } = fakeFetch((c) =>
      fakeResponse({
        bodyText: '[1]',
        url: c.url,
        headers: { link: byUrl.get(c.url) ?? '' },
      }),
    );
    await expectKind(
      executeApiImport(
        { url: 'https://api.test/a', pagination: { kind: 'next-link' } },
        undefined,
        { fetchImpl },
      ),
      'pagination-loop',
    );
  });

  it('content-length over cap refuses before reading the stream', async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(enc.encode('x'));
        return Promise.resolve();
      },
    });
    const res: ApiFetchResponseLike = {
      status: 200,
      url: 'https://api.test/x',
      headers: { get: (n) => (n.toLowerCase() === 'content-length' ? '999999999' : null) },
      body,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
    // Stream machinery may pull asynchronously after construction;
    // flush first, then count only pulls caused by readBodyWithCap.
    await new Promise((r) => setTimeout(r, 0));
    pulls = 0;
    await expectKind(
      readBodyWithCap(res, { maxResponseBytes: 10, maxTotalRemaining: 1000 }),
      'response-too-large',
    );
    expect(pulls).toBe(0);
  });

  it('lying content-length: stream counting still enforces the cap', async () => {
    const res = fakeResponse({
      chunks: ['123456', '789012'],
      headers: { 'content-length': '2' },
      url: 'https://api.test/x',
    });
    await expectKind(
      readBodyWithCap(res, { maxResponseBytes: 10, maxTotalRemaining: 1000 }),
      'response-too-large',
    );
  });

  it('total budget across pages: second page exceeding remaining total aborts', async () => {
    const { fetchImpl } = fakeFetch((_c, n) =>
      fakeResponse({
        bodyText: n === 1 ? '[1]' : '[2,3]',
        url: 'https://api.test/x',
        headers: { link: n === 1 ? '<https://api.test/x?p=2>; rel="next"' : '' },
      }),
    );
    // maxTotalBytes is a hard cap (not overridable); exercise the seam instead.
    const first = await readBodyWithCap(fakeResponse({ chunks: ['12345'] }), {
      maxResponseBytes: 100,
      maxTotalRemaining: 8,
    });
    expect(first.byteLength).toBe(5);
    await expectKind(
      readBodyWithCap(fakeResponse({ chunks: ['12345'] }), {
        maxResponseBytes: 100,
        maxTotalRemaining: 8 - first.byteLength,
      }),
      'total-too-large',
    );
    void fetchImpl;
  });
});

describe('executeApiImport — cancellation & timeout', () => {
  it('pre-aborted signal cancels before fetch', async () => {
    const { fetchImpl, calls } = fakeFetch(() => fakeResponse({ bodyText: '[]' }));
    const ctl = new AbortController();
    ctl.abort();
    await expectKind(
      executeApiImport({ url: 'https://api.test/x' }, { signal: ctl.signal }, { fetchImpl }),
      'cancelled',
    );
    expect(calls).toHaveLength(0);
  });

  it('cancel during retry backoff aborts promptly', async () => {
    vi.useFakeTimers();
    const { fetchImpl } = fakeFetch(() =>
      fakeResponse({ status: 429, headers: { 'retry-after': '30' }, bodyText: 'slow', url: 'https://api.test/x' }),
    );
    const ctl = new AbortController();
    const promise = executeApiImport({ url: 'https://api.test/x' }, { signal: ctl.signal }, { fetchImpl });
    const assertion = expectKind(promise, 'cancelled');
    await vi.advanceTimersByTimeAsync(50);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(50);
    await assertion;
  });

  it('trickling body hits the timeout instead of hanging (M1 regression)', async () => {
    vi.useFakeTimers();
    let pulls = 0;
    const trickleBody = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        if (pulls === 1) {
          controller.enqueue(enc.encode('{"partial":'));
          return Promise.resolve();
        }
        // Never enqueues again and never closes: a headers-then-trickle server.
        return new Promise<void>(() => undefined);
      },
    });
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      url: 'https://api.test/x',
      headers: { get: () => null },
      body: trickleBody,
      arrayBuffer: async () => new ArrayBuffer(0),
    }));
    const promise = executeApiImport(
      { url: 'https://api.test/x', limits: { timeoutMs: 5000 } },
      undefined,
      { fetchImpl },
    );
    const assertion = expectKind(promise, 'timeout');
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(pulls).toBeGreaterThan(0);
  });

  it('first-record loop detection aborts repeated pages', async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      fakeResponse({ bodyText: JSON.stringify([{ id: 1 }]), url: 'https://api.test/x' }),
    );
    await expectKind(
      executeApiImport(
        {
          url: 'https://api.test/x',
          pagination: { kind: 'page', pageParam: 'page', pageSize: 1 },
        },
        undefined,
        { fetchImpl },
      ),
      'pagination-loop',
    );
    expect(calls).toHaveLength(3);
  });

  it('timeout aborts a hanging request with kind timeout', async () => {
    vi.useFakeTimers();
    const hanging = (_url: string, init: { signal: AbortSignal }) =>
      new Promise<ApiFetchResponseLike>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('AbortError')), { once: true });
      });
    const promise = executeApiImport(
      { url: 'https://api.test/x', limits: { timeoutMs: 5000 } },
      undefined,
      { fetchImpl: hanging as never },
    );
    const assertion = expectKind(promise, 'timeout');
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
  });
});

describe('executeApiImport — performance spot-check (Fase G)', () => {
  it('250k-record single page fetches+parses within a sanity bound', async () => {
    const body = JSON.stringify(Array.from({ length: 250_000 }, (_, i) => ({ id: i, name: `row-${i}` })));
    const { fetchImpl } = fakeFetch(() => fakeResponse({ bodyText: body, url: 'https://api.test/x' }));
    const t0 = Date.now();
    const result = await executeApiImport({ url: 'https://api.test/x' }, undefined, { fetchImpl });
    const elapsed = Date.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[api-executor 250k] ${elapsed}ms`);
    expect(result.totalRecords).toBe(250_000);
    expect(elapsed).toBeLessThan(15_000);
  });
});
