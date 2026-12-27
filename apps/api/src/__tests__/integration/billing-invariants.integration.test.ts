jest.mock('stripe', () => { const f = jest.requireActual('./fakeStripe'); return { __esModule: true, default: f.default }; });
import { auth, makeUser, newApp, prisma, request, reset, uuid } from './helpers';
import { resetStripe, signedEvent, state } from './fakeStripe';
import * as analytics from '../../services/userAnalyticsService';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { IapProductService } from '../../services/iapProductService';
import { hasPurchasedFeature } from '../../services/purchaseEffects';
import { StripeReversalService } from '../../services/stripeReversalService';
import { StripeService } from '../../services/stripeService';
import { recordInvoiceCharge } from '../../services/subscription/stripeSubscriptionSync';
import { WebhookEventIdempotencyService } from '../../services/webhookEventIdempotencyService';

function barrier() {
  let open!: () => void;
  const reached = new Promise<void>((resolve) => { open = resolve; });
  return { reached, open };
}

beforeEach(reset);
afterEach(() => jest.restoreAllMocks());

describe('financial state promotion', () => {
  describe.each([799, 0, undefined])('provider paid amount %s', (paidAmount) => {
    it.each([
      ['PENDING', true],
      ['PENDING', false],
      ['FAILED', true],
      ['FAILED', false],
    ] as const)('keeps the paid status against %s (paid completes last: %s)', async (competitor, paidLast) => {
      const user = await makeUser();
      const subscription = await prisma.subscription.create({
        data: { userId: user.id, planId: 'sub.monthly', provider: 'STRIPE' },
      });
      const invoice = { id: 'in_race', amount_due: 999, amount_paid: paidAmount, currency: 'eur' };
      const first = paidLast ? 'SUCCEEDED' : competitor;
      const second = paidLast ? competitor : 'SUCCEEDED';

      const read = barrier();
      const resume = barrier();
      const updateMany = prisma.transaction.updateMany.bind(prisma.transaction);
      jest.spyOn(prisma.transaction, 'updateMany').mockImplementationOnce((async (args: Parameters<typeof updateMany>[0]) => {
        const result = await updateMany(args);
        read.open();
        await resume.reached;
        return result;
      }) as typeof updateMany);
      const paused = recordInvoiceCharge(subscription, invoice, first);
      await read.reached;
      try {
        await recordInvoiceCharge(subscription, invoice, second);
      } finally {
        resume.open();
        await paused;
      }

      expect(await prisma.transaction.findMany({
        select: { status: true, amountCents: true, currency: true, amountVerified: true },
      })).toEqual([{
        status: 'SUCCEEDED', amountCents: paidAmount ?? 0, currency: 'EUR', amountVerified: paidAmount !== undefined,
      }]);
    });
  });
});

describe('webhook claim ownership', () => {
  it.each([
    ['STRIPE', true],
    ['STRIPE', false],
    ['APPLE', true],
    ['APPLE', false],
    ['GOOGLE', true],
    ['GOOGLE', false],
  ] as const)('%s retains its replacement claim (stale worker completes last: %s)', async (provider, staleLast) => {
    const service = new WebhookEventIdempotencyService();
    const event = { provider, eventId: 'lease-race', eventType: 'fixture' };
    const oldStarted = barrier();
    const newStarted = barrier();
    const finishOld = barrier();
    const finishNew = barrier();

    const oldWorker = service.processOnce(event, async () => {
      oldStarted.open();
      await finishOld.reached;
      return !staleLast;
    });
    await oldStarted.reached;
    await prisma.processedWebhookEvent.updateMany({
      data: { updatedAt: new Date(Date.now() - 16 * 60_000) },
    });
    const newWorker = service.processOnce(event, async () => {
      newStarted.open();
      await finishNew.reached;
      return staleLast;
    });
    await newStarted.reached;

    if (staleLast) {
      finishNew.open();
      await newWorker;
      finishOld.open();
      await oldWorker;
    } else {
      finishOld.open();
      await oldWorker;
      const duringTakeover = await prisma.processedWebhookEvent.findFirst();
      finishNew.open();
      await newWorker;
      expect(duringTakeover?.status).toBe('PROCESSING');
    }
    const final = await prisma.processedWebhookEvent.findFirst();
    expect(final?.status).toBe(staleLast ? 'PROCESSED' : 'FAILED');
  });
});

