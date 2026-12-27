import prisma from '../../../lib/database';
import { isEntitledSubscription } from '../../../services/subscription/entitlement';
import { trackPurchaseCompleted } from '../../../services/userAnalyticsService';
import { StripeWebhookHandler } from '../../../services/webhookHandlers/stripeWebhookHandlers';

/**
 * In-memory stand-in for the tables used here, so the tests can check what is
 * stored. It enforces the unique keys of the real schema and rolls back a failed
 * transaction. Real locking and concurrency are covered by the integration tests.
 */
function mockDatabase(): any {
  const perProvider = (...ids: string[]) => ids.map((id) => ['provider', id]);
  const uniqueKeys: Record<string, string[][]> = {
    subscription: [['stripeSubscriptionId'], ['appleOriginalTransactionId'], ['googlePurchaseToken']],
    transaction: perProvider('stripePaymentIntentId', 'stripeInvoiceId', 'appleTransactionId', 'googleOrderId').map((key) => ['type', ...key]),
    oneTimePurchase: perProvider('stripePaymentIntentId', 'appleTransactionId', 'googleOrderId', 'iapReceiptData'),
    stripeSubscriptionRequest: [['userId', 'requestId']],
    processedWebhookEvent: [['provider', 'eventId']],
  };
  const partialKeys: Record<string, (row: any) => string | null> = {
    subscription: (row) => (row.provider === 'STRIPE' && ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(row.status) ? `${row.userId}/${row.planId}` : null),
    stripeSubscriptionRequest: (row) => (row.status === 'PROCESSING' ? row.userId : null),
  };
  const relations: Record<string, [string, string]> = { user: ['user', 'userId'], plan: ['subscriptionPlan', 'planId'], product: ['product', 'productId'] };
  const names = ['user', 'subscriptionPlan', 'product', 'subscription', 'transaction', 'oneTimePurchase', 'stripeSubscriptionRequest', 'processedWebhookEvent', 'paymentMethod'];
  let tables: Record<string, any[]> = Object.fromEntries(names.map((name) => [name, []]));
  let sequence = 0;

  const clone = (value: any): any => {
    if (Array.isArray(value)) return value.map(clone);
    if (value instanceof Date) return new Date(value);
    return value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)]))
      : value;
  };
  const plain = (value: any) => (value instanceof Date ? value.getTime() : value ?? null);
  const related = (row: any, name: string) => tables[relations[name][0]].find((r) => r.id === row[relations[name][1]]) ?? null;
  const compare: Record<string, (value: any, wanted: any) => boolean> = {
    in: (value, wanted) => wanted.includes(value),
    not: (value, wanted) => value !== plain(wanted),
    gt: (value, wanted) => value !== null && value > plain(wanted),
    lt: (value, wanted) => value !== null && value < plain(wanted),
    lte: (value, wanted) => value !== null && value <= plain(wanted),
  };
  const matches = (row: any, where: any = {}): boolean => Object.entries<any>(where).every(([key, wanted]) => {
    if (wanted === undefined) return true;
    if (key === 'OR') return wanted.some((option: any) => matches(row, option));
    if (key === 'AND') return wanted.every((option: any) => matches(row, option));
    if (key.includes('_')) return matches(row, wanted);
    if (relations[key]) return matches(related(row, key) ?? {}, wanted);
    if (wanted === null || typeof wanted !== 'object' || wanted instanceof Date) return plain(row[key]) === plain(wanted);
    return Object.entries(wanted).every(([operator, operand]) => compare[operator](plain(row[key]), operand));
  });
  const assertUnique = (name: string, row: any) => {
    const others = tables[name].filter((other) => other.id !== row.id);
    const partial = partialKeys[name]?.(row);
    const taken = (uniqueKeys[name] ?? []).some((key) => key.every((column) => plain(row[column]) !== null)
      && others.some((other) => key.every((column) => plain(other[column]) === plain(row[column]))));
    if (taken || (partial && others.some((other) => partialKeys[name](other) === partial))) {
      throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    }
  };
  const change = (name: string, row: any, data: any) => {
    const next = { ...row, updatedAt: new Date() };
    for (const [key, value] of Object.entries<any>(data)) {
      if (value !== undefined) next[key] = value?.increment !== undefined ? row[key] + value.increment
        : value?.decrement !== undefined ? row[key] - value.decrement : value;
    }
    assertUnique(name, next);
    Object.assign(row, next);
  };
  const load = (row: any, include: any = {}) => row && clone({
    ...row,
    ...Object.fromEntries(Object.keys(include).map((name) => [name, related(row, name)])),
  });

  const model = (name: string) => {
    const find = (where: any) => tables[name].filter((row) => matches(row, where));
    const insert = (data: any) => {
      sequence += 1;
      const row = {
        id: `${name}-${sequence}`,
        ...(name === 'oneTimePurchase' ? { refundedAmountCents: 0 } : {}),
        createdAt: new Date(Date.now() + sequence),
        updatedAt: new Date(),
        ...clone(data),
      };
      assertUnique(name, row);
      tables[name].push(row);
      return row;
    };
    const required = (where: any) => {
      const [row] = find(where);
      if (!row) throw Object.assign(new Error(`No ${name} found`), { code: 'P2025' });
      return row;
    };
    const first = async ({ where, include }: any = {}) => load(find(where)[0] ?? null, include);
    const firstOrThrow = async ({ where, include }: any = {}) => load(required(where), include);
    return {
      findUnique: first,
      findFirst: first,
      findUniqueOrThrow: firstOrThrow,
      findFirstOrThrow: firstOrThrow,
      findMany: async ({ where, include, orderBy = {} }: any = {}) => {
        const [column, direction] = Object.entries(orderBy)[0] ?? ['createdAt', 'asc'];
        return find(where)
          .sort((a, b) => (plain(a[column]) - plain(b[column])) * (direction === 'desc' ? -1 : 1))
          .map((row) => load(row, include));
      },
      count: async ({ where }: any = {}) => find(where).length,
      create: async ({ data, include }: any) => load(insert(data), include),
      createMany: async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const row of data) {
          try {
            insert(row);
            count += 1;
          } catch (error) {
            if (!skipDuplicates) throw error;
          }
        }
        return { count };
      },
      update: async ({ where, data, include }: any) => {
        const row = required(where);
        change(name, row, data);
        return load(row, include);
      },
      updateMany: async ({ where, data }: any) => {
        const rows = find(where);
        rows.forEach((row) => change(name, row, data));
        return { count: rows.length };
      },
      upsert: async ({ where, create, update }: any) => {
        const [row] = find(where);
        if (!row) return load(insert(create));
        change(name, row, update);
        return load(row);
      },
      deleteMany: async ({ where }: any = {}) => {
        const rows = find(where);
        tables[name] = tables[name].filter((row) => !rows.includes(row));
        return { count: rows.length };
      },
    };
  };

  const database: any = {
    ...Object.fromEntries(names.map((name) => [name, model(name)])),
    $transaction: async (run: any) => {
      const before = clone(tables);
      try {
        return await run(database);
      } catch (error) {
        tables = before;
        throw error;
      }
    },
    // Only row locks use this.
    $queryRaw: async (sql: TemplateStringsArray, id: string) => {
      const table = sql[0].includes('"User"') ? 'user'
        : sql[0].includes('"OneTimePurchase"') ? 'oneTimePurchase' : 'transaction';
      return tables[table].filter((row) => row.id === id).map(clone);
    },
    reset: () => {
      tables = Object.fromEntries(names.map((name) => [name, []]));
    },
  };
  return database;
}

