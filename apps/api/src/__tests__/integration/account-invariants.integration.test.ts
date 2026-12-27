import type { Request, Response } from 'express';
import { updateProfile } from '../../controllers/userController';
import { updateUserProfile } from '../../controllers/settingsController';
import { deleteUserAccount } from '../../services/accountDeletionService';
import { AdminService } from '../../services/adminService';
import { saveConsent } from '../../services/consentService';
import { findPushRecipients, registerDevicePushToken } from '../../services/pushTokenService';
import { recordInvoiceCharge } from '../../services/subscription/stripeSubscriptionSync';
import { endSessions } from '../../services/endSessions';
import { TokenService } from '../../services/tokenService';
import { EmailService } from '../../services/emailService';
import { StripeService } from '../../services/stripeService';
import { retrySupportNotifications, startSupportNotificationWorker } from '../../services/supportNotifications';
import { makeSub, resetStripe, state } from './fakeStripe';
import { auth, makeAdmin, makeUser, newApp, prisma, request, reset, uuid } from './helpers';

jest.mock('stripe', () => ({ __esModule: true, default: jest.requireActual('./fakeStripe').default }));

beforeEach(async () => { await reset(); resetStripe(); });
afterEach(() => jest.restoreAllMocks());

const admin = new AdminService();
const token = { token: 'device-fixture', deviceType: 'ANDROID', pushType: 'FCM' } as const;

it('gives concurrent registrations exactly one active owner', async () => {
  const [a, b] = await Promise.all([makeUser(), makeUser()]);
  await Promise.all([a, b].map(({ id }) => registerDevicePushToken({ ...token, userId: id })));
  const active = await prisma.devicePushToken.findMany({ where: { token: token.token, isActive: true } });
  expect(active).toHaveLength(1);
  const owner = active[0].userId;
  expect([a.id, b.id]).toContain(owner);
  expect(await findPushRecipients([owner], 'FCM')).toEqual([{ ...token, pollsCallStatus: false }]);
  expect(await findPushRecipients([owner === a.id ? b.id : a.id], 'FCM')).toEqual([]);
  await expect(prisma.devicePushToken.create({
    data: { ...token, userId: owner === a.id ? b.id : a.id, token: 'direct-write' },
  })).resolves.toBeDefined();
  await expect(prisma.devicePushToken.create({
    data: { ...token, userId: owner, token: 'direct-write' },
  })).rejects.toMatchObject({ code: 'P2002' });
});

it('rejects a stale settings save after deletion', async () => {
  const user = await makeUser({ bio: 'original' });
  await deleteUserAccount(user);
  const req = { user, body: { name: 'delayed', bio: 'delayed' } } as Request;
  await expect(updateUserProfile(req, { json: jest.fn() } as unknown as Response))
    .rejects.toMatchObject({ statusCode: 401 });
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: true, name: 'Deleted user', bio: null });
});

it('rejects verification for a phone-only account', async () => {
  const actor = await makeUser();
  const user = await makeUser({ email: null, emailVerified: false, phoneNumber: '+15555550199' });
  await expect(admin.updateUser(user.id, { emailVerified: true }, { actorUserId: actor.id, actorRole: 'SUPER_ADMIN' }))
    .rejects.toMatchObject({ statusCode: 400 });
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ email: null, emailVerified: false, emailVerifiedAt: null });
});

it('paginates tied creation times with exact set equality', async () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    id: 'tie-' + index, name: 'Tied accounts', createdAt: new Date(0),
  }));
  await prisma.user.createMany({ data: rows });
  for (const pageSize of [10, 20]) {
    const ids: string[] = [];
    for (let page = 1; page <= Math.ceil(rows.length / pageSize); page++) {
      const result = await admin.listUsers({ page, pageSize, search: 'Tied accounts' });
      ids.push(...result.items.map(({ id }) => id));
    }
    expect(ids.sort()).toEqual(rows.map(({ id }) => id).sort());
  }
});

