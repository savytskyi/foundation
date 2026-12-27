import { SubscriptionService } from '../../services/subscriptionService';
import * as purchaseAnalytics from '../../services/userAnalyticsService';
import { AppleTransactionValidator } from '../../services/apple/appleTransactionValidator';
import { IapProductService } from '../../services/iapProductService';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { reverseOneTimePurchase, restoreOneTimePurchase } from '../../services/purchaseReversal';
import { isEntitledSubscription } from '../../services/subscription/entitlement';
import { GoogleWebhookHandler } from '../../services/webhookHandlers/googleWebhookHandlers';
import {
  appleJws, appleNotification, auth, DAY, makeUser, newApp, prisma, request, reset, uuid,
} from './helpers';

let app: any;
let user: any;
beforeEach(async () => {
  await reset();
  app = await newApp();
  user = await makeUser();
});
afterEach(() => jest.restoreAllMocks());

const creditsOf = async (id = user.id) =>
  (await prisma.user.findUniqueOrThrow({ where: { id } })).credits;

describe('reverseOneTimePurchase', () => {
  const buy = (data: any = {}) => prisma.oneTimePurchase.create({
    data: { userId: user.id, productId: 'credits', amountCents: 99, currency: 'USD', status: 'SUCCEEDED', grantedCredits: 10, provider: 'STRIPE', ...data },
  });
  const setCredits = (credits: number) => prisma.user.update({ where: { id: user.id }, data: { credits } });
  const reverse = (id: string, opts?: any) => prisma.$transaction((tx) => reverseOneTimePurchase(tx, id, opts));

  it('reverses once when the same refund arrives many times at once', async () => {
    await setCredits(30);
    const purchase = await buy();
    const results = await Promise.all(Array.from({ length: 6 }, () => reverse(purchase.id)));
    expect(results.filter((r) => r.reversed)).toHaveLength(1);
    expect(await creditsOf()).toBe(20);
    expect(await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } }))
      .toMatchObject({ status: 'REFUNDED', refundedAmountCents: 99 });
  });

  it('loses no update when different purchases are refunded at once', async () => {
    await setCredits(65);
    const purchases = await Promise.all(Array.from({ length: 6 }, () => buy()));
    await Promise.all(purchases.map((p) => reverse(p.id)));
    expect(await creditsOf()).toBe(5);
  });

  it('never takes the balance below zero when credits were spent', async () => {
    await setCredits(3);
    await reverse((await buy()).id, { refundedAmountCents: 50 });
    expect(await creditsOf()).toBe(0);
    expect((await prisma.oneTimePurchase.findFirstOrThrow()).refundedAmountCents).toBe(50);
  });

  it('ignores purchases that never succeeded, and unknown ones', async () => {
    await setCredits(10);
    const pending = await buy({ status: 'PENDING' });
    expect(await reverse(pending.id)).toEqual({ reversed: false });
    expect(await reverse('missing')).toEqual({ reversed: false });
    expect(await creditsOf()).toBe(10);
  });

  it('keeps credits when the product did not grant any', async () => {
    await setCredits(10);
    const product = await prisma.product.create({ data: { id: 'premium_pack', name: 'Pack', priceCents: 1, value: 5 } });
    expect(await reverse((await buy({ productId: product.id, grantedCredits: 0 })).id)).toEqual({ reversed: true });
    expect(await creditsOf()).toBe(10);
  });

  it('restores once when the store cancels the refund', async () => {
    await setCredits(10);
    const purchase = await buy();
    await reverse(purchase.id);
    await Promise.all(Array.from({ length: 3 }, () => prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id))));
    expect(await creditsOf()).toBe(10);
  });
});

const subscriptionOf = () => prisma.subscription.findFirstOrThrow();
const hasAccess = async () => isEntitledSubscription(await subscriptionOf());
const charges = (type: 'CHARGE' | 'REFUND' = 'CHARGE') =>
  prisma.transaction.count({ where: { type, status: 'SUCCEEDED' } });
const makeSubscription = (data: any = {}) => prisma.subscription.create({
  data: {
    userId: user.id,
    planId: 'sub.monthly',
    provider: 'APPLE',
    status: 'ACTIVE',
    appleOriginalTransactionId: 'o1',
    currentPeriodStart: new Date(Date.now() - 29 * DAY),
    currentPeriodEnd: new Date(Date.now() + DAY),
    ...data,
  },
});
const sync = (body: any, as = user) => request(app)
  .post('/api/subscriptions/sync-iap-subscriptions')
  .set('Authorization', auth(as))
  .send(body);

