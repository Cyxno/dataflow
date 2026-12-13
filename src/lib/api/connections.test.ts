import { beforeEach, describe, expect, it } from 'vitest';
import {
  addApiConnection,
  createApiConnection,
  loadApiConnections,
  parseStoredApiConnections,
  removeApiConnection,
  renameApiConnection,
  SECRET_QUERY_PARAM_RE,
  toExecutorConfig,
  touchApiConnection,
  upsertApiConnection,
  validateApiConnection,
  type ApiConnectionInput,
} from './connections.js';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const baseInput: ApiConnectionInput = {
  name: 'Orders API',
  url: 'https://api.test/v1/orders',
  method: 'GET',
  query: { page_size: '50' },
  headers: [{ name: 'X-Trace', kind: 'literal', value: 'abc' }],
  auth: { kind: 'bearer' },
};

describe('validateApiConnection', () => {
  it('accepts a clean config and normalizes the URL (fragment stripped)', () => {
    const r = validateApiConnection({ ...baseInput, url: 'https://api.test/v1/orders#frag' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.url).toBe('https://api.test/v1/orders');
  });

  it('rejects secret-shaped query params in URL and config query', () => {
    const inUrl = validateApiConnection({ ...baseInput, url: 'https://api.test/x?api_key=sekret' });
    expect(inUrl.ok).toBe(false);
    if (!inUrl.ok) expect(inUrl.errors.join(' ')).toContain('api_key');
    const inQuery = validateApiConnection({ ...baseInput, query: { Token: 'abc' } });
    expect(inQuery.ok).toBe(false);
    const benign = validateApiConnection({ ...baseInput, query: { page_size: '10', filter: 'open' } });
    expect(benign.ok).toBe(true);
  });

  it('secret-shape regex is case-insensitive substring (fail-closed direction)', () => {
    expect(SECRET_QUERY_PARAM_RE.test('API_KEY')).toBe(true);
    expect(SECRET_QUERY_PARAM_RE.test('access_token')).toBe(true);
    expect(SECRET_QUERY_PARAM_RE.test('page_size')).toBe(false);
  });

  it('rejects userinfo URLs, insecure http, bad headers, bad pagination, bad limits', () => {
    expect(validateApiConnection({ ...baseInput, url: 'https://u:p@api.test/x' }).ok).toBe(false);
    expect(validateApiConnection({ ...baseInput, url: 'http://192.168.1.9/x' }).ok).toBe(false);
    expect(
      validateApiConnection({ ...baseInput, headers: [{ name: 'Bad Name', kind: 'literal', value: 'v' }] }).ok,
    ).toBe(false);
    expect(
      validateApiConnection({ ...baseInput, pagination: { kind: 'offset', offsetParam: 'o' } as never }).ok,
    ).toBe(false);
    expect(
      validateApiConnection({ ...baseInput, limits: { maxPages: 9999 } }).ok,
    ).toBe(false);
  });

  it('drops secret header values at validation time', () => {
    const r = validateApiConnection({
      ...baseInput,
      headers: [{ name: 'X-Sig', kind: 'secret', value: 'do-not-store' }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.headers).toEqual([{ name: 'X-Sig', kind: 'secret' }]);
      expect(JSON.stringify(r.value)).not.toContain('do-not-store');
    }
  });
});

describe('connection storage round-trip (secrets never persisted)', () => {
  it('add/load round-trips; stored JSON contains no secret material', () => {
    const conn = createApiConnection({
      ...baseInput,
      headers: [{ name: 'X-Sig', kind: 'secret' }],
    });
    const list = addApiConnection([], conn);
    expect(list).toHaveLength(1);
    const raw = store.get('sheetslicer-api-connections-v1') ?? '';
    expect(raw).toContain('Orders API');
    expect(loadApiConnections()).toHaveLength(1);
    expect(loadApiConnections()[0]?.headers).toContainEqual({ name: 'X-Sig', kind: 'secret' });
  });

  it('load strips secret values smuggled into stored JSON', () => {
    store.set(
      'sheetslicer-api-connections-v1',
      JSON.stringify([
        {
          id: 'c1',
          name: 'Smuggled',
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          url: 'https://api.test/x',
          method: 'GET',
          query: {},
          headers: [{ name: 'X-Sig', kind: 'secret', value: 'leaked-secret' }],
          auth: { kind: 'none' },
        },
      ]),
    );
    const loaded = loadApiConnections();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.headers).toEqual([{ name: 'X-Sig', kind: 'secret' }]);
    expect(JSON.stringify(loaded)).not.toContain('leaked-secret');
  });

  it('tolerant load: corrupt JSON, mixed entries, future version dropped', () => {
    expect(parseStoredApiConnections('{nope')).toEqual([]);
    expect(parseStoredApiConnections(null)).toEqual([]);
    const mixed = parseStoredApiConnections(
      JSON.stringify([
        { junk: true },
        {
          id: 'ok1',
          name: 'Good',
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          url: 'https://api.test/good',
          method: 'GET',
          query: {},
          headers: [],
          auth: { kind: 'none' },
        },
        {
          id: 'future',
          name: 'Future',
          version: 99,
          createdAt: 1,
          updatedAt: 1,
          url: 'https://api.test/future',
          method: 'GET',
          query: {},
          headers: [],
          auth: { kind: 'none' },
        },
      ]),
    );
    expect(mixed.map((c) => c.id)).toEqual(['ok1']);
  });

  it('rename/remove persist', () => {
    const conn = createApiConnection(baseInput);
    let list = addApiConnection([], conn);
    list = renameApiConnection(list, conn.id, 'Renamed');
    expect(loadApiConnections()[0]?.name).toBe('Renamed');
    list = removeApiConnection(list, conn.id);
    expect(list).toEqual([]);
    expect(loadApiConnections()).toEqual([]);
  });
});

describe('auth-object allowlist projection (Fase E §4)', () => {
  it('rejects smuggled secret fields on the auth object (fail-loud, not stripped)', () => {
    const smuggled = validateApiConnection({
      ...baseInput,
      auth: { kind: 'bearer', token: 'leak-me' } as never,
    });
    expect(smuggled.ok).toBe(false);
    if (!smuggled.ok) expect(smuggled.errors.join(' ')).toContain('token');
    const nested = validateApiConnection({
      ...baseInput,
      auth: { kind: 'basic', username: 'u', password: 'leak-me' } as never,
    });
    expect(nested.ok).toBe(false);
    const extraKey = validateApiConnection({
      ...baseInput,
      auth: { kind: 'api-key', header: 'X-Key', value: 'leak-me' } as never,
    });
    expect(extraKey.ok).toBe(false);
  });

  it('persist path drops entries whose auth object carries extra fields', () => {
    const bad = createApiConnection({
      ...baseInput,
      auth: { kind: 'bearer', token: 'sentinel-auth' } as never,
    });
    const list = addApiConnection([], bad);
    expect(list).toEqual([]);
    expect(store.get('sheetslicer-api-connections-v1') ?? '').not.toContain('sentinel-auth');
    expect(loadApiConnections()).toEqual([]);
  });

  it('limits projection keeps only known keys', () => {
    const r = validateApiConnection({
      ...baseInput,
      limits: { timeoutMs: 5000, evil: 'x' } as never,
    });
    // resolveApiLimits tolerates unknown keys; projection must drop them.
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.limits).toEqual({ timeoutMs: 5000 });
      expect(JSON.stringify(r.value)).not.toContain('evil');
    }
  });

  it('api-key header name is validated in projection', () => {
    const r = validateApiConnection({
      ...baseInput,
      auth: { kind: 'api-key', header: 'Bad Header' },
    });
    expect(r.ok).toBe(false);
  });
});