it('scrubs prior charges and filters a delayed invoice without changing the money', async () => {
  const attribution = { anonymousId: 'visitor', gclid: 'click' };
  const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
  const subscription = await prisma.subscription.create({
    data: { userId: user.id, planId: 'sub.monthly', provider: 'STRIPE', attribution },
  });
  const invoice = { id: 'invoice-before', currency: 'usd', amount_paid: 499 };
  await recordInvoiceCharge(subscription, invoice, 'SUCCEEDED');
  await saveConsent(user.id, { analytics: true, marketing: false });
  await recordInvoiceCharge(subscription, { ...invoice, id: 'invoice-after' }, 'SUCCEEDED');
  const charges = await prisma.transaction.findMany({ where: { userId: user.id }, orderBy: { stripeInvoiceId: 'asc' } });
  expect(charges).toHaveLength(2);
  for (const charge of charges) {
    expect(charge.attribution).toEqual({ anonymousId: 'visitor' });
    expect(charge).toMatchObject({ amountCents: 499, status: 'SUCCEEDED' });
  }
});

it('reactivates an old row, preserves a separate VoIP owner, and scopes logout to its account', async () => {
  const [a, b] = await Promise.all([makeUser(), makeUser()]);
  const enroll = (user: typeof a) => registerDevicePushToken({ ...token, userId: user.id }, user.tokenVersion);
  const first = await enroll(a);
  await registerDevicePushToken({ ...token, userId: a.id, pushType: 'APNS_VOIP', deviceType: 'IOS' }, a.tokenVersion);
  await enroll(b);
  expect(await findPushRecipients([a.id], 'FCM')).toEqual([]);
  expect(await findPushRecipients([a.id], 'APNS_VOIP')).toMatchObject([{ token: token.token }]);
  expect(await findPushRecipients([b.id], 'FCM')).toEqual([{ ...token, pollsCallStatus: false }]);
  expect(await enroll(a)).toMatchObject({ isNew: false, pushToken: { id: first.pushToken.id, isActive: true } });
  expect(await enroll(a)).toMatchObject({ isNew: false, pushToken: { id: first.pushToken.id } });

  const logout = () => endSessions(TokenService.generateTokens(a).access, null);
  await Promise.all([logout(), enroll(b)]);
  expect(await findPushRecipients([a.id])).toEqual([]);
  expect(await findPushRecipients([b.id])).toEqual([{ ...token, pollsCallStatus: false }]);
  await expect(enroll(a)).rejects.toMatchObject({ statusCode: 401 });
  expect(await prisma.devicePushToken.count({ where: { token: token.token, isActive: true } })).toBe(1);
});

it.each([{ analytics: false, marketing: true }, { analytics: false, marketing: false }])(
  'cleans past data and filters late store events with consent %j', async (consent) => {
    const attribution = { anonymousId: 'visitor', gclid: 'click' };
    const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
    const control = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
    for (const owner of [user, control]) {
      await prisma.oneTimePurchase.create({
        data: { userId: owner.id, productId: 'credits', provider: 'APPLE', status: 'SUCCEEDED', amountCents: 500, attribution },
      });
    }
    const before = await new (await import('../../services/subscription/stripeSubscriptionSync')).StripeSubscriptionSync()
      .store(makeSub({ metadata: { userId: user.id } }));
    const charge = { id: 'preserve-amount', amount_paid: 499, currency: 'usd' };
    await recordInvoiceCharge(before!, charge, 'SUCCEEDED');
    await saveConsent(user.id, consent);
    const expected = consent.marketing ? { gclid: 'click' } : null;
    const { IapProductService } = await import('../../services/iapProductService');
    const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
    await new IapProductService().processAppleOneTimePurchase(user, product.appleProductId!, 'late-store-receipt');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).attribution).toEqual(expected);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: before!.id } })).attribution).toEqual(expected);
    for (const purchase of await prisma.oneTimePurchase.findMany({ where: { userId: user.id } })) {
      expect(purchase.attribution).toEqual(expected);
    }
    expect(await prisma.transaction.findFirstOrThrow({ where: { userId: user.id } }))
      .toMatchObject({ stripeInvoiceId: 'preserve-amount', amountCents: 499 });
    expect((await prisma.transaction.findFirstOrThrow({ where: { userId: user.id } })).attribution).toEqual(expected);
    expect((await prisma.oneTimePurchase.findFirstOrThrow({ where: { userId: control.id } })).attribution).toEqual(attribution);

    // Regranting consent does not restore the old identifiers.
    const { saveUserAttribution } = await import('../../services/userAttributionService');
    await saveConsent(user.id, { analytics: true, marketing: true });
    await saveUserAttribution(user, attribution);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).attribution).toEqual(expected);
  },
);

