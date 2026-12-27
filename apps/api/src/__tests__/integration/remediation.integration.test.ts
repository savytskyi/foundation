import { hasEntitledSubscription } from '../../services/subscription/entitlement';
import { hasPurchasedFeature } from '../../services/purchaseEffects';
import { CallService } from '../../services/callService';
import { CallTimeoutService } from '../../services/callTimeoutService';
import { EmailService } from '../../services/emailService';
import { retrySupportNotifications, startSupportNotificationWorker } from '../../services/supportNotifications';
import { IapProductService } from '../../services/iapProductService';
import { reverseOneTimePurchase, restoreOneTimePurchase } from '../../services/purchaseReversal';
import { adminAuth, auth, makeAdmin, makeUser, newApp, prisma, request, reset, totp, uuid } from './helpers';

beforeEach(reset);
afterEach(() => jest.restoreAllMocks());

it('restores only the credits actually removed after the catalog changed and credits were spent', async () => {
  const user = await makeUser();
  const product = await prisma.product.findUniqueOrThrow({ where: { id: 'credits' } });
  const service = new IapProductService();
  const [purchase] = await service.createAdminPurchases(user.id, product);
  await prisma.product.update({ where: { id: product.id }, data: { value: 100 } });
  await service.consumeCredits(user.id, 7);
  await prisma.$transaction((tx) => reverseOneTimePurchase(tx, purchase.id));
  expect(await prisma.oneTimePurchase.findUnique({ where: { id: purchase.id } }))
    .toMatchObject({ status: 'REFUNDED', grantedCredits: 10, reversedCredits: 3 });
  await prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id));
  await prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id));
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(3);
});

it('preserves the premium effect that a purchase earned before the offering was edited', async () => {
  const app = await newApp();
  const user = await makeUser();
  const product = await prisma.product.create({
    data: { name: 'Promotion', priceCents: 990, isConsumable: false, metadata: { purchaseEffect: { kind: 'premium_pack' } } },
  });
  const [purchase] = await new IapProductService().createAdminPurchases(user.id, product);
  await prisma.product.update({ where: { id: product.id }, data: { metadata: { type: 'generic' } } });
  const hasPack = async () => (await request(app).get('/api/users/premium-pack').set('Authorization', auth(user))).body.hasPremiumPack;
  expect(await hasPack()).toBe(true);
  await prisma.$transaction((tx) => reverseOneTimePurchase(tx, purchase.id));
  expect(await hasPack()).toBe(false);
  await prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id));
  expect(await hasPack()).toBe(true);
});

it('preserves balances for historical purchases whose grant is unknown', async () => {
  const user = await makeUser({ credits: 21 });
  const purchase = await prisma.oneTimePurchase.create({
    data: { provider: 'APPLE', status: 'SUCCEEDED', userId: user.id, productId: 'credits', amountCents: 99 },
  });
  await prisma.$transaction((tx) => reverseOneTimePurchase(tx, purchase.id));
  const refunded = await prisma.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
  expect(refunded).toMatchObject({ status: 'REFUNDED', grantedCredits: null, reversedCredits: null });
  await prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id));
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(21);
});

const mailConfiguration = {
  MAILGUN_USERNAME: 'api', MAILGUN_API_KEY: 'synthetic', MAILGUN_DOMAIN: 'example.test',
  ADMIN_EMAIL: 'support@example.test', MAILGUN_URL: 'http://127.0.0.1:1',
};

function withSupportDelivery() {
  jest.replaceProperty(process, 'env', { ...process.env, ...mailConfiguration });
}

