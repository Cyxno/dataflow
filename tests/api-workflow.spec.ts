import { expect, test, type Page } from '@playwright/test';

/**
 * DataFlow 0.6.0 Fase F — workflow integration e2e (page.route only,
 * no real network): saved sources, refresh, recipe apiFetch, joins.
 */

async function wizardImportAndSave(
  page: Page,
  url: string,
  { saveName, post = false }: { saveName?: string; post?: boolean } = {},
): Promise<void> {
  await page.goto('/');
  await page.getByTestId('home-api-source').click();
  if (post) await page.getByTestId('api-method').selectOption('POST');
  await page.getByTestId('api-url').fill(url);
  await page.getByTestId('api-origin-confirm').check();
  if (post) {
    await page.getByTestId('api-body').fill('{"q":"x"}');
    await page.getByTestId('api-post-confirm').check();
  }
  // (helper already handles POST body/confirm above)
  await page.getByTestId('api-fetch').click();
  await expect(page.getByTestId('api-continue')).toBeEnabled();
  // recordsPath for envelope APIs is set by caller before fetch when needed.
  await page.getByTestId('api-continue').click();
  if (saveName) {
    await page.getByTestId('api-conn-name').fill(saveName);
    await page.getByTestId('api-save-connection').click();
    await expect(page.getByText('Connection saved.')).toBeVisible();
  }
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
}

test('refresh: diff preview, replace is one undo step', async ({ page }) => {
  let body = JSON.stringify({ data: [{ id: 1, city: 'AMS' }] });
  await page.route(/api\.test\//, (route) =>
    route.fulfill({ contentType: 'application/json', body }),
  );
  await page.goto('/');
  await page.getByTestId('home-api-source').click();
  await page.getByTestId('api-url').fill('https://api.test/orders');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-records-path').fill('data');
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-conn-name').fill('Orders API');
  await page.getByTestId('api-save-connection').click();
  await expect(page.getByText('Connection saved.')).toBeVisible();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByText('AMS', { exact: true })).toBeVisible();

  body = JSON.stringify({ data: [{ id: 1, city: 'AMS' }, { id: 2, city: 'RTM' }] });
  await page.getByTestId('editor-refresh-api').click();
  await expect(page.getByTestId('refresh-dialog')).toBeVisible();
  await page.getByTestId('refresh-fetch').click();
  await expect(page.getByText('1 row added')).toBeVisible();
  await page.getByTestId('refresh-apply').click();
  await expect(page.getByText('RTM', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('RTM', { exact: true })).toHaveCount(0);
});

test('refresh: local edits trigger the edited-since-import warning', async ({ page }) => {
  await page.route(/api\.test\//, (route) =>
    route.fulfill({ contentType: 'application/json', body: '[{"id":1,"city":"AMS"}]' }),
  );
  await wizardImportAndSave(page, 'https://api.test/cities', { saveName: 'Cities API' });
  await expect(page.getByText('AMS', { exact: true })).toBeVisible();
  await page.getByText('AMS', { exact: true }).dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('XXX');
  await page.keyboard.press('Enter');
  await expect(page.getByText('XXX', { exact: true })).toBeVisible();
  await page.getByTestId('editor-refresh-api').click();
  await page.getByTestId('refresh-fetch').click();
  await expect(page.getByText(/edited since it was imported/)).toBeVisible();
  await page.getByTestId('refresh-apply').click();
  await expect(page.getByText('AMS', { exact: true })).toBeVisible();
  await expect(page.getByText('XXX', { exact: true })).toHaveCount(0);
});

test('refresh: POST connections are refused (GET-only refresh)', async ({ page }) => {
  await page.route(/api\.test\//, (route) =>
    route.fulfill({ contentType: 'application/json', body: '[{"id":1}]' }),
  );
  await wizardImportAndSave(page, 'https://api.test/search', { saveName: 'Search API', post: true });
  await page.getByTestId('editor-refresh-api').click();
  await expect(page.getByTestId('refresh-dialog')).toContainText('Refresh only runs GET requests');
  await expect(page.getByTestId('refresh-fetch')).toHaveCount(0);
});

test('recipe: apiFetch replaces dataset, later steps apply, preview confirms', async ({ page }) => {
  await page.route(/api\.test\//, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ name: '  Alice  ' }, { name: '  Bob  ' }]),
    }),
  );
  await wizardImportAndSave(page, 'https://api.test/people', { saveName: 'People API' });
  // Back home, open sample sheet, build a recipe: apiFetch + trim.
  await page.getByRole('button', { name: 'New file' }).click();
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByTestId('recipe-open').click();
  await page.getByTestId('recipe-new-name').fill('API tidy');
  await page.getByTestId('recipe-create').click();
  await page.getByTestId('recipe-add-step').click();
  await page.getByTestId('recipe-builder-kind').selectOption('apiFetch');
  await page.getByTestId('recipe-apifetch-conn').selectOption({ label: 'People API' });
  await page.getByTestId('recipe-save-step').click();
  await page.getByTestId('recipe-add-step').click();
  await page.getByTestId('recipe-builder-kind').selectOption('trimWhitespace');
  await page.getByTestId('recipe-save-step').click();
  await page.getByTestId('recipe-apply').click();
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  await page.getByTestId('preview-apply').click();
  await expect(page.getByText('Alice', { exact: true })).toBeVisible();
  await expect(page.getByText('Wireless Mouse', { exact: true })).toHaveCount(0);
});

