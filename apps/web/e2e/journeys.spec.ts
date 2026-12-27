import { expect, test } from './fixtures';
import { signedIn } from './mockApi';

test('signs in and returns to the page that asked for it', async ({ page, api }) => {
  await page.goto('/settings');
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email address').fill('jane@example.com');
  await page.getByLabel('Password').fill('correct horse');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/settings');
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  expect(api.bodyOf('POST /api/auth/login')).toMatchObject({ email: 'jane@example.com', password: 'correct horse' });
});

test('says why a sign-in was refused and stays usable', async ({ page, api }) => {
  api.on('POST /api/auth/login', { status: 401, body: { error: 'Invalid email or password' } });
  await page.goto('/login');
  await page.getByLabel('Email address').fill('jane@example.com');
  await page.getByLabel('Password').fill('wrong');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  await expect(page.getByRole('button', { name: 'Sign in' }).last()).toBeEnabled();
  expect(api.count('POST /api/auth/refresh')).toBe(0);
});

test('takes a visitor from a pricing link through sign-up to a paid plan', async ({ page, api }) => {
  api.acceptPayments();
  await page.goto('/signup?plan=sub.monthly');
  await page.getByLabel('Full name').fill('Jane Developer');
  await page.getByLabel('Email address').fill('jane@example.com');
  await page.getByLabel('Password').fill('correct horse');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/billing?plan=sub.monthly');
  await expect(page.locator('article[aria-current]')).toContainText('Monthly Pro');
  expect(api.count('POST /api/subscriptions/create-stripe-subscription')).toBe(0); // Never bought by a link.

  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText('Monthly Pro subscription started.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Active' })).toBeDisabled();
});

test('buys credits once the server confirms the payment', async ({ page, api }) => {
  api.acceptPayments();
  await signedIn(page);
  await page.goto('/store');
  await page.getByRole('button', { name: 'Buy now' }).click();

  await expect(page.getByText('100 credits purchased successfully.')).toBeVisible();
  await expect(page.locator('.stat-value').first()).toHaveText('110');
  expect(api.count('POST /api/products/purchase-with-stripe')).toBe(1);
  expect(api.bodyOf('POST /api/products/finalize-stripe-purchase')).toEqual({ purchaseId: 'purchase-1' });
});

test('renews an expired access token without asking the user', async ({ page, api }) => {
  const tokens = ['access-1', 'access-2'];
  api.on('POST /api/auth/refresh', () => ({ body: { access: tokens.shift() } }));
  api.on('GET /api/users/credits', ({ token }) =>
    token === 'access-2' ? { body: { credits: 10 } } : { status: 401, body: { error: 'Expired' } });
  await signedIn(page);
  await page.goto('/dashboard');

  await expect(page.getByRole('heading', { name: 'Hello, Jane Developer' })).toBeVisible();
  await expect.poll(() => api.count('GET /api/users/credits')).toBe(2);
  expect(api.count('POST /api/auth/refresh')).toBe(2);
});

test('keeps no token where a script can read it', async ({ page }) => {
  await signedIn(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Hello, Jane Developer' })).toBeVisible();

  const readable = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  expect(readable).not.toContain('access-1');
});

test('ends a revoked session and asks to sign in again', async ({ page, api }) => {
  api.on('GET /api/users/me', { status: 401, body: { error: 'Expired' } });
  api.on('POST /api/auth/refresh', { status: 401, body: { error: 'Revoked' } });
  await signedIn(page);
  await page.goto('/billing');

  await expect(page).toHaveURL('/login');
  expect(await page.evaluate(() => localStorage.getItem('template-react-app.session'))).toBeNull();
});

test('logs out everywhere on this device', async ({ page, api }) => {
  await signedIn(page);
  await page.goto('/dashboard');
  await page.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();

  await expect(page).toHaveURL('/login');
  await page.goto('/dashboard');
  await expect(page).toHaveURL('/login');
  expect(api.bodyOf('POST /api/auth/logout')).toEqual({ userId: 'user-1' });
});

test('recovers from a page that could not load', async ({ page, api }) => {
  api.on('GET /api/products', { status: 500, body: { error: 'Database unavailable' } });
  await signedIn(page);
  await page.goto('/store');
  await expect(page.getByRole('alert')).toHaveText('Database unavailable');

  api.on('GET /api/products', { body: [] });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Nothing for sale yet')).toBeVisible();
});

test('explains an answer that did not come from the API', async ({ page, api }) => {
  api.on('GET /api/products', { body: '<!doctype html><title>Some other site</title>' });
  await signedIn(page);
  await page.goto('/store');

  await expect(page.getByRole('alert')).toHaveText('The server sent an unexpected answer. Please try again later.');
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
});

for (const path of ['//example.org/settings', '//settings', '//example.org']) {
  test(`never leaves the site after signing in from ${path}`, async ({ page, baseURL }) => {
    await page.goto(`${baseURL}${path}`);
    await page.getByLabel('Email address').fill('jane@example.com');
    await page.getByLabel('Password').fill('correct horse');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0);
    expect(new URL(page.url()).origin).toBe(baseURL);
  });
}
