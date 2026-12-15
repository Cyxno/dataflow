import { expect, test } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { strToU8, unzipSync, zipSync } from 'fflate';

const fixture = path.join(process.cwd(), 'tests/fixtures/people.csv');

// Pin UI to English for the existing suite (i18n Phase A): language-specific
// tests below override this explicitly.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-locale', 'en');
    } catch {
      /* ignore */
    }
  });
});

test('home shows upload zone and privacy statement', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Drag & drop your CSV or Excel file here')).toBeVisible();
  await expect(page.getByText('DataFlow uploads nothing').first()).toBeVisible();
});

test('sample data opens directly in the editor', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByTestId('sheet-tab').filter({ hasText: 'Sample orders' })).toBeVisible();
  await expect(page.getByText('shown')).toBeVisible();
});

test('CSV upload → preview (semicolon detected) → editor', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByText('Check your file')).toBeVisible();
  await expect(page.getByTestId('delimiter-select')).toHaveValue(';');
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('people', { exact: true }).first()).toBeVisible();
});

test('TSV upload → preview (tab) → editor → TSV export with/without header (0.5.0 Fase 2)', async ({
  page,
}) => {
  const file = path.join(process.cwd(), 'tests/fixtures/tsv-people.tsv');
  fs.writeFileSync(
    file,
    ['name\tage\tcity', 'Alice\t30\tAmsterdam', 'Bob\t25\tRotterdam'].join('\n') + '\n',
  );
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByText('Check your file')).toBeVisible();
  await expect(page.getByTestId('delimiter-select')).toHaveValue('\t');
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible();

  // Export as TSV with header row.
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-filename')).toBeVisible();
  await page.locator('label', { hasText: 'TSV (.tsv)' }).click();
  await expect(page.getByText('.tsv', { exact: true })).toBeVisible();
  const [download1] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download1.suggestedFilename()).toMatch(/\.tsv$/);
  const text1 = fs.readFileSync(await download1.path(), 'utf8');
  expect(text1).toContain('name\tage\tcity');
  expect(text1).toContain('Alice\t30\tAmsterdam');

  // Export as TSV without header row.
  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'TSV (.tsv)' }).click();
  await page.getByTestId('export-include-header').uncheck();
  const [download2] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  const text2 = fs.readFileSync(await download2.path(), 'utf8');
  expect(text2.startsWith('Alice\t30\tAmsterdam')).toBe(true);
  expect(text2).not.toContain('name\tage');
});

test('JSON upload → structure preview → editor → JSON export round-trip (0.5.0 Fase 3)', async ({
  page,
}) => {
  const file = path.join(process.cwd(), 'tests/fixtures/json-people.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      data: [
        { name: 'Alice', address: { city: 'Amsterdam' } },
        { name: 'Bob', address: { city: 'Rotterdam' } },
      ],
    }),
  );
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByTestId('open-editor-json')).toBeVisible();
  await expect(page.getByText('address.city').first()).toBeVisible();
  await page.getByTestId('open-editor-json').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Amsterdam', { exact: true }).first()).toBeVisible();

  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'JSON (.json)' }).click();
  await expect(page.getByTestId('export-json-pretty')).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const parsed = JSON.parse(fs.readFileSync(await download.path(), 'utf8')) as unknown;
  expect(parsed).toEqual([
    { name: 'Alice', address: { city: 'Amsterdam' } },
    { name: 'Bob', address: { city: 'Rotterdam' } },
  ]);
});

test('XML upload → record preview → editor → XML export round-trip (0.5.0 Fase 4)', async ({
  page,
}) => {
  const file = path.join(process.cwd(), 'tests/fixtures/customers.xml');
  fs.writeFileSync(
    file,
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<customers>',
      '  <customer id="1"><name>Alice</name><address><city>Amsterdam</city></address></customer>',
      '  <customer id="2"><name>Bob</name><address><city>Rotterdam</city></address></customer>',
      '</customers>',
    ].join('\n'),
  );
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByTestId('open-editor-xml')).toBeVisible();
  await expect(page.getByText('address.city').first()).toBeVisible();
  await page.getByTestId('open-editor-xml').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Amsterdam', { exact: true }).first()).toBeVisible();

  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'XML (.xml)' }).click();
  await expect(page.getByTestId('export-xml-pretty')).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xml$/);
  const text = fs.readFileSync(await download.path(), 'utf8');
  expect(text).toContain('<customers>');
  expect(text).toContain('<customer id="1">');
  expect(text).toContain('<name>Alice</name>');
  expect(text).toContain('<city>Rotterdam</city>');
});

test('ODS upload → sheet preview → editor → ODS export (0.5.0 Fase 5)', async ({ page }) => {
  const NS =
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
    'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"';
  const cell = (t: string) =>
    `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`;
  const content =
    `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}>` +
    `<office:body><office:spreadsheet><table:table table:name="People">` +
    `<table:table-row>${cell('name')}${cell('city')}</table:table-row>` +
    `<table:table-row>${cell('Alice')}${cell('Amsterdam')}</table:table-row>` +
    `</table:table></office:spreadsheet></office:body></office:document-content>`;
  const bytes = zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
    'META-INF/manifest.xml': strToU8(
      '<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
        '<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>' +
        '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>',
    ),
    'content.xml': strToU8(content),
  });
  const file = path.join(process.cwd(), 'tests/fixtures/people.ods');
  fs.writeFileSync(file, bytes);

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByTestId('ods-read-selected')).toBeVisible();
  await page.getByTestId('ods-read-selected').click();
  await expect(page.getByTestId('open-workbook-ods')).toBeVisible();
  await page.getByTestId('open-workbook-ods').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Amsterdam', { exact: true }).first()).toBeVisible();

  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'ODS (.ods)' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.ods$/);
  const out = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
  expect(Object.keys(out)[0]).toBe('mimetype');
  const contentXml = new TextDecoder().decode(out['content.xml']);
  expect(contentXml).toContain('table:name="People"');
  expect(contentXml).toContain('<text:p>Alice</text:p>');
});

test('export wizard: CSV multi-sheet defaults to one ZIP with per-sheet files (0.5.0 Fase 7)', async ({
  page,
}) => {
  const fixture = await makeTwoSheetFixture('csv-multi');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  await page.getByTestId('open-workbook-all').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);

  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'CSV (.csv)' }).click();
  await expect(page.getByTestId('export-csv-multi-zip')).toBeVisible();
  await expect(page.getByTestId('export-csv-multi-zip')).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  const entries = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
  const names = Object.keys(entries).sort();
  expect(names).toEqual(['Mensen.csv', 'Tweede.csv']);
  const dec = new TextDecoder();
  expect(dec.decode(entries['Mensen.csv'])).toContain('Ada');
  expect(dec.decode(entries['Tweede.csv'])).toContain('Alleen dit blad');
});

test('export wizard: JSON multi-sheet exports one keyed object (0.5.0 Fase 7)', async ({
  page,
}) => {
  const fixture = await makeTwoSheetFixture('json-multi');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  await page.getByTestId('open-workbook-all').click();

  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'JSON (.json)' }).click();
  await expect(page.getByTestId('export-overview')).toContainText('Expected files: 1');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  const parsed = JSON.parse(fs.readFileSync(await download.path(), 'utf8')) as Record<
    string,
    unknown[]
  >;
  expect(Object.keys(parsed).sort()).toEqual(['Mensen', 'Tweede']);
});

