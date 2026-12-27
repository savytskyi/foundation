import type { BrowserContext, Page } from '@playwright/test';
import { gunzipSync } from 'node:zlib';
import { expect, test } from './fixtures';
import { signedIn } from './mockApi';

/**
 * What the production build really sends and stores, with PostHog, Firebase Analytics and Sentry all
 * configured. Every request that leaves the app is answered here and written down.
 */
class Outside {
  readonly requests: Array<{ host: string; text: string }> = [];

  async install(context: BrowserContext) {
    // PostHog sends nothing from an automated browser, which would make these tests pass for the wrong reason.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      Object.defineProperty(navigator, 'userAgentData', { get: () => undefined });
    });
    await context.route(/^https:\/\/(?!js\.stripe\.com)/, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const raw = request.postDataBuffer();
      const body = raw && (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString();
      const form = body?.startsWith('data=') ? Buffer.from(decodeURIComponent(body.slice(5)), 'base64').toString() : body;
      this.requests.push({ host: url.host, text: `${request.url()}\n${JSON.stringify(request.headers())}\n${form ?? ''}` });

      if (url.host === 'www.googletagmanager.com') {
        await route.fulfill({ contentType: 'text/javascript', body: '' }); // What it would read stays in dataLayer.
        return;
      }
      const isInstallation = url.host === 'firebaseinstallations.googleapis.com';
      await route.fulfill({
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        json: isInstallation
          ? { fid: 'fid-12345678901234567890', refreshToken: 'r', authToken: { token: 't', expiresIn: '604800s' } }
          : { measurementId: 'G-E2E', appId: '1:1:web:1', status: 1 },
      });
    });
  }

  to = (host: RegExp) => this.requests.filter((request) => host.test(request.host)).map(({ text }) => text).join('\n---\n');
  /** Everything but error reports. */
  optional = () => this.requests.filter(({ host }) => host !== 'sentry.test').map(({ host }) => host);
}

const CAMPAIGN = 'utm_source=newsletter&utm_campaign=spring&gclid=click-1&fbclid=fb-1';
const PERSONAL = /jane|developer|example\.com|correct horse/i;

const readBrowser = (page: Page) =>
  page.evaluate(async () => ({
    keys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => !key.startsWith('e2e.')).sort(),
    values: JSON.stringify(localStorage),
    cookies: document.cookie,
    databases: (await indexedDB.databases()).map(({ name }) => name),
    google: JSON.stringify((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer?.map((entry) => Array.from(entry)) ?? []),
  }));
/** Long enough for an SDK to load, and for PostHog to send its queue (3 s). */
const settle = (page: Page) => page.waitForTimeout(4000);

async function signIn(page: Page) {
  await page.getByLabel('Email address').fill('jane@example.com');
  await page.getByLabel('Password').fill('correct horse');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
}

let outside: Outside;
test.beforeEach(async ({ context }) => {
  outside = new Outside();
  await outside.install(context);
});

const user = { id: 'user-1', email: 'jane@example.com', name: 'Jane Developer', phoneNumber: null, emailVerified: true, hasPassword: true };
const session = (over = {}) => ({ body: { user: { ...user, consent: null, ...over }, access: 'access-1' } });

test('before a choice nothing optional is loaded, stored or sent, also while signing in', async ({ page, api }) => {
  api.on('POST /api/auth/login', session());
  await page.goto(`/login?${CAMPAIGN}`);
  await expect(page.getByRole('heading', { name: 'Your privacy choices' })).toBeVisible();
  await signIn(page);
  await settle(page);

  expect(outside.requests).toEqual([]);
  expect(await readBrowser(page)).toMatchObject({ keys: ['template-react-app.session'], cookies: '', databases: [], google: '[]' });
  expect(api.bodyOf('POST /api/auth/login')).toEqual({ email: 'jane@example.com', password: 'correct horse' });
  expect(api.count('POST /api/users/attribution')).toBe(0);
  expect(api.count('PUT /api/users/consent')).toBe(0);
});

