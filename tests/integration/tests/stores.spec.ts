import { control, credits, entitledPlans, expect, signIn, test, type Account, type Api } from '../lib/fixtures';

// What the phone sends is checked in the mobile suite (scripts/run-mobile.mjs). Here: what the
// stores answer and report, and what every other client then shows.
const DAY = 86_400_000;
const id = () => crypto.randomUUID();
const sync = (api: Api, token: string, body: object) => api.send('POST', '/api/subscriptions/sync-iap-subscriptions', token, body);
const appleTransaction = (transactionId: string, over = {}) => ({
  transactionId, originalTransactionId: transactionId, productId: 'sub.monthly', type: 'Auto-Renewable Subscription',
  purchaseDate: Date.now() - 1000, expiresDate: Date.now() + 30 * DAY, ...over,
});

async function appleSubscriber(api: Api) {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const transactionId = id();
  await control('store/apple', { transactionId, productId: 'sub.monthly', appAccountToken: account.id, startDate: Date.now() - 1000, expiresDate: Date.now() + 30 * DAY });
  const answer = await sync(api, access, { appleSubscriptions: [{ transactionId, productId: 'sub.monthly' }] });
  expect(answer.body.iapSync).toEqual({ appleTransactionIds: [transactionId], googlePurchaseTokens: [], failures: [] });
  return { account, access, transactionId };
}

test('an App Store subscription shows on the web, which points to the store to manage it', async ({ api, page }) => {
  const { account, access } = await appleSubscriber(api);
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
  await signIn(page, account, '/billing');
  await expect(page.getByRole('link', { name: /Manage in/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
});

for (const [type, subtype, keepsAccess] of [
  ['REFUND', undefined, false], ['EXPIRED', 'VOLUNTARY', false], ['DID_CHANGE_RENEWAL_STATUS', 'AUTO_RENEW_DISABLED', true],
] as const) {
  test(`App Store ${type} ${keepsAccess ? 'keeps' : 'ends'} access`, async ({ api }) => {
    const { account, access, transactionId } = await appleSubscriber(api);
    const over = type === 'REFUND' ? { revocationDate: Date.now() } : type === 'EXPIRED' ? { expiresDate: Date.now() - 1000, purchaseDate: Date.now() - 500 } : {};
    const transaction = appleTransaction(transactionId, { appAccountToken: account.id, ...over });
    expect(await control('store/apple-notify', { type, subtype, transaction, renewal: { autoRenewStatus: 0 } })).toBe(200);
    expect(await entitledPlans(api, access)).toEqual(keepsAccess ? ['sub.monthly'] : []);
  });
}

test('store access ends with the paid period when nothing arrives any more', async ({ api }) => {
  const { account, access } = await appleSubscriber(api);
  await control('time/expire', { userId: account.id });
  expect(await entitledPlans(api, access)).toEqual([]);
});

test('a store purchase of another account is refused', async ({ api }) => {
  const { transactionId } = await appleSubscriber(api);
  const other = await control<Account>('customer');
  const { access } = await api.login(other);
  const answer = await sync(api, access, { appleSubscriptions: [{ transactionId, productId: 'sub.monthly' }] });
  expect(answer.body.iapSync.failures).toMatchObject([{ provider: 'APPLE', reference: transactionId, code: 'NOT_OWNED' }]);
  expect(await entitledPlans(api, access)).toEqual([]);
});

test('Google Play: subscription, revocation', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const token = id();
  await control('store/google', { token, userId: account.id });
  const answer = await sync(api, access, { googleSubscriptions: [{ purchaseToken: token, productId: 'sub.monthly', packageName: 'com.audit.app' }] });
  expect(answer.body.iapSync).toEqual({ appleTransactionIds: [], googlePurchaseTokens: [token], failures: [] });
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);

  expect(await control('store/google-notify', { subscriptionNotification: { notificationType: 12, purchaseToken: token, subscriptionId: 'sub.monthly' } })).toBe(true);
  expect(await entitledPlans(api, access)).toEqual([]);
});

test('Google Play credits are granted once, and a voided purchase takes them back', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const token = id();
  await control('store/google', { token, userId: account.id, kind: 'product' });
  const purchase = { googleProducts: [{ purchaseToken: token, productId: 'credits', packageName: 'com.audit.app' }] };
  const answers = await Promise.all([1, 2, 3].map(() => sync(api, access, purchase)));
  expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
  expect(await credits(api, access)).toBe(10);

  const voided = { voidedPurchaseNotification: { purchaseToken: token, orderId: `GPA.${token}`, productType: 2, refundType: 1 } };
  await control('store/google-notify', voided);
  await control('store/google-notify', voided);
  expect(await credits(api, access)).toBe(0);
});

test('a store outage changes nothing and is repeated later', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const transactionId = id();
  const body = { appleSubscriptions: [{ transactionId, productId: 'sub.monthly' }] };
  const failed = await sync(api, access, body);
  expect(failed.body.iapSync).toMatchObject({ appleTransactionIds: [], failures: [{ reference: transactionId }] });
  expect(['INVALID', 'NOT_OWNED']).not.toContain(failed.body.iapSync.failures[0].code);

  await control('store/apple', { transactionId, productId: 'sub.monthly', appAccountToken: account.id, startDate: Date.now() - 1000, expiresDate: Date.now() + 30 * DAY });
  expect((await sync(api, access, body)).body.iapSync.appleTransactionIds).toEqual([transactionId]);
  expect(await entitledPlans(api, access)).toEqual(['sub.monthly']);
});