test('export wizard: CSV custom delimiter without header, Escape closes (0.5.0 Fase 7)', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('export-open').click();
  await page.locator('label', { hasText: 'CSV (.csv)' }).click();
  await page.getByTestId('export-csv-delimiter').selectOption('__custom__');
  await page.getByTestId('export-csv-custom').fill('|');
  await page.getByTestId('export-include-header').uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  const text = fs.readFileSync(await download.path(), 'utf8');
  expect(text).not.toContain('name|');
  expect(text).toMatch(/^[^\r\n]+\|[^\r\n]+/);

  // Escape closes the wizard without exporting.
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-filename')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-filename')).toBeHidden();
});

test('privacy: import, edit and export make no external network requests (0.5.0 Fase 9)', async ({
  page,
}) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('global-search').fill('ada');
  await page.getByTestId('global-search').fill('');
  await page.getByTestId('export-open').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const origin = new URL(page.url()).origin;
  const external = requests.filter(
    (u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'),
  );
  expect(external).toEqual([]);
  expect(requests.length).toBeGreaterThan(0); // sanity: assets were tracked
  expect(errors).toEqual([]);
});

test('responsive: no horizontal overflow at 320px in wizard or export (0.5.0 Fase 8)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const file = path.join(process.cwd(), 'tests/fixtures/json-people.json');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByTestId('open-editor-json')).toBeVisible();
  const wizardOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wizardOverflow).toBeLessThanOrEqual(1);

  await page.getByTestId('open-editor-json').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-filename')).toBeVisible();
  const exportOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(exportOverflow).toBeLessThanOrEqual(1);
});

test('export wizard traps keyboard focus inside the dialog (0.5.0 Fase 8)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-filename')).toBeVisible();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  const insideDialog = await page.evaluate(() =>
    Boolean(document.activeElement?.closest('[role="dialog"]')),
  );
  expect(insideDialog).toBe(true);
});

test('wizard: ambiguous file asks for manual format confirmation (0.5.0 Fase 6)', async ({
  page,
}) => {
  const file = path.join(process.cwd(), 'tests/fixtures/ambiguous.csv');
  fs.writeFileSync(file, JSON.stringify([{ name: 'Alice' }, { name: 'Bob' }]));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByText('Ambiguous — the format was guessed; please verify.')).toBeVisible();
  await page.getByTestId('import-format-select').selectOption('json');
  await expect(page.getByTestId('open-editor-json')).toBeVisible();
  await page.getByTestId('open-editor-json').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible();
});

test('wizard: multiple structured files import as separate worksheets (0.5.0 Fase 6)', async ({
  page,
}) => {
  const csvFile = path.join(process.cwd(), 'tests/fixtures/multi-a.csv');
  const jsonFile = path.join(process.cwd(), 'tests/fixtures/multi-b.json');
  fs.writeFileSync(csvFile, 'name,city\nAlice,Amsterdam\n');
  fs.writeFileSync(jsonFile, JSON.stringify([{ name: 'Bob' }, { name: 'Carol' }]));
  await page.goto('/');
  await page.getByTestId('combine-files-button').click();
  await page.getByTestId('combine-input').setInputFiles([csvFile, jsonFile]);
  await expect(page.getByText('multi-a.csv')).toBeVisible();
  await expect(page.getByText('multi-b.json')).toBeVisible();
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible();
});