const mockRemote = new Map<string, any>();
const mockStripe = {
  retrieveSubscription: jest.fn(),
  cancelSubscriptionImmediately: jest.fn(),
  findInvoiceIdForPaymentIntent: jest.fn(),
  findSubscription: jest.fn(),
  findCurrentPaidInvoiceId: jest.fn(),
  isMissingResource: (error: any) => error?.statusCode === 404,
};
jest.mock('../../../lib/database', () => {
  const database = mockDatabase();
  return { __esModule: true, default: database, stripeDatabase: database };
});
jest.mock('../../../services/stripeService', () => ({ StripeService: jest.fn(() => mockStripe) }));
jest.mock('../../../services/userAnalyticsService', () => ({
  ...jest.requireActual('../../../services/userAnalyticsService'),
  trackPurchaseCompleted: jest.fn(),
}));

const db = prisma as any;
const DAY = 86_400_000;
const seconds = (time: number) => Math.floor(time / 1000);

let eventId = 0;
const send = (type: string, object: any, over: any = {}) => {
  eventId += 1;
  return new StripeWebhookHandler().handleEvent({
    id: `evt_${eventId}`, type, data: { object, previous_attributes: over.previous }, ...over,
  } as any);
};

/** What Stripe answers when the subscription is fetched. */
const atStripe = (data: any = {}) => {
  const { start = Date.now(), end = start + 30 * DAY, price = 'price_month', ...rest } = data;
  const subscription = {
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    metadata: {},
    items: { data: [{ price: { id: price }, current_period_start: seconds(start), current_period_end: seconds(end) }] },
    ...rest,
  };
  mockRemote.set(subscription.id, subscription);
  return subscription;
};
const addSubscription = (data: any = {}) => db.subscription.create({
  data: {
    id: 'local',
    userId: 'user',
    planId: 'month',
    provider: 'STRIPE',
    status: 'ACTIVE',
    stripeSubscriptionId: 'sub_1',
    currentPeriodStart: new Date(Date.now() - 29 * DAY),
    currentPeriodEnd: new Date(Date.now() + DAY),
    ...data,
  },
});
const addPurchase = (data: any = {}) => db.oneTimePurchase.create({
  data: { id: 'purchase', userId: 'user', productId: 'credits', provider: 'STRIPE', status: 'SUCCEEDED', grantedCredits: 10, amountCents: 500, currency: 'USD', stripePaymentIntentId: 'pi_1', ...data },
});
const addCharge = (data: any = {}) => db.transaction.create({
  data: { userId: 'user', subscriptionId: 'local', provider: 'STRIPE', type: 'CHARGE', status: 'SUCCEEDED', amountCents: 999, currency: 'USD', stripeInvoiceId: 'in_1', stripePaymentIntentId: 'pi_1', ...data },
});
const invoice = (data: any = {}) => ({
  id: 'in_1',
  amount_due: 999,
  amount_paid: 999,
  currency: 'usd',
  parent: { subscription_details: { subscription: 'sub_1' } },
  payments: { data: [{ status: 'paid', payment: { payment_intent: 'pi_1' } }] },
  ...data,
});

