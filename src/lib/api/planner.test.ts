import { describe, expect, it } from 'vitest';
import {
  assembleHeaders,
  buildRequest,
  classifyHttpError,
  countPageRecords,
  extractRecords,
  initialPageState,
  isLoopbackHostname,
  nextPage,
  parseLinkNext,
  redactSecrets,
  resolveApiLimits,
  validateApiUrl,
} from './planner.js';
import { ApiFetchError } from './types.js';

function kindOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof ApiFetchError ? e.kind : `other:${String(e)}`;
  }
  return 'no-throw';
}

describe('validateApiUrl (ADR-0002 policy)', () => {
  it('accepts https and reports origin', () => {
    const v = validateApiUrl('https://api.example.com:8443/v1/items?x=1');
    expect(v.origin).toBe('https://api.example.com:8443');
    expect(v.isLoopback).toBe(false);
  });

  it('strips fragments', () => {
    expect(validateApiUrl('https://a.test/x#frag').url).not.toContain('#');
  });

  it('rejects http for non-loopback, allows loopback http', () => {
    expect(kindOf(() => validateApiUrl('http://192.168.1.50/api'))).toBe('insecure-url');
    expect(kindOf(() => validateApiUrl('http://example.com/api'))).toBe('insecure-url');
    expect(validateApiUrl('http://localhost:3000/api').isLoopback).toBe(true);
    expect(validateApiUrl('http://127.0.0.1:8080/api').isLoopback).toBe(true);
    expect(validateApiUrl('http://[::1]:9000/api').isLoopback).toBe(true);
  });

  it('rejects userinfo and non-http(s) schemes and garbage', () => {
    expect(kindOf(() => validateApiUrl('https://user:pass@api.test/'))).toBe('userinfo-not-allowed');
    expect(kindOf(() => validateApiUrl('ftp://api.test/'))).toBe('invalid-url');
    expect(kindOf(() => validateApiUrl('not a url'))).toBe('invalid-url');
    expect(kindOf(() => validateApiUrl(''))).toBe('invalid-url');
  });

  it('allows private/LAN hosts over https', () => {
    expect(validateApiUrl('https://192.168.1.50:8443/api').origin).toBe('https://192.168.1.50:8443');
  });

  it('isLoopbackHostname handles bracket forms', () => {
    expect(isLoopbackHostname('[::1]')).toBe(true);
    expect(isLoopbackHostname('LOCALHOST')).toBe(true);
    expect(isLoopbackHostname('localhost.evil.com')).toBe(false);
  });
});

describe('resolveApiLimits (ADR-0007)', () => {
  it('defaults match ADR-0007', () => {
    const l = resolveApiLimits();
    expect(l.maxResponseBytes).toBe(50 * 1024 * 1024);
    expect(l.maxTotalBytes).toBe(100 * 1024 * 1024);
    expect(l.maxRecords).toBe(250_000);
    expect(l.warnRecords).toBe(100_000);
    expect(l.maxPages).toBe(100);
    expect(l.timeoutMs).toBe(30_000);
    expect(l.maxRetries).toBe(3);
  });

  it('rejects raising hard caps', () => {
    expect(kindOf(() => resolveApiLimits({ maxResponseBytes: 999_999_999 }))).toBe('invalid-config');
    expect(kindOf(() => resolveApiLimits({ maxRecords: 10 }))).toBe('invalid-config');
  });

  it('validates configurable ranges fail-closed', () => {
    expect(kindOf(() => resolveApiLimits({ timeoutMs: 100 }))).toBe('invalid-config');
    expect(kindOf(() => resolveApiLimits({ timeoutMs: 999_999 }))).toBe('invalid-config');
    expect(kindOf(() => resolveApiLimits({ maxPages: 0 }))).toBe('invalid-config');
    expect(kindOf(() => resolveApiLimits({ maxPages: 501 }))).toBe('invalid-config');
    expect(kindOf(() => resolveApiLimits({ warnRecords: 999_999 }))).toBe('invalid-config');
    expect(resolveApiLimits({ timeoutMs: 5000, maxPages: 500 }).timeoutMs).toBe(5000);
  });
});

