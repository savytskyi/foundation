import { defineConfig } from '@playwright/test';

// Runs the production build against a real backend. Start its sandbox first, see README.md.
const apiUrl = process.env.E2E_API_URL || 'http://localhost:3100';
// The backend accepts the panel only from this origin.
const port = Number(process.env.E2E_PORT) || 5173;
const outDir = 'node_modules/.e2e-dist';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  // The tests share the accounts of the sandbox.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: 'node_modules/.e2e-results',
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  webServer: {
    command: `npx vite build --outDir ${outDir} --logLevel error && npx vite preview --outDir ${outDir} --port ${port} --strictPort`,
    // Set here, so that values from a local .env are not used.
    env: { VITE_API_BASE_URL: apiUrl, VITE_APP_NAME: '', VITE_SENTRY_DSN: '', SENTRY_AUTH_TOKEN: '' },
    url: `http://localhost:${port}`,
    timeout: 120_000,
  },
});