describe('native offer acceptance', () => {
  const accept = (data: object) => request(app).post('/api/subscriptions/accept-iap-offer')
    .set('Authorization', auth(user))
    .send({ kind: 'PRODUCT', catalogId: 'credits', storeSku: 'credits', offerRevision: 1, ...data });

  it('requires a new acceptance when the price, currency or store mapping revision changes', async () => {
    await prisma.product.update({ where: { id: 'credits' }, data: { priceCents: 500, currency: 'EUR' } });
    const response = await accept({ provider: 'APPLE' });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('OFFER_CHANGED');
    expect(await prisma.nativeCheckoutAttempt.count()).toBe(0);
  });

  it.each(['APPLE', 'GOOGLE'] as const)('uses the accepted %s offer in either delivery path', async (provider) => {
    const checkOptions = jest.spyOn(IapSubscriptionService.prototype, 'isGoogleSingleQuantityProduct').mockResolvedValue(true);
    const shown = { label: '¥450', currency: 'JPY' };
    const response = await accept({ provider, displayedPrice: shown });
    expect(response.status).toBe(201);
    if (provider === 'GOOGLE') expect(checkOptions).toHaveBeenCalledWith('com.audit.app', 'credits');
    else expect(checkOptions).not.toHaveBeenCalled();
    const { attemptId } = response.body;
    await prisma.product.update({
      where: { id: 'credits' }, data: { priceCents: 500, currency: 'GBP', value: 1 },
    });
    const orderEvidence = { amountCents: 450, currency: 'JPY' };
    const sendApple = () => request(app).post('/api/webhooks/apple').send(appleNotification('ONE_TIME_CHARGE', undefined, {
      productId: 'credits', transactionId: 'exact-native-receipt', appAccountToken: attemptId,
      currency: 'JPY', price: 450000, type: 'Consumable',
    }));
    const google = { purchaseToken: 'exact-native-receipt', productId: 'credits', packageName: 'com.audit.app' };
    if (provider === 'APPLE') {
      await sendApple().expect(200);
      jest.spyOn(AppleTransactionValidator.prototype, 'validateOneTimePurchase').mockResolvedValue({
        status: 'valid', productId: 'credits', transactionId: 'exact-native-receipt', appAccountToken: attemptId, orderEvidence,
      });
      expect((await sync({ appleProducts: [{ transactionId: 'exact-native-receipt' }] })).body.iapSync.appleTransactionIds)
        .toEqual(['exact-native-receipt']);
    } else {
      jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockResolvedValue({
        kind: 'androidpublisher#productPurchase', purchaseState: 0, orderId: 'GPA.exact',
        quantity: 1,
        obfuscatedExternalAccountId: user.id, obfuscatedExternalProfileId: attemptId, orderEvidence,
      });
      jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase')
        .mockResolvedValue({ acknowledged: false, consumed: true });
      expect((await sync({ googleProducts: [google] })).body.iapSync.googlePurchaseTokens).toEqual([google.purchaseToken]);
      expect(await new GoogleWebhookHandler().handleNotification({
        packageName: google.packageName, oneTimeProductNotification: { sku: google.productId, purchaseToken: google.purchaseToken },
      })).toBe(true);
    }

    expect(await prisma.nativeCheckoutAttempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({
      userId: user.id, provider, storeSku: 'credits', storeReference: 'exact-native-receipt',
    });
    expect(await prisma.oneTimePurchase.findMany()).toMatchObject([{
      provider, amountCents: 450, currency: 'JPY', amountVerified: true, grantedCredits: 10,
      acceptedOffer: { priceCents: 99, currency: 'USD', displayedPrice: shown, effect: { grantedCredits: 10 } },
    }]);
    expect(await creditsOf()).toBe(10);
  });

  it('refuses Google Play checkout when single-quantity purchase options cannot be confirmed', async () => {
    const checkOptions = jest.spyOn(IapSubscriptionService.prototype, 'isGoogleSingleQuantityProduct').mockResolvedValue(false);
    await accept({ provider: 'GOOGLE' }).expect(503);
    expect(checkOptions).toHaveBeenCalledWith('com.audit.app', 'credits');
    expect(await prisma.nativeCheckoutAttempt.count()).toBe(0);
  });

  it('binds an accepted subscription to its exact Play token and rejects reuse', async () => {
    const response = await accept({
      provider: 'GOOGLE', kind: 'SUBSCRIPTION', catalogId: 'sub.monthly', storeSku: 'sub.monthly',
    });
    expect(response.status).toBe(201);
    const { attemptId } = response.body;
    await prisma.subscriptionPlan.update({ where: { id: 'sub.monthly' }, data: { priceCents: 1234, currency: 'GBP' } });
    const verify = jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockResolvedValue({
      kind: 'androidpublisher#subscriptionPurchase', expiryTimeMillis: String(Date.now() + DAY), paymentState: 1,
      orderId: 'GPA.initial', obfuscatedExternalAccountId: user.id, obfuscatedExternalProfileId: attemptId,
      orderEvidence: { amountCents: 149, currency: 'EUR' },
    });
    const purchase = { productId: 'sub.monthly', purchaseToken: 'accepted-token', packageName: 'com.audit.app' };
    expect((await sync({ googleSubscriptions: [purchase] })).body.iapSync.googlePurchaseTokens).toEqual(['accepted-token']);
    expect(await prisma.subscription.findFirstOrThrow()).toMatchObject({
      userId: user.id, googlePurchaseToken: 'accepted-token',
      acceptedOffer: { revision: 1, currency: 'USD', googleProductId: 'sub.monthly' },
    });
    expect(await prisma.transaction.findFirstOrThrow()).toMatchObject({ amountCents: 149, currency: 'EUR' });
    expect(verify).toHaveBeenCalledWith(purchase.packageName, purchase.productId, purchase.purchaseToken);
    const repeated = await sync({ googleSubscriptions: [{ ...purchase, purchaseToken: 'unrelated-token' }] });
    expect(repeated.body.iapSync.googlePurchaseTokens).toEqual([]);
    expect(await prisma.subscription.count()).toBe(1);
  });
});

describe('Apple notifications', () => {
  const now = Date.now();
  const transaction = (data: any = {}) => ({
    type: 'Auto-Renewable Subscription',
    originalTransactionId: 'o1',
    transactionId: 't2',
    productId: 'sub.monthly',
    appAccountToken: user.id,
    purchaseDate: now - 1000,
    expiresDate: now + 30 * DAY,
    ...data,
  });
  const consumable = (data: any = {}) => ({
    type: 'Consumable',
    originalTransactionId: 'c1',
    transactionId: 'c1',
    productId: 'credits',
    appAccountToken: user.id,
    purchaseDate: now,
    ...data,
  });
  const signedPayload = (payload: any) => ({ signedPayload: appleJws(payload) });
  /** Delivers an event that Apple signed `minutes` from now. */
  const send = async (
    type: string,
    subtype: string | undefined,
    tx: any,
    { minutes = 0, renewal = {}, data = {}, notificationId }: any = {},
  ) => {
    const body = appleNotification(type, subtype, tx, renewal, data);
    const decoded = JSON.parse(Buffer.from(body.signedPayload.split('.')[1], 'base64url').toString());
    return (await request(app).post('/api/webhooks/apple')
      .send(signedPayload({ ...decoded, notificationUUID: notificationId ?? decoded.notificationUUID, signedDate: now + minutes * 60_000 }))).status;
  };

  it('keeps access until the grace period Apple reported, and not longer', async () => {
    await makeSubscription({ currentPeriodStart: new Date(now - 30 * DAY), currentPeriodEnd: new Date(now - 1000) });
    const graceEnd = now + 16 * DAY;
    const failed = transaction({ purchaseDate: now - 30 * DAY, expiresDate: now - 1000 });
    await send('DID_FAIL_TO_RENEW', 'GRACE_PERIOD', failed, { renewal: { gracePeriodExpiresDate: graceEnd } });
    expect(await subscriptionOf()).toMatchObject({ status: 'PAST_DUE', currentPeriodEnd: new Date(graceEnd) });
    expect(await hasAccess()).toBe(true);

    await send('GRACE_PERIOD_EXPIRED', undefined, failed, { minutes: 1 });
    expect(await hasAccess()).toBe(false);

    await send('DID_RENEW', 'BILLING_RECOVERY', transaction({ expiresDate: now + 7 * DAY }), { minutes: 2 });
    expect(await subscriptionOf()).toMatchObject({ status: 'ACTIVE', currentPeriodEnd: new Date(now + 7 * DAY) });
  });

  it('gives no access during billing retry without a grace period', async () => {
    await makeSubscription();
    await send('DID_FAIL_TO_RENEW', undefined, transaction());
    expect(await hasAccess()).toBe(false);
  });

  it('keeps an Apple free trial out of the paid ledger and uses the signed introductory price', async () => {
    const analytics = jest.spyOn(purchaseAnalytics, 'trackPurchaseCompleted').mockResolvedValue();
    expect(await send('SUBSCRIBED', 'INITIAL_BUY', transaction({
      transactionId: 'trial', offerDiscountType: 'FREE_TRIAL', price: 0, currency: 'EUR',
    }))).toBe(200);
    expect(await subscriptionOf()).toMatchObject({ status: 'TRIALING' });
    expect(await hasAccess()).toBe(true);
    expect(await charges()).toBe(0);
    expect(analytics).not.toHaveBeenCalled();

    expect(await send('DID_RENEW', undefined, transaction({
      purchaseDate: now + 30 * DAY, expiresDate: now + 60 * DAY,
      offerDiscountType: 'PAY_AS_YOU_GO', price: 1790, currency: 'EUR',
    }), { minutes: 1 })).toBe(200);
    expect(await subscriptionOf()).toMatchObject({ status: 'ACTIVE' });
    expect(await prisma.transaction.findMany({ where: { type: 'CHARGE' } }))
      .toEqual([expect.objectContaining({ amountCents: 179, currency: 'EUR', amountVerified: true })]);
    expect(analytics).toHaveBeenCalledTimes(1);
  });

  it('ends access at once on a refund, and late events do not bring it back', async () => {
    await send('SUBSCRIBED', 'INITIAL_BUY', transaction());
    await send('REFUND', undefined, transaction({ revocationDate: now }), { minutes: 10 });
    expect(await hasAccess()).toBe(false);

    await send('DID_CHANGE_RENEWAL_STATUS', 'AUTO_RENEW_ENABLED', transaction(), { minutes: 11, renewal: { autoRenewStatus: 1 } });
    await send('SUBSCRIBED', 'RESUBSCRIBE', transaction(), { minutes: 5 });
    await send('DID_RENEW', undefined, transaction(), { minutes: 12 });
    expect(await hasAccess()).toBe(false);
    expect([await charges(), await charges('REFUND')]).toEqual([1, 1]);
  });

  it('does not grant a subscription whose refund arrived first', async () => {
    await send('REFUND', undefined, transaction({ revocationDate: now }), { minutes: 10 });
    await send('SUBSCRIBED', 'INITIAL_BUY', transaction(), { minutes: 1 });
    expect(await hasAccess()).toBe(false);
  });

  it('keeps the current period when an earlier period is refunded', async () => {
    await send('SUBSCRIBED', 'INITIAL_BUY', transaction());
    await send('REFUND', undefined, transaction({
      transactionId: 't1', purchaseDate: now - 30 * DAY, expiresDate: now - 1000, revocationDate: now,
    }), { minutes: 1 });
    expect(await hasAccess()).toBe(true);
    expect(await charges('REFUND')).toBe(1);
  });

  it('restores access when Apple reverses the refund', async () => {
    await send('SUBSCRIBED', 'INITIAL_BUY', transaction());
    await send('REFUND', undefined, transaction({ revocationDate: now }), { minutes: 1 });
    await send('REFUND_REVERSED', undefined, transaction(), { minutes: 2 });
    expect(await hasAccess()).toBe(true);
    expect(await charges('REFUND')).toBe(0);
  });

  it('ends family-shared access on REVOKE', async () => {
    await makeSubscription();
    await send('REVOKE', undefined, transaction({ purchaseDate: undefined }));
    expect(await hasAccess()).toBe(false);
    expect(await charges('REFUND')).toBe(0);
  });

  it('switches to a shorter plan on an upgrade and ignores the old transaction afterwards', async () => {
    const yearly = transaction({ productId: 'sub.annual', purchaseDate: now - 30 * DAY, transactionId: 't1', expiresDate: now + 335 * DAY });
    await send('SUBSCRIBED', 'INITIAL_BUY', yearly);
    expect((await subscriptionOf()).planId).toBe('sub.annual');
    await send('DID_CHANGE_RENEWAL_PREF', 'UPGRADE', transaction(), { minutes: 1 });
    await send('DID_RENEW', undefined, yearly, { minutes: 2 });
    expect(await subscriptionOf()).toMatchObject({ planId: 'sub.monthly', currentPeriodEnd: new Date(now + 30 * DAY) });
    expect(await charges()).toBe(2);
  });

  it('changes nothing for a downgrade until the renewal', async () => {
    await send('SUBSCRIBED', 'INITIAL_BUY', transaction());
    await send('DID_CHANGE_RENEWAL_PREF', 'DOWNGRADE', transaction({ productId: 'sub.annual' }), { minutes: 1 });
    expect((await subscriptionOf()).planId).toBe('sub.monthly');
    await send('DID_RENEW', undefined, transaction({
      productId: 'sub.annual', transactionId: 't3', purchaseDate: now + 30 * DAY, expiresDate: now + 395 * DAY,
    }), { minutes: 2 });
    expect((await subscriptionOf()).planId).toBe('sub.annual');
  });

  it('still extends the period when the renewal arrives after a newer status change', async () => {
    await makeSubscription();
    const renewal = transaction({ transactionId: 't3', purchaseDate: now, expiresDate: now + 31 * DAY });
    await send('DID_CHANGE_RENEWAL_STATUS', 'AUTO_RENEW_DISABLED', renewal, { minutes: 5, renewal: { autoRenewStatus: 0 } });
    await send('DID_RENEW', undefined, renewal, { minutes: 1, renewal: { autoRenewStatus: 1 } });
    expect(await subscriptionOf()).toMatchObject({ status: 'CANCELED', currentPeriodEnd: new Date(now + 31 * DAY) });
  });

  it('ignores an expiry that is older than the current period', async () => {
    await makeSubscription({ currentPeriodStart: new Date(now) });
    await send('EXPIRED', 'VOLUNTARY', transaction({ purchaseDate: now - 60 * DAY, expiresDate: now - 30 * DAY }));
    expect(await hasAccess()).toBe(true);
  });

  it.each([
    ['environment is missing', { environment: undefined }],
    ['environment is unknown', { environment: 'Xcode' }],
    ['bundle is missing', { bundleId: undefined }],
    ['bundle is another app', { bundleId: 'com.other.app' }],
  ])('refuses the notification when the %s', async (_name, data) => {
    expect(await send('SUBSCRIBED', 'INITIAL_BUY', transaction(), { data })).toBe(400);
    expect(await prisma.subscription.count()).toBe(0);
  });

  it('acknowledges types without local effect, with and without data', async () => {
    for (const type of ['CONSUMPTION_REQUEST', 'REFUND_DECLINED', 'TYPE_FROM_THE_FUTURE']) {
      expect(await send(type, undefined, transaction())).toBe(200);
    }
    const res = await request(app).post('/api/webhooks/apple')
      .send(signedPayload({ notificationType: 'EXTERNAL_PURCHASE_TOKEN', signedDate: now }));
    expect(res.status).toBe(200);
    expect(await prisma.subscription.count()).toBe(0);
  });

  it('grants ONE_TIME_CHARGE once, also when the app syncs the same purchase', async () => {
    jest.spyOn(AppleTransactionValidator.prototype, 'validateOneTimePurchase').mockResolvedValue({
      status: 'valid', productId: 'credits', transactionId: 'c1', originalTransactionId: 'c1', appAccountToken: user.id,
    });
    const [status, response] = await Promise.all([
      send('ONE_TIME_CHARGE', undefined, consumable()),
      sync({ appleProducts: [{ transactionId: 'c1', productId: 'credits' }] }),
    ]);
    expect(status).toBe(200);
    expect(response.body.iapSync).toEqual({ appleTransactionIds: ['c1'], googlePurchaseTokens: [], failures: [] });
    expect(await creditsOf()).toBe(10);
  });

  it('uses the signed localized price for a one-time App Store charge', async () => {
    const track = jest.spyOn(purchaseAnalytics, 'trackPurchaseCompleted').mockResolvedValue();
    expect(await send('ONE_TIME_CHARGE', undefined, consumable({ price: 180_000, currency: 'JPY' }))).toBe(200);
    expect(await prisma.oneTimePurchase.findFirst()).toMatchObject({
      amountVerified: true, amountCents: 180, currency: 'JPY', grantedCredits: 10,
    });
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ priceCents: 180, currency: 'JPY' }));
    expect(await creditsOf()).toBe(10);
  });

  it.each([
    ['REFUND', 25000, 25],
    ['REVOKE', undefined, 0],
  ] as const)('records %s money separately from revocation', async (type, revocationPercentage, refundedAmountCents) => {
    expect(await send('ONE_TIME_CHARGE', undefined, consumable({ price: 1000, currency: 'EUR' }))).toBe(200);
    expect(await send(type, undefined, consumable({ revocationDate: now, revocationPercentage }), { minutes: 1 })).toBe(200);
    expect(await prisma.oneTimePurchase.findFirst()).toMatchObject({
      amountVerified: true, amountCents: 100, currency: 'EUR', status: 'REFUNDED', refundedAmountCents,
    });
    expect(await creditsOf()).toBe(0);
  });

  it('does not grant a purchase whose refund arrived first', async () => {
    expect(await send('REFUND', undefined, consumable({ revocationDate: now }))).toBe(200);
    expect(await send('ONE_TIME_CHARGE', undefined, consumable())).toBe(200);
    expect(await creditsOf()).toBe(0);
  });

  it.each([false, true])('fulfills a reversed early refund once (charge arrived before reversal: %s)', async (chargeFirst) => {
    const refund = () => send('REFUND', undefined, consumable({ revocationDate: now }), { notificationId: 'early-refund' });
    const reverse = () => send('REFUND_REVERSED', undefined, consumable(), { minutes: 1 });
    const charge = () => send('ONE_TIME_CHARGE', undefined, consumable());

    expect(await refund()).toBe(200);
    expect(await prisma.oneTimePurchase.findFirst()).toMatchObject({
      status: 'REFUNDED', awaitingFulfillment: true, grantedCredits: null,
      acceptedOffer: { effect: { grantedCredits: 10 } },
    });
    await prisma.product.update({ where: { id: 'credits' }, data: { priceCents: 249 } });
    if (chargeFirst) expect(await charge()).toBe(200);
    expect(await creditsOf()).toBe(0);
    for (const deliver of [reverse, reverse, refund, charge, charge]) {
      expect(await deliver()).toBe(200);
    }
    const purchases = await prisma.oneTimePurchase.findMany();
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      status: 'SUCCEEDED', awaitingFulfillment: false, grantedCredits: 10, refundedAmountCents: 0,
    });
    expect(await creditsOf()).toBe(10);
  });

  it('does not reapply a delayed refund after its reversal arrived first', async () => {
    expect(await send('REFUND_REVERSED', undefined, consumable(), { minutes: 2 })).toBe(200);
    expect(await send('REFUND', undefined, consumable({ revocationDate: now }), { minutes: 1 })).toBe(200);
    expect(await send('ONE_TIME_CHARGE', undefined, consumable())).toBe(200);
    expect(await prisma.oneTimePurchase.findFirst()).toMatchObject({
      status: 'SUCCEEDED', grantedCredits: 10, refundedAmountCents: 0,
    });
    expect(await creditsOf()).toBe(10);
  });

  it('gives credits back when Apple reverses the refund', async () => {
    await new IapProductService().processAppleOneTimePurchase(user, 'credits', 'c1');
    await new IapProductService().consumeCredits(user.id, 7);
    await send('REFUND', undefined, consumable({ revocationDate: now }));
    expect(await creditsOf()).toBe(0);
    await send('REFUND_REVERSED', undefined, consumable(), { minutes: 1 });
    expect(await creditsOf()).toBe(3);
  });

  it('creates one subscription when the webhook and the app sync race', async () => {
    jest.spyOn(AppleTransactionValidator.prototype, 'validateSubscription').mockResolvedValue({
      status: 'valid', productId: 'sub.monthly', transactionId: 't2', originalTransactionId: 'o1',
      appAccountToken: user.id, startDate: new Date(now - 1000), expiresDate: new Date(now + 30 * DAY),
    });
    const [status, response] = await Promise.all([
      send('SUBSCRIBED', 'INITIAL_BUY', transaction()),
      sync({ appleSubscriptions: [{ transactionId: 't2', productId: 'sub.monthly' }] }),
    ]);
    expect([status, response.body.iapSync.failures]).toEqual([200, []]);
    expect([await prisma.subscription.count(), await charges()]).toEqual([1, 1]);
  });
});