const local = () => db.subscription.findFirst();
const hasAccess = async () => isEntitledSubscription(await local());
const transactions = () => db.transaction.findMany();
const purchase = () => db.oneTimePurchase.findFirst();
const credits = async () => (await db.user.findFirst()).credits;

beforeEach(async () => {
  jest.clearAllMocks();
  db.reset();
  mockRemote.clear();
  mockStripe.retrieveSubscription.mockImplementation(async (id: string) => {
    if (!mockRemote.has(id)) throw Object.assign(new Error('No such subscription'), { statusCode: 404 });
    return mockRemote.get(id);
  });
  mockStripe.cancelSubscriptionImmediately.mockResolvedValue(null);
  mockStripe.findInvoiceIdForPaymentIntent.mockResolvedValue(null);
  mockStripe.findSubscription.mockResolvedValue({ status: 'active' });
  mockStripe.findCurrentPaidInvoiceId.mockResolvedValue('in_1');
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);

  await db.user.create({ data: { id: 'user', stripeCustomerId: 'cus_1', credits: 0, isDeleted: false } });
  await db.subscriptionPlan.create({ data: { id: 'month', name: 'Monthly', priceCents: 999, currency: 'USD', interval: 'MONTH', stripePriceId: 'price_month' } });
  await db.subscriptionPlan.create({ data: { id: 'year', name: 'Annual', priceCents: 9900, currency: 'USD', interval: 'YEAR', stripePriceId: 'price_year' } });
  await db.product.create({ data: { id: 'credits', name: 'Credits', value: 10, priceCents: 500, stripeProductId: 'credits' } });
});
afterEach(() => jest.restoreAllMocks());