describe('accepted one-time Stripe offers', () => {
  let user: Awaited<ReturnType<typeof makeUser>>;
  let app: Awaited<ReturnType<typeof newApp>>;

  beforeEach(async () => {
    resetStripe();
    app = await newApp();
    user = await makeUser({ stripeCustomerId: 'cus_user' });
    state.pms.set('pm_user', 'cus_user');
    await prisma.paymentMethod.create({
      data: { userId: user.id, stripePaymentMethodId: 'pm_user', type: 'CARD', isDefault: true },
    });
  });

  function buy(productId: string, stripeProductId: string | undefined, offerRevision?: number, requestId = uuid()) {
    return request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(user))
      .send({ productId, stripeProductId, offerRevision, requestId });
  }

  it.each([{ priceCents: 199 }, { currency: 'JPY' }])('requires acceptance again after %o', async (edit) => {
    const before = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
    const after = await prisma.product.update({ where: { id: before.id }, data: edit });
    const stale = await buy(before.id, before.stripeProductId!, before.offerRevision);
    const legacy = await buy(before.id, before.stripeProductId!);
    expect([stale.body.code, legacy.body.code]).toEqual(['OFFER_CHANGED', 'OFFER_CHANGED']);
    expect(state.pis.size).toBe(0);
    expect(await prisma.stripeOneTimePurchaseRequest.count()).toBe(0);
    const accepted = await buy(after.id, after.stripeProductId!, after.offerRevision);
    expect(accepted.status).toBe(201);
    expect([...state.pis.values()][0]).toMatchObject({ amount: after.priceCents, currency: after.currency.toLowerCase() });
    expect(accepted.body.purchase).toMatchObject({
      amountCents: after.priceCents, currency: after.currency, grantedCredits: before.value,
      acceptedOffer: { revision: after.offerRevision, effect: { grantedCredits: before.value } },
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(before.value);
  });

  it('refuses to create a fresh payment when the Stripe mapping is absent from the request', async () => {
    const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
    expect((await buy(product.id, undefined, product.offerRevision)).status).toBe(400);
    expect(state.pis.size).toBe(0);
    expect(await prisma.stripeOneTimePurchaseRequest.count()).toBe(0);
  });

  it.each([true, false])('delivers the original grant with webhook first=%s after retirement and retry', async (webhookFirst) => {
    const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
    state.piStatus = 'processing';
    const id = uuid();
    const response = await buy(product.id, product.stripeProductId!, product.offerRevision, id);
    expect(response.status).toBe(201);
    const purchase = response.body.purchase;
    expect(purchase).toMatchObject({
      status: 'PENDING', grantedCredits: null,
      acceptedOffer: { priceCents: product.priceCents, effect: { grantedCredits: product.value } },
    });
    const intent = state.pis.get(purchase.stripePaymentIntentId);
    expect(intent).toMatchObject({ amount: product.priceCents, currency: 'usd' });
    await prisma.product.update({
      where: { id: product.id }, data: { priceCents: 899, value: 3, stripeProductId: null },
    });
    intent.status = 'succeeded';
    const webhook = () => new IapProductService().fulfillStripePurchase(intent.id, purchase.id);
    const client = () => buy(product.id, undefined, product.offerRevision, id);
    if (webhookFirst) await webhook();
    expect((await client()).status).toBe(201);
    await webhook();
    expect(state.pis.size).toBe(1);
    expect(await prisma.oneTimePurchase.findUnique({ where: { id: purchase.id } })).toMatchObject({
      status: 'SUCCEEDED', grantedCredits: product.value, amountCents: product.priceCents,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(product.value);
    await new StripeReversalService().apply({ paymentIntentId: intent.id, amountCents: product.priceCents });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(0);
  });

  it('orders a concurrent catalog change after acceptance without affecting the provider request', async () => {
    const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
    const atProvider = barrier();
    const finish = barrier();
    const createIntent = StripeService.prototype.createPaymentIntent;
    jest.spyOn(StripeService.prototype, 'createPaymentIntent').mockImplementationOnce(async function (this: StripeService, ...args) {
      atProvider.open();
      await finish.reached;
      return createIntent.apply(this, args);
    });
    const pending = buy(product.id, product.stripeProductId!, product.offerRevision).then((response) => response);
    await atProvider.reached;
    try {
      await prisma.product.update({ where: { id: product.id }, data: { value: 2, priceCents: 700 } });
    } finally {
      finish.open();
    }
    const response = await pending;
    expect(response.body.purchase).toMatchObject({ grantedCredits: product.value, amountCents: product.priceCents });
    expect([...state.pis.values()][0].amount).toBe(product.priceCents);
  });
});

describe('Stripe losses and refunds', () => {
  it.each([0, 300])('preserves refund evidence after reconciling a full reversal with %s refunded', async (refunded) => {
    const user = await makeUser();
    const subscription = await prisma.subscription.create({
      data: { userId: user.id, planId: 'sub.monthly', provider: 'STRIPE', status: 'EXPIRED' },
    });
    const paymentIntentId = 'pi_reconcile_loss';
    const charge = await prisma.transaction.create({
      data: {
        userId: user.id, subscriptionId: subscription.id, provider: 'STRIPE', type: 'CHARGE',
        stripePaymentIntentId: paymentIntentId, amountCents: 1000, currency: 'USD', status: 'SUCCEEDED',
      },
    });
    const service = new StripeReversalService();
    if (refunded) await service.apply({ paymentIntentId, amountCents: refunded, currency: 'usd' });
    await service.apply({ paymentIntentId, disputeId: 'dp_reconcile', amountCents: 1000 - refunded, currency: 'usd' });

    const readCharge = () => prisma.transaction.findUniqueOrThrow({ where: { id: charge.id } });
    const reversal = {
      status: 'REFUNDED', stripeRefundedAmountCents: refunded || null,
      stripeDisputeLosses: { dp_reconcile: 1000 - refunded }, paymentAccessRevoked: true,
    };
    expect(await readCharge()).toMatchObject(reversal);
    await service.reconcileRefundedCharge(await readCharge());
    await service.reconcileRefundedCharge(await readCharge());

    expect(await readCharge()).toMatchObject(reversal);
    expect(await prisma.transaction.findMany({
      where: { type: 'REFUND', stripePaymentIntentId: paymentIntentId },
      select: { amountCents: true, currency: true },
    })).toEqual([{ amountCents: 1000, currency: 'USD' }]);
  });

  it('repairs a historical aggregate without inventing provider refund evidence', async () => {
    const user = await makeUser();
    const paymentIntentId = 'pi_legacy_reversal';
    const charge = await prisma.transaction.create({
      data: {
        userId: user.id, provider: 'STRIPE', type: 'CHARGE', stripePaymentIntentId: paymentIntentId,
        amountCents: 750, currency: 'USD', status: 'REFUNDED',
      },
    });
    await prisma.transaction.create({
      data: {
        userId: user.id, provider: 'STRIPE', type: 'REFUND', stripePaymentIntentId: paymentIntentId,
        amountCents: 200, currency: 'USD', status: 'SUCCEEDED',
      },
    });

    await new StripeReversalService().reconcileRefundedCharge(charge);

    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: charge.id } })).toMatchObject({
      status: 'REFUNDED', stripeRefundedAmountCents: null, paymentAccessRevoked: true,
    });
    expect(await prisma.transaction.findFirstOrThrow({
      where: { type: 'REFUND', stripePaymentIntentId: paymentIntentId },
    })).toMatchObject({ amountCents: 750, currency: 'USD' });
  });

  it('uses the verified dispute amount from the signed webhook', async () => {
    const app = await newApp();
    const user = await makeUser({ credits: 10 });
    const paid = await prisma.oneTimePurchase.create({
      data: { userId: user.id, productId: 'credits', provider: 'STRIPE', amountCents: 1000,
        stripePaymentIntentId: 'pi_lost_partial', status: 'SUCCEEDED', grantedCredits: 10 },
    });
    const event = signedEvent('charge.dispute.closed', {
      id: 'dp_lost_partial', status: 'lost', amount: 200, currency: 'usd', payment_intent: 'pi_lost_partial',
    });
    const send = () => request(app).post('/api/webhooks/stripe').set('Stripe-Signature', event.header)
      .set('Content-Type', 'application/json').send(event.payload);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect(await prisma.oneTimePurchase.findUnique({ where: { id: paid.id } })).toMatchObject({
      status: 'SUCCEEDED', refundedAmountCents: 200, reversedCredits: 10, paymentAccessRevoked: true,
    });
  });

  it.each([true, false])('deduplicates loss snapshots with refund first=%s', async (refundFirst) => {
    const user = await makeUser({ credits: 10 });
    const purchase = await prisma.oneTimePurchase.create({
      data: { userId: user.id, productId: 'credits', provider: 'STRIPE', amountCents: 1000,
        stripePaymentIntentId: 'pi_loss', status: 'SUCCEEDED', grantedCredits: 10 },
    });
    const service = new StripeReversalService();
    const refund = () => service.apply({ paymentIntentId: 'pi_loss', amountCents: 300, currency: 'usd' });
    const loss = () => service.apply({ paymentIntentId: 'pi_loss', disputeId: 'dp_partial', amountCents: 200, currency: 'usd' });
    if (refundFirst) await refund();
    await Promise.all([loss(), loss()]);
    if (!refundFirst) await refund();
    const getPurchase = () => prisma.oneTimePurchase.findUnique({ where: { id: purchase.id } });
    expect(await getPurchase()).toMatchObject({
      status: 'SUCCEEDED', paymentAccessRevoked: true, refundedAmountCents: 500, reversedCredits: 10,
      stripeDisputeLosses: { dp_partial: 200 }, stripeRefundedAmountCents: 300,
    });
    await service.apply({ paymentIntentId: 'pi_loss', disputeId: 'dp_partial', amountCents: 700 });
    await loss();
    expect(await getPurchase()).toMatchObject({ status: 'REFUNDED', refundedAmountCents: 1000, reversedCredits: 10 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(0);
  });
});

describe('native money uses store evidence', () => {
  it.each([
    ['APPLE', { amountCents: 450, currency: 'JPY' }],
    ['GOOGLE', { amountCents: 219, currency: 'EUR' }],
    ['APPLE', { amountCents: 0, currency: 'EUR' }],
    ['GOOGLE', undefined],
  ] as const)('%s records %o independently of the catalog', async (provider, evidence) => {
    const user = await makeUser();
    const products = new IapProductService();
    const track = jest.spyOn(analytics, 'trackPurchaseCompleted').mockResolvedValue();
    jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase')
      .mockResolvedValue({ acknowledged: false, consumed: true });
    const buy = () => provider === 'APPLE'
      ? products.processAppleOneTimePurchase(user, 'credits', 'apple-credit', evidence)
      : products.processGoogleOneTimePurchase(user, 'credits', 'token', 'order', 'com.audit.app', evidence);
    await buy();
    await prisma.product.update({ where: { id: 'credits' }, data: { priceCents: 300, currency: 'GBP' } });
    await buy();
    const rows = await prisma.oneTimePurchase.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amountVerified: Boolean(evidence), amountCents: evidence?.amountCents ?? 0,
      currency: evidence?.currency ?? 'USD', grantedCredits: 10,
      acceptedOffer: { priceCents: 99 },
    });
    expect(track).toHaveBeenCalledTimes(evidence?.amountCents ? 1 : 0);
    if (evidence?.amountCents) expect(track).toHaveBeenCalledWith(expect.objectContaining({
      priceCents: evidence.amountCents, currency: evidence.currency,
    }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(10);
  });
});

describe('delivery and financial status remain distinct', () => {
  it('records a legacy payment as paid without guessing its historical grant', async () => {
    const user = await makeUser();
    const row = await prisma.oneTimePurchase.create({
      data: { userId: user.id, productId: 'credits', provider: 'STRIPE', amountCents: 500,
        stripePaymentIntentId: 'pi_historical', status: 'PENDING' },
    });
    const purchases = new IapProductService();
    await purchases.fulfillStripePurchase('pi_historical');
    await purchases.fulfillStripePurchase('pi_historical');
    expect(await prisma.oneTimePurchase.findUnique({ where: { id: row.id } })).toMatchObject({
      status: 'SUCCEEDED', awaitingFulfillment: true, acceptedOffer: null, grantedCredits: null,
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(0);
  });

  it('keeps a named feature from the accepted offer across a change and refund', async () => {
    resetStripe();
    const user = await makeUser({ stripeCustomerId: 'cus_feature' });
    state.pms.set('pm_feature', 'cus_feature');
    state.piStatus = 'processing';
    const product = await prisma.product.create({
      data: {
        name: 'Reports', priceCents: 500, currency: 'USD', isConsumable: false, stripeProductId: 'prod_reports',
        metadata: { purchaseEffect: { kind: 'feature', key: 'reports' } },
      },
    });
    const purchases = new IapProductService();
    const { purchase, paymentIntent } = await purchases.createStripePurchase(user, product, 'pm_feature', uuid());
    await prisma.product.update({ where: { id: product.id },
      data: { metadata: { purchaseEffect: { kind: 'feature', key: 'exports' } } } });
    await purchases.fulfillStripePurchase(paymentIntent.id);
    expect(await hasPurchasedFeature(prisma, user.id, 'reports')).toBe(true);
    expect(await hasPurchasedFeature(prisma, user.id, 'exports')).toBe(false);
    await new StripeReversalService().apply({ paymentIntentId: paymentIntent.id, amountCents: 500 });
    expect(await hasPurchasedFeature(prisma, user.id, 'reports')).toBe(false);
    expect((await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).grantedFeatureKey)
      .toBe('reports');
  });
});