it('accepts a support request during a mail outage and retries the persisted notification after recovery', async () => {
  withSupportDelivery();
  const app = await newApp();
  const user = await makeUser();
  const destination = jest.spyOn(EmailService.prototype as any, 'sendEmail')
    .mockRejectedValueOnce(new Error('temporary provider outage'))
    .mockResolvedValue(undefined);
  const response = await request(app).post('/api/settings/support').set('Authorization', auth(user))
    .send({ title: 'Help with my account', description: 'Please help me verify my account.' });
  expect(response.status).toBe(201);
  const { requestId } = response.body;
  const where = { id: requestId };
  expect(await prisma.supportRequest.findUnique({ where }))
    .toMatchObject({ id: requestId, notificationSentAt: null, notificationAttempts: 0 });
  await retrySupportNotifications();
  expect(await prisma.supportRequest.findUnique({ where }))
    .toMatchObject({ notificationSentAt: null, notificationAttempts: 1 });
  await prisma.supportRequest.update({ where, data: { nextNotificationAt: new Date(0) } });

  // Polling has no process-local delivery state. Competing instances both read this ticket.
  await Promise.all([retrySupportNotifications(), retrySupportNotifications()]);
  expect(await prisma.supportRequest.findUnique({ where }))
    .toMatchObject({ notificationSentAt: expect.any(Date), notificationAttempts: 2, nextNotificationAt: null });
  expect(await prisma.supportRequest.count()).toBe(1);
  expect(destination).toHaveBeenCalledTimes(2);
  expect(destination).toHaveBeenLastCalledWith(expect.objectContaining({ supportRequestId: requestId }));
});

it('recovers interrupted support work and records an expired final claim as failed', async () => {
  withSupportDelivery();
  const user = await makeUser();
  const destination = jest.spyOn(EmailService.prototype as any, 'sendEmail').mockResolvedValue(undefined);
  const claims = await Promise.all([7, 8].map((notificationAttempts) => prisma.supportRequest.create({
    data: {
      userId: user.id, title: 'Help', description: 'Support request', email: 'help@example.test',
      notificationAttempts, nextNotificationAt: new Date(0), notificationLeaseUntil: new Date(0),
    },
  })));
  await retrySupportNotifications();
  const recovered = await prisma.supportRequest.findUniqueOrThrow({ where: { id: claims[0].id } });
  const exhausted = await prisma.supportRequest.findUniqueOrThrow({ where: { id: claims[1].id } });
  expect(recovered).toMatchObject({ notificationAttempts: 8, notificationSentAt: expect.any(Date), notificationLeaseUntil: null });
  expect(exhausted).toMatchObject({ notificationAttempts: 8, notificationFailedAt: expect.any(Date), notificationLeaseUntil: null });
  await retrySupportNotifications();
  expect(destination).toHaveBeenCalledTimes(1);
  expect(destination).toHaveBeenCalledWith(expect.objectContaining({ supportRequestId: recovered.id }));
});

it('waits for the claimed notification when the worker is stopped', async () => {
  const user = await makeUser();
  const ticket = await prisma.supportRequest.create({
    data: { userId: user.id, title: 'Help', description: 'Support request', email: 'help@example.test', nextNotificationAt: new Date(0) },
  });
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  jest.spyOn(EmailService.prototype as any, 'sendEmail').mockImplementation(async () => {
    started.resolve();
    await release.promise;
  });
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    ...mailConfiguration,
  });
  const stop = startSupportNotificationWorker();
  try {
    await started.promise;
    let stopped = false;
    const pending = stop().then(() => { stopped = true; });
    await new Promise((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);
    release.resolve();
    await pending;
    expect(await prisma.supportRequest.findUniqueOrThrow({ where: { id: ticket.id } }))
      .toMatchObject({ notificationSentAt: expect.any(Date), notificationLeaseUntil: null });
  } finally {
    release.resolve();
    await stop();
    env.restore();
  }
});