describe('Fase F schema extensions (import options + last-fetch)', () => {
  it('round-trips rootPath/arrayHandling/separator/lastFetch through save+load', () => {
    const conn = createApiConnection({
      ...baseInput,
      rootPath: 'data',
      arrayHandling: 'expand-safe',
      separator: '/',
      lastFetchAt: 1700000000000,
      lastFetchOk: true,
    });
    addApiConnection([], conn);
    const loaded = loadApiConnections();
    expect(loaded[0]).toMatchObject({
      rootPath: 'data',
      arrayHandling: 'expand-safe',
      separator: '/',
      lastFetchAt: 1700000000000,
      lastFetchOk: true,
    });
  });

  it('touchApiConnection stamps outcome and persists through projection', async () => {
    const conn = createApiConnection(baseInput);
    let list = addApiConnection([], conn);
    list = touchApiConnection(list, conn.id, false, 1700000001000);
    expect(list[0]?.lastFetchOk).toBe(false);
    expect(list[0]?.lastFetchAt).toBe(1700000001000);
    expect(loadApiConnections()[0]?.lastFetchAt).toBe(1700000001000);
  });

  it('malformed optional fields drop field-wise, entry survives load', () => {
    const parsed = parseStoredApiConnections(
      JSON.stringify([
        {
          id: 'x1',
          name: 'Partial',
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          url: 'https://api.test/x',
          method: 'GET',
          query: {},
          headers: [],
          auth: { kind: 'none' },
          rootPath: 42,
          arrayHandling: 'bogus',
          separator: 'too-long',
          lastFetchAt: -9,
          lastFetchOk: 'yes',
        },
      ]),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.rootPath).toBeUndefined();
    expect(parsed[0]?.arrayHandling).toBeUndefined();
    expect(parsed[0]?.separator).toBeUndefined();
    expect(parsed[0]?.lastFetchAt).toBeUndefined();
    expect(parsed[0]?.lastFetchOk).toBeUndefined();
  });

  it('upsert replaces by id and adds when absent', () => {
    const conn = createApiConnection(baseInput);
    let list = addApiConnection([], conn);
    list = upsertApiConnection(list, { ...conn, name: 'Updated' });
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe('Updated');
    list = upsertApiConnection(list, createApiConnection({ ...baseInput, name: 'Second' }));
    expect(list).toHaveLength(2);
  });
});

