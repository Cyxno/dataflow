// Temporary A3 smoke script: browser-checks against the PUBLISHED
// ghcr.io/cyxno/dataflow:0.5.1 container (served on BASE_URL).
// Captures home / editor / import wizard / export wizard and collects
// console + page errors. Removed again after A3 validation.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });
const BASE = process.env.BASE_URL || 'http://127.0.0.1:18081/';
const browser = await chromium.launch();
const errors = [];

async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('requestfailed', (req) =>
    errors.push(`requestfailed: ${req.method()} ${req.url()} ${req.failure()?.errorText}`),
  );
  return page;
}

// Home
let page = await newPage();
await page.goto(BASE);
await page.waitForTimeout(800);
await page.screenshot({ path: 'shots/smoke-home.png' });

// Editor with sample data
await page.getByRole('button', { name: /Try the sample data/ }).click();
await page.getByTestId('data-table').waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: 'shots/smoke-editor.png' });

// Export wizard
await page.getByTestId('export-open').click();
await page.waitForTimeout(800);
await page.screenshot({ path: 'shots/smoke-export-wizard.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.close();

// Import wizard (file -> unified import preview)
page = await newPage();
await page.goto(BASE);
await page.waitForTimeout(500);
await page.getByTestId('file-input').setInputFiles('tests/fixtures/people.csv');
await page.waitForTimeout(2500);
await page.screenshot({ path: 'shots/smoke-import-wizard.png' });
await page.close();

await browser.close();
const pageErrors = errors.filter((e) => e.startsWith('pageerror'));
console.log(`SMOKE_ERRORS total=${errors.length} pageerrors=${pageErrors.length}`);
for (const e of errors) console.log('SMOKE_ERROR:', e);
if (pageErrors.length > 0) process.exit(1);
console.log('SMOKE_BROWSER_OK');
