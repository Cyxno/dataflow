// Temporary screenshot script (see screenshot.yml). Captures the
// rebranded DataFlow UI in the CI browser for visual verification.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
const base = 'http://127.0.0.1:4174/';

async function shot(name, { width, height }, { dark = false, sample = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: dark ? 'dark' : 'light',
  });
  const page = await context.newPage();
  if (dark) {
    await page.addInitScript(() => localStorage.setItem('sheetslicer-theme', 'dark'));
  }
  await page.goto(base);
  await page.waitForTimeout(800);
  if (sample) {
    await page.getByRole('button', { name: /Try the sample data/ }).click();
    await page.getByTestId('data-table').waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
  }
  await page.screenshot({ path: `shots/${name}.png` });
  console.log('shot', name);
  await context.close();
}

await shot('home-1440-light', { width: 1440, height: 900 });
await shot('home-1440-dark', { width: 1440, height: 900 }, { dark: true });
await shot('editor-1440', { width: 1440, height: 900 }, { sample: true });
await shot('editor-1440-dark', { width: 1440, height: 900 }, { dark: true, sample: true });
await shot('home-390', { width: 390, height: 844 });
await shot('home-320', { width: 320, height: 700 });

await browser.close();
console.log('ALL SHOTS DONE');
