import { StripeReversalService } from '../../services/stripeReversalService';
import { stripeDatabase } from '../../lib/database';
jest.mock('stripe', () => { const f = jest.requireActual('./fakeStripe'); return { __esModule: true, default: f.default }; });
import { prisma, request, reset, stubEmail, newApp, makeUser, auth, uuid, DAY, adminAuth, makeAdmin, totp } from './helpers';
import { resetStripe, state, signedEvent, makeSub, nowS } from './fakeStripe';
let app: any; let u: any;
beforeEach(async () => { await reset(); resetStripe(); stubEmail(); app = await newApp(); u = await makeUser({ stripeCustomerId: 'cus_u' });
  state.pms.set('pm_u', 'cus_u'); await prisma.paymentMethod.create({ data: { userId: u.id, type: 'CARD', stripePaymentMethodId: 'pm_u', isDefault: true } }); });
const hook = (type: string, obj: any, over: any = {}) => { const e = signedEvent(type, obj, over); return request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('Content-Type', 'application/json').send(e.payload); };
const subscribe = (planId = 'sub.monthly', requestId = uuid(), offerRevision?: number) => request(app).post('/api/subscriptions/create-stripe-subscription').set('Authorization', auth(u)).send({ planId, paymentMethodId: 'pm_u', requestId, offerRevision });
const buy = async (productId: string) => { const r = await request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(u)).send({ productId, stripeProductId: productId, paymentMethodId: 'pm_u', requestId: uuid() }); expect(r.status).toBe(201); return prisma.oneTimePurchase.findFirstOrThrow({ where: { userId: u.id, productId } }); };
const row = (d: any = {}) => prisma.subscription.create({ data: { userId: u.id, planId: 'sub.monthly', provider: 'STRIPE', status: 'ACTIVE', stripeSubscriptionId: 'sub_row', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 10 * DAY), ...d } });