describe('assembleHeaders (ADR-0004)', () => {
  it('bearer: header + secret registration', () => {
    const { headers, secrets } = assembleHeaders({ kind: 'bearer', token: 'tok123' }, undefined);
    expect(headers).toEqual([['Authorization', 'Bearer tok123']]);
    expect(secrets).toContain('tok123');
  });

  it('api-key: configurable header name, value secret', () => {
    const { headers, secrets } = assembleHeaders(
      { kind: 'api-key', header: 'X-Api-Key', value: 'k' },
      undefined,
    );
    expect(headers).toEqual([['X-Api-Key', 'k']]);
    expect(secrets).toContain('k');
  });

  it('basic: base64 credentials registered for redaction', () => {
    const { headers, secrets } = assembleHeaders(
      { kind: 'basic', username: 'u', password: 'p@ss' },
      undefined,
    );
    const encoded = btoa('u:p@ss');
    expect(headers).toEqual([['Authorization', `Basic ${encoded}`]]);
    expect(secrets).toContain('p@ss');
    expect(secrets).toContain(encoded);
  });

  it('basic encodes UTF-8 credentials without throwing', () => {
    const { headers } = assembleHeaders(
      { kind: 'basic', username: 'usér', password: 'päss🔑' },
      undefined,
    );
    const encoded = (headers[0]?.[1] ?? '').replace('Basic ', '');
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
    expect(decoded).toBe('usér:päss🔑');
  });

  it('custom secret headers register secrets; literal do not', () => {
    const { secrets } = assembleHeaders(
      {
        kind: 'custom',
        headers: [
          { name: 'X-Trace', value: 'abc', secret: false },
          { name: 'X-Sig', value: 'shh', secret: true },
        ],
      },
      undefined,
    );
    expect(secrets).toEqual(['shh']);
  });

  it('rejects forbidden headers, bad names, CRLF values, empty secrets', () => {
    expect(kindOf(() => assembleHeaders({ kind: 'api-key', header: 'Host', value: 'x' }, undefined))).toBe('invalid-config');
    expect(kindOf(() => assembleHeaders({ kind: 'api-key', header: 'Cookie', value: 'x' }, undefined))).toBe('invalid-config');
    expect(kindOf(() => assembleHeaders({ kind: 'api-key', header: 'Bad Name', value: 'x' }, undefined))).toBe('invalid-config');
    expect(kindOf(() => assembleHeaders({ kind: 'bearer', token: 'a\r\nInjected: 1' }, undefined))).toBe('invalid-config');
    expect(kindOf(() => assembleHeaders({ kind: 'bearer', token: '  ' }, undefined))).toBe('invalid-config');
    expect(kindOf(() => assembleHeaders(undefined, [{ name: 'X-A', value: 'v\nInjected: 1', secret: false }]))).toBe('invalid-config');
  });
});

describe('redactSecrets', () => {
  it('replaces all occurrences, longest first', () => {
    expect(redactSecrets('token abc123 and abc', ['abc', 'abc123'])).toBe('token *** and ***');
    expect(redactSecrets('nothing here', ['x'])).toBe('nothing here');
    expect(redactSecrets('Bearer abc123', [])).toBe('Bearer abc123');
  });
});

describe('buildRequest', () => {
  it('merges query params; page params win on conflict', () => {
    const req = buildRequest({
      url: 'https://api.test/items?filter=open&page=99',
      query: { lang: 'en' },
      pagination: { kind: 'page', pageParam: 'page', sizeParam: 'per_page', pageSize: 50 },
    });
    const u = new URL(req.url);
    expect(u.searchParams.get('filter')).toBe('open');
    expect(u.searchParams.get('lang')).toBe('en');
    expect(u.searchParams.get('page')).toBe('1');
    expect(u.searchParams.get('per_page')).toBe('50');
    expect(req.method).toBe('GET');
  });

  it('offset and cursor params per state', () => {
    const off = buildRequest(
      { url: 'https://api.test/x', pagination: { kind: 'offset', offsetParam: 'offset', limitParam: 'limit', pageSize: 25 } },
      { page: 3, offset: 50 },
    );
    expect(new URL(off.url).searchParams.get('offset')).toBe('50');
    const cur = buildRequest(
      { url: 'https://api.test/x', pagination: { kind: 'cursor', cursorParam: 'after', cursorPath: 'next' } },
      { page: 2, offset: 0, cursor: 'abc' },
    );
    expect(new URL(cur.url).searchParams.get('after')).toBe('abc');
  });

  it('next-link state uses the absolute URL verbatim', () => {
    const req = buildRequest(
      { url: 'https://api.test/x', pagination: { kind: 'next-link' } },
      { page: 2, offset: 0, nextUrl: 'https://api.test/x?cursor=99' },
    );
    expect(req.url).toBe('https://api.test/x?cursor=99');
    expect(req.origin).toBe('https://api.test');
  });

  it('POST planner assembly: JSON body + default content type', () => {
    const req = buildRequest({
      url: 'https://api.test/search',
      method: 'POST',
      bodyJson: { q: 'x' },
    });
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"q":"x"}');
    expect(req.headers).toContainEqual(['Content-Type', 'application/json']);
  });

  it('rejects CRLF in query values', () => {
    expect(kindOf(() => buildRequest({ url: 'https://api.test/x', query: { a: 'b\nc' } }))).toBe('invalid-config');
  });
});

