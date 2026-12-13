import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * DataFlow 0.6.0 Fase D — API import flows via page.route interception.
 * No real network is touched: every API response is fulfilled locally.
 */

async function openWizardFromHome(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('home-api-source').click();
  await expect(page.getByTestId('api-url')).toBeVisible();
}

async function fillUrlAndConfirm(page: Page, url: string): Promise<void> {
  await page.getByTestId('api-url').fill(url);
  // Origin confirmation is mandatory before Fetch enables.
  await expect(page.getByTestId('api-fetch')).toBeDisabled();
  await page.getByTestId('api-origin-confirm').check();
  await expect(page.getByTestId('api-fetch')).toBeEnabled();
}

function jsonRoute(body: unknown, status = 200, headers: Record<string, string> = {}): (route: Route) => Promise<void> {
  return async (route) => {
    await route.fulfill({
      status,
      contentType: 'application/json',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  };
}

test('API import: envelope response → root choice → new workbook', async ({ page }) => {
  await page.route(/api\.test\//, jsonRoute({
    meta: { total: 2 },
    data: [
      { id: 1, name: 'Alice', user: { city: 'AMS' } },
      { id: 2, name: 'Bob', user: { city: 'RTM' } },
    ],
  }));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/people');
  await page.getByTestId('api-records-path').fill('data');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 2 records')).toBeVisible();
  // Preview shows flattened nested column + rows.
  await expect(page.getByText('user.city').first()).toBeVisible();
  await expect(page.getByText('AMS').first()).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Alice', { exact: true })).toBeVisible();
  await expect(page.getByText('AMS', { exact: true })).toBeVisible();
});

test('API import: top-level array response', async ({ page }) => {
  await page.route(/api\.test\//, jsonRoute([{ id: 7, label: 'seven' }]));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/array');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('seven', { exact: true })).toBeVisible();
});

test('API import: page-based pagination across 3 pages', async ({ page }) => {
  const pages: Record<string, unknown> = {
    '1': { items: [{ id: 1 }, { id: 2 }] },
    '2': { items: [{ id: 3 }, { id: 4 }] },
    '3': { items: [{ id: 5 }] },
  };
  await page.route(/api\.test\//, async (route) => {
    const pageNum = new URL(route.request().url()).searchParams.get('page') ?? '1';
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(pages[pageNum] ?? { items: [] }),
    });
  });
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/items');
  await page.getByTestId('api-records-path').fill('items');
  await page.getByTestId('api-pagination-kind').selectOption('page');
  await page.getByTestId('api-page-size').fill('2');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 5 records')).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('5', { exact: true }).first()).toBeVisible();
});

test('API import: appends sheets to the open workbook (editor entry)', async ({ page }) => {
  await page.route(/api\.test\//, jsonRoute([{ id: 1, city: 'AMS' }]));
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-api').click();
  await fillUrlAndConfirm(page, 'https://api.test/cities');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('AMS', { exact: true })).toBeVisible();
  // Original sample sheet is still present as a tab.
  await expect(page.getByText('Sample orders').first()).toBeVisible();
});

test('API import: HTTP error shows status and imports nothing', async ({ page }) => {
  await page.route(/api\.test\//, jsonRoute({ error: 'nope' }, 404));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/missing');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByRole('alert')).toContainText('HTTP 404');
  await expect(page.getByTestId('data-table')).toHaveCount(0);
});

test('API import: cancel during fetch imports nothing', async ({ page }) => {
  await page.route(/api\.test\//, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.fulfill({ contentType: 'application/json', body: '[]' }).catch(() => undefined);
  });
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/slow');
  await page.getByTestId('api-fetch').click();
  await page.getByTestId('api-cancel-fetch').click();
  await expect(page.getByRole('alert')).toContainText('cancelled');
  await expect(page.getByTestId('data-table')).toHaveCount(0);
});

test('API import: oversized Content-Length is refused before import', async ({ page }) => {
  await page.route(
    /api\.test\//,
    jsonRoute('[{"id":1}]', 200, { 'content-length': '999999999' }),
  );
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/huge');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByRole('alert')).toContainText('size limit');
  await expect(page.getByTestId('data-table')).toHaveCount(0);
});