describe('event handling', () => {
  it('acknowledges event types it does not use', async () => {
    expect(await send('customer.created', { id: 'cus_1' })).toBe(true);
  });

  it('applies a repeated event once', async () => {
    await addPurchase({ status: 'PENDING' });
    expect(await send('payment_intent.succeeded', { id: 'pi_1' }, { id: 'evt_same' })).toBe(true);
    await db.user.update({ where: { id: 'user' }, data: { credits: 3 } });
    expect(await send('payment_intent.succeeded', { id: 'pi_1' }, { id: 'evt_same' })).toBe(true);
    expect(await credits()).toBe(3);
  });

  it('reports a failure, so Stripe sends the event again, and then applies it', async () => {
    await addSubscription();
    atStripe();
    mockStripe.retrieveSubscription.mockRejectedValueOnce(new Error('Stripe is down'));
    expect(await send('invoice.paid', invoice(), { id: 'evt_same' })).toBe(false);
    expect(await transactions()).toEqual([]);

    expect(await send('invoice.paid', invoice(), { id: 'evt_same' })).toBe(true);
    expect(await transactions()).toHaveLength(1);
  });
});

describe('subscription events', () => {
  it.each([
    ['customer.subscription.created', { id: 'sub_1' }],
    ['customer.subscription.updated', { id: 'sub_1' }],
    ['checkout.session.completed', { mode: 'subscription', subscription: 'sub_1' }],
    ['checkout.session.completed', { mode: 'subscription', subscription: { id: 'sub_1' } }],
  ])('%s stores a subscription that is missing locally', async (type, object) => {
    const { items } = atStripe({ price: 'price_year' });
    expect(await send(type, object)).toBe(true);
    expect(await local()).toMatchObject({
      userId: 'user',
      planId: 'year',
      provider: 'STRIPE',
      status: 'ACTIVE',
      currentPeriodEnd: new Date(items.data[0].current_period_end * 1000),
    });
  });

  it('ignores a checkout that is not for a subscription', async () => {
    expect(await send('checkout.session.completed', { mode: 'payment', subscription: null })).toBe(true);
    expect(mockStripe.retrieveSubscription).not.toHaveBeenCalled();
  });

  it('finds the owner and plan through the request that created the subscription', async () => {
    await db.stripeSubscriptionRequest.create({ data: { id: 'request', userId: 'user', requestId: 'r', planId: 'year', status: 'PROCESSED' } });
    atStripe({ customer: 'cus_unknown', price: 'price_replaced', metadata: { requestRecordId: 'request' } });
    expect(await send('customer.subscription.created', { id: 'sub_1' })).toBe(true);
    expect(await local()).toMatchObject({ userId: 'user', planId: 'year' });
  });

  it('stores what Stripe says now, not what the event says', async () => {
    await addSubscription();
    atStripe({ status: 'past_due' });
    await send('customer.subscription.updated', { id: 'sub_1', status: 'active' });
    expect((await local()).status).toBe('PAST_DUE');
  });

  it('keeps access after a cancellation at the period end, and undoes it', async () => {
    await addSubscription();
    atStripe({ cancel_at_period_end: true, canceled_at: seconds(Date.now()) });
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await local()).toMatchObject({ status: 'CANCELED', canceledAt: expect.any(Date) });
    expect(await hasAccess()).toBe(true);

    atStripe();
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await local()).toMatchObject({ status: 'ACTIVE', canceledAt: null });
  });

  it('does not let a slow, older read overwrite a newer one', async () => {
    const newerRead = new Date(Date.now() + 60_000);
    await addSubscription({ status: 'CANCELED', lastProviderEventAt: newerRead });
    atStripe();
    await send('customer.subscription.updated', { id: 'sub_1' });
    expect(await local()).toMatchObject({ status: 'CANCELED', lastProviderEventAt: newerRead });
  });

  it('ends access on deletion, and a late update does not bring it back', async () => {
    await addSubscription();
    const subscription = atStripe();
    expect(await send('customer.subscription.deleted', { ...subscription, status: 'canceled' })).toBe(true);
    expect((await local()).status).toBe('EXPIRED');
    expect(await send('customer.subscription.updated', { id: 'sub_1' })).toBe(true);
    expect(await hasAccess()).toBe(false);
  });

  it.each([
    'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed',
  ])('acknowledges %s for a subscription of another product on the same Stripe account', async (type) => {
    const subscription = atStripe({ customer: 'cus_other', price: 'price_other' });
    expect(await send(type, type.startsWith('invoice') ? invoice() : subscription)).toBe(true);
    expect([await local(), await transactions()]).toEqual([null, []]);
  });

  it.each([
    ['customer.subscription.created', { id: 'sub_1' }],
    ['invoice.paid', invoice()],
  ])('keeps %s in the retry queue when our own subscription cannot be stored', async (type, object) => {
    await db.stripeSubscriptionRequest.create({ data: { userId: 'user', requestId: 'r', planId: 'removed', stripeSubscriptionId: 'sub_1', status: 'FAILED' } });
    atStripe({ price: 'price_removed' });
    expect(await send(type, object)).toBe(false);
  });

  it('cancels a subscription that appears after its account was deleted', async () => {
    await db.user.update({ where: { id: 'user' }, data: { isDeleted: true } });
    atStripe();
    expect(await send('customer.subscription.created', { id: 'sub_1' })).toBe(true);
    expect(mockStripe.cancelSubscriptionImmediately).toHaveBeenCalledWith('sub_1');
    expect(await local()).toBeNull();
  });
});

