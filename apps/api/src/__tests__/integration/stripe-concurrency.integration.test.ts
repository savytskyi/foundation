import { Client } from 'pg';
import { stripeDatabase } from '../../lib/database';
import { StripeService } from '../../services/stripeService';
import { resetStripe, state } from './fakeStripe';
import { auth, makeUser, newApp, prisma, request, reset } from './helpers';

jest.mock('stripe', () => ({ __esModule: true, default: jest.requireActual('./fakeStripe').default }));
jest.mock('../../lib/database', () => {
  const saved = process.env;
  // Two Stripe operations can fill a two-connection pool without a large load fixture.
  process.env = { ...saved, DATABASE_POOL_MAX: '2', DATABASE_STRIPE_POOL_MAX: '2', DATABASE_CONNECTION_TIMEOUT_MS: '1200' };
  try {
    return jest.requireActual('../../lib/database');
  } finally {
    process.env = saved;
  }
});

beforeEach(async () => { await reset(); resetStripe(); });
afterEach(() => jest.restoreAllMocks());

it('gives two overlapping first-time setup requests one Stripe customer and keeps the session open', async () => {
  const user = await makeUser();
  const app = await newApp();
  const creating = Promise.withResolvers<void>();
  const secondTransaction = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const execute = stripeDatabase.$transaction.bind(stripeDatabase);

  state.onCustomerCreate = async () => {
    creating.resolve();
    await release.promise;
  };
  const transaction = jest.spyOn(stripeDatabase, '$transaction');
  transaction.mockImplementationOnce(execute).mockImplementationOnce(((work: any, options: any) => {
    secondTransaction.resolve();
    return execute(work, options);
  }) as typeof stripeDatabase.$transaction);

  const setup = () => request(app).post('/api/payments/create-setup-intent')
    .set('Authorization', auth(user)).send({}).then((response) => response);
  const first = setup();
  let second: ReturnType<typeof setup> | undefined;
  try {
    await Promise.race([creating.promise, first.then(() => { throw new Error('Setup ended before Stripe customer creation'); })]);
    second = setup();
    await Promise.race([secondTransaction.promise, second.then(() => { throw new Error('Second setup skipped the account lock'); })]);
  } finally {
    release.resolve();
    await Promise.all([first, second]);
  }

  expect((await first).status).toBe(200);
  expect((await second!).status).toBe(200);
  const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(stored).toMatchObject({ stripeCustomerId: expect.any(String), tokenVersion: user.tokenVersion });
  expect(state.calls.filter(([operation]: [string]) => operation === 'customers.create')).toEqual([
    ['customers.create', `stripe_customer:${user.id}`],
  ]);
  expect(state.calls.filter(([operation]: [string]) => operation === 'setupIntents.create')).toEqual([
    ['setupIntents.create', stored.stripeCustomerId], ['setupIntents.create', stored.stripeCustomerId],
  ]);
});

it('still rejects an ended session before creating an external customer', async () => {
  const user = await makeUser();
  await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });

  await expect(new StripeService().getOrCreateCustomer(user)).rejects.toMatchObject({ statusCode: 401 });
  expect(state.calls).toEqual([]);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ stripeCustomerId: null });
});

it('reuses the Stripe customer if its first local write rolls back', async () => {
  const user = await makeUser();
  const stripe = new StripeService();
  const execute = stripeDatabase.$transaction.bind(stripeDatabase);
  jest.spyOn(stripeDatabase, '$transaction').mockImplementationOnce(((work: any, options: any) =>
    execute(async (tx) => {
      await work(tx);
      throw new Error('injected customer commit failure');
    }, options)) as typeof stripeDatabase.$transaction);

  await expect(stripe.getOrCreateCustomer(user)).rejects.toThrow('injected customer commit failure');
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ stripeCustomerId: null });
  const customerId = await stripe.getOrCreateCustomer(user);

  expect(customerId).toBe((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).stripeCustomerId);
  expect(state.calls.filter(([operation]: [string]) => operation === 'customers.create')).toEqual([
    ['customers.create', `stripe_customer:${user.id}`],
  ]);
});

it('accepts an unrelated support ticket while two slow Stripe writes fill the Stripe pool', async () => {
  const app = await newApp();
  const other = await makeUser({ stripeCustomerId: 'cus_unrelated' });
  const accounts = await Promise.all([0, 1].map((i) => makeUser({ stripeCustomerId: `cus_slow_${i}` })));
  const methods = await Promise.all(accounts.map((account, i) => prisma.paymentMethod.create({
    data: { userId: account.id, type: 'CARD', stripePaymentMethodId: `pm_slow_${i}` },
  })));
  const otherMethod = await prisma.paymentMethod.create({
    data: { userId: other.id, type: 'CARD', stripePaymentMethodId: 'pm_unrelated' },
  });
  state.defaults.set(other.stripeCustomerId, otherMethod.stripePaymentMethodId);
  methods.forEach((card, i) => state.pms.set(card.stripePaymentMethodId, accounts[i].stripeCustomerId));
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let pending = 0;
  state.onCustomerDefault = async () => {
    if (++pending === methods.length) reached.resolve();
    await release.promise;
  };

  const probe = new Client({ connectionString: process.env.DATABASE_URL });
  await probe.connect();
  const stripe = new StripeService();
  const writes = Promise.all(accounts.map((account, i) => stripe.selectDefaultPaymentMethod(account, methods[i])));
  try {
    await Promise.race([reached.promise, writes.then(() => { throw new Error('Stripe writes ended before both reached the provider'); })]);
    const occupancy = await probe.query(`
      SELECT application_name, count(*)::int AS occupied FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'
      GROUP BY application_name
    `);
    expect(occupancy.rows).toEqual([{ application_name: 'stripe-transactions', occupied: 2 }]);
    const response = await request(app).post('/api/settings/support').set('Authorization', auth(other))
      .send({ title: 'Unrelated request', description: 'Support request during payment writes.' }).timeout(4000);
    expect(response.status).toBe(201);
    expect(await prisma.supportRequest.findUniqueOrThrow({ where: { id: response.body.requestId } }))
      .toMatchObject({ userId: other.id, notificationSentAt: null });
    const unrelatedCards = await request(app).get('/api/payments/payment-methods')
      .set('Authorization', auth(other)).timeout(4000);
    expect(unrelatedCards.status).toBe(200);
    expect(unrelatedCards.body).toMatchObject([{ id: otherMethod.id, isDefault: true }]);
    // A card read on the account with an in-flight write also avoids waiting on its row lock.
    const busyCards = await request(app).get('/api/payments/payment-methods')
      .set('Authorization', auth(accounts[0])).timeout(4000);
    expect(busyCards.status).toBe(200);
    expect(busyCards.body).toMatchObject([{ id: methods[0].id, isDefault: false }]);
  } finally {
    release.resolve();
    await Promise.all([writes, probe.end()]);
  }
  for (const [i, method] of methods.entries()) {
    expect(state.defaults.get(accounts[i].stripeCustomerId)).toBe(method.stripePaymentMethodId);
    expect(await prisma.paymentMethod.findUniqueOrThrow({ where: { id: method.id } })).toMatchObject({ isDefault: true });
  }
});