test('API import: failed fetch from editor leaves workbook untouched', async ({ page }) => {
  await page.route(/api\.test\//, jsonRoute({ error: 'boom' }, 500));
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-api').click();
  await fillUrlAndConfirm(page, 'https://api.test/broken');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByRole('alert')).toContainText('HTTP 500');
  // Back out to the editor: sample data still intact, no new sheet.
  await page.getByRole('button', { name: 'Back to connection' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Wireless Mouse', { exact: true }).first()).toBeVisible();
});

test('API import: insecure http URL is rejected in the form', async ({ page }) => {
  await openWizardFromHome(page);
  await page.getByTestId('api-url').fill('http://192.168.1.50/api/items');
  await expect(page.getByRole('alert')).toContainText('Only HTTPS');
  await expect(page.getByTestId('api-fetch')).toBeDisabled();
});

/* ------------------------------------------------------------------ */
/* Fase E: authentication, POST, secret lifecycle                      */
/* ------------------------------------------------------------------ */

const SENTINEL = 'sentinel-secret-7f3a';

interface CapturedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

async function captureRoute(
  page: Page,
  respond: (url: string) => { status?: number; body: string; headers?: Record<string, string> },
): Promise<CapturedRequest[]> {
  const captured: CapturedRequest[] = [];
  await page.route(/api\.test\//, async (route) => {
    const req = route.request();
    captured.push({
      method: req.method(),
      url: req.url(),
      headers: req.headers(),
      body: req.postData(),
    });
    const r = respond(req.url());
    await route.fulfill({
      status: r.status ?? 200,
      contentType: 'application/json',
      headers: r.headers ?? {},
      body: r.body,
    });
  });
  return captured;
}

async function expectNoSentinelInStorage(page: Page, sentinel: string): Promise<void> {
  const dump = await page.evaluate(async (s) => {
    const ls = Object.values(localStorage).join(' ');
    const dbs = (await indexedDB.databases()).map((d) => d.name);
    let records = '';
    if (dbs.length > 0) {
      records = await new Promise<string>((resolve) => {
        const req = indexedDB.open('sheetslicer', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('projects', 'readonly');
          const getAll = tx.objectStore('projects').getAll();
          getAll.onsuccess = () => resolve(JSON.stringify(getAll.result));
          getAll.onerror = () => resolve('');
        };
        req.onerror = () => resolve('');
      });
    }
    return { ls, records, dbs };
  }, sentinel);
  expect(dump.ls).not.toContain(sentinel);
  expect(dump.records).not.toContain(sentinel);
  expect(dump.dbs.every((n) => n === 'sheetslicer')).toBe(true);
  expect(dump.dbs.length).toBeLessThanOrEqual(1);
}

test('API auth: bearer token is sent as header and never persisted', async ({ page }) => {
  const captured = await captureRoute(page, () => ({ body: '[{"id":1}]' }));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/secure');
  await page.getByTestId('api-auth-kind').selectOption('bearer');
  await page.getByTestId('api-auth-token').fill(SENTINEL);
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  expect(captured[0]?.headers.authorization).toBe(`Bearer ${SENTINEL}`);
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expectNoSentinelInStorage(page, SENTINEL);
  // Reopen the wizard: secret fields are empty again (memory-only).
  await page.getByRole('button', { name: 'New file' }).click();
  await page.getByTestId('home-api-source').click();
  await page.getByTestId('api-auth-kind').selectOption('bearer');
  await expect(page.getByTestId('api-auth-token')).toHaveValue('');
});

test('API auth: api-key and basic presets build correct headers', async ({ page }) => {
  const captured = await captureRoute(page, () => ({ body: '[]' }));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/keyed');
  await page.getByTestId('api-auth-kind').selectOption('api-key');
  await page.getByTestId('api-auth-key-value').fill(SENTINEL);
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 0 records')).toBeVisible();
  expect(captured[0]?.headers['x-api-key']).toBe(SENTINEL);
  // Back to the connection step via the step pill.
  await page.getByRole('button', { name: 'Connection', exact: true }).click();
  await page.getByTestId('api-auth-kind').selectOption('basic');
  await page.getByTestId('api-auth-username').fill('alice');
  await page.getByTestId('api-auth-password').fill('wonderland-pw');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 0 records')).toBeVisible();
  const basic = captured[captured.length - 1]?.headers.authorization ?? '';
  expect(atob(basic.replace('Basic ', ''))).toBe('alice:wonderland-pw');
  await expectNoSentinelInStorage(page, SENTINEL);
  await expectNoSentinelInStorage(page, 'wonderland-pw');
});

test('API auth: custom secret header is sent but never stored', async ({ page }) => {
  const captured = await captureRoute(page, () => ({ body: '[]' }));
  await openWizardFromHome(page);
  await fillUrlAndConfirm(page, 'https://api.test/custom');
  await page.getByTestId('api-auth-kind').selectOption('custom');
  const headersGroup = page.getByRole('group', { name: 'Headers (non-secret)' });
  await headersGroup.getByLabel('Header name').fill('X-Signature');
  await headersGroup.getByLabel('Value', { exact: true }).fill(SENTINEL);
  await page.getByLabel('Secret value').check();
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 0 records')).toBeVisible();
  expect(captured[0]?.headers['x-signature']).toBe(SENTINEL);
  await expectNoSentinelInStorage(page, SENTINEL);
});

test('API POST: requires confirmation, sends JSON body, imports response', async ({ page }) => {
  const captured = await captureRoute(page, () => ({ body: '[{"id":9}]' }));
  await openWizardFromHome(page);
  await page.getByTestId('api-method').selectOption('POST');
  await page.getByTestId('api-url').fill('https://api.test/search');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-body').fill('{"q":"term"}');
  // POST confirmation gate: fetch stays disabled until checked.
  await expect(page.getByTestId('api-fetch')).toBeDisabled();
  await page.getByTestId('api-post-confirm').check();
  await expect(page.getByTestId('api-fetch')).toBeEnabled();
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  expect(captured[0]?.method).toBe('POST');
  expect(captured[0]?.body).toContain('"q":"term"');
  expect(captured[0]?.headers['content-type']).toContain('application/json');
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('9', { exact: true }).first()).toBeVisible();
});

