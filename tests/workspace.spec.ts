import { expect, test } from '@playwright/test';

// 0.7.0 Fase 2 regressietests voor het workspace-redesign:
// - toolbar op één rij bij 1440px (geen wrapping meer)
// - filters/FindReplace als overlay: gridhoogte blijft stabiel
// - tabbed inspector: Quality/Columns/Transform/Recipes bereikbaar, ESC sluit
// - zichtbare ⌘K-knop opent de command palette
// - save-status in editor-statusbalk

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
}

test('workspace: toolbar is a single row at 1440px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const toolbar = page.getByTestId('editor-toolbar');
  const box = await toolbar.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeLessThan(60);
  const findToggle = await page.getByTestId('findreplace-toggle').boundingBox();
  const exportBtn = await page.getByTestId('export-open').boundingBox();
  expect(findToggle).not.toBeNull();
  expect(exportBtn).not.toBeNull();
  // Zelfde rij: verticale middelpunten binnen enkele px.
  expect(Math.abs(findToggle!.y + findToggle!.height / 2 - (exportBtn!.y + exportBtn!.height / 2))).toBeLessThan(6);
  // Export staat rechts gepind (na de Inspecteren-groep).
  expect(exportBtn!.x).toBeGreaterThan(1000);
});

test('workspace: filters overlay keeps grid height stable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const before = await page.getByTestId('data-table').boundingBox();
  expect(before).not.toBeNull();
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByText('No filters yet')).toBeVisible();
  const during = await page.getByTestId('data-table').boundingBox();
  expect(during).not.toBeNull();
  expect(Math.abs(during!.height - before!.height)).toBeLessThanOrEqual(2);
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByText('No filters yet')).toBeHidden();
  const after = await page.getByTestId('data-table').boundingBox();
  expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(2);
});

test('workspace: tabbed inspector switches quality/columns/transform/recipes and Escape closes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);

  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('inspector-panel')).toBeVisible();
  await expect(page.getByTestId('quality-panel')).toBeVisible();
  await expect(page.getByTestId('inspector-tab-quality')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('inspector-tab-columns').click();
  await expect(page.getByLabel('Column name').first()).toBeVisible();
  await expect(page.getByTestId('quality-panel')).toBeHidden();

  await page.getByTestId('transform-toggle').click();
  await expect(page.getByTestId('transform-kind')).toBeVisible();
  await expect(page.getByTestId('inspector-tab-transform')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('inspector-tab-recipes').click();
  await expect(page.getByTestId('recipe-panel')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inspector-panel')).toBeHidden();
});

test('workspace: ⌘K header button opens the command palette', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('command-palette-open').click();
  await expect(page.getByTestId('command-palette')).toBeVisible();
  await expect(page.getByTestId('palette-input')).toBeVisible();
});

test('workspace: save status is visible in the editor status bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const bar = page.getByTestId('save-status-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute('data-status', /saved|dirty|saving|session/);
});