it('marks a completed final notification rejection as a terminal failure', async () => {
  withSupportDelivery();
  const user = await makeUser();
  const ticket = await prisma.supportRequest.create({
    data: {
      userId: user.id, title: 'Help', description: 'Support request', email: 'help@example.test',
      notificationAttempts: 7, nextNotificationAt: new Date(0),
    },
  });
  const mail = jest.spyOn(EmailService.prototype as any, 'sendEmail').mockRejectedValue(new Error('provider unavailable'));
  await retrySupportNotifications();
  await retrySupportNotifications();
  expect(await prisma.supportRequest.findUniqueOrThrow({ where: { id: ticket.id } })).toMatchObject({
    notificationAttempts: 8, notificationFailedAt: expect.any(Date), notificationSentAt: null, nextNotificationAt: null,
  });
  expect(mail).toHaveBeenCalledTimes(1);
});

it('authorizes only an active account with a locally known valid entitlement', async () => {
  const user = await makeUser();
  const allowed = () => hasEntitledSubscription(user.id, 'sub.monthly');
  expect(await allowed()).toBe(false);
  const subscription = await prisma.subscription.create({
    data: {
      userId: user.id, planId: 'sub.monthly', provider: 'GOOGLE', status: 'TRIALING',
      currentPeriodEnd: new Date(Date.now() + 60_000),
    },
  });
  expect(await allowed()).toBe(true);
  await prisma.subscription.update({ where: { id: subscription.id }, data: { status: 'EXPIRED' } });
  expect(await allowed()).toBe(false);
  await prisma.subscription.update({ where: { id: subscription.id }, data: { status: 'ACTIVE', currentPeriodEnd: new Date(0) } });
  expect(await allowed()).toBe(false);
  await prisma.subscription.update({ where: { id: subscription.id }, data: { currentPeriodEnd: new Date(Date.now() + 60_000) } });
  await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
  expect(await allowed()).toBe(false);
});

it('grants, revokes and restores a downstream feature independently of the catalog label', async () => {
  const user = await makeUser();
  const product = await prisma.product.create({
    data: {
      name: 'Report downloads', priceCents: 500, isConsumable: false,
      metadata: { purchaseEffect: { kind: 'feature', key: 'report_exports' } },
    },
  });
  const entitled = () => hasPurchasedFeature(prisma, user.id, 'report_exports');
  const [purchase] = await new IapProductService().createAdminPurchases(user.id, product);
  expect(await entitled()).toBe(true);
  await prisma.product.update({ where: { id: product.id }, data: { metadata: { purchaseEffect: { kind: 'premium_pack' } } } });
  await prisma.$transaction((tx) => reverseOneTimePurchase(tx, purchase.id));
  expect(await entitled()).toBe(false);
  await prisma.$transaction((tx) => restoreOneTimePurchase(tx, purchase.id));
  expect(await entitled()).toBe(true);
  const incomplete = await prisma.product.create({ data: { name: 'Invalid offering', priceCents: 500 } });
  await expect(new IapProductService().createAdminPurchases(user.id, incomplete)).rejects.toThrow('purchase effect is required');
  expect(await prisma.oneTimePurchase.count({ where: { productId: incomplete.id } })).toBe(0);
});

it('records each committed catalog edit against the values it replaced and deduplicates creates', async () => {
  const app = await newApp();
  const admin = await makeAdmin('BILLING');
  const base = '/api/admin/products';
  const save = (path: string, method: 'post' | 'patch', values: object) =>
    request(app)[method](path).set('Authorization', adminAuth(admin)).send({ ...values, mfaCode: totp() });

  const requestId = uuid();
  const payload = { name: 'Concurrent product', priceCents: 100, requestId };
  const created = await Promise.all([save(base, 'post', payload), save(base, 'post', payload)]);
  expect(created.map(({ status }) => status)).toEqual([201, 201]);
  const id = created[0].body.id;
  expect(created[1].body.id).toBe(id);
  expect((await save(base, 'post', { ...payload, priceCents: 900 })).status).toBe(409);

  const changed = await Promise.all([200, 300].map((priceCents) => save(`${base}/${id}`, 'patch', { priceCents })));
  expect(changed.map(({ status }) => status)).toEqual([200, 200]);
  const entries = await prisma.adminAuditLog.findMany({ where: { action: 'PRODUCT_UPDATED' } });
  const changes = entries.map(({ details }) => (details as any).changes.priceCents);
  const first = changes.find((change) => change.from === 100);
  expect(first).toBeDefined();
  const finalPrice = (await prisma.product.findUniqueOrThrow({ where: { id } })).priceCents;
  expect(changes).toContainEqual({ from: first.to, to: finalPrice });
  expect((await prisma.product.findUniqueOrThrow({ where: { id } })).name).toBe(payload.name);
});

