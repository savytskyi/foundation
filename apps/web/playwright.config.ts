import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const baseURL = `http://localhost:${PORT}`;
/** The same app with every optional service configured. The addresses do not exist; the test answers them. */
const PRIVACY_PORT = 4175;
const privacyURL = `http://localhost:${PRIVACY_PORT}`;

const build = (outDir: string, port: number) =>
  `npx vite build --outDir ${outDir} --emptyOutDir && npx vite preview --outDir ${outDir} --port ${port} --strictPort`;

const env = {
  SKIP_ENV_FILES: 'true',
  VITE_API_BASE_URL: baseURL, // Same origin, so that the mocked API needs no CORS.
  VITE_APP_NAME: 'My SaaS',
  VITE_FEATURE_ATTRIBUTION: '',
  VITE_STRIPE_PUBLISHABLE_KEY: 'pk_test_e2e',
  VITE_TURNSTILE_SITE_KEY: '',
  VITE_SENTRY_DSN: '',
  VITE_POSTHOG_API_KEY: '',
  VITE_FIREBASE_API_KEY: '',
};

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.tmp/playwright',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure', locale: 'en-US', timezoneId: 'UTC' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /privacy/ },
    { name: 'privacy', use: { ...devices['Desktop Chrome'], baseURL: privacyURL }, testMatch: /privacy/, fullyParallel: true },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /accessibility/ },
  ],
  // The tests run against the production build: code splitting and minification included.
  webServer: [
    { command: build('node_modules/.tmp/e2e', PORT), url: baseURL, reuseExistingServer: false, timeout: 120_000, env },
    {
      command: build('node_modules/.tmp/e2e-privacy', PRIVACY_PORT),
      url: privacyURL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...env,
        VITE_API_BASE_URL: privacyURL,
        VITE_SENTRY_DSN: 'https://key@sentry.test/1',
        VITE_POSTHOG_API_KEY: 'phc_e2e',
        VITE_POSTHOG_HOST: 'https://posthog.test',
        VITE_FIREBASE_API_KEY: 'e2e',
        VITE_FIREBASE_AUTH_DOMAIN: 'e2e.test',
        VITE_FIREBASE_PROJECT_ID: 'e2e',
        VITE_FIREBASE_APP_ID: '1:1:web:1',
        VITE_FIREBASE_MEASUREMENT_ID: 'G-E2E',
      },
    },
  ],
});
