import { control, credits, entitledPlans, expect, plan, signIn, subscribe, test, urls, type Account } from '../lib/fixtures';

type StripeState = { payments: unknown[]; subscriptions: { status: string }[] };
const stripeState = (userId: string) => control<StripeState>('stripe/state', { userId });

test('a lost answer to a purchase does not charge twice', async ({ page, api }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/store');
  let isLost = false;
  await page.route('**/api/products/purchase-with-stripe', async (route) => {
    if (route.request().method() !== 'POST' || isLost) return route.continue();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
  const buy = page.locator('article').filter({ hasText: /10 credits/i }).getByRole('button', { name: 'Buy now' });
  await buy.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await buy.click();
  await expect(page.getByText(/purchased successfully/)).toBeVisible();
  const { access } = await api.login(account);
  expect(await credits(api, access)).toBe(10);
  expect((await stripeState(account.id)).payments).toHaveLength(1);
});

test('a lost answer to a subscription does not subscribe twice', async ({ page }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/billing');
  let isLost = false;
  await page.route('**/create-stripe-subscription', async (route) => {
    if (route.request().method() !== 'POST' || isLost) return route.continue();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
  const button = plan(page, 'Monthly').getByRole('button');
  await button.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await button.click();
  await expect(page.getByText(/Monthly (subscription started|is active)/)).toBeVisible();
  expect((await stripeState(account.id)).subscriptions).toMatchObject([{ status: 'active' }]);
});

test('the same purchase request sent at once is one purchase', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const { body: products } = await api.send('GET', '/api/products', access);
  const product = products.find((p: { id: string }) => p.id === 'credits');
  const body = { productId: product.id, stripeProductId: product.stripeProductId, paymentMethodId: account.card, requestId: crypto.randomUUID() };
  await Promise.all(Array.from({ length: 6 }, () => api.send('POST', '/api/products/purchase-with-stripe', access, body)));
  const last = await api.send('POST', '/api/products/purchase-with-stripe', access, body);
  expect(last.body.purchase.status).toBe('SUCCEEDED');
  expect(await credits(api, access)).toBe(10);
  expect((await stripeState(account.id)).payments).toHaveLength(1);
});

test('two devices subscribing at once end with one subscription', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const answers = await Promise.all(['sub.monthly', 'sub.annual'].map((planId) => api.send('POST', '/api/subscriptions/create-stripe-subscription', access, {
    planId, paymentMethodId: account.card, requestId: crypto.randomUUID(),
  })));
  for (const { body } of answers) {
    if (body.paymentIntentClientSecret) await control('stripe/confirm', { clientSecret: body.paymentIntentClientSecret }).catch(() => undefined);
  }
  expect(await entitledPlans(api, access)).toHaveLength(1);
  const live = (await stripeState(account.id)).subscriptions.filter(({ status }) => status !== 'canceled' && status !== 'incomplete_expired');
  expect(live).toHaveLength(1);
});

test('deleting an account while it subscribes leaves nothing that is billed', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const [created] = await Promise.all([
    api.send('POST', '/api/subscriptions/create-stripe-subscription', access, { planId: 'sub.monthly', paymentMethodId: account.card, requestId: crypto.randomUUID() }),
    api.send('DELETE', '/api/settings/account', access, { password: account.password }),
  ]);
  if (created.body?.paymentIntentClientSecret) await control('stripe/confirm', { clientSecret: created.body.paymentIntentClientSecret }).catch(() => undefined);
  const removed = await api.send('GET', '/api/users/me', access);
  if (removed.status === 200) await api.send('DELETE', '/api/settings/account', access, { password: account.password });
  await expect.poll(async () => (await stripeState(account.id)).subscriptions.filter(({ status }) => status === 'active')).toEqual([]);
});

test('two accounts in two tabs: the first tab follows, and neither gets the tokens of the other', async ({ page, context }) => {
  const [ann, ben] = [await control<Account>('customer'), await control<Account>('customer')];
  await signIn(page, ann, '/billing');
  const other = await context.newPage();
  await other.goto(`${urls.web}/billing`);
  await other.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(other, ben, '/billing');
  await page.goto(`${urls.web}/profile`);
  await expect(page.getByText(ben.email).first()).toBeVisible();
  await expect(page.getByText(ann.email)).toHaveCount(0);
});

test('a session of an older version, with tokens in localStorage, moves into the cookie', async ({ page, api }) => {
  const account = await control<Account>('customer');
  const { access, refresh } = await api.login(account);
  const { body: user } = await api.send('GET', '/api/users/me', access);
  await page.goto(`${urls.web}/login`);
  await page.evaluate((session) => localStorage.setItem('template-react-app.session', JSON.stringify(session)), { accessToken: access, refreshToken: refresh, user });
  for (let visit = 0; visit < 2; visit += 1) {
    await page.goto(`${urls.web}/billing`);
    await expect(plan(page, 'Monthly')).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('eyJ');
  }
});

test('a logout without a network is finished when it is back', async ({ page, context }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/billing');
  await context.route(`${urls.api}/**`, (route) => route.abort());
  await page.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await context.cookies(`${urls.api}/api/auth/refresh`)).toHaveLength(1);
  await context.unroute(`${urls.api}/**`);
  const finished = page.waitForResponse('**/api/auth/logout');
  await page.reload();
  expect((await finished).status()).toBe(204);
  await expect.poll(() => context.cookies(`${urls.api}/api/auth/refresh`)).toEqual([]);
});

test('a page load renews the session once', async ({ page, traffic }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/billing');
  traffic.length = 0;
  await page.reload();
  await expect(plan(page, 'Monthly')).toBeVisible();
  expect(traffic.filter(({ url }) => url === '/api/auth/refresh')).toEqual([{ url: '/api/auth/refresh', method: 'POST', status: 200 }]);
});

test('without a network the web app keeps the session', async ({ page, context }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/billing');
  await context.route(`${urls.api}/**`, (route) => route.abort());
  await page.reload();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => localStorage.getItem('template-react-app.session'))).not.toBeNull();
  await context.unroute(`${urls.api}/**`);
  await page.reload();
  await expect(plan(page, 'Monthly')).toBeVisible();
});

test('deleting while Stripe is down keeps the account and its subscription', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  await subscribe(api, account, access);
  await control('stripe/outage', { userId: account.id, on: true });
  expect((await api.send('DELETE', '/api/settings/account', access, { password: account.password })).status).toBeGreaterThanOrEqual(500);
  await control('stripe/outage', { userId: account.id, on: false });
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
});