describe('invoices', () => {
  it('extends the period on a renewal and records the charge once', async () => {
    await addSubscription({ currentPeriodEnd: new Date(Date.now() - 1000) });
    atStripe();
    expect(await send('invoice.paid', invoice())).toBe(true);
    expect(await send('invoice.paid', invoice())).toBe(true);
    expect(await hasAccess()).toBe(true);
    expect(await transactions()).toEqual([expect.objectContaining({
      userId: 'user', subscriptionId: 'local', type: 'CHARGE', status: 'SUCCEEDED', amountCents: 999, currency: 'USD', stripeInvoiceId: 'in_1', stripePaymentIntentId: 'pi_1',
    })]);
    expect(trackPurchaseCompleted).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'stripe', subscriptionId: 'local', priceCents: 999, insertId: expect.stringContaining('in_1'),
    }));
  });

  it('stores a missing subscription before it records the payment', async () => {
    atStripe();
    expect(await send('invoice.paid', invoice())).toBe(true);
    expect(await transactions()).toEqual([expect.objectContaining({ subscriptionId: (await local()).id })]);
  });

  it('reads the payment from the latest invoice when the event does not carry it', async () => {
    await addSubscription();
    atStripe({ latest_invoice: invoice() });
    await send('invoice.paid', invoice({ payments: undefined }));
    expect((await transactions())[0].stripePaymentIntentId).toBe('pi_1');
  });

  it.each(['sub_1', { id: 'sub_1' }])('understands the older invoice shape (%j)', async (subscription) => {
    await addSubscription();
    atStripe();
    expect(await send('invoice.paid', invoice({ parent: undefined, subscription }))).toBe(true);
    expect(await transactions()).toHaveLength(1);
  });

  it('ignores invoices without a subscription and records a zero settlement without revenue', async () => {
    await addSubscription();
    atStripe();
    expect(await send('invoice.paid', invoice({ parent: null }))).toBe(true);
    expect(await transactions()).toEqual([]);
    expect(await send('invoice.paid', invoice({ amount_paid: 0 }))).toBe(true);
    expect(await transactions()).toEqual([expect.objectContaining({
      status: 'SUCCEEDED', amountCents: 0, amountVerified: true,
    })]);
    expect(trackPurchaseCompleted).not.toHaveBeenCalled();
  });

  it('gives a short grace period after a failed renewal, then turns the same charge into a success', async () => {
    await addSubscription();
    const start = Date.now() - DAY;
    atStripe({ status: 'past_due', start });
    expect(await send('invoice.payment_failed', invoice({ amount_paid: 0 }))).toBe(true);
    expect(await local()).toMatchObject({ status: 'PAST_DUE', currentPeriodEnd: new Date(seconds(start) * 1000 + 7 * DAY) });
    expect(await transactions()).toEqual([expect.objectContaining({ status: 'FAILED', amountCents: 999 })]);
    expect(trackPurchaseCompleted).not.toHaveBeenCalled();

    atStripe({ start });
    await send('invoice.paid', invoice());
    expect((await local()).status).toBe('ACTIVE');
    expect(await transactions()).toEqual([expect.objectContaining({ status: 'SUCCEEDED' })]);
  });

  it.each(['SUCCEEDED', 'REFUNDED'])('does not change a %s charge on a late failure', async (status) => {
    await addSubscription();
    await addCharge({ status });
    atStripe();
    expect(await send('invoice.payment_failed', invoice())).toBe(true);
    expect((await transactions()).map((row: any) => row.status)).toEqual([status]);
  });
});

