import { expect, test } from './fixtures';
import { signedIn } from './mockApi';

test('the login page does not download payments, analytics or other pages', async ({ page, baseURL }) => {
  const foreign: string[] = [];
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL!)) {
      foreign.push(request.url());
    } else if (request.resourceType() === 'script') {
      scripts.push(new URL(request.url()).pathname);
    }
  });

  await page.goto('/login', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

  expect(foreign).toEqual([]);
  expect(scripts.filter((path) => /Stripe|Billing|Store|Dashboard|Settings|posthog|firebase/i.test(path))).toEqual([]);
});

test('Stripe loads together with the first page that needs it', async ({ page }) => {
  await signedIn(page);
  const stripe = page.waitForRequest('https://js.stripe.com/**');
  await page.goto('/billing');
  await stripe;
});

test('a page whose code cannot be downloaded leaves the rest working', async ({ page }) => {
  await signedIn(page);
  await page.goto('/dashboard');
  await page.route(/\/assets\/StorePage.*\.js/, (route) => route.abort());
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Store' }).click();
  await expect(page.getByRole('alert')).toContainText('This page could not be shown.');

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Billing' }).click();
  await expect(page.getByRole('heading', { name: 'Cards, subscriptions, and invoices' })).toBeVisible();
});
