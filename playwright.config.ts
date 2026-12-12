import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  // 15s (was 10s): heavy tests (250k-row import/export) occasionally
  // exceeded 10s page-readiness waits when several ran in parallel
  // against the single preview server (Phase C pre-flight investigation;
  // deterministic failures found then were real app bugs, now fixed).
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // Cap worker bursts against the single preview server / shared CPU.
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'pnpm build && pnpm preview --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