describe('one-time payments', () => {
  it('fulfils a purchase whose payment intent was not saved, by its metadata', async () => {
    await addPurchase({ status: 'PENDING', stripePaymentIntentId: null });
    expect(await send('payment_intent.succeeded', { id: 'pi_1', metadata: { purchaseId: 'purchase' } })).toBe(true);
    expect(await purchase()).toMatchObject({ status: 'SUCCEEDED', stripePaymentIntentId: 'pi_1' });
    expect(await credits()).toBe(10);
  });

  it.each(['payment_intent.payment_failed', 'payment_intent.canceled'])('%s closes an open purchase', async (type) => {
    await addPurchase({ status: 'PENDING', stripePaymentIntentId: null });
    await addCharge({ status: 'PENDING' });
    expect(await send(type, { id: 'pi_1', metadata: { purchaseId: 'purchase' } })).toBe(true);
    expect(await purchase()).toMatchObject({ status: 'FAILED', stripePaymentIntentId: 'pi_1' });
    expect((await transactions())[0].status).toBe('FAILED');
  });

  it.each(['SUCCEEDED', 'REFUNDED'])('a late failure does not change a %s purchase', async (status) => {
    await addPurchase({ status });
    await addCharge({ status });
    await send('payment_intent.payment_failed', { id: 'pi_1', metadata: { purchaseId: 'purchase' } });
    expect([(await purchase()).status, (await transactions())[0].status]).toEqual([status, status]);
  });

  it('marks an open charge as paid, but not one that was already refunded', async () => {
    await addCharge({ status: 'PENDING' });
    await addCharge({ status: 'REFUNDED', stripeInvoiceId: 'in_2', stripePaymentIntentId: 'pi_2' });
    await send('payment_intent.succeeded', { id: 'pi_1' });
    await send('payment_intent.succeeded', { id: 'pi_2' });
    expect((await transactions()).map((row: any) => row.status)).toEqual(['SUCCEEDED', 'REFUNDED']);
  });

  it('lets a payment succeed after an earlier decline', async () => {
    await addPurchase({ status: 'PENDING' });
    await send('payment_intent.payment_failed', { id: 'pi_1' });
    await send('payment_intent.succeeded', { id: 'pi_1' });
    expect([(await purchase()).status, await credits()]).toEqual(['SUCCEEDED', 10]);
  });
});

