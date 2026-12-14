import { expect, test } from '@playwright/test';

// 0.7.0 Fase 3 regressietests voor de ModalShell-migraties:
// - ShortcutsDialog heeft nu een echte focus trap (voorheen geen trap/autofocus)
// - ProfilesDialog (via Clean-up-menu) sluit met Escape na ModalShell-migratie
// - ExportWizard opent via Ctrl+S met focus op het bestandsnaamveld (data-autofocus)
// - DuplicateFinder opent en sluit met Escape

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

test('fase3: shortcuts dialog traps Tab and closes with Escape', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('shortcuts-open').click();
  const dialog = page.getByTestId('shortcuts-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible();
  // Tab mag de dialoog niet verlaten (focus trap van ModalShell).
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="shortcuts-dialog"]');
      return !!el?.contains(document.activeElement);
    });
    expect(inside).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('fase3: cleaning profiles dialog opens from Clean-up menu and Escape closes', async ({ page }) => {
  await openEditor(page);
  await page.getByTestId('clean-toggle').click();
  await page.getByRole('menuitem', { name: /Cleaning profiles/ }).click();
  await expect(page.getByRole('dialog', { name: 'Cleaning profiles' }).first()).toBeVisible();
  await expect(page.getByTestId('profiles-open-builder')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('profiles-open-builder')).toBeHidden();
});

test('fase3: export dialog opens with Ctrl+S and focuses the file name', async ({ page }) => {
  await openEditor(page);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('export-filename')).toBeVisible();
  await expect(page.getByTestId('export-filename')).toBeFocused();
  await expect(page.getByTestId('export-confirm')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-filename')).toBeHidden();
});

test('fase3: duplicate finder dialog opens and closes with Escape', async ({ page }) => {
  await openEditor(page);
  await page.getByTestId('dup-open').click();
  await expect(page.getByTestId('dup-dialog')).toBeVisible();
  await expect(page.getByTestId('dup-apply')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dup-dialog')).toBeHidden();
});