test('search narrows rows and clearing restores them', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('global-search').fill('bob');
  await expect(page.getByText('1 of 4 rows')).toBeVisible();
  await page.getByTestId('global-search').fill('zzz-no-match');
  await expect(page.getByText('No rows match')).toBeVisible();
  await page.getByRole('button', { name: /Clear search/ }).click();
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('clean up removes duplicate rows after confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('clean-toggle').click();
  await page.getByRole('menuitem', { name: /Remove duplicate rows/ }).click();
  await expect(page.getByRole('heading', { name: 'Remove duplicate rows' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove duplicates', exact: true }).click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
});

test('duplicate finder previews groups and removes as one undo step (0.4.0 Fase 1)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('dup-open').click();
  await expect(page.getByTestId('dup-dialog')).toBeVisible();
  await expect(page.getByTestId('dup-summary')).toContainText('1 duplicate group');
  await expect(page.getByTestId('dup-summary')).toContainText('1 row will be removed');
  await expect(page.getByTestId('dup-group-0')).toBeVisible();
  // Default survivor is the first Ada row (dataset row 1 → index 0).
  await expect(page.getByTestId('dup-survivor-0-0')).toBeChecked();
  // Choose the second Ada row (index 2) as survivor instead.
  await page.getByTestId('dup-survivor-0-2').check();
  await page.getByTestId('dup-apply').click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  // Exactly one undo step restores the removed row.
  await page.keyboard.press('Control+z');
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('duplicate finder cancel leaves data untouched (0.4.0 Fase 1)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('dup-open').click();
  await expect(page.getByTestId('dup-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dup-dialog')).toHaveCount(0);
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('split column dialog previews, applies with custom labels, one undo restores (0.4.0 Fase 2)', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/sm-names.csv');
  fs.writeFileSync(file, ['FullName;City', 'Jan Jansen;Amsterdam', 'Piet Pietersen;Utrecht'].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('sm-open').click();
  await expect(page.getByTestId('sm-dialog')).toBeVisible();
  await page.getByTestId('sm-output-labels').fill('First name, Last name');
  // Fase 6: confirmation happens in the generic PreviewDialog over the same computed result.
  await page.getByTestId('sm-apply').click();
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  await expect(page.getByTestId('preview-dialog')).toContainText('Jansen');
  await page.getByTestId('preview-cancel').click();
  await expect(page.getByTestId('preview-dialog')).toHaveCount(0);
  await expect(page.getByText('Jan Jansen', { exact: true })).toBeVisible();
  // Fase 7 a11y: reopening moves focus into the preview dialog, and Escape
  // closes only the preview (the split dialog underneath stays open).
  await page.getByTestId('sm-apply').click();
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  const focusInsidePreview = await page.evaluate(() =>
    document.activeElement?.closest('[data-testid="preview-dialog"]')?.getAttribute('data-testid') ?? null,
  );
  expect(focusInsidePreview).toBe('preview-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-dialog')).toHaveCount(0);
  await expect(page.getByTestId('sm-dialog')).toBeVisible();
  await page.getByTestId('sm-apply').click();
  await page.getByTestId('preview-apply').click();
  await expect(page.getByTestId('data-table').getByText('First name')).toBeVisible();
  await expect(page.getByTestId('data-table').getByText('Jansen', { exact: true })).toBeVisible();
  await expect(page.getByText('Jan Jansen', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Jan Jansen', { exact: true })).toBeVisible();
});

test('merge columns dialog previews, applies, one undo restores (0.4.0 Fase 2)', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/sm-names.csv');
  fs.writeFileSync(file, ['FullName;City', 'Jan Jansen;Amsterdam', 'Piet Pietersen;Utrecht'].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('sm-open').click();
  await page.getByTestId('sm-tab-merge').click();
  await page.getByTestId('sm-new-label').fill('Person');
  await page.getByTestId('sm-skip-empty').check();
  await page.getByTestId('sm-apply').click();
  await expect(page.getByTestId('preview-dialog')).toContainText('Amsterdam');
  await page.getByTestId('preview-apply').click();
  await expect(page.getByTestId('data-table').getByText('Person')).toBeVisible();
  await expect(page.getByText('Jan Jansen Amsterdam', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Jan Jansen Amsterdam', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Jan Jansen', { exact: true })).toBeVisible();
});

test('split/merge dialog cancel leaves data untouched (0.4.0 Fase 2)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('sm-open').click();
  await expect(page.getByTestId('sm-dialog')).toBeVisible();
  await page.getByTestId('sm-cancel').click();
  await expect(page.getByTestId('sm-dialog')).toHaveCount(0);
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('group & aggregate creates a new worksheet and leaves the source intact (0.4.0 Fase 3)', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/grp-sales.csv');
  fs.writeFileSync(file, ['Klant;Product;Bedrag', 'Jan;A;100', 'Jan;B;150', 'Piet;A;75'].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('grp-open').click();
  await expect(page.getByTestId('grp-dialog')).toBeVisible();
  await expect(page.getByTestId('grp-preview')).toContainText('250');
  await page.getByTestId('grp-apply').click();
  // New grouped worksheet is active and shows the aggregated result.
  await expect(page.getByTestId('sheet-tab').filter({ hasText: 'Grouped result' })).toBeVisible();
  await expect(page.getByText('250', { exact: true })).toBeVisible();
  // Back on the source sheet: everything is untouched.
  await page.getByTestId('sheet-tab').filter({ hasText: 'grp-sales' }).first().click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  await expect(page.getByTestId('data-table').getByText('Bedrag')).toBeVisible();
  await expect(page.getByText('150', { exact: true })).toBeVisible();
});

test('group & aggregate replace-current applies as one undo step (0.4.0 Fase 3)', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/grp-sales.csv');
  fs.writeFileSync(file, ['Klant;Product;Bedrag', 'Jan;A;100', 'Jan;B;150', 'Piet;A;75'].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('grp-open').click();
  await page.getByTestId('grp-replace-current').check();
  await expect(page.getByTestId('grp-replace-warning')).toBeVisible();
  await page.getByTestId('grp-apply').click();
  // Fase 6: destructive replace confirms through the generic PreviewDialog.
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  await expect(page.getByTestId('preview-dialog')).toContainText('250');
  await page.getByTestId('preview-apply').click();
  await expect(page.getByText('250', { exact: true })).toBeVisible();
  await expect(page.getByText('2 of 2 rows')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  await expect(page.getByTestId('data-table').getByText('Bedrag')).toBeVisible();
  await expect(page.getByText('150', { exact: true })).toBeVisible();
});

test('group & aggregate cancel leaves data untouched (0.4.0 Fase 3)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('grp-open').click();
  await expect(page.getByTestId('grp-dialog')).toBeVisible();
  await page.getByTestId('grp-cancel').click();
  await expect(page.getByTestId('grp-dialog')).toHaveCount(0);
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('recipe: create, add steps, preview, apply as one undo step (0.4.0 Fase 5)', async ({ page }) => {
  const file = path.join(process.cwd(), 'tests/fixtures/recipe-people.csv');
  fs.writeFileSync(file, [
    'Name;Email',
    '  Jan Jansen  ;TEST@example.com',
    'Piet;test@example.com',
    'Klaas;klaas@example.com',
  ].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('recipe-open').click();
  await expect(page.getByTestId('recipe-panel')).toBeVisible();
  await page.getByTestId('recipe-new-name').fill('Tidy');
  await page.getByTestId('recipe-create').click();
  // Step 1: trim whitespace (builder default kind).
  await page.getByTestId('recipe-add-step').click();
  await page.getByTestId('recipe-save-step').click();
  // Step 2: advanced remove-duplicates on the Email column (index 1).
  await page.getByTestId('recipe-add-step').click();
  await page.getByTestId('recipe-builder-kind').selectOption('removeDuplicates');
  await page.getByTestId('recipe-dup-key-1').check();
  await page.getByTestId('recipe-save-step').click();
  await expect(page.getByTestId('recipe-preview-ok')).toBeVisible();
  await page.getByTestId('recipe-apply').click();
  await expect(page.getByTestId('preview-dialog')).toBeVisible();
  await page.getByTestId('preview-apply').click();
  await expect(page.getByText('2 of 2 rows')).toBeVisible();
  await expect(page.getByText('Jan Jansen', { exact: true })).toBeVisible();
  // Exactly one undo step restores all three original rows.
  await page.keyboard.press('Control+z');
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  // The recipe persists in the panel list.
  await page.getByTestId('recipe-open').click();
  await expect(page.getByTestId('recipe-panel')).toContainText('Tidy');
});

test('recipe: closing the panel without applying leaves data untouched (0.4.0 Fase 5)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('recipe-open').click();
  await expect(page.getByTestId('recipe-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('recipe-panel')).toHaveCount(0);
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
});

test('a11y/responsive: dialogs fit a mobile viewport and Escape closes them (0.4.0 Fase 7)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('dup-open').click();
  await expect(page.getByTestId('dup-dialog')).toBeVisible();
  const box = await page.getByTestId('dup-dialog').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dup-dialog')).toHaveCount(0);
});

test('i18n: de/fr hero strings render from the full-parity dictionaries (0.4.0 Fase 7)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('language-select').selectOption('de');
  await expect(page.getByText('Deine Daten. Dein Workflow.').first()).toBeVisible();
  await page.getByTestId('language-select').selectOption('fr');
  await expect(page.getByText('Vos données. Votre workflow.').first()).toBeVisible();
  await page.getByTestId('language-select').selectOption('nl');
  await expect(page.getByText('Jouw data. Jouw workflow.').first()).toBeVisible();
});

test('column panel can hide a column', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('columns-toggle').click();
  // Hide "City" (third column row has the Age/City selects; use its hide button by label)
  await page.getByRole('button', { name: 'Hide City' }).click();
  await expect(page.getByRole('button', { name: 'Show City' })).toBeVisible();
});

test('export downloads a non-empty .xlsx file', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-filename')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-confirm').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const file = await download.path();
  expect(fs.statSync(file).size).toBeGreaterThan(1000);
});

test('large file (5,000 rows) renders via virtualization and scrolls', async ({ page }) => {
  const lines = ['Id,Label'];
  for (let i = 1; i <= 5000; i++) lines.push(`${i},Row number ${i}`);
  const big = path.join(process.cwd(), 'tests/fixtures/big.csv');
  fs.writeFileSync(big, lines.join('\n'));

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(big);
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('5,000 of 5,000 rows')).toBeVisible();
  // First rows visible; last row not yet rendered (virtualized window).
  await expect(page.getByText('Row number 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Row number 5000', { exact: true })).toHaveCount(0);
  // Scroll to the bottom: the virtualizer renders the tail rows.
  await page.getByTestId('data-table').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.getByText('Row number 5000', { exact: true })).toBeVisible();
});

test('double-click cell editing focuses the input and commits on Enter', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  // Name column contains "Ada"; double-click the first Ada cell to edit it.
  await page.getByText('Ada', { exact: true }).first().dblclick();
  const input = page.locator('.cell-input');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Zed');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Zed', { exact: true })).toBeVisible();
});

async function makeTwoSheetFixture(suffix: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mensen');
  ws.addRow(['Naam', 'Leeftijd']);
  ws.addRow(['Ada', 36]);
  const c = ws.addRow(['Bob', null]).getCell(2);
  c.value = { formula: 'SUM(1+1)', result: 2 };
  const ws2 = wb.addWorksheet('Tweede');
  ws2.addRow(['Alleen dit blad']);
  const fixture = path.join(process.cwd(), 'tests/fixtures/sample-' + suffix + '.xlsx');
  await wb.xlsx.writeFile(fixture);
  return fixture;
}

test('XLSX import single-sheet mode: selection, formula warning, editor opens', async ({ page }) => {
  const fixture = await makeTwoSheetFixture('single');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByText('Check your Excel file')).toBeVisible();
  await page.getByTestId('import-mode-single').click();
  await expect(page.getByText(/formula/i)).toBeVisible();
  await page.getByTestId('sheet-select').selectOption({ label: 'Tweede' });
  await expect(page.getByText('Alleen dit blad')).toBeVisible();
  await page.getByTestId('sheet-select').selectOption({ label: 'Mensen' });
  await page.getByTestId('open-editor-xlsx').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();
  // single-sheet import → exactly one tab
  await expect(page.getByTestId('sheet-tab')).toHaveCount(1);
});