describe('PAY-1 refunds and disputes', () => {
  it('revokes credits when a one-time charge is refunded', async () => {
    const p = await buy('credits');
    await hook('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: p.stripePaymentIntentId, amount: 99, amount_refunded: 99, refunded: true });
    const x = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect([x.credits, (await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: p.id } })).status]).toEqual([0, 'REFUNDED']);
  });
  it('revokes the premium pack when a dispute is lost', async () => {
    const p = await buy('premium_package');
    await hook('charge.dispute.closed', { id: 'dp_1', object: 'dispute', status: 'lost', payment_intent: p.stripePaymentIntentId, charge: 'ch_1' });
    expect((await request(app).get('/api/users/premium-pack').set('Authorization', auth(u))).body.hasPremiumPack).toBe(false);
  });
});
describe('older payments', () => {
  const charge = (subscriptionId: string) => prisma.transaction.create({ data: { userId: u.id, subscriptionId, amountCents: 999, currency: 'USD', status: 'SUCCEEDED', type: 'CHARGE', provider: 'STRIPE', stripePaymentIntentId: 'pi_old', stripeInvoiceId: 'in_old' } });
  const refund = () => hook('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_old', amount: 999, amount_refunded: 999, refunded: true });
  it.each([
    ['keeps the subscription when Stripe has a newer paid invoice that is missing here', 'in_new', 'ACTIVE', []],
    ['ends the subscription when the refunded invoice is the current one', 'in_old', 'EXPIRED', ['sub_row']],
  ])('%s', async (_name, latestInvoice, status, canceled) => {
    const s = await row(); await charge(s.id);
    makeSub({ id: 'sub_row', customer: 'cus_u', latest_invoice: { id: latestInvoice, status: 'paid', amount_paid: 999 } });
    expect((await refund()).status).toBe(200);
    expect([(await prisma.subscription.findUniqueOrThrow({ where: { id: s.id } })).status, state.canceled]).toEqual([status, canceled]);
  });
  it('uses the new card for an overdue subscription, also for retries by Stripe', async () => {
    await row({ status: 'PAST_DUE' });
    makeSub({ id: 'sub_row', customer: 'cus_u', status: 'past_due', latest_invoice: { id: 'in_1', status: 'open', amount_due: 999, confirmation_secret: { client_secret: 'pi_x_secret_y' } } });
    const r = await subscribe();
    expect([r.status, r.body.error ?? null, state.subs.get('sub_row').default_payment_method]).toEqual([201, null, 'pm_u']);
  });
});
describe('PAY-2 webhook ordering', () => {
  it('a late customer.subscription.updated does not revive a deleted subscription', async () => {
    const s = await row(); const obj = makeSub({ id: 'sub_row', customer: 'cus_u' });
    await hook('customer.subscription.deleted', { ...obj, status: 'canceled' }, { created: nowS() });
    const mid = (await prisma.subscription.findUniqueOrThrow({ where: { id: s.id } })).status;
    await hook('customer.subscription.updated', { ...obj, status: 'active' }, { created: nowS() - 60 });
    expect([mid === 'ACTIVE', (await prisma.subscription.findUniqueOrThrow({ where: { id: s.id } })).status === 'ACTIVE']).toEqual([false, false]);
  });
});
describe('PAY-3 webhook wins the race against the API request', () => {
  it('returns success when customer.subscription.created is handled before the local insert', async () => {
    state.onSubscriptionCreated = async (s: any) => { await hook('customer.subscription.created', s); };
    const r = await subscribe();
    expect([r.status, r.body.error ?? null]).toEqual([201, null]);
    expect(await prisma.subscription.count()).toBe(1);
  });
});
describe('PAY-4 stale local row blocks re-subscription after charging', () => {
  it('lets a user whose old row lapsed (missed webhook) subscribe again', async () => {
    await row({ stripeSubscriptionId: 'sub_old', currentPeriodEnd: new Date(Date.now() - DAY) });
    const r = await subscribe();
    // Stripe's own webhook cannot repair it either: it hits the same partial unique index.
    const live: any = [...state.subs.values()].find((s: any) => s.status === 'active');
    if (r.status !== 201 && live) await hook('customer.subscription.created', live);
    const charged = [...state.subs.values()].filter((s: any) => s.status === 'active').length;
    const recorded = await prisma.subscription.count({ where: { currentPeriodEnd: { gt: new Date() } } });
    expect({ status: r.status, liveAtStripe: charged, usableLocally: recorded }).toEqual({ status: 201, liveAtStripe: 1, usableLocally: 1 });
  });
});
describe('PAY-5 pinned API version 2025-04-30.basil', () => {
  it('does not expand the removed latest_invoice.payment_intent field', async () => {
    await subscribe();
    const c = state.calls.find((x: any) => x[0] === 'subscriptions.create');
    expect(c[1].expand).not.toContain('latest_invoice.payment_intent');
  });
  it('records one charge, not two, for one basil-shaped subscription payment', async () => {
    const r = await subscribe(); expect(r.status).toBe(201);
    const s: any = [...state.subs.values()][0];
    await hook('invoice.paid', { ...s.latest_invoice, object: 'invoice', customer: 'cus_u', parent: { subscription_details: { subscription: s.id } }, lines: { data: [] } });
    const t = await prisma.transaction.findMany({ select: { status: true, amountCents: true } });
    expect(t).toEqual([{ status: 'SUCCEEDED', amountCents: 999 }]);
  });
});
describe('PAY-6 overlapping plans', () => {
  it('does not bill monthly and annual at the same time', async () => {
    await subscribe('sub.monthly'); await subscribe('sub.annual');
    expect([...state.subs.values()].filter((s: any) => s.status === 'active' && !s.cancel_at_period_end)).toHaveLength(1);
  });
});
describe('PAY-7 premium pack is non-consumable', () => {
  it('refuses to charge twice for something already owned', async () => {
    await buy('premium_package');
    await request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(u)).send({ productId: 'premium_package', stripeProductId: 'premium_package', paymentMethodId: 'pm_u', requestId: uuid() });
    expect(state.calls.filter((c: any) => c[0] === 'paymentIntents.create')).toHaveLength(1);
  });
});
describe('Controls', () => {
  it('control: invalid signature is rejected and changes nothing', async () => {
    const e = signedEvent('customer.subscription.deleted', { id: 'sub_row' }); await row();
    const r = await request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header.replace(/v1=.{6}/, 'v1=000000')).set('Content-Type', 'application/json').send(e.payload);
    expect(r.status).toBe(400); expect((await prisma.subscription.findFirstOrThrow()).status).toBe('ACTIVE');
  });
  it('control: ten concurrent copies of one payment_intent.succeeded add credits once', async () => {
    state.piStatus = 'processing'; const p = await buy('credits');
    const e = signedEvent('payment_intent.succeeded', { id: p.stripePaymentIntentId, object: 'payment_intent', status: 'succeeded', metadata: { purchaseId: p.id } });
    await Promise.all(Array.from({ length: 10 }, () => request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('Content-Type', 'application/json').send(e.payload)));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).credits).toBe(10);
  });
  it('control: concurrent subscribe clicks create one Stripe subscription', async () => {
    await Promise.all(Array.from({ length: 6 }, () => subscribe()));
    expect([...state.subs.values()].filter((s: any) => s.status === 'active')).toHaveLength(1);
  });
});
describe('PAY-8 default card race', () => {
  it('never leaves two default cards', async () => {
    const ids: string[] = []; for (let i = 0; i < 6; i += 1) { state.pms.set(`pm_${i}`, 'cus_u'); ids.push((await prisma.paymentMethod.create({ data: { userId: u.id, type: 'CARD', stripePaymentMethodId: `pm_${i}` } })).id); }
    let worst = 1;
    for (let k = 0; k < 8; k += 1) { await Promise.all(ids.map((i) => request(app).post(`/api/payments/payment-methods/${i}/set-default`).set('Authorization', auth(u)).send({}))); const c = await prisma.paymentMethod.count({ where: { userId: u.id, isDefault: true } }); if (c !== 1) worst = c; }
    expect(worst).toBe(1);
  });
});

