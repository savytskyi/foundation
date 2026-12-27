import { control, credits, entitledPlans, expect, plan, signIn, subscribe, test, urls, type Account } from '../lib/fixtures';

type StripeState = { payments: { id: string; status: string; amount: number }[]; subscriptions: { status: string; price: string; cancelAtPeriodEnd: boolean }[] };
const stripeState = (userId: string) => control<StripeState>('stripe/state', { userId });

test('subscribe, switch, cancel and resume', async ({ page, api }) => {
  const account = await control<Account>('customer');
  await signIn(page, account, '/billing');
  await plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText('Monthly subscription started.')).toBeVisible();

  await plan(page, 'Annual').getByRole('button', { name: 'Switch to this plan' }).click();
  await expect(page.getByText('Your subscription was switched to Annual.')).toBeVisible();
  const { access } = await api.login(account);
  expect(await entitledPlans(api, access)).toEqual(['sub.annual']);
  expect((await stripeState(account.id)).subscriptions).toHaveLength(1);

  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(plan(page, 'Annual').getByRole('button', { name: 'Resume' })).toBeVisible();
  expect(await entitledPlans(api, access)).toEqual(['sub.annual']); // Paid until the period ends.
  expect((await stripeState(account.id)).subscriptions[0].cancelAtPeriodEnd).toBe(true);

  await plan(page, 'Annual').getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText('Annual subscription resumed.')).toBeVisible();
  expect((await stripeState(account.id)).subscriptions[0]).toMatchObject({ status: 'active', cancelAtPeriodEnd: false });
});

test('a payment that the webhook reports late gives access as soon as it arrives', async ({ page, api }) => {
  const account = await control<Account>('customer');
  await page.addInitScript(() => { (window as unknown as { __stripeSilent: boolean }).__stripeSilent = true; });
  await signIn(page, account, '/billing');
  await plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText(/still being processed|subscription started/)).toBeVisible({ timeout: 20_000 });

  await control('stripe/subscription', { userId: account.id, event: 'renewed' });
  const { access } = await api.login(account);
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
  await page.reload();
  await expect(plan(page, 'Monthly').getByRole('button', { name: 'Active' })).toBeVisible();
});

test('a declined first payment gives nothing, and another card works', async ({ page, api }) => {
  const account = await control<Account>('customer', { card: 'pm_declined' });
  await signIn(page, account, '/billing');
  await plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText(/declined/)).toBeVisible();
  const { access } = await api.login(account);
  expect(await entitledPlans(api, access)).toEqual([]);

  await page.getByRole('button', { name: 'Add payment method' }).click();
  await expect(page.getByText(/VISA ending in 4242/)).toHaveCount(2);
  await page.getByRole('button', { name: 'Make default' }).click();
  await expect(page.locator('.list-item, div').filter({ hasText: /Expires 1\/2040 • Default/ }).first()).toBeVisible();
  await plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText(/Monthly (subscription started|is active)/)).toBeVisible();
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
  const live = (await stripeState(account.id)).subscriptions.filter(({ status }) => status === 'active');
  expect(live).toHaveLength(1);
});

