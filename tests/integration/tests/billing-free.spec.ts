import { control, expect, openAdmin, signIn, test, urls, type Account, type Admin } from '../lib/fixtures';

test.skip(process.env.ECO_BILLING_FREE !== '1', 'Run with the billing-free configuration');

test('billing-free API and clients support account work without starting billing', async ({ page, api }) => {
  const account = await control<Account>('customer', { name: 'Billing-free Customer' });
  const staff = await control<Admin>('admin', { role: 'SUPER_ADMIN' });
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await signIn(page, account);
  await expect(page.getByRole('heading', { name: 'Hello, Billing-free Customer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Billing', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Store', exact: true })).toHaveCount(0);
  await openAdmin(page, staff, `/users/${account.id}`);
  await expect(page.getByRole('link', { name: 'Products', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Grant Purchase' })).toHaveCount(0);
  expect(requests.filter((path) => /^\/api\/(products|payments|subscriptions|users\/(credits|purchases|premium-pack)|admin\/(products|subscription-plans))\b/.test(path))).toEqual([]);

  const { access } = await api.login(account);
  expect((await api.send('GET', '/api/users/me', access)).status).toBe(200);
  expect((await api.send('GET', '/api/payments/payment-methods', access)).status).toBe(404);
  expect((await api.send('GET', '/api/users/purchases', access)).status).toBe(404);
  expect((await fetch(`${urls.api}/api/webhooks/stripe`, { method: 'POST' })).status).toBe(404);
});