describe('PAY-9 unpaid first invoice', () => {
  it('is not returned as a current subscription', async () => {
    await row({ status: 'PAST_DUE' }); makeSub({ id: 'sub_row', status: 'incomplete', latest_invoice: { id: 'in_1', status: 'open' } });
    expect((await request(app).get('/api/subscriptions/user-subscriptions').set('Authorization', auth(u))).body).toEqual([]);
  });
});
describe('More controls', () => {
  it('control: a deleted subscription stops giving access', async () => {
    await row(); await hook('customer.subscription.deleted', { ...makeSub({ id: 'sub_row' }), status: 'canceled' });
    expect((await request(app).get('/api/subscriptions/user-subscriptions').set('Authorization', auth(u))).body).toEqual([]);
  });
  it('control: an event whose handler hit a database error is reprocessed on retry', async () => {
    await row(); const e = signedEvent('customer.subscription.deleted', { ...makeSub({ id: 'sub_row' }), status: 'canceled' });
    const send = () => request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('Content-Type', 'application/json').send(e.payload);
    const spy = jest.spyOn(prisma.subscription, 'update').mockRejectedValueOnce(new Error('db down') as never);
    const spy2 = jest.spyOn(prisma.subscription, 'updateMany').mockRejectedValueOnce(new Error('db down') as never);
    const first = await send(); spy.mockRestore(); spy2.mockRestore(); const second = await send();
    expect([first.status, second.status, (await prisma.subscription.findFirstOrThrow()).status === 'ACTIVE']).toEqual([503, 200, false]);
  });
});

