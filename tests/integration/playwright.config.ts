import { defineConfig } from '@playwright/test';
import { urls } from './lib/config';

// ECO_REUSE=1 keeps using servers that were started by hand, to save the builds while writing tests.
const reuseExistingServer = Boolean(process.env.ECO_REUSE);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: Number(process.env.ECO_WORKERS) || 5,
  forbidOnly: Boolean(process.env.CI),
  retries: 0, // A journey that only sometimes works is a defect.
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: { trace: 'retain-on-failure', locale: 'en-US', timezoneId: 'UTC' },
  webServer: [
    { command: 'node scripts/start-backend.mjs', url: `${urls.api}/health`, timeout: 120_000, reuseExistingServer },
    ...(['web', 'admin', 'landing'] as const).map((app) => ({
      command: `node scripts/serve-app.mjs ${app}`, url: urls[app], timeout: 180_000, reuseExistingServer,
    })),
  ],
});