test('recipe: bearer connection prompts for secret at apply time (never persisted)', async ({ page }) => {
  const SENTINEL = 'sentinel-bearer-9x';
  let authHeader: string | undefined;
  await page.route(/api\.test\//, async (route) => {
    authHeader = route.request().headers().authorization;
    await route.fulfill({ contentType: 'application/json', body: '[{"id":5}]' });
  });
  await page.goto('/');
  await page.getByTestId('home-api-source').click();
  await page.getByTestId('api-url').fill('https://api.test/secure');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-auth-kind').selectOption('bearer');
  await page.getByTestId('api-auth-token').fill(SENTINEL);
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  expect(authHeader).toBe(`Bearer ${SENTINEL}`);
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-conn-name').fill('Secure API');
  await page.getByTestId('api-save-connection').click();
  await expect(page.getByText('Connection saved.')).toBeVisible();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  // Recipe apply prompts again (secret was memory-only).
  await page.getByTestId('recipe-open').click();
  await page.getByTestId('recipe-new-name').fill('Secure fetch');
  await page.getByTestId('recipe-create').click();
  await page.getByTestId('recipe-add-step').click();
  await page.getByTestId('recipe-builder-kind').selectOption('apiFetch');
  await page.getByTestId('recipe-apifetch-conn').selectOption({ label: 'Secure API' });
  await page.getByTestId('recipe-save-step').click();
  await page.getByTestId('recipe-apply').click();
  await expect(page.getByTestId('api-secret-prompt')).toBeVisible();
  await page.getByTestId('secret-token').fill(SENTINEL);
  await page.getByTestId('secret-submit').click();
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  await page.getByTestId('preview-apply').click();
  await expect(page.getByText('5', { exact: true }).first()).toBeVisible();
  const lsDump = await page.evaluate(() => Object.values(localStorage).join(' '));
  expect(lsDump).not.toContain(SENTINEL);
});

test('recipe: missing connection fails loud and leaves data untouched', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'sheetslicer-recipes-v1',
      JSON.stringify([
        {
          id: 'r-gone',
          name: 'Gone API',
          description: '',
          formatVersion: 1,
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          steps: [{ id: 's1', kind: 'apiFetch', params: { connectionId: 'gone-id' } }],
        },
      ]),
    );
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByTestId('recipe-open').click();
  await page.getByText('Gone API').first().click();
  await page.getByTestId('recipe-apply').click();
  await expect(page.getByTestId('recipe-api-error')).toContainText('no longer exists');
  await expect(page.getByText('Wireless Mouse', { exact: true }).first()).toBeVisible();
});

test('join: API sheet joined with sample sheet creates result sheet', async ({ page }) => {
  await page.route(/api\.test\//, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ Category: 'Electronics', Supplier: 'ACME' }]),
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-api').click();
  await page.getByTestId('api-url').fill('https://api.test/suppliers');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-fetch').click();
  await expect(page.getByText('Fetched 1 record')).toBeVisible();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-import-confirm').click();
  await expect(page.getByText('ACME', { exact: true })).toBeVisible();

  await page.getByTestId('editor-join').click();
  await expect(page.getByTestId('join-dialog')).toBeVisible();
  await page.getByTestId('join-right').selectOption({ label: 'Sample orders' });
  await page.getByTestId('join-key-left-0').selectOption({ label: 'Category' });
  await page.getByTestId('join-key-right-0').selectOption({ label: 'Category' });
  await page.getByTestId('join-apply').click();
  await expect(page.getByText('ACME', { exact: true })).toBeVisible();
  await expect(page.getByText('Wireless Mouse', { exact: true })).toBeVisible();
});

test('command palette: Ctrl+K opens, filter + Enter runs actions', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('palette-input')).toBeVisible();
  await page.getByTestId('palette-input').fill('theme');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('dark');
  await page.keyboard.press('Control+k');
  await page.getByTestId('palette-input').fill('api');
  await page.getByTestId('palette-item-api-import').click();
  await expect(page.getByTestId('api-url')).toBeVisible();
});

test('saved sources: save, search, duplicate, delete', async ({ page }) => {
  await page.route(/api\.test\//, (route) =>
    route.fulfill({ contentType: 'application/json', body: '[]' }),
  );
  await page.goto('/');
  await page.getByTestId('home-api-source').click();
  await page.getByTestId('api-url').fill('https://api.test/things');
  await page.getByTestId('api-origin-confirm').check();
  await page.getByTestId('api-fetch').click();
  await expect(page.getByTestId('api-continue')).toBeEnabled();
  await page.getByTestId('api-continue').click();
  await page.getByTestId('api-conn-name').fill('Things API');
  await page.getByTestId('api-save-connection').click();
  await expect(page.getByText('Connection saved.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('home-api-source').click();
  await expect(page.getByText('Things API')).toBeVisible();
  // Search filters it out.
  await page.getByTestId('api-conn-search').fill('zzz-no-match');
  await expect(page.getByText('Things API')).toHaveCount(0);
  await page.getByTestId('api-conn-search').fill('');
  await expect(page.getByText('Things API')).toBeVisible();
  // Duplicate prepends a copy (row 0); deleting row 0 removes the copy.
  await page.getByTestId('api-conn-dup-0').click();
  await expect(page.getByText('Things API copy')).toBeVisible();
  await page.getByTestId('api-conn-del-0').click();
  await expect(page.getByText('Things API copy')).toHaveCount(0);
  await expect(page.getByText('Things API')).toBeVisible();
});
