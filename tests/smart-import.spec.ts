/**
 * Smart Import Detection — E2E (0.8.0 Fase E).
 * Synthetic XLSX (ExcelJS) and CSV fixtures exercise the real wizard:
 * detection panel, manual header-row correction, block selection,
 * merged titles and the styled-only empty-sheet message.
 */
import { expect, test } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-locale', 'en');
    } catch {
      /* ignore */
    }
  });
});

let counter = 0;
async function writeFixture(build: (wb: ExcelJS.Workbook) => void): Promise<string> {
  const wb = new ExcelJS.Workbook();
  build(wb);
  const fixture = path.join(process.cwd(), `tests/fixtures/smart-${process.pid}-${counter++}.xlsx`);
  await wb.xlsx.writeFile(fixture);
  return fixture;
}

test.afterEach(async () => {
  // Fixtures are regenerated per run; clean the ones this process wrote.
  const dir = path.join(process.cwd(), 'tests/fixtures');
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(`smart-${process.pid}-`)) fs.unlinkSync(path.join(dir, name));
  }
});

test('XLSX: header in row 3 under a title is detected and shown before import', async ({ page }) => {
  const fixture = await writeFixture((wb) => {
    const ws = wb.addWorksheet('Rapport');
    ws.addRow(['Jaaroverzicht 2026']);
    ws.addRow([]);
    ws.addRow(['Naam', 'Leeftijd']);
    ws.addRow(['Anna', 31]);
    ws.addRow(['Bram', 42]);
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByText('Check your Excel file')).toBeVisible();
  const panel = page.getByTestId('smart-detection-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('A3:B5');
  await expect(panel).toContainText('rows above the table were skipped');
  await expect(page.getByText('Anna', { exact: true }).first()).toBeVisible();
  await page.getByTestId('open-editor-xlsx').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Anna', { exact: true })).toBeVisible();
  await expect(page.getByText('Jaaroverzicht 2026')).toHaveCount(0);
});

test('XLSX: manual header-row correction overrides the detection', async ({ page }) => {
  const fixture = await writeFixture((wb) => {
    const ws = wb.addWorksheet('Rapport');
    ws.addRow(['Jaaroverzicht 2026']);
    ws.addRow([]);
    ws.addRow(['Naam', 'Leeftijd']);
    ws.addRow(['Anna', 31]);
    ws.addRow(['Bram', 42]);
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByTestId('smart-detection-panel')).toBeVisible();
  // Force row 1 (the title) to be the header: preview labels change.
  await page.getByTestId('smart-header-row-select').selectOption('1');
  await expect(page.getByText('Jaaroverzicht 2026', { exact: true }).first()).toBeVisible();
  // Back to automatic: real header returns.
  await page.getByTestId('smart-header-row-select').selectOption('auto');
  await expect(page.getByText('Naam', { exact: true }).first()).toBeVisible();
  await page.getByTestId('open-editor-xlsx').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Bram', { exact: true })).toBeVisible();
});

test('XLSX: merged title above the header does not become a data row', async ({ page }) => {
  const fixture = await writeFixture((wb) => {
    const ws = wb.addWorksheet('Rapport');
    ws.mergeCells('A1:B1');
    ws.getCell('A1').value = 'Jaaroverzicht 2026';
    ws.addRow([]);
    ws.addRow(['Naam', 'Leeftijd']);
    ws.addRow(['Anna', 31]);
    ws.addRow(['Bram', 42]);
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByTestId('smart-detection-panel')).toBeVisible();
  await page.getByTestId('open-editor-xlsx').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Anna', { exact: true })).toBeVisible();
  await expect(page.getByText('Jaaroverzicht 2026')).toHaveCount(0);
});

test('XLSX: two tables on one sheet can be selected separately', async ({ page }) => {
  const fixture = await writeFixture((wb) => {
    const ws = wb.addWorksheet('Rapport');
    ws.addRow(['Naam', 'Leeftijd']);
    ws.addRow(['Anna', 31]);
    ws.addRow([]);
    ws.addRow(['Product', 'Prijs']);
    ws.addRow(['Stoel', 249.95]);
    ws.addRow(['Tafel', 499]);
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  const panel = page.getByTestId('smart-detection-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('separate tables detected');
  await page.getByTestId('smart-block-select').selectOption('1');
  await expect(page.getByText('Stoel', { exact: true }).first()).toBeVisible();
  await page.getByTestId('open-editor-xlsx').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Stoel', { exact: true })).toBeVisible();
});

test('XLSX: formatting-only sheet explains itself instead of a generic empty message', async ({ page }) => {
  const fixture = await writeFixture((wb) => {
    const ws = wb.addWorksheet('Opgemaakt');
    const c = ws.getCell('A1');
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
    const c2 = ws.getCell('B2');
    c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00FF00' } };
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture);
  const alert = page.getByTestId('smart-empty-sheet');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('formatting but no cell values');
});

test('CSV: title rows above a semicolon header are detected', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'rapport.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Jaaroverzicht 2026\n\nNaam;Leeftijd\nAnna;31\nBram;42\n', 'utf-8'),
  });
  await expect(page.getByText('Check your file')).toBeVisible();
  const panel = page.getByTestId('smart-detection-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByText('Anna', { exact: true }).first()).toBeVisible();
  await page.getByTestId('open-editor').click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  await expect(page.getByText('Anna', { exact: true })).toBeVisible();
  await expect(page.getByText('Jaaroverzicht 2026')).toHaveCount(0);
});

test('CSV: manual header-row choice overrides detection', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'rapport.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Jaaroverzicht 2026\n\nNaam;Leeftijd\nAnna;31\n', 'utf-8'),
  });
  await expect(page.getByTestId('smart-detection-panel')).toBeVisible();
  await page.getByTestId('smart-header-row-select').selectOption('none');
  // Without a header the title row is data again (shown as Column 1 values).
  await expect(page.getByText('Jaaroverzicht 2026', { exact: true }).first()).toBeVisible();
});