it('serializes a delayed financial insert with consent withdrawal and keeps accounting after deletion', async () => {
  const attribution = { anonymousId: 'visitor', gclid: 'click' };
  const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
  const subscription = await prisma.subscription.create({
    data: { userId: user.id, planId: 'sub.monthly', provider: 'STRIPE', attribution, status: 'EXPIRED' },
  });
  const hold = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const transaction = prisma.$transaction.bind(prisma);
  jest.spyOn(prisma, '$transaction').mockImplementationOnce(((run: any, options: any) =>
    transaction(async (tx) => {
      entered.resolve();
      await hold.promise;
      return run(tx);
    }, options)) as typeof prisma.$transaction);
  const invoice = { id: 'concurrent', amount_paid: 299, currency: 'eur' };
  const write = recordInvoiceCharge(subscription, invoice, 'SUCCEEDED');
  await entered.promise;
  try {
    await saveConsent(user.id, { analytics: false, marketing: false });
  } finally {
    hold.resolve();
  }
  await write;
  await deleteUserAccount(user);
  await recordInvoiceCharge(subscription, { ...invoice, id: 'after-deletion' }, 'SUCCEEDED');
  expect(await prisma.transaction.findMany({
    where: { userId: user.id },
    orderBy: { stripeInvoiceId: 'asc' }, select: { stripeInvoiceId: true, amountCents: true, currency: true, attribution: true },
  })).toEqual([
    { stripeInvoiceId: 'after-deletion', amountCents: 299, currency: 'EUR', attribution: null },
    { stripeInvoiceId: 'concurrent', amountCents: 299, currency: 'EUR', attribution: null },
  ]);
});

it('erases a profile edit made while deletion is waiting for Stripe and rejects later saves', async () => {
  const user = await makeUser({ stripeCustomerId: 'cus_deletion', profilePhotoUrl: 'https://example.test/old.jpg' });
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  jest.spyOn(StripeService.prototype, 'listBillableSubscriptionIds').mockImplementationOnce(async () => {
    started.resolve();
    await release.promise;
    return [];
  });
  const deleting = deleteUserAccount(user);
  await started.promise;
  try {
    await updateProfile({ user, body: { name: 'new name', profilePhotoUrl: 'https://example.test/new.jpg' } } as Request,
      { json: jest.fn() } as unknown as Response);
  } finally {
    release.resolve();
  }
  await deleting;
  await expect(updateProfile({ user, body: { name: 'late name' } } as Request,
    { json: jest.fn() } as unknown as Response)).rejects.toMatchObject({ statusCode: 401 });
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: true, name: 'Deleted user', profilePhotoUrl: null });
});

it('settles a delayed payment for a deleted account without restoring identifiers or granting credits', async () => {
  const attribution = { anonymousId: 'old-visitor', gclid: 'old-click' };
  const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
  const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
  await deleteUserAccount(user);

  const { IapProductService } = await import('../../services/iapProductService');
  await new IapProductService().processAppleOneTimePurchase(
    user, product.appleProductId!, 'late-paid-receipt', { amountCents: 500, currency: 'EUR' },
  );
  expect(await prisma.oneTimePurchase.findFirstOrThrow({ where: { userId: user.id } })).toMatchObject({
    appleTransactionId: 'late-paid-receipt', status: 'SUCCEEDED', amountCents: 500, currency: 'EUR',
    amountVerified: true, attribution: null, grantedCredits: 0,
    acceptedOffer: { effect: { grantedCredits: product.value } },
  });
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: true, credits: user.credits, attribution: null });
});