test('XLSX import-all: tabs appear and per-sheet state is isolated', async ({ page }) => {
  const fixture = await makeTwoSheetFixture('all');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByText('Check your Excel file')).toBeVisible();
  await page.getByTestId('xlsx-read-all').click();
  await expect(page.getByTestId('xlsx-sheet-list')).toContainText('Mensen');
  await expect(page.getByTestId('xlsx-sheet-list')).toContainText('Tweede');
  await page.getByTestId('open-workbook-all').click();

  // two tabs; Mensen active by default
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  // search on Mensen
  await page.getByTestId('global-search').fill('bob');
  await expect(page.getByText('1 of 2 rows')).toBeVisible();
  // edit a cell on Mensen (creates undo history on this sheet only)
  await page.getByTestId('global-search').fill('');
  await page.getByText('Ada', { exact: true }).dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Zed');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Zed', { exact: true })).toBeVisible();

  // switch to Tweede: independent (empty) search, no undo available
  await page.getByTestId('sheet-tab').filter({ hasText: 'Tweede' }).click();
  await expect(page.getByText('Alleen dit blad')).toBeVisible();
  await expect(page.getByTestId('global-search')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // back to Mensen: search/edit/undo all retained, undo is isolated to this sheet
  await page.getByTestId('sheet-tab').filter({ hasText: 'Mensen' }).click();
  await expect(page.getByText('Zed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();
});

test('multi-sheet export: entire workbook, selected sheets, active only', async ({ page }) => {
  const fixture = await makeTwoSheetFixture('export');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  await page.getByTestId('open-workbook-all').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);

  // 1) Entire workbook (default scope for multi-sheet)
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('scope-workbook')).toBeVisible();
  const [dlAll] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  const allPath = path.join(process.cwd(), 'tests/fixtures/export-all.xlsx');
  await dlAll.saveAs(allPath);
  {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(allPath).buffer.slice(0) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Mensen', 'Tweede']);
    expect(wb.getWorksheet('Mensen')!.rowCount).toBe(3);
    expect(wb.getWorksheet('Mensen')!.autoFilter).toBeTruthy();
    expect(wb.getWorksheet('Tweede')!.rowCount).toBe(2);
  }

  // 2) Selected worksheets: uncheck Tweede
  await page.getByTestId('export-open').click();
  await page.getByTestId('scope-selected').click();
  await page.getByTestId('sheet-picker').getByText('Tweede').click();
  const [dlSel] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  const selPath = path.join(process.cwd(), 'tests/fixtures/export-selected.xlsx');
  await dlSel.saveAs(selPath);
  {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(selPath).buffer.slice(0) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Mensen']);
  }

  // 3) Active worksheet only, with custom worksheet name
  await page.getByTestId('export-open').click();
  await page.getByTestId('scope-active').click();
  await page.locator('input[maxlength="31"]').fill('CustomName');
  const [dlAct] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  const actPath = path.join(process.cwd(), 'tests/fixtures/export-active.xlsx');
  await dlAct.saveAs(actPath);
  {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(actPath).buffer.slice(0) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CustomName']);
    expect(wb.getWorksheet('CustomName')!.getRow(2).getCell(1).value).toBe('Ada');
  }
});

test('sheet tabs: rename, add blank, delete with confirmation, reorder', async ({ page }) => {
  const fixture = await makeTwoSheetFixture('tabs');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  await page.getByTestId('open-workbook-all').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);

  // rename Mensen → Personen (double-click tab)
  await page.getByTestId('sheet-tab').filter({ hasText: 'Mensen' }).dblclick();
  await page.getByTestId('sheet-rename-input').fill('Personen');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sheet-tab').filter({ hasText: 'Personen' })).toBeVisible();

  // add blank sheet → becomes active, 3 tabs
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-blank').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(3);
  const newTab = page.getByTestId('sheet-tab').last();
  await expect(newTab).toContainText('Sheet');

  // delete the blank sheet (active) → confirmation → another sheet activates
  await newTab.hover();
  await page.getByTestId('sheet-delete').last().click();
  await page.getByRole('button', { name: 'Delete worksheet', exact: true }).click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await expect(page.getByTestId('sheet-tab').filter({ hasText: 'Personen' })).toBeVisible();

  // reorder: drag Tweede before Personen via synthetic HTML5 DnD
  const order = await page.getByTestId('sheet-tab').allInnerTexts();
  expect(order[0]).toContain('Personen');
  await page.evaluate(() => {
    const tabs = document.querySelectorAll('[data-testid="sheet-tab"]');
    const target = tabs[1]!.closest('div[draggable="true"]') as HTMLElement;
    const source = tabs[0]!.closest('div[draggable="true"]') as HTMLElement;
    const fire = (el: HTMLElement, type: string) => {
      const ev = new DragEvent(type, { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
    };
    fire(source, 'dragstart');
    fire(target, 'dragover');
    fire(target, 'drop');
    fire(source, 'dragend');
  });
  const after = await page.getByTestId('sheet-tab').allInnerTexts();
  expect(after[0]).toContain('Tweede');
});

test('import-all handles an empty worksheet', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Leeg');
  const ws = wb.addWorksheet('Data');
  ws.addRow(['A']);
  ws.addRow(['1']);
  const fixture = path.join(process.cwd(), 'tests/fixtures/empty-sheet.xlsx');
  await wb.xlsx.writeFile(fixture);

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  // Smart Import Detection (0.8.0) replaces the generic "empty" label
  // with a sheet-specific explanation.
  await expect(page.getByTestId('xlsx-sheet-list')).toContainText('contains no data at all');
  await page.getByTestId('open-workbook-all').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await page.getByTestId('sheet-tab').filter({ hasText: 'Leeg' }).click();
  await expect(page.getByText(/no data rows/i)).toBeVisible();
});

test('find & replace replaces all matches', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('findreplace-toggle').click();
  await page.getByTestId('find-input').fill('Ada');
  await expect(page.getByTestId('find-count')).toContainText('1 of 2 matches');
  await page.getByTestId('replace-input').fill('Zed');
  await page.getByTestId('replace-all').click();
  await expect(page.getByText('Zed', { exact: true })).toHaveCount(2);
});