it('enforces provider mapping uniqueness independently for each provider', async () => {
  await expect(prisma.product.create({ data: { name: 'Duplicate Apple offer', priceCents: 42, appleProductId: 'credits' } }))
    .rejects.toMatchObject({ code: 'P2002' });
  await expect(prisma.subscriptionPlan.create({
    data: { name: 'Duplicate Stripe price', priceCents: 42, interval: 'MONTH', stripePriceId: 'price_sub.monthly' },
  })).rejects.toMatchObject({ code: 'P2002' });
  await expect(prisma.product.create({
    data: { name: 'Different provider', priceCents: 42, googleProductId: 'apple-only-ref' },
  })).resolves.toMatchObject({ appleProductId: null });
  await expect(prisma.product.create({
    data: { name: 'Apple offer', priceCents: 42, appleProductId: 'apple-only-ref' },
  })).resolves.toMatchObject({ googleProductId: null });
});

describe('call timeout claims', () => {
  const poll = () => (new CallTimeoutService() as any).checkTimeouts();
  const start = async () => {
    const [caller, invited] = await Promise.all([makeUser(), makeUser()]);
    return prisma.callSession.create({
      data: {
        roomName: uuid(), createdById: caller.id, status: 'RINGING', createdAt: new Date(0),
        participants: { create: [{ userId: caller.id, status: 'ACCEPTED' }, { userId: invited.id, status: 'INVITED' }] },
      },
    });
  };

  it('notifies once across workers and continues after an individual notification fails', async () => {
    const calls = await Promise.all([start(), start()]);
    const notify = jest.spyOn(CallService.prototype, 'notifyCallEnded')
      .mockRejectedValueOnce(new Error('notification down')).mockResolvedValue(undefined);
    await Promise.all([poll(), poll()]);
    expect(notify.mock.calls.map(([id]) => id).sort()).toEqual(calls.map(({ id }) => id).sort());
    expect(await prisma.callSession.count({ where: { status: 'MISSED' } })).toBe(2);
    expect(await prisma.callParticipant.count({ where: { status: 'MISSED', leftAt: { not: null } } })).toBe(2);
    expect(await prisma.callParticipant.count({ where: { status: 'LEFT', leftAt: { not: null } } })).toBe(2);
  });

  it('rolls back the call claim if updating participants fails', async () => {
    const call = await start();
    const notify = jest.spyOn(CallService.prototype, 'notifyCallEnded').mockResolvedValue(undefined);
    await prisma.$executeRawUnsafe(`CREATE FUNCTION refuse_timeout() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'synthetic participant update failure'; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER refuse_timeout BEFORE UPDATE ON "CallParticipant"
      FOR EACH ROW EXECUTE FUNCTION refuse_timeout()`);
    try {
      await expect(poll()).rejects.toThrow('synthetic participant update failure');
      expect((await prisma.callSession.findUniqueOrThrow({ where: { id: call.id } })).status).toBe('RINGING');
      expect(notify).not.toHaveBeenCalled();
    } finally {
      await prisma.$executeRawUnsafe('DROP FUNCTION refuse_timeout CASCADE');
    }
    await poll();
    expect(notify).toHaveBeenCalledWith(call.id);
  });
});