test('“only essential” is the same as no choice, and is not asked again', async ({ page }) => {
  await page.goto(`/login?${CAMPAIGN}`);
  await page.getByRole('button', { name: 'Only essential' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Privacy choices' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your privacy choices' })).toHaveCount(0);
  await settle(page);

  expect(outside.requests).toEqual([]);
  expect(await readBrowser(page)).toMatchObject({ keys: ['template-react-app.consent'], cookies: '', databases: [] });
});

test('after consent the services get IDs and events, but nothing personal', async ({ page, api }) => {
  api.on('POST /api/auth/login', session());
  api.on('PUT /api/users/consent', { body: { consent: { analytics: true, marketing: false } } });
  await page.goto(`/login?${CAMPAIGN}`);
  await page.getByRole('checkbox', { name: /^Analytics/ }).check();
  await page.getByRole('button', { name: 'Save choices' }).click();
  await signIn(page);
  await expect.poll(() => outside.to(/^posthog\.test$/), { timeout: 10_000 }).toContain('$identify');
  await settle(page);

  expect(new Set(outside.optional())).toEqual(
    new Set(['posthog.test', 'firebase.googleapis.com', 'firebaseinstallations.googleapis.com', 'www.googletagmanager.com']),
  );
  const { google } = await readBrowser(page);
  expect(google).toContain('user-1');
  expect(google).toContain('"ad_storage":"denied"');
  expect(outside.to(/^posthog/)).toContain('user-1');
  expect(outside.to(/^posthog/)).toContain('newsletter');

  const everything = `${outside.to(/./)}\n${google}`;
  expect(everything).not.toMatch(PERSONAL);
  expect(everything).not.toMatch(/click-1|fb-1/); // Marketing was not allowed.
  expect(everything).not.toContain('access-1');

  expect(api.bodyOf('PUT /api/users/consent')).toEqual({ analytics: true, marketing: false });
  expect(JSON.stringify(api.bodyOf('POST /api/users/attribution'))).toContain('newsletter');
  expect(JSON.stringify(api.calls)).not.toMatch(/click-1|fb-1/);
});

test('withdrawal stops everything, deletes what was stored, and holds after a reload', async ({ page, api }) => {
  const consent = { analytics: true, marketing: true };
  api.on('GET /api/users/me', { body: { ...user, consent } });
  api.on('PUT /api/users/consent', ({ body }) => {
    api.on('GET /api/users/me', { body: { ...user, consent: body } });
    return { body: { consent: body } };
  });
  await signedIn(page);
  await page.goto('/settings');
  await expect.poll(() => outside.to(/^posthog/), { timeout: 10_000 }).toContain('$identify');
  await expect.poll(async () => (await readBrowser(page)).databases).toContain('firebase-installations-database');
  await page.evaluate(() => { document.cookie = '_ga=GA1.1.1.1; path=/'; document.cookie = '_ga_E2E=GS1; path=/'; }); // Google's script would.
  expect((await readBrowser(page)).keys.join()).toContain('ph_phc_e2e_posthog');

  await page.getByRole('button', { name: 'Change privacy choices' }).click();
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Only essential' }).click();
  await reloaded;
  // Reload can finish before the settings route has loaded the profile again.
  await expect(page.getByText('Analytics: off. Marketing: off.')).toBeVisible({ timeout: 15_000 });
  outside.requests.length = 0;
  await page.reload();
  await page.getByRole('link', { name: 'Profile' }).first().click();
  await settle(page);

  expect(api.bodyOf('PUT /api/users/consent')).toEqual({ analytics: false, marketing: false });
  expect(outside.requests).toEqual([]);
  expect(await readBrowser(page)).toMatchObject({
    keys: ['template-react-app.consent', 'template-react-app.session'], cookies: '', databases: [], google: '[]',
  });
});