test('view preset saves and reapplies search', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('global-search').fill('bob');
  await expect(page.getByText('1 of 4 rows')).toBeVisible();
  await page.getByTestId('filters-toggle').click();
  await page.getByTestId('preset-name').fill('Bob view');
  await page.getByTestId('preset-save').click();
  await page.getByTestId('global-search').fill('');
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
  await page.getByTestId('preset-select').selectOption({ label: 'Bob view' });
  await page.getByTestId('preset-apply').click();
  await expect(page.getByText('1 of 4 rows')).toBeVisible();
});

test('cleaning profile applies its steps under one confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('open-editor').click();
  // Build a profile in the Transform panel: remove duplicate rows.
  await page.getByTestId('transform-toggle').click();
  await page.getByTestId('transform-kind').selectOption('removeDuplicates');
  await page.getByTestId('transform-add-step').click();
  await page.getByTestId('transform-profile-name').fill('Tidy');
  await page.getByTestId('transform-save-profile').click();
  await page.getByRole('button', { name: 'Close transformations panel' }).click();
  // Apply it from the Clean-up menu under one confirmation.
  await page.getByTestId('clean-toggle').click();
  await page.getByRole('menuitem', { name: /^Tidy/ }).click();
  await page.getByRole('button', { name: 'Apply profile' }).click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
});

