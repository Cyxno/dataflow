import { beforeEach, describe, expect, it } from 'vitest';
import {
  addApiConnection,
  createApiConnection,
  type ApiConnection,
} from './connections.js';
import { fetchApiRecipeSheet } from './recipe-fetch.js';
import type { ApiFetchResponseLike } from './execute.js';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

function saveConn(overrides: Partial<ApiConnection> = {}): ApiConnection {
  const conn: ApiConnection = {
    id: 'conn-1',
    name: 'Orders',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    url: 'https://api.test/orders',
    method: 'GET',
    query: {},
    headers: [],
    auth: { kind: 'none' },
    recordsPath: 'data',
    ...overrides,
  };
  addApiConnection([], conn);
  return conn;
}

function fakeFetch(bodyText: string, capture?: { headers?: Headers; method?: string }) {
  return async (url: string, init: { method: string; headers: Headers }) => {
    if (capture) {
      capture.headers = init.headers;
      capture.method = init.method;
    }
    const bytes = new TextEncoder().encode(bodyText);
    return {
      status: 200,
      url,
      headers: { get: () => null },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      arrayBuffer: async () => bytes.buffer as ArrayBuffer,
    } satisfies ApiFetchResponseLike;
  };
}

describe('fetchApiRecipeSheet (ADR-0006)', () => {
  it('missing connection → missing-connection outcome (no fetch)', async () => {
    const outcome = await fetchApiRecipeSheet({ connectionId: 'nope' }, {}, undefined, {
      fetchImpl: async () => {
        throw new Error('must not be called');
      },
    });
    expect(outcome).toEqual({ ok: false, reason: 'missing-connection' });
  });

  it('POST connection → post-refused, fetch never happens', async () => {
    saveConn({ method: 'POST' });
    let called = false;
    const outcome = await fetchApiRecipeSheet({ connectionId: 'conn-1' }, {}, undefined, {
      fetchImpl: async () => {
        called = true;
        throw new Error('must not be called');
      },
    });
    expect(outcome).toEqual({ ok: false, reason: 'post-refused' });
    expect(called).toBe(false);
  });

  it('GET success: bearer secret merged at runtime, sheet parsed + provenance stamped', async () => {
    saveConn({ auth: { kind: 'bearer' } });
    const capture: { headers?: Headers } = {};
    const outcome = await fetchApiRecipeSheet(
      { connectionId: 'conn-1' },
      { authSecret: 'runtime-token' },
      undefined,
      {
        fetchImpl: fakeFetch(
          JSON.stringify({ data: [{ id: 1, city: 'AMS' }, { id: 2, city: 'RTM' }] }),
          capture,
        ) as never,
      },
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(capture.headers?.get('authorization')).toBe('Bearer runtime-token');
      expect(outcome.sheet.dataRows).toEqual([
        ['1', 'AMS'],
        ['2', 'RTM'],
      ]);
      expect(outcome.sheet.source?.apiConnectionId).toBe('conn-1');
      expect(outcome.sheet.source?.apiOrigin).toBe('https://api.test');
    }
    // Secret never persisted anywhere.
    expect(store.get('sheetslicer-api-connections-v1') ?? '').not.toContain('runtime-token');
  });

  it('unknown sheetName is a loud error, not a silent first-sheet fallback', async () => {
    saveConn({ recordsPath: '' });
    await expect(
      fetchApiRecipeSheet(
        { connectionId: 'conn-1', sheetName: 'missing' },
        {},
        undefined,
        { fetchImpl: fakeFetch(JSON.stringify({ orders: [{ id: 1 }] })) as never },
      ),
    ).rejects.toMatchObject({ kind: 'invalid-pagination' });
  });

  it('sheetName selects among multiple sheets', async () => {
    saveConn({ recordsPath: '' });
    const outcome = await fetchApiRecipeSheet(
      { connectionId: 'conn-1', sheetName: 'orders' },
      {},
      undefined,
      {
        fetchImpl: fakeFetch(
          JSON.stringify({
            orders: [{ id: 1 }],
            users: [{ name: 'x' }],
          }),
        ) as never,
      },
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.sheet.name).toBe('orders');
  });
});