describe('Stripe refund ordering', () => {
  it.each([true, false])('uses provider period after the old charge is inserted late (current refund: %s)', async (refundCurrent) => {
    const s = await row();
    const start = nowS();
    const end = start + 30 * 86400;
    const invoice = (id: string, from: number, to: number) => ({
      id, status: 'paid', amount_paid: 999,
      lines: { data: [{
        parent: { subscription_item_details: { subscription_item: 'si_current', proration: false } },
        period: { start: from, end: to },
      }] },
    });
    const paid = invoice('in_current', start, end);
    const old = invoice('in_prior', start - 30 * 86400, start);
    // A newer standalone adjustment can be the latest invoice without funding the period.
    makeSub({
      id: s.stripeSubscriptionId,
      items: { data: [{ id: 'si_current', current_period_start: start, current_period_end: end }] },
      latest_invoice: { ...paid, id: 'in_adjustment', lines: { data: [] } },
    });
    state.invoices.set(s.stripeSubscriptionId, [paid, old]);
    for (const [index, remote] of [paid, old].entries()) {
      await prisma.transaction.create({
        data: {
          provider: 'STRIPE', type: 'CHARGE', amountCents: 999, status: 'SUCCEEDED',
          userId: u.id, subscriptionId: s.id, stripeInvoiceId: remote.id,
          stripePaymentIntentId: `pi_${index}`, createdAt: new Date(start * 1000 + index * 1000),
        },
      });
    }
    const refund = (amount: number) => hook('charge.refunded', {
      id: 'ch_ordered', payment_intent: refundCurrent ? 'pi_0' : 'pi_1',
      amount: 999, amount_refunded: amount, refunded: amount === 999,
    });
    expect((await refund(999)).status).toBe(200);
    expect((await refund(300)).status).toBe(200);
    expect((await refund(700)).status).toBe(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: s.id } })).status)
      .toBe(refundCurrent ? 'EXPIRED' : 'ACTIVE');
    expect(state.canceled).toEqual(refundCurrent ? [s.stripeSubscriptionId] : []);
    expect(await prisma.transaction.findMany({
      where: { type: 'REFUND' }, select: { amountCents: true },
    })).toEqual([{ amountCents: 999 }]);
  });

  it('reconciles an already-refunded current charge with a regressed ledger', async () => {
    const s = await row();
    makeSub({ id: s.stripeSubscriptionId, latest_invoice: { id: 'in_reconcile', status: 'paid', amount_paid: 999 } });
    const data = {
      provider: 'STRIPE' as const, type: 'CHARGE' as const, amountCents: 999, status: 'REFUNDED' as const,
      userId: u.id, subscriptionId: s.id, stripePaymentIntentId: 'pi_reconcile',
    };
    const charge = await prisma.transaction.create({ data: { ...data, stripeInvoiceId: 'in_reconcile' } });
    await prisma.transaction.create({ data: { ...data, type: 'REFUND', amountCents: 300, status: 'SUCCEEDED' } });
    const reversals = new StripeReversalService();
    await reversals.reconcileRefundedCharge(charge);
    await reversals.reconcileRefundedCharge(charge);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('EXPIRED');
    expect((await prisma.transaction.findFirstOrThrow({ where: { type: 'REFUND' } })).amountCents).toBe(999);
    expect(state.canceled).toEqual([s.stripeSubscriptionId]);
  });

  it('only cancels once when different full and partial events overlap', async () => {
    const created = await subscribe();
    expect(created.status).toBe(201);
    await prisma.transaction.updateMany({ where: { type: 'CHARGE' }, data: { stripePaymentIntentId: 'pi_shared' } });
    const events = await Promise.all([300, 999, 700, 999].map((amount) =>
      hook('charge.refunded', { id: 'ch_overlap', payment_intent: 'pi_shared', amount: 999, amount_refunded: amount })));
    expect(events.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(state.canceled).toHaveLength(1);
    expect(await prisma.transaction.findMany({ where: { type: 'REFUND' }, select: { amountCents: true } }))
      .toEqual([{ amountCents: 999 }]);
    expect((await prisma.subscription.findFirstOrThrow()).status).toBe('EXPIRED');
  });
});

describe('Stripe catalog publication', () => {
  it('validates the effective price on an MFA-backed edit and charges the published replacement', async () => {
    const admin = await makeAdmin('BILLING');
    const edit = (values: object) => request(app).patch('/api/admin/subscription-plans/sub.monthly')
      .set('Authorization', adminAuth(admin)).send({ ...values, mfaCode: totp() });
    const catalog = () => request(app).get('/api/subscriptions/plans').set('Authorization', auth(u));

    state.prices.set('price_inactive', { ...state.prices.get('price_sub.monthly'), id: 'price_inactive', active: false });
    for (const invalid of [{ priceCents: 499 }, { currency: 'EUR' }, { interval: 'YEAR' }, { stripePriceId: 'price_inactive' }]) {
      const result = await edit(invalid);
      expect(result.status).toBe(400);
      expect(result.body.error).toContain('Stripe Price');
      expect((await catalog()).body.find((plan: { id: string }) => plan.id === 'sub.monthly'))
        .toMatchObject({ priceCents: 999, currency: 'USD', interval: 'MONTH', stripePriceId: 'price_sub.monthly' });
    }

    state.prices.set('price_replacement', {
      ...state.prices.get('price_sub.monthly'), id: 'price_replacement', unit_amount: 499,
    });
    expect((await edit({ priceCents: 499, stripePriceId: 'price_replacement' })).status).toBe(200);
    const replacement = (await catalog()).body.find((plan: { id: string }) => plan.id === 'sub.monthly');
    expect(replacement).toMatchObject({ priceCents: 499, stripePriceId: 'price_replacement' });
    expect((await subscribe()).body.code).toBe('OFFER_CHANGED');
    expect((await subscribe('sub.monthly', uuid(), replacement.offerRevision)).status).toBe(201);
    expect(await prisma.transaction.findFirst({ where: { type: 'CHARGE' } }))
      .toMatchObject({ amountCents: 499, currency: 'USD' });

    state.prices.set('price_legacy_replacement', {
      ...state.prices.get('price_replacement'), id: 'price_legacy_replacement', unit_amount: 799,
    });
    expect((await edit({ priceCents: 799, stripePriceId: 'price_legacy_replacement' })).status).toBe(409);
  });
});