it('rejects deletion from an ended session before calling Stripe', async () => {
  const user = await makeUser({ stripeCustomerId: 'cus_ended_deletion' });
  await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 }, isActive: false } });
  const listBilling = jest.spyOn(StripeService.prototype, 'listBillableSubscriptionIds');
  await expect(deleteUserAccount(user)).rejects.toMatchObject({ statusCode: 401 });
  expect(listBilling).not.toHaveBeenCalled();
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: false, stripeCustomerId: 'cus_ended_deletion' });
});

it.each(['promotion', 'deletion'])('revalidates administrative grants queued behind %s', async (change) => {
  const [actor, target] = await Promise.all([makeAdmin('BILLING'), makeUser()]);
  const context = { actorUserId: actor.id, actorRole: 'BILLING', actorTokenVersion: actor.tokenVersion } as const;
  const changed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const writer = prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: change === 'promotion'
      ? { isStaff: true, adminRole: 'SUPPORT' } : { isDeleted: true, isActive: false } });
    changed.resolve();
    await release.promise;
  });
  await changed.promise;
  const queued = Promise.withResolvers<void>();
  const begin = Promise.withResolvers<void>();
  const transaction = prisma.$transaction.bind(prisma);
  let arrivals = 0;
  jest.spyOn(prisma, '$transaction').mockImplementation((async (run: any, options: any) => {
    if (++arrivals === 3) queued.resolve();
    await begin.promise;
    return transaction(run, options);
  }) as typeof prisma.$transaction);
  const pending = Promise.allSettled([
    admin.grantSubscription(target.id, 'sub.monthly', 4, context, uuid()),
    admin.grantPurchase(target.id, 'credits', 1, context, uuid()),
    admin.updateUser(target.id, { name: 'delayed edit' }, context),
  ]);
  try {
    await queued.promise;
    release.resolve();
    await writer;
    begin.resolve();
    const results = await pending;
    for (const result of results) {
      expect(result).toMatchObject({ status: 'rejected', reason: { statusCode: change === 'promotion' ? 403 : 404 } });
    }
  } finally {
    release.resolve();
    begin.resolve();
    await writer;
  }
  expect(await prisma.adminAuditLog.count()).toBe(0);
  expect(await prisma.subscription.count()).toBe(0);
  expect(await prisma.oneTimePurchase.count()).toBe(0);
});

it('uses the committed previous state for overlapping edits and rejects an ended admin session', async () => {
  const [actor, target] = await Promise.all([makeAdmin('SUPER_ADMIN'), makeUser({ name: 'original' })]);
  const context = { actorUserId: actor.id, actorRole: 'SUPER_ADMIN', actorTokenVersion: actor.tokenVersion } as const;
  await Promise.all(['edit A', 'edit B'].map((name) => admin.updateUser(target.id, { name }, context)));
  const entries = await prisma.adminAuditLog.findMany({ where: { targetUserId: target.id } });
  const changes = entries.map((entry) => (entry.details as any).changes.name);
  const first = changes.find((change) => change.from === 'original');
  const second = changes.find((change) => change.from === first?.to);
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  await prisma.user.update({ where: { id: actor.id }, data: { tokenVersion: { increment: 1 }, isStaff: false, adminRole: null } });
  await expect(admin.updateUser(target.id, { name: 'denied' }, context)).rejects.toMatchObject({ statusCode: 401 });
  expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).name).toBe(second.to);
});