describe('pagination state machines', () => {
  it('page: short page terminates, full page advances', () => {
    const spec = { kind: 'page', pageParam: 'page', pageSize: 2 } as const;
    const s1 = initialPageState(spec);
    expect(s1.page).toBe(1);
    const n1 = nextPage(spec, s1, { recordsCount: 2, body: {}, linkHeader: null });
    expect(n1.done).toBe(false);
    if (!n1.done) expect(n1.state.page).toBe(2);
    expect(nextPage(spec, s1, { recordsCount: 1, body: {}, linkHeader: null }).done).toBe(true);
    expect(nextPage(spec, s1, { recordsCount: 0, body: {}, linkHeader: null }).done).toBe(true);
  });

  it('offset: advances by actual records received', () => {
    const spec = { kind: 'offset', offsetParam: 'o', limitParam: 'l', pageSize: 10 } as const;
    const n = nextPage(spec, { page: 1, offset: 0 }, { recordsCount: 10, body: {}, linkHeader: null });
    expect(n.done).toBe(false);
    if (!n.done) expect(n.state.offset).toBe(10);
    expect(nextPage(spec, { page: 1, offset: 0 }, { recordsCount: 9, body: {}, linkHeader: null }).done).toBe(true);
  });

  it('cursor: follows body cursor, terminates on missing/same', () => {
    const spec = { kind: 'cursor', cursorParam: 'after', cursorPath: 'meta.next' } as const;
    const n = nextPage(spec, initialPageState(spec), {
      recordsCount: 2,
      body: { meta: { next: 'c2' } },
      linkHeader: null,
    });
    expect(n.done).toBe(false);
    if (!n.done) expect(n.state.cursor).toBe('c2');
    expect(
      nextPage(spec, { page: 2, offset: 0, cursor: 'c2' }, { recordsCount: 1, body: { meta: { next: 'c2' } }, linkHeader: null }).done,
    ).toBe(true);
    expect(nextPage(spec, initialPageState(spec), { recordsCount: 0, body: { meta: {} }, linkHeader: null }).done).toBe(
      true,
    );
  });

  it('next-link: Link header wins, body path fallback, else done', () => {
    const spec = { kind: 'next-link', bodyNextPath: 'links.next' } as const;
    const viaHeader = nextPage(spec, initialPageState(spec), {
      recordsCount: 5,
      body: {},
      linkHeader: '<https://api.test/x?p=2>; rel="next", <https://api.test/x?p=9>; rel="last"',
    });
    expect(viaHeader.done).toBe(false);
    if (!viaHeader.done) expect(viaHeader.state.nextUrl).toBe('https://api.test/x?p=2');
    const viaBody = nextPage(spec, initialPageState(spec), {
      recordsCount: 5,
      body: { links: { next: 'https://api.test/x?p=3' } },
      linkHeader: null,
    });
    expect(viaBody.done).toBe(false);
    expect(parseLinkNext('<https://a.test/1>; rel="last"')).toBeNull();
    expect(nextPage(spec, initialPageState(spec), { recordsCount: 5, body: {}, linkHeader: null }).done).toBe(true);
  });
});

describe('records extraction + HTTP classification', () => {
  it('extractRecords walks dot paths safely', () => {
    expect(extractRecords({ data: { items: [1, 2] } }, 'data.items')).toEqual([1, 2]);
    expect(extractRecords([1, 2])).toEqual([1, 2]);
    expect(extractRecords({ data: 5 }, 'data')).toBeNull();
    expect(extractRecords({ ['__proto__']: [1] }, '__proto__')).toEqual([1]); // own prop only
    expect(countPageRecords({ items: [] }, 'items')).toBe(0);
    expect(countPageRecords({ a: 1 })).toBe(1);
    expect(countPageRecords(null)).toBe(0);
  });

  it('classifyHttpError: 429/503 rate-limited with Retry-After delta and date', () => {
    const h = (v: string | null) => ({ get: () => v });
    expect(classifyHttpError(429, h('2'), 1000)).toEqual({ kind: 'rate-limited', retryAfterMs: 2000 });
    const future = new Date(5000).toUTCString();
    expect(classifyHttpError(503, h(future), 1000).retryAfterMs).toBe(4000);
    expect(classifyHttpError(503, h('garbage'), 1000).retryAfterMs).toBeNull();
    expect(classifyHttpError(404, h('5'), 1000)).toEqual({ kind: 'http-status', retryAfterMs: null });
  });
});