test('large export shows memory warning and can be cancelled', async ({ page }) => {
  test.setTimeout(240_000);
  const lines = ['Id,Label'];
  for (let i = 1; i <= 250_000; i++) lines.push(`${i},Row ${i}`);
  const big = path.join(process.cwd(), 'tests/fixtures/big250k.csv');
  fs.writeFileSync(big, lines.join('\n'));

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(big);
  await page.getByTestId('open-editor').click();
  await expect(page.getByText('250,000 of 250,000 rows')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-size-warning')).toBeVisible();
  await page.getByTestId('export-confirm').click();
  await page.getByTestId('export-cancel').click();
  await expect(page.getByTestId('export-progress')).toHaveCount(0);
  await expect(page.getByText(/Export cancelled/)).toBeVisible();
});

test('legacy v1 project in IndexedDB migrates to a workbook and opens', async ({ page }) => {
  await page.addInitScript(async () => {
    const record = {
      id: 'legacy-1',
      name: 'legacy-people',
      columns: [{ id: 'c1', label: 'Name', type: 'text', visible: true, width: 120 }],
      rows: [['Ada'], ['Bob']],
      updatedAt: Date.now(),
      rowCount: 2,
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
  await expect(page.getByText('legacy-people')).toBeVisible();
  await page.getByRole('button', { name: /legacy-people/ }).first().click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();
  await expect(page.getByText('2 rows · 1 column')).toBeVisible();
});

test('combine CSVs: mapping suggestions, dedupe count, new workbook', async ({ page }) => {
  const jan = path.join(process.cwd(), 'tests/fixtures/orders-jan.csv');
  const feb = path.join(process.cwd(), 'tests/fixtures/orders-feb.csv');
  fs.writeFileSync(
    jan,
    ['Id,Employee,City', '1,Ada,Berlin', '2,Bob,Paris', '1,Ada,Berlin'].join('\n'),
  );
  fs.writeFileSync(
    feb,
    ['Stad;Medewerker;Id;Kwinting', 'Rome;Cid;3;10%', 'Paris;Bob;2;5%'].join('\n'),
  );

  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([jan, feb]);
  await expect(page.getByText('Combine CSV files')).toBeVisible();
  await expect(page.getByText('orders-jan.csv')).toBeVisible();
  await expect(page.getByText('orders-feb.csv')).toBeVisible();

  await page.getByTestId('merge-to-mapping').click();
  // synonym suggestions are shown (Medewerker→Name, Stad→City), not applied silently
  await expect(page.getByText('synonym')).toHaveCount(2);

  await page.getByTestId('merge-to-options').click();
  await page.getByRole('radio', { name: /Remove fully identical/ }).click();
  await expect(page.getByTestId('merge-dup-count')).toContainText('2 duplicate rows will be removed');
  await page.getByTestId('merge-commit').click();

  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Cid', { exact: true })).toBeVisible();
  // jan(3, one exact dup) + feb(2, Bob row aligns identical) − 2 duplicates = 3 rows
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
});

test('combine CSVs from workspace appends as a new worksheet', async ({ page }) => {
  const a = path.join(process.cwd(), 'tests/fixtures/comb-a.csv');
  const b = path.join(process.cwd(), 'tests/fixtures/comb-b.csv');
  fs.writeFileSync(a, ['Id,Val', '1,x'].join('\n'));
  fs.writeFileSync(b, ['Val,Id', 'y,2'].join('\n'));

  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(1);
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-combine-csv').click();
  await page.getByTestId('combine-workspace-input').setInputFiles([a, b]);
  await page.getByTestId('merge-to-mapping').click();
  await page.getByTestId('merge-to-options').click();
  await page.getByTestId('merge-commit').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await expect(page.getByText('y', { exact: true })).toBeVisible();
  await expect(page.getByText('2 of 2 rows')).toBeVisible();
});

test('transform panel: uppercase preview, apply, undo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByTestId('transform-toggle').click();
  await page.getByTestId('transform-kind').selectOption('upperCase');
  await page.getByTestId('transform-param-column').selectOption({ label: 'Product' });
  await expect(page.getByTestId('transform-preview')).toContainText('WIRELESS MOUSE');
  await page.getByTestId('transform-add-step').click();
  await page.getByTestId('transform-apply-all').click();
  await page.getByRole('button', { name: 'Apply transformations' }).click();
  await expect(page.getByText('WIRELESS MOUSE', { exact: true }).first()).toBeVisible();
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('Wireless Mouse', { exact: true }).first()).toBeVisible();
});

test('profile with incompatible column is skipped gracefully on another sheet', async ({ page }) => {
  const fixture = await makeTwoSheetFixture('profile-compat');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('xlsx-read-all').click();
  await page.getByTestId('open-workbook-all').click();
  // On Mensen: save a profile that uppercases Naam.
  await page.getByTestId('transform-toggle').click();
  await page.getByTestId('transform-kind').selectOption('upperCase');
  await page.getByTestId('transform-param-column').selectOption({ label: 'Naam' });
  await page.getByTestId('transform-add-step').click();
  await page.getByTestId('transform-profile-name').fill('Shout names');
  await page.getByTestId('transform-save-profile').click();
  // Switch to Tweede (different columns) and apply the profile from the panel list.
  await page.keyboard.press('Escape');
  await page.getByTestId('sheet-tab').filter({ hasText: 'Tweede' }).click();
  await page.getByTestId('transform-toggle').click();
  await page.getByRole('button', { name: 'Load profile Shout names steps' }).click();
  // The incompatible step is explained in the panel and Apply stays disabled
  // (every step errors on this sheet) — nothing is silently applied or lost.
  await expect(page.getByTestId('transform-errors')).toContainText('not found in this worksheet');
  await expect(page.getByTestId('transform-apply-all')).toBeDisabled();
  await expect(page.getByTestId('data-table').getByText('Alleen dit blad')).toBeVisible();
});

test('merge then transform: combined sheet can be transformed + undone', async ({ page }) => {
  const a = path.join(process.cwd(), 'tests/fixtures/mt-a.csv');
  const b = path.join(process.cwd(), 'tests/fixtures/mt-b.csv');
  fs.writeFileSync(a, ['Id,Val', '1,alpha'].join('\n'));
  fs.writeFileSync(b, ['Val,Id', 'beta,2'].join('\n'));
  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([a, b]);
  await page.getByTestId('merge-to-mapping').click();
  await page.getByTestId('merge-to-options').click();
  await page.getByTestId('merge-commit').click();
  await expect(page.getByText('beta', { exact: true })).toBeVisible();
  await page.getByTestId('transform-toggle').click();
  await page.getByTestId('transform-kind').selectOption('upperCase');
  await page.getByTestId('transform-param-column').selectOption({ label: 'Val' });
  await page.getByTestId('transform-add-step').click();
  await page.getByTestId('transform-apply-all').click();
  await page.getByRole('button', { name: 'Apply transformations' }).click();
  await expect(page.getByText('ALPHA', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('alpha', { exact: true })).toBeVisible();
});

test('join mode: left join with duplicate-key warning, no row multiplication', async ({ page }) => {
  const customers = path.join(process.cwd(), 'tests/fixtures/join-customers.csv');
  const orders = path.join(process.cwd(), 'tests/fixtures/join-orders.csv');
  fs.writeFileSync(customers, ['Id,Name', '1,Ada', '2,Bob', '3,Cid'].join('\n'));
  fs.writeFileSync(orders, ['CustomerId,Product', '1,Lamp', '1,Mouse', '9,Ghost'].join('\n'));

  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([customers, orders]);
  await page.getByTestId('merge-mode-join').click();
  await page.getByTestId('merge-to-mapping').click();
  await expect(page.getByTestId('join-stats')).toContainText('1 of 3 rows matched');
  await expect(page.getByTestId('join-stats')).toContainText('first match is used');
  await page.getByTestId('merge-to-options').click();
  await expect(page.getByTestId('join-summary')).toContainText('never multiplied');
  await page.getByTestId('merge-commit').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  await expect(page.getByText('Lamp', { exact: true })).toBeVisible();
  await expect(page.getByText('Mouse', { exact: true })).toHaveCount(0);
});

test('advanced join: multi-key full join keeps left-only and right-only rows (0.4.0 Fase 4)', async ({ page }) => {
  const customers = path.join(process.cwd(), 'tests/fixtures/join4-customers.csv');
  const orders = path.join(process.cwd(), 'tests/fixtures/join4-orders.csv');
  fs.writeFileSync(customers, ['Id,Region,Name', '1,EU,Ada', '1,US,AdaUS', '2,EU,Bob'].join('\n'));
  fs.writeFileSync(orders, ['Id,Region,Item', '1,EU,Lamp', '3,EU,Ghost'].join('\n'));

  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([customers, orders]);
  await page.getByTestId('merge-mode-join').click();
  await page.getByTestId('merge-to-mapping').click();
  // Second key pair: Region ↔ Region (both files' second column, index 1).
  await page.getByTestId('join-add-pair').click();
  await page.getByTestId('join-left-key-2').selectOption('1');
  await page.getByTestId('join-right-key-2').selectOption('1');
  await page.getByRole('radio', { name: 'Keep all rows from both files' }).check();
  await expect(page.getByTestId('join-stats')).toContainText('Expected result: 4 rows');
  await page.getByTestId('merge-to-options').click();
  await page.getByTestId('merge-commit').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('4 of 4 rows')).toBeVisible();
  await expect(page.getByText('Lamp', { exact: true })).toBeVisible();
  await expect(page.getByText('Ghost', { exact: true })).toBeVisible();
  await expect(page.getByText('AdaUS', { exact: true })).toBeVisible();
});

test('advanced join: many-to-many requires explicit opt-in before building (0.4.0 Fase 4)', async ({ page }) => {
  const left = path.join(process.cwd(), 'tests/fixtures/join4-left.csv');
  const right = path.join(process.cwd(), 'tests/fixtures/join4-right.csv');
  fs.writeFileSync(left, ['Id,Name', '1,Ada'].join('\n'));
  fs.writeFileSync(right, ['Id,Item', '1,Lamp', '1,Mouse', '1,Cable'].join('\n'));

  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([left, right]);
  await page.getByTestId('merge-mode-join').click();
  await page.getByTestId('merge-to-mapping').click();
  await page.getByTestId('join-match-all').check();
  await expect(page.getByTestId('join-optin-required')).toBeVisible();
  await page.getByTestId('merge-to-options').click();
  await expect(page.getByTestId('merge-commit')).toBeDisabled();
  await page.locator('button').filter({ hasText: /^Back$/ }).click();
  await page.getByTestId('join-allow-many').check();
  await expect(page.getByTestId('join-optin-required')).toHaveCount(0);
  await page.getByTestId('merge-to-options').click();
  await page.getByTestId('merge-commit').click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
  await expect(page.getByText('Mouse', { exact: true })).toBeVisible();
  await expect(page.getByText('Cable', { exact: true })).toBeVisible();
});

test('advanced join: expected output over 1M rows is refused in preview (0.4.0 Fase 4)', async ({ page }) => {
  const left = path.join(process.cwd(), 'tests/fixtures/join4-big-left.csv');
  const right = path.join(process.cwd(), 'tests/fixtures/join4-big-right.csv');
  fs.writeFileSync(left, ['K,V', ...Array.from({ length: 1001 }, () => 'k,x')].join('\n'));
  fs.writeFileSync(right, ['K,W', ...Array.from({ length: 1000 }, () => 'k,y')].join('\n'));

  await page.goto('/');
  await page.getByTestId('combine-input').setInputFiles([left, right]);
  await page.getByTestId('merge-mode-join').click();
  await page.getByTestId('merge-to-mapping').click();
  await page.getByRole('radio', { name: 'Only rows that match' }).check();
  await page.getByTestId('join-match-all').check();
  await page.getByTestId('join-allow-many').check();
  await expect(page.getByTestId('join-limit-exceeded')).toContainText('1,000,000');
  await page.getByTestId('merge-to-options').click();
  await expect(page.getByTestId('merge-commit')).toBeDisabled();
});

test('export template: save with hidden column, apply, verify export columns', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  // Hide Price in the editor, then capture that layout as a template.
  await page.getByTestId('columns-toggle').click();
  await page.getByRole('button', { name: 'Hide Price' }).click();
  await page.getByTestId('export-open').click();
  await page.getByTestId('export-template-name').fill('Finance check');
  await page.getByTestId('export-template-save').click();
  await expect(page.getByTestId('template-preview')).toContainText('Sample orders');
  await expect(page.getByTestId('template-preview')).not.toContainText('Price');

  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('export-confirm').click(),
  ]);
  const outPath = path.join(process.cwd(), 'tests/fixtures/template-export.xlsx');
  await dl.saveAs(outPath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(fs.readFileSync(outPath).buffer.slice(0) as ArrayBuffer);
  const ws = wb.getWorksheet(1)!;
  const headers = [1, 2, 3, 4, 5, 6, 7].map((c) => String(ws.getRow(1).getCell(c).value ?? ''));
  expect(headers).toContain('Product');
  expect(headers).not.toContain('Price');
  expect(ws.getRow(2).getCell(2).value).toBe('Wireless Mouse');
});

test('language: manual nl override shows Dutch UI', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sheetslicer-locale', 'nl'));
  await page.goto('/');
  await expect(page.getByText('Jouw data. Jouw workflow.').first()).toBeVisible();
  await expect(page.getByTestId('language-select')).toHaveValue('nl');
});