test('the question does not cover a control for good', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Your privacy choices' })).toBeVisible();
  for (const control of await page.locator('main a, main button').all()) {
    await control.click({ trial: true, timeout: 5000 });
  }
});

test('a withdrawal in one tab silences the other', async ({ page, context, api }) => {
  const consent = { analytics: true, marketing: true };
  api.on('GET /api/users/me', { body: { ...user, consent } });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Allow all' }).click();
  await expect.poll(async () => (await readBrowser(page)).keys.join(), { timeout: 10_000 }).toContain('ph_phc_e2e_posthog');
  const other = await context.newPage();
  await other.goto('/login');
  await other.getByRole('button', { name: 'Privacy choices' }).click();
  await other.getByRole('button', { name: 'Only essential' }).click();
  await settle(page);
  outside.requests.length = 0;

  api.on('POST /api/auth/login', session({ consent: { analytics: false, marketing: false } }));
  await signIn(page);
  await settle(page);
  expect(outside.requests).toEqual([]);
});

test('a withdrawal on another device counts from the next visit', async ({ page, api }) => {
  api.on('GET /api/users/me', { body: { ...user, consent: { analytics: false, marketing: false } } });
  await signedIn(page);
  await page.addInitScript(() => localStorage.setItem('template-react-app.consent',
    JSON.stringify({ version: 1, analytics: true, marketing: true, owner: 'user-1', synced: true })));
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
  await settle(page);
  expect(outside.optional()).toEqual([]);
});

test('the next user of a browser is not linked to the last one', async ({ page, api }) => {
  const consent = { analytics: true, marketing: true };
  api.on('GET /api/users/me', { body: { ...user, consent } });
  await signedIn(page);
  await page.goto('/dashboard');
  await expect.poll(() => outside.to(/^posthog/), { timeout: 10_000 }).toContain('$identify');
  const before = await readBrowser(page);
  const visitor = (JSON.parse((JSON.parse(before.values) as Record<string, string>)['template-react-app.attribution']) as { anonymousId: string }).anonymousId;
  expect(outside.to(/^posthog/)).toContain(visitor);

  await page.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL('/login');
  await settle(page); // Lets the last events of the first user go out.
  outside.requests.length = 0;
  expect((await readBrowser(page)).values).not.toMatch(new RegExp(`${visitor}|jane`, 'i'));
  // Only the note whose choice this is keeps the ID, and it never leaves the browser.
  const rest = JSON.parse((await readBrowser(page)).values) as Record<string, string>;
  delete rest['template-react-app.consent'];
  expect(JSON.stringify(rest)).not.toContain('user-1');

  const ben = { ...user, id: 'user-2', email: 'ben@example.com', name: 'Ben', consent };
  api.on('GET /api/users/me', { body: ben });
  api.on('POST /api/auth/login', { body: { user: ben, access: 'access-2' } });
  await signIn(page);
  await expect.poll(() => outside.to(/^posthog/), { timeout: 10_000 }).toContain('user-2');
  expect(outside.to(/./)).not.toMatch(new RegExp(`user-1|${visitor}`));
});

test('error reports are sent without consent, and say nothing about the user', async ({ page, api }) => {
  api.on('GET /api/users/me', { body: { ...user, consent: null } });
  api.on('GET /api/products', { status: 500, body: { error: 'Failed for jane@example.com' } });
  await signedIn(page);
  await page.goto('/dashboard?from=jane@example.com');
  await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
  await settle(page);
  expect(outside.to(/^sentry/)).toBe(''); // Visits are not reported.

  await page.getByRole('link', { name: 'Store' }).first().click();
  await expect.poll(() => outside.to(/^sentry/), { timeout: 10_000 }).toContain('Failed for [email]');

  const reports = outside.to(/^sentry/);
  expect(reports).toContain('/api/products');
  expect(reports).not.toMatch(PERSONAL);
  expect(reports).not.toMatch(/user-1|access-1/);
  expect(outside.optional()).toEqual([]);
});