describe('Google notifications', () => {
  const now = Date.now();
  const makeGoogle = (data: any = {}) =>
    makeSubscription({ provider: 'GOOGLE', appleOriginalTransactionId: null, googlePurchaseToken: 'gt', ...data });
  const handle = (data: any, id = uuid()) =>
    new GoogleWebhookHandler().handleNotification({ packageName: 'com.audit.app', ...data }, id);
  const notify = (notificationType: number, purchaseToken = 'gt', id = uuid()) => handle({
    subscriptionNotification: { notificationType, purchaseToken, subscriptionId: 'sub.monthly' },
  }, id);
  const googleSays = (data: any) =>
    jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockResolvedValue({
      kind: 'androidpublisher#subscriptionPurchase',
      obfuscatedExternalAccountId: user.id,
      orderId: 'GPA.1',
      startTimeMillis: String(now - 30 * DAY),
      expiryTimeMillis: String(now + 30 * DAY),
      paymentState: 1,
      ...data,
    });

  it('follows Google when an old cancellation arrives after the restart', async () => {
    await makeGoogle();
    googleSays({});
    await notify(3);
    expect((await subscriptionOf()).status).toBe('ACTIVE');
    googleSays({ cancelReason: 0, paymentState: undefined });
    await notify(3);
    expect(await subscriptionOf()).toMatchObject({ status: 'CANCELED', canceledAt: expect.any(Date) });
    expect(await hasAccess()).toBe(true);
  });

  it('gives no access during account hold', async () => {
    await makeGoogle();
    googleSays({ expiryTimeMillis: String(now - 1000), paymentState: 0 });
    await notify(5);
    expect(await hasAccess()).toBe(false);
  });

  it('retries after an outage and then applies the same message', async () => {
    await makeGoogle({ currentPeriodEnd: new Date(now - DAY) });
    const id = uuid();
    googleSays({ error: true, message: 'unavailable' });
    expect(await notify(2, 'gt', id)).toBe(false);
    googleSays({ orderId: 'GPA.1..0' });
    expect(await notify(2, 'gt', id)).toBe(true);
    expect(await hasAccess()).toBe(true);
  });

  it('records one charge per order when the renewal is delivered twice', async () => {
    await makeGoogle();
    googleSays({ orderId: 'GPA.1..0' });
    await Promise.all([notify(2), notify(2), notify(4)]);
    expect(await charges()).toBe(1);
  });

  it('acknowledges events that match nothing', async () => {
    googleSays({ obfuscatedExternalAccountId: 'deleted-user' });
    expect(await notify(2)).toBe(true);
    expect(await handle({ pendingRefundReviewNotification: { orderId: 'x' } })).toBe(true);
    expect(await handle({ voidedPurchaseNotification: { purchaseToken: 'x', orderId: 'x' } })).toBe(true);
    googleSays({ error: true, gone: true });
    expect(await notify(13)).toBe(true);
    expect(await prisma.subscription.count()).toBe(0);
  });

  it('accounts for duplicate and out-of-order quantity refunds without removing the one order grant', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { credits: 10 } });
    const purchase = await prisma.oneTimePurchase.create({
      data: {
        userId: user.id, productId: 'credits', provider: 'GOOGLE', iapReceiptData: 'quantity-token',
        googleOrderId: 'GPA.quantity', amountCents: 450, currency: 'JPY', status: 'SUCCEEDED', grantedCredits: 10,
      },
    });
    const evidence = jest.spyOn(IapSubscriptionService.prototype, 'getPartialRefundTotal')
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ amountCents: 200, currency: 'JPY' })
      .mockResolvedValueOnce({ amountCents: 125, currency: 'JPY' })
      .mockResolvedValue({ amountCents: 200, currency: 'JPY' });
    const notice = (refundType: number, eventId = uuid()) => handle({
      voidedPurchaseNotification: {
        productType: 2, refundType, purchaseToken: 'quantity-token', orderId: 'GPA.quantity',
      },
    }, eventId);
    const id = uuid();
    expect(await notice(2, id)).toBe(false);
    expect(await notice(2, id)).toBe(true);
    expect(await notice(2)).toBe(true);
    expect(await notice(2, id)).toBe(true);
    expect(evidence).toHaveBeenCalledTimes(3);
    expect(await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).toMatchObject({
      status: 'SUCCEEDED', refundedAmountCents: 200, reversedCredits: null,
    });
    expect(await creditsOf()).toBe(10);

    expect(await notice(1)).toBe(true);
    expect(await notice(2)).toBe(true);
    expect(await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).toMatchObject({
      status: 'REFUNDED', refundedAmountCents: 450, reversedCredits: 10,
    });
    expect(await creditsOf()).toBe(0);
  });

  it('leaves a paid multi-quantity receipt unfulfilled in both delivery paths', async () => {
    const purchaseToken = 'multi-quantity-token';
    googleSays({ kind: 'androidpublisher#productPurchase', purchaseState: 0, quantity: 2 });
    const finalize = jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase');
    const response = await sync({ googleProducts: [{ purchaseToken, productId: 'credits', packageName: 'com.audit.app' }] });
    expect(response.status).toBe(200);
    expect(response.body.iapSync).toMatchObject({
      googlePurchaseTokens: [],
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED', retryable: true })],
    });
    expect(await handle({ oneTimeProductNotification: { sku: 'credits', purchaseToken } })).toBe(true);
    expect(await prisma.oneTimePurchase.count()).toBe(0);
    expect(await creditsOf()).toBe(0);
    expect(finalize).not.toHaveBeenCalled();
  });

  it('reads the product from Google when the notification does not name it', async () => {
    const lookup = jest.spyOn(IapSubscriptionService.prototype, 'getGoogleSubscriptionProductId')
      .mockResolvedValue('sub.annual');
    googleSays({});
    await handle({ subscriptionNotification: { notificationType: 4, purchaseToken: 'gt' } });
    expect(lookup).toHaveBeenCalledWith('com.audit.app', 'gt');
    expect((await subscriptionOf()).planId).toBe('sub.annual');
  });

  it('does not grant an unpaid new subscription', async () => {
    googleSays({ paymentState: 0 });
    expect(await notify(4)).toBe(true);
    expect(await prisma.subscription.count()).toBe(0);
  });

  it('moves the subscription to the new token on an upgrade and ignores the replaced one', async () => {
    await makeGoogle();
    googleSays({ orderId: 'GPA.2', linkedPurchaseToken: 'gt' });
    await notify(4, 'gt2');
    googleSays({ cancelReason: 2, paymentState: undefined, expiryTimeMillis: String(now - 1000) });
    expect(await notify(13, 'gt')).toBe(true);
    expect(await prisma.subscription.findMany()).toEqual([
      expect.objectContaining({ googlePurchaseToken: 'gt2', status: 'ACTIVE' }),
    ]);
  });

  it('keeps a refunded order revoked, even while Google still lists it, until a new order is paid', async () => {
    googleSays({});
    await notify(4);
    await handle({ voidedPurchaseNotification: { purchaseToken: 'gt', orderId: 'GPA.1', productType: 1, refundType: 1 } });
    expect(await hasAccess()).toBe(false);
    await notify(2);
    expect(await hasAccess()).toBe(false);
    expect(await charges('REFUND')).toBe(1);
    googleSays({ orderId: 'GPA.1..0', expiryTimeMillis: String(now + 60 * DAY) });
    await notify(2);
    expect(await hasAccess()).toBe(true);
  });

  it('keeps the current period when an earlier order is refunded', async () => {
    googleSays({});
    await notify(4);
    googleSays({ orderId: 'GPA.1..0' });
    await notify(2);
    await handle({ voidedPurchaseNotification: { purchaseToken: 'gt', orderId: 'GPA.1', productType: 1, refundType: 1 } });
    expect(await hasAccess()).toBe(true);
    await notify(12);
    expect(await hasAccess()).toBe(false);
  });

  const voided = (orderId: string) =>
    handle({ voidedPurchaseNotification: { purchaseToken: 'gt', orderId, productType: 1, refundType: 1 } });

  it('keeps a renewed subscription when an old order is refunded, also when no renewal was recorded', async () => {
    await makeGoogle();
    googleSays({ orderId: 'GPA.1..4' });
    await voided('GPA.1');
    expect(await hasAccess()).toBe(true);
    await voided('GPA.1..4');
    expect(await hasAccess()).toBe(false);
  });

  it('keeps the provider-confirmed refund when later reads lack the order ID', async () => {
    await makeGoogle();
    googleSays({ orderId: 'GPA.1..4' });
    expect(await voided('GPA.1..4')).toBe(true);
    expect(await subscriptionOf()).toMatchObject({ status: 'EXPIRED', googleCurrentOrderId: 'GPA.1..4' });

    googleSays({ orderId: undefined, expiryTimeMillis: String(now + 60 * DAY) });
    expect(await notify(2)).toBe(true);
    const response = await sync({
      googleSubscriptions: [{ purchaseToken: 'gt', productId: 'sub.monthly', packageName: 'com.audit.app' }],
    });
    expect(response.status).toBe(200);
    expect(await hasAccess()).toBe(false);
    expect(await subscriptionOf()).toMatchObject({ status: 'EXPIRED', googleCurrentOrderId: 'GPA.1..4' });

    googleSays({ orderId: 'GPA.1..5', expiryTimeMillis: String(now + 60 * DAY) });
    expect(await notify(2)).toBe(true);
    expect(await hasAccess()).toBe(true);
  });

  it('ends a refunded current order even when an older charge was inserted later', async () => {
    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: 'sub.monthly' } });
    const service = new SubscriptionService();
    const apply = (id: string, end: Date, readAt: Date) => service.createOrUpdateGoogleSubscription(
      user, plan, 'gt', id, end, false, undefined, null,
      { readAt, orderEvidence: { amountCents: 459, currency: 'EUR', periodEnd: end } },
    );
    await apply('GPA.1..0', new Date(now + 30 * DAY), new Date(now));
    await apply('GPA.1', new Date(now - DAY), new Date(now - 1000));
    googleSays({ orderId: 'GPA.1..0' });
    expect(await voided('GPA.1')).toBe(true);
    expect(await hasAccess()).toBe(true);
    expect(await voided('GPA.1..0')).toBe(true);
    expect(await voided('GPA.1..0')).toBe(true);
    expect(await hasAccess()).toBe(false);
    expect(await prisma.transaction.findMany({ where: { type: 'REFUND', googleOrderId: 'GPA.1..0' } }))
      .toEqual([expect.objectContaining({ amountCents: -459, currency: 'EUR', amountVerified: true })]);
  });

  it.each([false, true])('fulfills a free trial then records one verified paid renewal (receipt first: %s)', async (receiptFirst) => {
    const analytics = jest.spyOn(purchaseAnalytics, 'trackPurchaseCompleted').mockResolvedValue();
    const receipt = () => sync({ googleSubscriptions: [{ purchaseToken: 'gt', productId: 'sub.monthly', packageName: 'com.audit.app' }] });
    const verify = async () => {
      expect(await notify(4)).toBe(true);
      const response = await receipt();
      expect(response.status).toBe(200);
      expect(response.body.iapSync.failures).toEqual([]);
      return response.body.subscriptions;
    };
    googleSays({ paymentState: 2 });
    if (receiptFirst) {
      expect((await receipt()).body.subscriptions[0]).toMatchObject({ status: 'TRIALING', isEntitled: true });
    }
    expect((await verify())[0]).toMatchObject({ status: 'TRIALING', isEntitled: true });
    expect(await charges()).toBe(0);
    expect(analytics).not.toHaveBeenCalled();

    googleSays({ orderId: 'GPA.1..0', orderEvidence: { amountCents: 289, currency: 'EUR' } });
    if (receiptFirst) await receipt();
    expect((await verify())[0]).toMatchObject({ status: 'ACTIVE', isEntitled: true });
    expect(await prisma.transaction.findMany({ where: { type: 'CHARGE' } }))
      .toEqual([expect.objectContaining({ googleOrderId: 'GPA.1..0', amountCents: 289, currency: 'EUR', amountVerified: true })]);
    expect(analytics).toHaveBeenCalledTimes(1);
    expect(analytics).toHaveBeenCalledWith(expect.objectContaining({ provider: 'google_iap', priceCents: 289, currency: 'EUR' }));
  });

  it('keeps an unpriced paid order for deduplication without assigning catalog revenue', async () => {
    const analytics = jest.spyOn(purchaseAnalytics, 'trackPurchaseCompleted').mockResolvedValue();
    googleSays({});
    expect(await notify(4)).toBe(true);
    expect(await prisma.transaction.findFirst()).toMatchObject({ amountCents: 0, amountVerified: false });
    expect(analytics).not.toHaveBeenCalled();
  });

  it('decides nothing about a refund while Google cannot be asked', async () => {
    await makeGoogle();
    const google = jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt')
      .mockResolvedValue({ error: true, message: 'outage' } as any);
    expect(await voided('GPA.1')).toBe(false);
    google.mockRestore();
    expect(await hasAccess()).toBe(true);
  });

  it('does not lose a refund that arrives before its purchase', async () => {
    jest.spyOn(IapSubscriptionService.prototype, 'getGoogleSubscriptionProductId').mockResolvedValue('sub.monthly');
    googleSays({});
    expect(await voided('GPA.1')).toBe(false);
    expect(await handle({ voidedPurchaseNotification: { orderId: 'GPA.1', productType: 1, refundType: 1 } })).toBe(false);
    await notify(4);
    expect(await voided('GPA.1')).toBe(true);
    expect(await hasAccess()).toBe(false);
  });

  it('grants a one-time product only when it is paid', async () => {
    const paid = { oneTimeProductNotification: { notificationType: 1, purchaseToken: 'gp', sku: 'credits' } };
    jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase')
      .mockResolvedValue({ acknowledged: false, consumed: true });
    googleSays({ kind: 'androidpublisher#productPurchase', purchaseState: 2 });
    await handle(paid);
    expect(await creditsOf()).toBe(0);
    googleSays({ kind: 'androidpublisher#productPurchase', purchaseState: 0 });
    await handle(paid);
    expect(await creditsOf()).toBe(10);
  });
});

