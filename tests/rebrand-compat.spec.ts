import { expect, test } from '@playwright/test';

/**
 * SheetSlicer → DataFlow rebrand compatibility (docs/rebrand/IMPLEMENTATION-PLAN.md §4).
 *
 * Seeds browser storage exactly as a SheetSlicer 0.5.0 session would have
 * left it — IndexedDB database `sheetslicer`, store `projects`, and the
 * legacy `sheetslicer-*` localStorage keys, all as literals — then proves
 * DataFlow opens the existing workbook, applies the saved theme/locale,
 * accepts edits that persist across reload, exports, and creates no
 * shadow database under a new name.
 */
test('SheetSlicer-era browser data opens unchanged in DataFlow', async ({ page }) => {
  await page.addInitScript(async () => {
    localStorage.setItem('sheetslicer-theme', 'dark');
    localStorage.setItem('sheetslicer-locale', 'nl');
    localStorage.setItem(
      'sheetslicer-import-profiles-v1',
      JSON.stringify([
        {
          id: 'p1',
          name: 'Legacy semicolon',
          version: 1,
          createdAt: 1,
          delimiter: ';',
          hasHeader: true,
          encoding: 'utf-8',
          decimalSeparator: ',',
          thousandsSeparator: '.',
          dateFormat: '',
        },
      ]),
    );
    // Seed once per tab session: addInitScript also runs on reload, and
    // re-putting the original record would clobber the edit made below.
    if (sessionStorage.getItem('__df-seeded')) return;
    sessionStorage.setItem('__df-seeded', '1');
    const record = {
      version: 2,
      id: 'legacy-wb-1',
      name: 'legacy-orders',
      sheets: [
        {
          id: 'sheet-1',
          name: 'Orders',
          columns: [
            { id: 'c1', label: 'Name', type: 'text', visible: true, width: 140 },
            { id: 'c2', label: 'City', type: 'text', visible: true, width: 140 },
          ],
          rows: [
            ['Ada', 'Amsterdam'],
            ['Bob', 'Berlin'],
          ],
        },
      ],
      activeSheetId: 'sheet-1',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      totalCells: 4,
    };
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('sheetslicer', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('projects')) {
          req.result.createObjectStore('projects', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const tx = req.result.transaction('projects', 'readwrite');
        tx.objectStore('projects').put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });

  await page.goto('/');
  // Branding is DataFlow; language and theme come from the legacy keys.
  await expect(page.getByText('Jouw data. Jouw workflow.').first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('dark');
  // The pre-existing workbook shows up in recents and opens.
  await expect(page.getByText('legacy-orders')).toBeVisible();
  await page.getByRole('button', { name: /legacy-orders/ }).first().click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  // Edit a cell; autosave must persist it under the legacy database.
  await page.getByText('Amsterdam', { exact: true }).dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Utrecht');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => page.getByTestId('save-status').getAttribute('data-status'), { timeout: 10_000 })
    .toBe('saved');

  await page.reload();
  await expect(page.getByText('legacy-orders')).toBeVisible();
  await page.getByRole('button', { name: /legacy-orders/ }).first().click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Utrecht', { exact: true })).toBeVisible();

  // Legacy keys were not wiped or renamed, and no shadow database exists.
  const legacy = await page.evaluate(() => ({
    theme: localStorage.getItem('sheetslicer-theme'),
    locale: localStorage.getItem('sheetslicer-locale'),
    profiles: localStorage.getItem('sheetslicer-import-profiles-v1'),
  }));
  expect(legacy.theme).toBe('dark');
  expect(legacy.locale).toBe('nl');
  expect(legacy.profiles).toContain('Legacy semicolon');
  const dbNames = await page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name),
  );
  expect(dbNames).toEqual(['sheetslicer']);

  // Export still works from the migrated workbook.
  await page.getByTestId('export-open').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-confirm').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('.xlsx');
});