it('clears or explicitly verifies the resulting email and enforces the database check', async () => {
  const [actor, user] = await Promise.all([makeUser(), makeUser({ phoneNumber: '+15555550199', emailVerifiedAt: new Date(1) })]);
  const context = { actorUserId: actor.id, actorRole: 'SUPER_ADMIN' } as const;
  await admin.updateUser(user.id, { email: null }, context);
  await expect(prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } })).rejects.toThrow('User_email_required_for_verification');
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ email: null, emailVerified: false, emailVerifiedAt: null });
  await admin.updateUser(user.id, { email: 'new@example.test', emailVerified: true }, context);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ email: 'new@example.test', emailVerified: true, emailVerifiedAt: expect.any(Date) });
  await admin.updateUser(user.id, { email: 'replacement@example.test' }, context);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ email: 'replacement@example.test', emailVerified: false, emailVerifiedAt: null });
});

it('accepts tickets with delivery off and recovers the backlog through the worker', async () => {
  const [user, app] = await Promise.all([makeUser(), newApp()]);
  const env = jest.replaceProperty(process, 'env', {
    ...process.env, MAILGUN_USERNAME: 'api', MAILGUN_API_KEY: '', MAILGUN_DOMAIN: 'example.test', ADMIN_EMAIL: 'help@example.test',
  });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const mail = jest.spyOn(EmailService.prototype, 'sendSupportRequestEmail').mockImplementation(async () => {
    entered.resolve();
    await release.promise;
  });
  const submit = () => request(app).post('/api/settings/support').set('Authorization', auth(user))
    .send({ title: 'Help with a request', description: 'Please help with this support request.' });
  const disabled = await submit();
  expect(disabled.status).toBe(201);
  await retrySupportNotifications();
  process.env.MAILGUN_API_KEY = 'synthetic';
  process.env.ADMIN_EMAIL = '';
  const noDestination = await submit();
  expect(noDestination.status).toBe(201);
  await retrySupportNotifications();
  expect(mail).not.toHaveBeenCalled();
  expect(await prisma.supportRequest.findMany({ select: { notificationAttempts: true } }))
    .toEqual([{ notificationAttempts: 0 }, { notificationAttempts: 0 }]);
  process.env.ADMIN_EMAIL = 'help@example.test';
  const stop = startSupportNotificationWorker();
  try {
    await entered.promise;
    const another = await submit();
    expect(another.status).toBe(201);
    expect((await prisma.supportRequest.findUniqueOrThrow({ where: { id: another.body.requestId } })).notificationAttempts).toBe(0);
  } finally {
    release.resolve();
    await stop();
  }
  await retrySupportNotifications();
  expect(await prisma.supportRequest.count({ where: { notificationSentAt: { not: null }, notificationAttempts: 1 } })).toBe(3);
  env.restore();
});

it('keeps delayed Stripe customer reads out of the pool and discards a stale default', async () => {
  const [user, other, app] = await Promise.all([makeUser({ stripeCustomerId: 'cus_read' }), makeUser(), newApp()]);
  await prisma.paymentMethod.create({ data: { userId: user.id, type: 'CARD', stripePaymentMethodId: 'pm_old', isDefault: true } });
  const next = await prisma.paymentMethod.create({ data: { userId: user.id, type: 'CARD', stripePaymentMethodId: 'pm_next' } });
  state.defaults.set('cus_read', 'pm_old');
  state.pms.set('pm_next', 'cus_read');
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let waiting = 0;
  state.onCustomerRead = async () => {
    if (++waiting === 12) reached.resolve();
    await release.promise;
  };
  const stripe = new StripeService();
  const reads = Array.from({ length: 12 }, () => stripe.reconcileDefaultPaymentMethod(user));
  try {
    await reached.promise;
    expect(await prisma.$queryRaw`
      SELECT count(*)::int AS occupied FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'
    `).toEqual([{ occupied: 0 }]);
    expect((await request(app).post('/api/settings/support').set('Authorization', auth(other))
      .send({ title: 'Help with an account', description: 'Support stays responsive.' }).timeout(4000)).status).toBe(201);
    await stripe.selectDefaultPaymentMethod(user, next);
  } finally {
    release.resolve();
    await Promise.all(reads);
  }
  expect(state.defaults.get('cus_read')).toBe('pm_next');
  expect(await prisma.paymentMethod.findMany({ where: { userId: user.id, isDefault: true }, select: { id: true } }))
    .toEqual([{ id: next.id }]);
});

