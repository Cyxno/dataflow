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

test('DIAG raw fetch via route interception', async ({ page }) => {
  const events: string[] = [];
  page.on('console', (m) => events.push(`console:${m.type()}:${m.text()}`));
  page.on('pageerror', (e) => events.push(`pageerror:${e.message}`));
  page.on('requestfailed', (r) => events.push(`requestfailed:${r.url()} ${r.failure()?.errorText}`));
  page.on('request', (r) => events.push(`request:${r.method()} ${r.url()}`));
  await page.route(/api\.test\//, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }),
  );
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch('https://api.test/x', {
        method: 'GET',
        headers: new Headers([]),
        credentials: 'omit',
        signal: ctl.signal,
      });
      const body = await r.text();
      clearTimeout(timer);
      return `status:${r.status} url:${r.url} body:${body}`;
    } catch (e) {
      clearTimeout(timer);
      return `ERR:${e instanceof Error ? `${e.name}:${e.message}` : String(e)}`;
    }
  });
  // eslint-disable-next-line no-console
  console.log('DIAG_FETCH_RESULT:', out, 'EVENTS:', events.join(' | '));
  expect(out, out).toContain('status:200');
});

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
