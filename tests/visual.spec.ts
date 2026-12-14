import { expect, test } from '@playwright/test';

// 0.7.0 Fase 1: visuele baseline-screenshots (light + dark, desktop + mobiel).
// Er bestonden vóór Fase 1 nul screenshot-assertions; deze specs zijn het vangnet
// voor de token-/primitive-migraties in Fase 2/3. Baselines staan in
// tests/visual.spec.ts-snapshots/; bijwerken alleen bewust via
// `pnpm playwright test tests/visual.spec.ts --update-snapshots` na visuele review.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-locale', 'en');
    } catch {
      /* ignore */
    }
  });
});

async function openEditor(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  // Toast (role=status, 4,5s) zou anders in de baseline belanden.
  await expect(page.getByText('Sample data loaded')).toBeHidden({ timeout: 10_000 });
}

// Save-status toont een klok (HH:MM) — maskeren houdt baselines stabiel over minuten.
const timeMask = (page: import('@playwright/test').Page) => [
  page.getByTestId('save-status'),
  page.getByTestId('save-status-bar'),
];

test('visual: home light', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByText('Drag & drop your CSV or Excel file here')).toBeVisible();
  await expect(page).toHaveScreenshot('home-light.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2 });
});

test('visual: home dark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-theme', 'dark');
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await expect(page.getByText('Drag & drop your CSV or Excel file here')).toBeVisible();
  await expect(page).toHaveScreenshot('home-dark.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2 });
});

test('visual: editor light', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await expect(page).toHaveScreenshot('editor-light.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2, mask: timeMask(page) });
});

test('visual: editor dark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-theme', 'dark');
    } catch {
      /* ignore */
    }
  });
  await openEditor(page);
  await expect(page).toHaveScreenshot('editor-dark.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2, mask: timeMask(page) });
});

test('visual: command palette', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('command-palette')).toBeVisible();
  await expect(page).toHaveScreenshot('command-palette.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2, mask: timeMask(page) });
});

test('visual: delete-sheet dialog (ModalShell via Dialog)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  // Delete-knop bestaat pas bij >1 sheet; voeg er een toe via het SheetTabs-menu
  // (tevens de eerste adoptie van de Menu-primitive).
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-blank').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  await page.getByTestId('sheet-tab').first().hover();
  await page.getByTestId('sheet-delete').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveScreenshot('delete-sheet-dialog.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2, mask: timeMask(page) });
});

test('visual: editor mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page);
  await expect(page).toHaveScreenshot('editor-mobile.png', { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.05, threshold: 0.2, mask: timeMask(page) });
});