it('validates proposed Stripe terms outside the transaction and rejects stale price evidence', async () => {
  const actor = await makeAdmin('SUPER_ADMIN');
  const context = { actorUserId: actor.id, actorRole: 'SUPER_ADMIN', actorTokenVersion: actor.tokenVersion } as const;
  const monthly = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: 'sub.monthly' } });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const retrieve = StripeService.prototype.retrievePriceIfExists;
  state.prices.set('price_changed', { id: 'price_changed', active: true, unit_amount: monthly.priceCents,
    currency: monthly.currency.toLowerCase(), recurring: { interval: 'month', interval_count: 1 } });
  jest.spyOn(StripeService.prototype, 'retrievePriceIfExists').mockImplementationOnce(async function (id) {
    entered.resolve();
    await release.promise;
    return retrieve.call(this, id);
  });
  const pending = admin.updateSubscriptionPlan(monthly.id, { stripePriceId: 'price_changed' }, context);
  const outcome = expect(pending).rejects.toMatchObject({ statusCode: 409 });
  await entered.promise;
  try {
    expect(await prisma.$queryRaw`
      SELECT count(*)::int AS occupied FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'
    `).toEqual([{ occupied: 0 }]);
    await admin.updateSubscriptionPlan(monthly.id, { stripePriceId: null, priceCents: 2199 }, context);
  } finally {
    release.resolve();
  }
  await outcome;
  expect(await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: monthly.id } }))
    .toMatchObject({ stripePriceId: null, priceCents: 2199 });
  await expect(admin.updateSubscriptionPlan(monthly.id, { stripePriceId: 'price_changed' }, context))
    .rejects.toMatchObject({ statusCode: 400 });
});

it('shares a stable purchase boundary across checkout, recovery, and history', async () => {
  const [user, app] = await Promise.all([
    makeUser({ stripeCustomerId: 'cus_contract', attribution: { gclid: 'private' }, marketingConsent: true }), newApp(),
  ]);
  await prisma.paymentMethod.create({ data: { userId: user.id, type: 'CARD', stripePaymentMethodId: 'pm_contract', isDefault: true } });
  state.pms.set('pm_contract', 'cus_contract');
  const purchase = await request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(user))
    .send({ productId: 'credits', stripeProductId: 'credits', paymentMethodId: 'pm_contract', requestId: uuid() });
  expect(purchase.status).toBe(201);
  const id = purchase.body.purchase.id;
  const recovery = await request(app).post('/api/products/finalize-stripe-purchase').set('Authorization', auth(user)).send({ purchaseId: id });
  const history = await request(app).get('/api/users/purchases').set('Authorization', auth(user));
  expect(recovery.status).toBe(200);
  expect(history.status).toBe(200);
  expect(purchase.body.purchase).toEqual(recovery.body.purchase);
  expect(history.body).toEqual([purchase.body.purchase]);
  expect(Object.keys(purchase.body.purchase).sort()).toEqual([
    'acceptedOffer', 'amountCents', 'amountVerified', 'appleTransactionId', 'awaitingFulfillment', 'createdAt',
    'currency', 'googleOrderId', 'grantedCredits', 'grantedFeatureKey', 'grantedPremiumPack', 'id',
    'paymentAccessRevoked', 'product', 'productId', 'provider', 'refundedAmountCents', 'reversedCredits',
    'status', 'stripePaymentIntentId', 'userId',
  ].sort());
  expect(purchase.body.purchase).toMatchObject({ grantedCredits: 10, product: { id: 'credits' } });
  expect((await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id } })).attribution).toEqual({ gclid: 'private' });
  expect(JSON.stringify(history.body)).not.toContain('private');
  expect(purchase.body.purchase.product).not.toHaveProperty('legacyPurchaseEffect');
});