test('failed renewal, payment, end of the subscription', async ({ page, api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  await subscribe(api, account, access);
  await control('stripe/subscription', { userId: account.id, event: 'payment-failed' });
  await signIn(page, account, '/billing');
  const { body: [pastDue] } = await api.send('GET', '/api/subscriptions/user-subscriptions', access);
  expect(pastDue.status).toBe('PAST_DUE');

  await control('stripe/subscription', { userId: account.id, event: 'renewed' });
  await page.reload();
  await expect(plan(page, 'Monthly').getByRole('button', { name: 'Active' })).toBeVisible();

  // Stripe repeats an older state after the end. It must not bring access back.
  expect(await control('stripe/subscription', { userId: account.id, event: 'ended' })).toEqual([200, 200]);
  expect(await entitledPlans(api, access)).toEqual([]);
  await page.reload();
  await expect(plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' })).toBeEnabled();
});

test('a renewal whose webhook was lost is found at Stripe', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  await subscribe(api, account, access);
  await control('time/expire', { userId: account.id });
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
});

for (const [name, body, keepsAccess] of [
  ['a full refund', {}, false],
  ['a partial refund', { partial: 100 }, true],
  ['a lost dispute', { dispute: 'lost' }, false],
  ['a won dispute', { dispute: 'won' }, true],
] as const) {
  test(`${name} ${keepsAccess ? 'keeps' : 'ends'} a subscription`, async ({ api }) => {
    const account = await control<Account>('customer');
    const { access } = await api.login(account);
    await subscribe(api, account, access);
    expect(await control('stripe/refund', { userId: account.id, ...body })).toBe(200);
    expect(await entitledPlans(api, access)).toEqual(keepsAccess ? ['sub.monthly'] : []);
  });
}

test('credits are bought with 3-D Secure, and a refund takes them back once', async ({ page, api }) => {
  const account = await control<Account>('customer', { card: 'pm_3ds' });
  await signIn(page, account, '/store');
  const { access } = await api.login(account);
  await page.locator('article').filter({ hasText: /10 credits/i }).getByRole('button', { name: 'Buy now' }).click();
  await expect(page.getByText(/purchased successfully/)).toBeVisible();
  expect(await credits(api, access)).toBe(10);

  await control('stripe/refund', { userId: account.id });
  await control('stripe/refund', { userId: account.id });
  expect(await credits(api, access)).toBe(0);
});

test('a declined card buys nothing and says so', async ({ page, api }) => {
  const account = await control<Account>('customer', { card: 'pm_declined' });
  await signIn(page, account, '/store');
  await page.getByRole('button', { name: 'Buy now' }).first().click();
  await expect(page.getByRole('alert')).toContainText(/declined|failed/i);
  const { access } = await api.login(account);
  expect(await credits(api, access)).toBe(0);
});

test('a customer cannot use or change what belongs to another', async ({ api }) => {
  const [owner, stranger] = [await control<Account>('customer'), await control<Account>('customer')];
  const [ownerToken, token] = [(await api.login(owner)).access, (await api.login(stranger)).access];
  await subscribe(api, owner, ownerToken);
  const { body: [subscription] } = await api.send('GET', '/api/subscriptions/user-subscriptions', ownerToken);

  expect((await api.send('GET', `/api/subscriptions/${subscription.id}`, token)).status).toBe(404);
  expect((await api.send('POST', '/api/subscriptions/cancel-subscription', token, { subscriptionId: subscription.id })).status).toBe(404);
  const theft = await api.send('POST', '/api/subscriptions/create-stripe-subscription', token, { planId: 'sub.monthly', paymentMethodId: owner.card, requestId: crypto.randomUUID() });
  expect(theft.status).toBeGreaterThanOrEqual(400);
  expect(theft.status).toBeLessThan(500);
  expect(await entitledPlans(api, ownerToken)).toEqual(['sub.monthly']);
  expect((await stripeState(stranger.id)).subscriptions).toEqual([]);
});

test('the store links to billing when no card is saved', async ({ page }) => {
  await page.goto(`${urls.web}/signup`);
  await page.getByLabel('Full name').fill('No Card');
  await page.getByLabel('Email address').fill(`nocard-${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('ecosystem-password');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${urls.web}/dashboard`);
  await page.goto(`${urls.web}/store`);
  await expect(page.getByRole('link', { name: 'billing', exact: true })).toBeVisible();
});

test('a fresh session can cancel an overdue subscription after access expires', async ({ page, api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  await subscribe(api, account, access);
  await control('stripe/subscription', { userId: account.id, event: 'payment-failed', daysPastDue: 10 });
  expect(await entitledPlans(api, access)).toEqual([]);
  await signIn(page, account, '/billing');
  await expect(plan(page, 'Monthly').getByRole('button', { name: 'Pay now' })).toBeEnabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Subscription cancelled.', { exact: true })).toBeVisible();
  await expect(plan(page, 'Annual').getByRole('button', { name: 'Subscribe', exact: true })).toBeEnabled();
});