describe('purchase sync', () => {
  it('confirms the same Google token after consumption and a lost client response', async () => {
    const verify = jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt')
      .mockResolvedValueOnce({
        kind: 'androidpublisher#productPurchase', purchaseState: 0,
        orderId: 'GPA.credit', obfuscatedExternalAccountId: user.id,
        orderEvidence: { amountCents: 129, currency: 'EUR' },
      })
      .mockResolvedValue({ error: true, gone: true } as any);
    const complete = jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase')
      .mockResolvedValue({ acknowledged: false, consumed: true });
    const body = { googleProducts: [{ purchaseToken: 'credit-token', productId: 'credits', packageName: 'com.audit.app' }] };
    await sync(body); // The caller lost this response after the server committed.
    expect((await sync(body)).body.iapSync).toMatchObject({ googlePurchaseTokens: ['credit-token'], failures: [] });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(await creditsOf()).toBe(10);
  });

  const mockApple = (byId: Record<string, any>) => {
    const validate = async ({ transactionId }: any) => byId[transactionId];
    jest.spyOn(AppleTransactionValidator.prototype, 'validateSubscription').mockImplementation(validate);
    jest.spyOn(AppleTransactionValidator.prototype, 'validateOneTimePurchase').mockImplementation(validate);
  };
  const period = (days: number) => ({
    startDate: new Date(Date.now() + (days - 30) * DAY),
    expiresDate: new Date(Date.now() + days * DAY),
  });

  it('does not hand out an Apple purchase because the request claims it', async () => {
    mockApple({ leaked: { status: 'valid', productId: 'sub.monthly', originalTransactionId: 'leaked', ...period(20) } });
    const response = await request(app).post('/api/subscriptions/sync-iap-subscriptions').set('Authorization', auth(user))
      .send({ appleSubscriptions: [{ transactionId: 'leaked', appAccountToken: user.id }] });
    expect(response.body.iapSync.failures).toEqual([expect.objectContaining({ code: 'NOT_OWNED' })]);
    expect(await prisma.subscription.count()).toBe(0);
  });

  it('reports each failure and still delivers the rest', async () => {
    const other = await makeUser();
    mockApple({
      down: { status: 'error', message: 'Apple 500' },
      stolen: { status: 'valid', productId: 'sub.monthly', originalTransactionId: 'x', appAccountToken: other.id, ...period(20) },
      noplan: { status: 'valid', productId: 'nope', originalTransactionId: 'y', appAccountToken: user.id, ...period(20) },
      refunded: { status: 'invalid', message: 'Transaction was revoked' },
      good: { status: 'valid', productId: 'sub.monthly', transactionId: 'good', originalTransactionId: 'o1', appAccountToken: user.id, ...period(20) },
      c1: { status: 'valid', productId: 'credits', transactionId: 'c1', appAccountToken: user.id },
    });
    const response = await sync({
      appleSubscriptions: ['down', 'stolen', 'noplan', 'good'].map((transactionId) => ({ transactionId })),
      appleProducts: ['refunded', 'c1'].map((transactionId) => ({ transactionId })),
    });

    const failure = (reference: string, kind: string, code: string, retryable: boolean) =>
      ({ provider: 'APPLE', kind, reference, code, retryable });
    expect(response.status).toBe(200);
    expect(response.body.iapSync).toEqual({
      appleTransactionIds: ['good', 'c1'],
      googlePurchaseTokens: [],
      failures: [
        failure('down', 'subscription', 'VALIDATION_FAILED', true),
        failure('stolen', 'subscription', 'NOT_OWNED', false),
        failure('noplan', 'subscription', 'PROCESSING_FAILED', true),
        failure('refunded', 'product', 'INVALID', false),
      ],
    });
    expect(response.body.subscriptions).toEqual([
      expect.objectContaining({ isEntitled: true, appleOriginalTransactionId: 'o1', plan: expect.anything() }),
    ]);
    expect(await creditsOf()).toBe(10);
  });

  it('ends up with the newest period whatever the order of the items', async () => {
    const base = { status: 'valid', productId: 'sub.monthly', originalTransactionId: 'o1', appAccountToken: user.id };
    mockApple({
      old: { ...base, transactionId: 'old', ...period(-1), status: 'expired' },
      new: { ...base, transactionId: 'new', ...period(29) },
    });
    for (const ids of [['old', 'new'], ['new', 'old']]) {
      const response = await sync({ appleSubscriptions: ids.map((transactionId) => ({ transactionId })) });
      expect(response.body.iapSync.failures).toEqual([]);
      expect(await hasAccess()).toBe(true);
    }
  });

  it('does not undo a cancellation, and applies a revocation', async () => {
    const { startDate, expiresDate } = period(20);
    await makeSubscription({ status: 'CANCELED', currentPeriodStart: startDate, currentPeriodEnd: expiresDate });
    const base = { productId: 'sub.monthly', transactionId: 't1', originalTransactionId: 'o1', appAccountToken: user.id, startDate };
    mockApple({ t1: { ...base, status: 'valid', expiresDate } });
    await sync({ appleSubscriptions: [{ transactionId: 't1' }] });
    expect((await subscriptionOf()).status).toBe('CANCELED');

    const revokedAt = new Date();
    mockApple({ t1: { ...base, status: 'expired', expiresDate: revokedAt, revokedAt } });
    const response = await sync({ appleSubscriptions: [{ transactionId: 't1' }] });
    expect(response.body.subscriptions).toEqual([]);
    expect(response.body.iapSync.appleTransactionIds).toEqual([]);
    expect(response.body.iapSync.failures).toEqual([expect.objectContaining({ reference: 't1', code: 'INVALID' })]);
  });

  it('treats an unpaid Google purchase as retryable, but keeps a known one in grace', async () => {
    jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockResolvedValue({
      kind: 'androidpublisher#subscriptionPurchase', obfuscatedExternalAccountId: user.id, orderId: 'GPA.1..1',
      paymentState: 0, expiryTimeMillis: String(Date.now() + 3 * DAY),
    });
    const body = { googleSubscriptions: [{ purchaseToken: 'gt', productId: 'sub.monthly', packageName: 'com.audit.app' }] };
    expect((await sync(body)).body.iapSync.failures).toEqual([
      { provider: 'GOOGLE', kind: 'subscription', reference: 'gt', code: 'VALIDATION_FAILED', retryable: true },
    ]);

    await makeSubscription({
      provider: 'GOOGLE', appleOriginalTransactionId: null, googlePurchaseToken: 'gt', currentPeriodEnd: new Date(Date.now() - 1000),
    });
    const response = await sync(body);
    expect(response.body.iapSync.googlePurchaseTokens).toEqual([]);
    expect(response.body.iapSync.failures).toEqual([expect.objectContaining({ reference: 'gt', retryable: true })]);
    expect(response.body.subscriptions).toEqual([expect.objectContaining({ status: 'PAST_DUE', isEntitled: true })]);
    expect(await charges()).toBe(0);
  });
});