test('language: browser detection de-DE when no override stored', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['de-DE'] });
    Object.defineProperty(navigator, 'language', { get: () => 'de-DE' });
    try {
      localStorage.removeItem('sheetslicer-locale');
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await expect(page.getByText('Deine Daten. Dein Workflow.').first()).toBeVisible();
});

test('language: header selector switches to fr and persists the choice', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('language-select').selectOption('fr');
  await expect(page.getByText('Vos données. Votre workflow.').first()).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem('sheetslicer-locale'));
  expect(stored).toBe('fr');
});

test('redo: edit → undo → redo, new edit clears redo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Zed Mouse');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Zed Mouse', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('Wireless Mouse', { exact: true }).first()).toBeVisible();
  await page.keyboard.press('Control+Shift+Z');
  await expect(page.getByText('Zed Mouse', { exact: true })).toBeVisible();
  // undo again, then a NEW edit must clear redo
  await page.keyboard.press('Control+Z');
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Other Mouse');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('redo-button')).toBeDisabled();
  await page.keyboard.press('Control+Shift+Z');
  await expect(page.getByText('Zed Mouse', { exact: true })).toHaveCount(0);
});

test('shortcuts: Ctrl+F focuses search, Ctrl+S opens export, Escape closes top overlay, ? opens help', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.keyboard.press('Control+F');
  await expect(page.getByTestId('global-search')).toBeFocused();
  await page.keyboard.press('Control+S');
  await expect(page.getByTestId('export-filename')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-filename')).toHaveCount(0);
  // move focus out of the search field so '?' is not typing-guarded
  await page.getByTestId('data-table').click();
  await page.keyboard.press('?');
  await expect(page.getByTestId('shortcuts-dialog')).toBeVisible();
  await expect(page.getByTestId('shortcuts-dialog')).toContainText('Undo');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcuts-dialog')).toHaveCount(0);
});

test('shortcuts do not intercept typing in inputs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Typed Mouse');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Typed Mouse', { exact: true })).toBeVisible();
  // focus search, type something, Ctrl+Z must NOT undo the data edit
  await page.getByTestId('global-search').click();
  await page.keyboard.type('wire');
  await page.keyboard.press('Control+Z');
  await page.getByTestId('global-search').fill('');
  await expect(page.getByText('Typed Mouse', { exact: true })).toBeVisible();
});

async function dropFiles(page: import('@playwright/test').Page, specs: { name: string; content: string; type: string }[]) {
  await page.evaluate((items) => {
    const dt = new DataTransfer();
    for (const s of items) dt.items.add(new File([s.content], s.name, { type: s.type }));
    const el = document.querySelector('[data-testid="data-table"]')!;
    const fire = (type: string) =>
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    fire('dragenter');
    fire('dragover');
    fire('drop');
  }, specs);
}

test('drag and drop: single CSV appends a sheet via preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await dropFiles(page, [{ name: 'extra.csv', content: 'A,B\n1,2', type: 'text/csv' }]);
  await expect(page.getByText('Check your file')).toBeVisible();
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
});

test('drag and drop: multiple CSVs open the merge wizard; invalid files rejected', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await dropFiles(page, [
    { name: 'one.png', content: 'not-an-image', type: 'image/png' },
  ]);
  await expect(page.getByText(/only CSV and Excel/)).toBeVisible();
  await dropFiles(page, [
    { name: 'a.csv', content: 'Id,Val\n1,x', type: 'text/csv' },
    { name: 'b.csv', content: 'Val,Id\ny,2', type: 'text/csv' },
  ]);
  await expect(page.getByText('Combine CSV files')).toBeVisible();
  await expect(page.getByText('a.csv')).toBeVisible();
});

test('autosave status: edit → dirty/saving → saved, persists across refresh', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', { timeout: 10000 });
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Saved Mouse');
  await page.keyboard.press('Enter');
  await expect.poll(async () => page.getByTestId('save-status').getAttribute('data-status'), { timeout: 10000 }).toBe('saved');
  await page.reload();
  await page.getByRole('button', { name: /Sample orders/ }).first().click();
  await expect(page.getByText('Saved Mouse', { exact: true })).toBeVisible();
});

test('autosave status: simulated IndexedDB failure shows error, retry recovers', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', {
      get() {
        if ((window as unknown as { __failIdb?: boolean }).__failIdb) throw new Error('idb unavailable');
        return real;
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', { timeout: 10000 });
  await page.evaluate(() => {
    (window as unknown as { __failIdb: boolean }).__failIdb = true;
  });
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Retry Mouse');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status-error')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('save-status-error')).toContainText('Save failed');
  // recover: allow IDB again and retry from the indicator
  await page.evaluate(() => {
    (window as unknown as { __failIdb: boolean }).__failIdb = false;
  });
  await page.getByTestId('save-status-error').click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', { timeout: 10000 });
});

test('autosave status follows the UI language (nl)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sheetslicer-locale', 'nl'));
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeelddata/i }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByText('Wireless Mouse', { exact: true }).first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('NL Mouse');
  await page.keyboard.press('Enter');
  await expect.poll(async () => page.getByTestId('save-status').innerText(), { timeout: 10000 }).toContain('Opgeslagen');
});

test('column context menu: duplicate via right-click, undo removes it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await expect(page.getByTestId('column-context-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Duplicate column' }).click();
  await expect(page.getByText('Product copy', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('Product copy', { exact: true })).toHaveCount(0);
});

test('column context menu: keyboard navigation duplicates, Escape closes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await expect(page.getByTestId('column-context-menu')).toBeVisible();
  // first item (Rename) is focused; ArrowDown to Duplicate, Enter activates
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Product copy', { exact: true })).toBeVisible();
  // reopen and Escape-close
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await expect(page.getByTestId('column-context-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('column-context-menu')).toHaveCount(0);
});

test('column context menu: clear contents requires confirmation, undo restores', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Clear column contents' }).click();
  await page.getByRole('button', { name: 'Clear column' }).click();
  await expect(page.getByText('Wireless Mouse', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+Z');
  await expect(page.getByText('Wireless Mouse', { exact: true }).first()).toBeVisible();
});

test('column context menu: delete cancel keeps column, hide/show round-trips', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  // delete → cancel keeps the column
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove column' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Product', { exact: true })).toBeVisible();
  // hide via menu, show again via Columns panel
  await page.getByText('Product', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Hide column' }).click();
  await expect(page.getByText('Product', { exact: true })).toHaveCount(0);
  await page.getByTestId('columns-toggle').click();
  await page.getByRole('button', { name: 'Show Product' }).click();
  await expect(page.getByText('Product', { exact: true })).toBeVisible();
});

test('column context menu: chevron button opens it (touch path) and type submenu applies', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await page.getByTestId('column-menu-button').first().click();
  await expect(page.getByTestId('column-context-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: /Data type/ }).click();
  await page.getByRole('menuitem', { name: 'Number' }).click();
  await expect(page.getByTestId('column-context-menu')).toHaveCount(0);
  // the first column (Order ID) is numeric already; assert no error toast and table intact
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText(/Export failed|failed/i)).toHaveCount(0);
});

async function openWide(page: import('@playwright/test').Page) {
  const cols = Array.from({ length: 40 }, (_, i) => `Col${String(i + 1).padStart(2, '0')}`);
  const widePath = path.join(process.cwd(), 'tests/fixtures/wide-freeze.csv');
  fs.writeFileSync(widePath, [cols.join(','), cols.map((c) => `${c} value`).join(',')].join('\n'));
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(widePath);
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
}