describe('default payment method projection', () => {
  const localDefault = () => prisma.paymentMethod.findFirstOrThrow({ where: { userId: u.id, isDefault: true } });
  const selectCurrent = async () => {
    const method = await prisma.paymentMethod.findUniqueOrThrow({ where: { stripePaymentMethodId: 'pm_u' } });
    return request(app).post(`/api/payments/payment-methods/${method.id}/set-default`)
      .set('Authorization', auth(u)).send({});
  };
  const attachDefault = () => request(app).post('/api/payments/add-payment-method')
    .set('Authorization', auth(u)).send({ paymentMethodId: 'pm_new', makeDefault: true });

  it('keeps a legacy local default when Stripe has no selected card', async () => {
    state.defaults.delete('cus_u');
    const method = await prisma.paymentMethod.findUniqueOrThrow({ where: { stripePaymentMethodId: 'pm_u' } });
    await prisma.paymentMethod.update({ where: { id: method.id }, data: { stripePaymentMethodId: null } });

    const response = await request(app).get('/api/payments/payment-methods').set('Authorization', auth(u));
    expect(response.status).toBe(200);
    expect(response.body.filter((item: any) => item.isDefault).map((item: any) => item.id)).toEqual([method.id]);
    expect((await localDefault()).id).toBe(method.id);
    expect(state.defaults.has('cus_u')).toBe(false);
  });

  it.each([false, true])('projects the same selected card when default operations overlap (attach completes first: %s)', async (attachFirst) => {
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    if (attachFirst) {
      state.onCustomerDefault = async (id: string) => {
        if (id === 'pm_new') {
          reached.resolve();
          await release.promise;
        }
      };
    } else {
      state.onAttach = async () => {
        reached.resolve();
        await release.promise;
      };
    }

    const attach = attachDefault().then((response) => response);
    await reached.promise;
    const select = selectCurrent();
    if (!attachFirst) expect((await select).status).toBe(200);
    release.resolve();
    expect((await attach).status).toBe(201);
    if (attachFirst) expect((await select).status).toBe(200);

    const expected = attachFirst ? 'pm_u' : 'pm_new';
    expect(state.defaults.get('cus_u')).toBe(expected);
    expect((await localDefault()).stripePaymentMethodId).toBe(expected);
  });

  it('repairs the original card identity after Stripe succeeds and the local write rolls back', async () => {
    const execute = stripeDatabase.$transaction.bind(stripeDatabase);
    jest.spyOn(stripeDatabase, '$transaction').mockImplementationOnce(execute).mockImplementationOnce(((run: any, options: any) =>
      execute(async (tx) => {
        await run(tx);
        throw new Error('injected local commit failure');
      }, options)) as typeof stripeDatabase.$transaction);
    expect((await attachDefault()).status).toBe(500);
    expect(state.defaults.get('cus_u')).toBe('pm_new');
    expect((await localDefault()).stripePaymentMethodId).toBe('pm_u');

    const response = await request(app).get('/api/payments/payment-methods').set('Authorization', auth(u));
    expect(response.status).toBe(200);
    expect(response.body.filter((method: any) => method.isDefault).map((method: any) => method.stripePaymentMethodId))
      .toEqual(['pm_new']);
    expect((await localDefault()).stripePaymentMethodId).toBe(state.defaults.get('cus_u'));
  });
});
