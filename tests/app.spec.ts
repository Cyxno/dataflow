import { expect, test } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const fixture = path.join(process.cwd(), 'tests/fixtures/people.csv');

test('home shows upload zone and privacy statement', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Drag & drop your CSV file here')).toBeVisible();
  await expect(page.getByText('Your files stay on your device').first()).toBeVisible();
});

test('sample data opens directly in the editor', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Sample orders')).toBeVisible();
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
  await page.getByRole('button', { name: /Remove duplicate rows/ }).click();
  await expect(page.getByText('Remove duplicate rows')).toBeVisible();
  await page.getByRole('button', { name: 'Remove duplicates', exact: true }).click();
  await expect(page.getByText('3 of 3 rows')).toBeVisible();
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

test('theme toggle switches to dark mode', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /dark theme/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