describe('persist-path secret projection (review M2)', () => {
  it('addApiConnection strips secret header values even when smuggled in the object', () => {
    const smuggled = createApiConnection({
      ...baseInput,
      headers: [{ name: 'X-Sig', kind: 'secret', value: 'sentinel-secret' }],
    } as never);
    const list = addApiConnection([], smuggled);
    expect(list).toHaveLength(1);
    expect(list[0]?.headers).toEqual([{ name: 'X-Sig', kind: 'secret' }]);
    expect(store.get('sheetslicer-api-connections-v1') ?? '').not.toContain('sentinel-secret');
    expect(loadApiConnections()[0]?.headers).toEqual([{ name: 'X-Sig', kind: 'secret' }]);
  });

  it('addApiConnection refuses entries with secret-shaped query params', () => {
    const bad = createApiConnection({ ...baseInput, query: { api_key: 'sentinel-2' } });
    const list = addApiConnection([], bad);
    expect(list).toEqual([]);
    expect(store.get('sheetslicer-api-connections-v1') ?? '').not.toContain('sentinel-2');
  });
});

describe('toExecutorConfig', () => {
  it('merges session secrets into bearer/api-key/basic/custom shapes', () => {
    const bearer = createApiConnection({ ...baseInput, auth: { kind: 'bearer' } });
    const cfg = toExecutorConfig(bearer, { authSecret: 'tok-1' });
    expect(cfg.auth).toEqual({ kind: 'bearer', token: 'tok-1' });

    const apikey = createApiConnection({
      ...baseInput,
      auth: { kind: 'api-key', header: 'X-Key' },
    });
    expect(toExecutorConfig(apikey, { authSecret: 'k1' }).auth).toEqual({
      kind: 'api-key',
      header: 'X-Key',
      value: 'k1',
    });

    const basic = createApiConnection({ ...baseInput, auth: { kind: 'basic', username: 'u' } });
    expect(toExecutorConfig(basic, { authSecret: 'pw' }).auth).toEqual({
      kind: 'basic',
      username: 'u',
      password: 'pw',
    });
  });

  it('secret headers take values from session map only', () => {
    const conn = createApiConnection({
      ...baseInput,
      headers: [
        { name: 'X-Sig', kind: 'secret' },
        { name: 'X-Trace', kind: 'literal', value: 'abc' },
      ],
    });
    const cfg = toExecutorConfig(conn, { headerSecrets: { 'X-Sig': 's3cr3t' } });
    expect(cfg.headers).toContainEqual({ name: 'X-Sig', value: 's3cr3t', secret: true });
    expect(cfg.headers).toContainEqual({ name: 'X-Trace', value: 'abc', secret: false });
    const bare = toExecutorConfig(conn);
    expect(bare.headers).toContainEqual({ name: 'X-Sig', value: '', secret: true });
  });
});
