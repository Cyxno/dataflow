import { expect, test } from '@playwright/test';

// 0.7.0 Fase 4 regressietests:
// - geen horizontale overflow op 8 breedtes (Home + Editor)
// - sheet-tabs: pijltjestoetsen/Home/End + roving tabindex (APG-patroon)
// - programmatische heading-focus zonder zichtbare outline
// - inspector: focus naar sluitknop bij openen, herstel bij sluiten (ESC)
// - inspector binnen viewport op 320px
// - touch targets >= 40px bij coarse pointers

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

const WIDTHS = [320, 375, 430, 768, 1024, 1280, 1440, 1920];

test('fase4: no horizontal overflow at 8 widths (home + editor)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('file-input')).toBeAttached();
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `home @${w}px`).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `editor @${w}px`).toBeLessThanOrEqual(1);
  }
});

test('fase4: sheet tabs arrow-key navigation moves selection and focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await page.getByTestId('sheet-add').click();
  await page.getByTestId('sheet-add-blank').click();
  await expect(page.getByTestId('sheet-tab')).toHaveCount(2);
  const tabs = page.getByTestId('sheet-tab');
  // Nieuw blanco blad is actief en heeft de tabindex (roving).
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await tabs.last().focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
});

test('fase4: wizard heading focus has no visible outline', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('[data-testid="file-input"]', 'tests/fixtures/people.csv');
  const heading = page.locator('h1[tabindex="-1"]');
  await expect(heading).toBeVisible();
  const outlineStyle = await heading.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outlineStyle).toBe('none');
});

test('fase4: inspector moves focus to close button and restores it on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('inspector-panel')).toBeVisible();
  await expect(page.getByTestId('inspector-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inspector-panel')).toBeHidden();
  await expect(page.getByTestId('quality-toggle')).toBeFocused();
});

test('fase4: inspector stays within a 320px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openEditor(page);
  await page.getByTestId('quality-toggle').click();
  const box = await page.getByTestId('inspector-panel').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(321);
});

test('fase5-review: one Escape closes only the top layer (export over inspector)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await page.getByTestId('quality-toggle').click();
  await expect(page.getByTestId('inspector-panel')).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('export-filename')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-filename')).toBeHidden();
  // De inspector eronder blijft open (review H1: geen cascade naar Editor-chain).
  await expect(page.getByTestId('inspector-panel')).toBeVisible();
});

test('fase5-review: transform draft survives inspector tab switches', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  await page.getByTestId('transform-toggle').click();
  await expect(page.getByTestId('transform-kind')).toBeVisible();
  await page.getByTestId('transform-kind').selectOption('upperCase');
  await page.getByTestId('transform-param-column').selectOption({ label: 'Product' });
  await expect(page.getByTestId('transform-preview')).toContainText('WIRELESS MOUSE');
  await page.getByTestId('transform-add-step').click();
  await expect(page.getByTestId('transform-apply-all')).toContainText('Apply 1 step');
  await page.getByTestId('inspector-tab-columns').click();
  await expect(page.getByLabel('Column name').first()).toBeVisible();
  await page.getByTestId('inspector-tab-transform').click();
  await expect(page.getByTestId('transform-apply-all')).toContainText('Apply 1 step');
});

test('fase4: touch targets are at least 40px with a coarse pointer', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem('sheetslicer-locale', 'en');
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Try the sample data/ }).click();
  await expect(page.getByTestId('data-table')).toBeVisible();
  const box = await page.getByTestId('clean-toggle').boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(40);
  await ctx.close();
});