async function scrollWide(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="data-table"]')!;
    el.scrollLeft = 900;
  });
  await page.waitForTimeout(300);
}

test('freeze: first column stays pinned while scrolling horizontally; unfreeze releases it', async ({ page }) => {
  await openWide(page);
  await page.getByText('Col01', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Freeze column' }).click();
  await scrollWide(page);
  const first = await page.getByText('Col01', { exact: true }).boundingBox();
  const second = await page.getByText('Col02', { exact: true }).boundingBox();
  expect(first).not.toBeNull();
  expect(first!.x).toBeLessThan(200); // pinned near the left edge
  expect(second).not.toBeNull();
  expect(second!.x).toBeLessThan(0); // scrolled away
  await page.getByText('Col01', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unfreeze columns' }).click();
  await scrollWide(page);
  const first2 = await page.getByText('Col01', { exact: true }).boundingBox();
  expect(first2!.x).toBeLessThan(0);
});

test('freeze: through second column pins both; freeze persists across refresh', async ({ page }) => {
  await openWide(page);
  await page.getByText('Col02', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Freeze through this column' }).click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', { timeout: 10000 });
  await scrollWide(page);
  const first = await page.getByText('Col01', { exact: true }).boundingBox();
  const second = await page.getByText('Col02', { exact: true }).boundingBox();
  expect(first!.x).toBeLessThan(200);
  expect(second!.x).toBeGreaterThan(first!.x + 80);
  expect(second!.x).toBeLessThan(400);
  await page.reload();
  await page.getByRole('button', { name: /wide-freeze/ }).first().click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await scrollWide(page);
  const first2 = await page.getByText('Col01', { exact: true }).boundingBox();
  expect(first2!.x).toBeLessThan(200);
});

test('quality: sample data shows findings, panel opens, column select works', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByTestId('quality-chip')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('quality-panel')).toBeVisible();
  await expect(page.getByTestId('quality-panel')).toContainText('Empty cells');
  await expect(page.getByTestId('quality-panel')).toContainText('Duplicate values');
  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('quality-panel')).toHaveCount(0);
});

test('quality: hidden column becomes visible when its finding is clicked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  // hide Product via Columns panel
  await page.getByTestId('columns-toggle').click();
  await page.getByRole('button', { name: 'Hide Product' }).click();
  await expect(page.getByText('Product', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('quality-toggle').click();
  const panel = page.getByTestId('quality-panel');
  await expect(panel).toBeVisible();
  // Product column header button inside the panel (empty-cell findings exist for it)
  await panel.locator('button', { hasText: 'Product' }).first().click();
  await expect(page.getByText('Product', { exact: true }).first()).toBeVisible();
});

test('quality: padded cells deep-link to Transform trim preset and apply', async ({ page }) => {
  const paddedPath = path.join(process.cwd(), 'tests/fixtures/quality-padded.csv');
  fs.writeFileSync(paddedPath, 'Name,City\n"  Ada  "," Paris"\nBob,Lyon\n"  Bob",Nice\n');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(paddedPath);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('quality-toggle').click();
  const panel = page.getByTestId('quality-panel');
  await expect(panel).toContainText('Leading/trailing spaces');
  await panel.getByRole('button', { name: /Fix in Transform/ }).first().click();
  const transformPanel = page.getByRole('complementary', { name: 'Transformations' });
  await expect(transformPanel).toBeVisible();
  await expect(transformPanel).toContainText('Trim whitespace');
  await expect(page.locator('[data-testid="data-table"] [title="  Ada  "]')).toHaveCount(1);
  await page.getByTestId('transform-apply-all').click();
  await page.getByRole('button', { name: 'Apply transformations' }).click();
  await expect(page.locator('[data-testid="data-table"] [title="Ada"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="data-table"] [title="  Ada  "]')).toHaveCount(0);
});

test('quality: clean dataset reports no issues', async ({ page }) => {
  const cleanPath = path.join(process.cwd(), 'tests/fixtures/quality-clean.csv');
  fs.writeFileSync(cleanPath, 'Id,Name\n1,Ada\n2,Bob\n3,Cid\n');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(cleanPath);
  await page.getByTestId('open-editor').click();
  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('quality-panel')).toContainText('No issues found', { timeout: 10000 });
  await expect(page.getByTestId('quality-chip')).toHaveCount(0);
});

test('import profile: save EU settings, reapply on next file, manage and delete', async ({ page }) => {
  const euPath = path.join(process.cwd(), 'tests/fixtures/import-eu.csv');
  fs.writeFileSync(euPath, 'Naam;Bedrag\nAda;1.234,56\nBob;12,5\n');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(euPath);
  await expect(page.getByTestId('delimiter-select')).toHaveValue(';');
  await page.getByTestId('import-decimal-select').selectOption(',');
  await page.getByTestId('import-thousands-select').selectOption('.');
  // normalization is visible in the preview before import
  await expect(page.locator('[title="1234.56"]')).toHaveCount(1);
  await page.getByTestId('import-profile-name').fill('EU shop');
  await page.getByTestId('import-profile-save').click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  // back to auto resets the selects
  await page.getByTestId('import-profile-select').selectOption('');
  await expect(page.getByTestId('import-decimal-select')).toHaveValue('auto');
  await expect(page.locator('[title="1.234,56"]')).toHaveCount(1);
  // re-select the profile → applied again; open and verify editor values
  const profileId = await page.getByTestId('import-profile-select').locator('option', { hasText: 'EU shop' }).getAttribute('value');
  await page.getByTestId('import-profile-select').selectOption(profileId!);
  await expect(page.locator('[title="1234.56"]')).toHaveCount(1);
  await page.getByTestId('open-editor').click();
  await expect(page.locator('[data-testid="data-table"] [title="1234.56"]')).toHaveCount(1);
  // profile persists across reload (back at preview via Home → file again is covered by storage; check localStorage)
  const stored = await page.evaluate(() => localStorage.getItem('sheetslicer-import-profiles-v1'));
  expect(stored).toContain('EU shop');
});

test('import profile: rename, duplicate and delete with confirmation', async ({ page }) => {
  const euPath = path.join(process.cwd(), 'tests/fixtures/import-eu2.csv');
  fs.writeFileSync(euPath, 'A,B\n1,2\n');
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(euPath);
  await page.getByTestId('import-profile-name').fill('Base');
  await page.getByTestId('import-profile-save').click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  // rename via name input + blur
  await page.getByTestId('import-profile-name').fill('Renamed');
  await page.getByTestId('import-profile-name').blur();
  await expect(page.getByTestId('import-profile-select').locator('option', { hasText: 'Renamed' })).toHaveCount(1);
  // duplicate
  await page.getByTestId('import-profile-duplicate').click();
  await expect(page.getByTestId('import-profile-select').locator('option', { hasText: 'Renamed copy' })).toHaveCount(1);
  // delete with confirmation dialog (cancel first)
  await page.getByTestId('import-profile-delete').click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('import-profile-select').locator('option', { hasText: 'Renamed copy' })).toHaveCount(1);
  await page.getByTestId('import-profile-delete').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete profile' }).click();
  await expect(page.getByTestId('import-profile-select').locator('option', { hasText: 'Renamed copy' })).toHaveCount(0);
});

test('theme toggle switches to dark mode', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /dark theme/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