test('API POST: invalid JSON body is rejected inline before fetch', async ({ page }) => {
  const captured = await captureRoute(page, () => ({ body: '[]' }));
  await openWizardFromHome(page);
  await page.getByTestId('api-method').selectOption('POST');
  await page.getByTestId('api-url').fill('https://api.test/search');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-body').fill('{not json');
  await page.getByTestId('api-post-confirm').check();
  await expect(page.getByRole('alert')).toContainText('not valid JSON');
  await expect(page.getByTestId('api-fetch')).toBeDisabled();
  expect(captured).toHaveLength(0);
});

test('API POST: 429 is never retried automatically', async ({ page }) => {
  const captured = await captureRoute(page, () => ({
    status: 429,
    body: 'slow down',
    headers: { 'retry-after': '0' },
  }));
  await openWizardFromHome(page);
  await page.getByTestId('api-method').selectOption('POST');
  await page.getByTestId('api-url').fill('https://api.test/search');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-body').fill('{"q":"x"}');
  await page.getByTestId('api-post-confirm').check();
  await page.getByTestId('api-fetch').click();
  await expect(page.getByRole('alert')).toContainText('never retried');
  expect(captured).toHaveLength(1);
});

test('API auth: secrets are cleared when leaving the wizard', async ({ page }) => {
  await openWizardFromHome(page);
  await page.getByTestId('api-auth-kind').selectOption('bearer');
  await page.getByTestId('api-auth-token').fill(SENTINEL);
  await page.keyboard.press('Escape');
  await page.getByTestId('home-api-source').click();
  await page.getByTestId('api-auth-kind').selectOption('bearer');
  await expect(page.getByTestId('api-auth-token')).toHaveValue('');
});