describe('refunds and disputes', () => {
  const refund = (amount: number, total: number) => ({ payment_intent: 'pi_1', amount_refunded: amount, refunded: amount === total, metadata: {} });

  it('takes credits back once on a full refund', async () => {
    await addPurchase();
    await db.user.update({ where: { id: 'user' }, data: { credits: 25 } });
    await send('charge.refunded', refund(500, 500));
    await send('charge.refunded', refund(500, 500));
    expect(await purchase()).toMatchObject({ status: 'REFUNDED', refundedAmountCents: 500 });
    expect(await credits()).toBe(15);
  });

  it('only records a partial refund', async () => {
    await addPurchase();
    await db.user.update({ where: { id: 'user' }, data: { credits: 10 } });
    await send('charge.refunded', refund(200, 500));
    expect(await purchase()).toMatchObject({ status: 'SUCCEEDED', refundedAmountCents: 200 });
    expect(await credits()).toBe(10);
  });

  it('does not fulfil a purchase whose refund arrived before the payment', async () => {
    await addPurchase({ status: 'PENDING' });
    await send('charge.refunded', refund(500, 500));
    await send('payment_intent.succeeded', { id: 'pi_1' });
    expect([(await purchase()).status, await credits()]).toEqual(['REFUNDED', 0]);
  });

  it('ends the subscription and its billing when the current period is refunded', async () => {
    await addSubscription();
    await addCharge();
    expect(await send('charge.refunded', refund(999, 999))).toBe(true);
    expect(await hasAccess()).toBe(false);
    expect(mockStripe.cancelSubscriptionImmediately).toHaveBeenCalledWith('sub_1');
    expect(await transactions()).toEqual([
      expect.objectContaining({ type: 'CHARGE', status: 'REFUNDED' }),
      expect.objectContaining({ type: 'REFUND', status: 'SUCCEEDED', amountCents: 999, subscriptionId: 'local' }),
    ]);
  });

  it.each([
    ['an earlier period', 999, true],
    ['a part of the current period', 100, false],
  ])('keeps the subscription when %s is refunded', async (_name, amount, isRenewed) => {
    await addSubscription();
    await addCharge();
    if (isRenewed) {
      await addCharge({ stripeInvoiceId: 'in_2', stripePaymentIntentId: 'pi_2' });
      mockStripe.findCurrentPaidInvoiceId.mockResolvedValue('in_2');
    }
    await send('charge.refunded', refund(amount, 999));
    expect(await hasAccess()).toBe(true);
    expect(mockStripe.cancelSubscriptionImmediately).not.toHaveBeenCalled();
    expect(await db.transaction.findFirst({ where: { type: 'REFUND' } })).toMatchObject({ amountCents: amount });
  });

  it('retries a subscription refund that arrives before its payment', async () => {
    await addSubscription();
    mockStripe.findInvoiceIdForPaymentIntent.mockResolvedValue('in_1');
    expect(await send('charge.refunded', refund(999, 999), { id: 'evt_same' })).toBe(false);
    await addCharge({ stripePaymentIntentId: null });
    expect(await send('charge.refunded', refund(999, 999), { id: 'evt_same' })).toBe(true);
    expect(await hasAccess()).toBe(false);
  });

  it('changes nothing until Stripe has stopped the billing', async () => {
    await addSubscription();
    await addCharge();
    mockStripe.cancelSubscriptionImmediately.mockRejectedValueOnce(new Error('Stripe is down'));
    expect(await send('charge.refunded', refund(999, 999))).toBe(false);
    expect((await local()).status).toBe('ACTIVE');
    expect(await transactions()).toEqual([expect.objectContaining({ status: 'SUCCEEDED' })]);
  });

  it('acknowledges a refund of a payment that is not ours', async () => {
    expect(await send('charge.refunded', refund(999, 999))).toBe(true);
    expect(await send('charge.refunded', { ...refund(999, 999), payment_intent: null })).toBe(true);
  });

  it('keeps everything while a dispute is open or won, and reverses it when it is lost', async () => {
    await addSubscription();
    await addCharge();
    const dispute = { id: 'dp_1', payment_intent: 'pi_1', amount: 100 };
    await send('charge.dispute.created', { ...dispute, status: 'needs_response' });
    await send('charge.dispute.closed', { ...dispute, status: 'won' });
    expect(await hasAccess()).toBe(true);
    await send('charge.dispute.closed', { ...dispute, status: 'lost' });
    expect(await hasAccess()).toBe(false);
  });
});

describe('payment_method.detached', () => {
  beforeEach(() => db.paymentMethod.create({ data: { userId: 'user', stripePaymentMethodId: 'pm_1' } }));

  it.each([
    ['the previous customer', { customer: null }, { customer: 'cus_1' }, 0],
    ['an expanded customer', { customer: { id: 'cus_1' } }, undefined, 0],
    ['another customer', { customer: 'cus_2' }, undefined, 1],
    ['no customer', { customer: null }, undefined, 1],
  ])('with %s', async (_name, object, previous, remaining) => {
    expect(await send('payment_method.detached', { id: 'pm_1', ...object }, { data: { object: { id: 'pm_1', ...object }, previous_attributes: previous } })).toBe(true);
    expect(await db.paymentMethod.count()).toBe(remaining);
  });
});
