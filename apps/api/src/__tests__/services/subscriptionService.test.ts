import prisma from '../../lib/database';
import { ConflictError } from '../../lib/errors';
import { isEntitledSubscription } from '../../services/subscription/entitlement';
import { SubscriptionService } from '../../services/subscriptionService';
import { trackPurchaseCompleted } from '../../services/userAnalyticsService';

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
      if (value !== undefined) next[key] = value?.increment === undefined ? value : row[key] + value.increment;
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
        ...(name === 'user' ? { isDeleted: false } : {}),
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
    $queryRaw: async () => [],
    // Only reverseOneTimePurchase uses this, to take credits back.
    $executeRaw: async (_sql: unknown, credits: number, userId: string) => {
      const user = tables.user.find((row) => row.id === userId);
      user.credits = Math.max(user.credits - credits, 0);
    },
    reset: () => {
      tables = Object.fromEntries(names.map((name) => [name, []]));
    },
  };
  return database;
}

const mockStripe: Record<string, jest.Mock> = Object.fromEntries([
  'getOrCreateCustomer', 'createSubscription', 'retrieveSubscription', 'cancelSubscription', 'cancelSubscriptionImmediately',
  'reactivateSubscription', 'setDefaultPaymentMethod', 'setSubscriptionPaymentMethod', 'changeSubscriptionPrice', 'isMissingResource',
].map((name) => [name, jest.fn()]));
jest.mock('../../lib/database', () => ({ __esModule: true, default: mockDatabase() }));
jest.mock('../../services/stripeService', () => ({ StripeService: jest.fn(() => mockStripe) }));
jest.mock('../../services/userAnalyticsService', () => ({
  ...jest.requireActual('../../services/userAnalyticsService'),
  trackPurchaseCompleted: jest.fn(),
}));

const db = prisma as any;
const DAY = 86_400_000;
const seconds = (time: number) => Math.floor(time / 1000);
const track = trackPurchaseCompleted as jest.Mock;

/** The subscriptions Stripe has. */
let remote: Map<string, any>;
let user: any;
let month: any;
let year: any;
let service: SubscriptionService;

const paidInvoice = { id: 'in_1', status: 'paid', amount_due: 999, amount_paid: 999, currency: 'usd', payments: { data: [{ status: 'paid', payment: { payment_intent: 'pi_1' } }] } };
const openInvoice = { id: 'in_1', status: 'open', amount_due: 999, amount_paid: 0, currency: 'usd', confirmation_secret: { client_secret: 'secret' } };
const items = (price: string) => ({
  data: [{ price: { id: price }, current_period_start: seconds(Date.now()), current_period_end: seconds(Date.now() + 30 * DAY) }],
});
const addRemote = (data: any = {}) => {
  const { price = 'price_month', ...rest } = data;
  const subscription = { id: 'sub_1', status: 'active', customer: 'cus_1', metadata: {}, items: items(price), latest_invoice: paidInvoice, ...rest };
  remote.set(subscription.id, subscription);
  return subscription;
};
/** Makes the next new subscription look like this. */
const nextRemote = (data: any) => mockStripe.createSubscription.mockImplementationOnce(async (_customer, price, _card, options) =>
  addRemote({ id: 'sub_new', price, metadata: options.metadata, ...data }));

const addLocal = (data: any = {}) => db.subscription.create({
  data: {
    userId: 'user',
    planId: 'month',
    provider: 'STRIPE',
    status: 'ACTIVE',
    stripeSubscriptionId: 'sub_1',
    currentPeriodStart: new Date(Date.now() - DAY),
    currentPeriodEnd: new Date(Date.now() + 29 * DAY),
    ...data,
  },
});
const addRequest = (data: any = {}) => db.stripeSubscriptionRequest.create({
  data: { id: 'request', userId: 'user', requestId: 'r1', planId: 'month', paymentMethodId: 'pm_1', status: 'PROCESSING', stripeSubscriptionId: null, subscriptionId: null, ...data },
});
const subscribe = (requestId: string | undefined = 'r1', plan = month, card = 'pm_1') =>
  service.createStripeSubscription(user, plan, card, requestId);
const request = () => db.stripeSubscriptionRequest.findFirst();
const subscriptions = () => db.subscription.findMany();
const transactions = () => db.transaction.findMany();

beforeEach(async () => {
  jest.resetAllMocks();
  db.reset();
  remote = new Map();
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);

  const { StripeService } = jest.requireMock('../../services/stripeService');
  StripeService.mockImplementation(() => mockStripe);
  mockStripe.isMissingResource.mockImplementation((error: any) => error?.statusCode === 404);
  mockStripe.getOrCreateCustomer.mockResolvedValue('cus_1');
  const byIdempotencyKey = new Map<string, any>();
  mockStripe.createSubscription.mockImplementation(async (_customer, price, _card, options) => {
    const key = options.idempotencyKey ?? `none-${remote.size}`;
    if (!byIdempotencyKey.has(key)) byIdempotencyKey.set(key, addRemote({ id: `sub_new_${byIdempotencyKey.size}`, price, metadata: options.metadata }));
    return byIdempotencyKey.get(key);
  });
  mockStripe.retrieveSubscription.mockImplementation(async (id) => {
    if (!remote.has(id)) throw Object.assign(new Error('No such subscription'), { statusCode: 404 });
    return { ...remote.get(id) };
  });
  const update = (change: (...args: any[]) => object) => async (id: string, ...args: any[]) => Object.assign(remote.get(id), change(...args));
  mockStripe.cancelSubscription.mockImplementation(update(() => ({ cancel_at_period_end: true })));
  mockStripe.cancelSubscriptionImmediately.mockImplementation(update(() => ({ status: 'canceled' })));
  mockStripe.reactivateSubscription.mockImplementation(update(() => ({ cancel_at_period_end: false })));
  mockStripe.changeSubscriptionPrice.mockImplementation(update((price) => ({ items: items(price), cancel_at_period_end: false })));

  user = await db.user.create({ data: { id: 'user', email: 'user@example.com', stripeCustomerId: 'cus_1', analyticsConsent: true, attribution: { utmSource: 'newsletter' } } });
  await db.user.create({ data: { id: 'other' } });
  month = await db.subscriptionPlan.create({ data: { id: 'month', name: 'Monthly', priceCents: 999, currency: 'USD', interval: 'MONTH', stripePriceId: 'price_month', appleProductId: 'apple.month', googleProductId: 'google.month' } });
  year = await db.subscriptionPlan.create({ data: { id: 'year', name: 'Annual', priceCents: 9900, currency: 'USD', interval: 'YEAR', stripePriceId: 'price_year' } });
  service = new SubscriptionService();
});
afterEach(() => jest.restoreAllMocks());

describe('createStripeSubscription', () => {
  it('refuses a plan without a Stripe price before it does anything', async () => {
    await expect(subscribe('r1', { ...month, stripePriceId: null })).rejects.toThrow('Stripe price ID not configured');
    expect([await request(), remote.size]).toEqual([null, 0]);
  });

  it.each([0, undefined])('omits paid analytics when a settled Stripe invoice has amount %s', async (amountPaid) => {
    mockStripe.createSubscription.mockImplementationOnce(async (_customer, price, _card, options) => {
      const row = addRemote({ id: 'sub_trial', price, metadata: options.metadata });
      row.status = 'trialing';
      row.latest_invoice = { ...paidInvoice, amount_paid: amountPaid };
      return row;
    });

    const result = await subscribe();
    expect(result.subscription.status).toBe('TRIALING');
    expect(result.paidInvoiceAmount).toBeUndefined();
    expect(await transactions()).toEqual([expect.objectContaining({
      status: 'SUCCEEDED', amountCents: 0, amountVerified: amountPaid === 0,
    })]);
    expect(track).not.toHaveBeenCalled();
  });

  it('reports the paid Stripe invoice amount and currency for an introductory price', async () => {
    mockStripe.createSubscription.mockImplementationOnce(async (_customer, price, _card, options) => {
      const row = addRemote({ id: 'sub_discount', price, metadata: options.metadata });
      row.latest_invoice = { ...paidInvoice, amount_paid: 149, currency: 'eur' };
      return row;
    });

    const result = await subscribe();
    expect(result.paidInvoiceAmount).toEqual({ amountCents: 149, currency: 'EUR' });
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ priceCents: 149, currency: 'EUR' }));
  });

  it('stores a paid subscription, its charge and the finished request', async () => {
    const result = await subscribe();
    expect(result).toMatchObject({ subscriptionAction: 'created', paymentIntentClientSecret: null, paymentIntentStatus: 'succeeded' });
    expect(await subscriptions()).toEqual([expect.objectContaining({
      id: result.subscription.id, userId: 'user', planId: 'month', provider: 'STRIPE', status: 'ACTIVE', attribution: { utmSource: 'newsletter' },
    })]);
    expect(await transactions()).toEqual([expect.objectContaining({
      type: 'CHARGE', status: 'SUCCEEDED', amountCents: 999, currency: 'USD', stripeInvoiceId: 'in_1', stripePaymentIntentId: 'pi_1', subscriptionId: result.subscription.id,
    })]);
    expect(await request()).toMatchObject({ status: 'PROCESSED', subscriptionId: result.subscription.id, stripeSubscriptionId: result.subscription.stripeSubscriptionId });
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ provider: 'stripe', priceCents: 999, insertId: expect.stringContaining('in_1') }));
  });

  it('gives no access until the first invoice is paid', async () => {
    nextRemote({ status: 'incomplete', latest_invoice: openInvoice });
    const result = await subscribe();
    expect(result).toMatchObject({ subscriptionAction: 'created', paymentIntentClientSecret: 'secret', paymentIntentStatus: null });
    expect(isEntitledSubscription(result.subscription)).toBe(false);
    expect(await transactions()).toEqual([expect.objectContaining({ status: 'PENDING', amountCents: 999 })]);
    expect(track).not.toHaveBeenCalled();
  });

  it('starts a trial without a charge', async () => {
    nextRemote({ status: 'trialing', latest_invoice: null });
    const { subscription } = await subscribe();
    expect([subscription.status, isEntitledSubscription(subscription)]).toEqual(['TRIALING', true]);
    expect(await transactions()).toEqual([]);
  });

  describe('request IDs', () => {
    it('answers a repeated request with the same subscription and its current state', async () => {
      nextRemote({ status: 'incomplete', latest_invoice: openInvoice });
      const first = await subscribe();
      expect(await subscribe()).toMatchObject({ subscription: { id: first.subscription.id }, subscriptionAction: 'unchanged', paymentIntentClientSecret: 'secret' });
      Object.assign(remote.get('sub_new'), { status: 'active', latest_invoice: paidInvoice });
      expect(await subscribe()).toMatchObject({ subscription: { status: 'ACTIVE' }, paymentIntentClientSecret: null, paymentIntentStatus: 'succeeded' });
      expect(mockStripe.createSubscription).toHaveBeenCalledTimes(1);
    });

    it.each([['plan', () => subscribe('r1', year)], ['card', () => subscribe('r1', month, 'pm_2')]])('refuses a used request ID for another %s', async (_name, again) => {
      await subscribe();
      const error = await again().catch((caught) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.publicCode).toBe('REQUEST_ENDED');
      expect(remote.size).toBe(1);
    });

    it.each([['the same', 'r1', 'month'], ['another', 'r2', 'month'], ['another plan in another', 'r2', 'year']])('refuses %s request while one is running', async (_name, requestId, planId) => {
      await addRequest();
      const error = await subscribe(requestId, planId === 'year' ? year : month).catch((caught) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.publicCode).toBe('REQUEST_IN_PROGRESS');
      expect(remote.size).toBe(0);
    });

    it('gives up on a request that has been running for too long', async () => {
      await addRequest({ requestId: 'old', updatedAt: new Date(Date.now() - 16 * 60_000) });
      await expect(subscribe('r2')).resolves.toMatchObject({ subscriptionAction: 'created' });
      expect((await db.stripeSubscriptionRequest.findFirst({ where: { requestId: 'old' } })).status).toBe('FAILED');
    });

    it('lets only one of two retries of a failed request continue', async () => {
      await addRequest({ status: 'FAILED' });
      jest.spyOn(db.stripeSubscriptionRequest, 'updateMany').mockResolvedValue({ count: 0 });
      await expect(subscribe()).rejects.toMatchObject({ publicCode: 'REQUEST_IN_PROGRESS' });
      expect(remote.size).toBe(0);
    });

    it('asks to wait when a finished request has no stored subscription yet', async () => {
      await addRequest({ status: 'PROCESSED', stripeSubscriptionId: 'sub_1' });
      await expect(subscribe()).rejects.toMatchObject({ publicCode: 'REQUEST_IN_PROGRESS' });
      const { id } = await addLocal();
      addRemote();
      await expect(subscribe()).resolves.toMatchObject({ subscription: { id }, subscriptionAction: 'unchanged' });
    });
  });

  describe('failures', () => {
    it('keeps the error, marks the request as failed, and lets the same request try again', async () => {
      const cause = new Error('Your card was declined');
      mockStripe.createSubscription.mockRejectedValueOnce(cause);
      await expect(subscribe()).rejects.toBe(cause);
      expect(await request()).toMatchObject({ status: 'FAILED', errorMessage: 'Your card was declined' });
      await expect(subscribe()).resolves.toMatchObject({ subscriptionAction: 'created' });
      const keys = mockStripe.createSubscription.mock.calls.map(([, , , options]) => options.idempotencyKey);
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
    });

    it('keeps the original error when the request cannot be updated either', async () => {
      const cause = new Error('Stripe is down');
      mockStripe.createSubscription.mockRejectedValue(cause);
      jest.spyOn(db.stripeSubscriptionRequest, 'update').mockRejectedValue(new Error('database is down'));
      await expect(subscribe()).rejects.toBe(cause);
    });

    it('continues with the subscription it already created when storing it failed', async () => {
      jest.spyOn(db.subscription, 'create').mockRejectedValueOnce(new Error('database is down'));
      await expect(subscribe()).rejects.toThrow('database is down');
      expect(await request()).toMatchObject({ status: 'FAILED', stripeSubscriptionId: 'sub_new_0' });

      await expect(subscribe()).resolves.toMatchObject({ subscription: { stripeSubscriptionId: 'sub_new_0' }, subscriptionAction: 'created' });
      expect(mockStripe.createSubscription).toHaveBeenCalledTimes(1);
      expect(await transactions()).toHaveLength(1);
    });

    it('does not revive a request whose subscription has ended', async () => {
      await addRequest({ status: 'FAILED', stripeSubscriptionId: 'sub_1' });
      addRemote({ status: 'incomplete_expired' });
      await expect(subscribe()).rejects.toMatchObject({ publicCode: 'REQUEST_ENDED' });
      expect(await subscriptions()).toEqual([]);
    });

    it('creates nothing while the existing subscription cannot be read from Stripe', async () => {
      await addLocal();
      mockStripe.retrieveSubscription.mockRejectedValue(new Error('Stripe is down'));
      await expect(subscribe()).rejects.toThrow('Stripe is down');
      expect(mockStripe.createSubscription).not.toHaveBeenCalled();
    });
  });

  describe('with an existing subscription', () => {
    it.each([
      ['active', paidInvoice, null],
      ['past_due', openInvoice, 'secret'],
      ['incomplete', openInvoice, 'secret'],
    ])('returns an %s subscription to the same plan', async (status, latest_invoice, paymentIntentClientSecret) => {
      const { id } = await addLocal();
      addRemote({ status, latest_invoice });
      expect(await subscribe('r1', month, 'pm_2')).toMatchObject({ subscription: { id }, subscriptionAction: 'unchanged', paymentIntentClientSecret });
      // Nothing is due on a running subscription, so its card stays.
      expect(mockStripe.setSubscriptionPaymentMethod.mock.calls)
        .toEqual(status === 'active' ? [] : [[expect.objectContaining({ id: 'user' }), 'sub_1', 'pm_2']]);
      expect(mockStripe.createSubscription).not.toHaveBeenCalled();
    });

    it('undoes a pending cancellation with the chosen card', async () => {
      const { id } = await addLocal({ status: 'CANCELED', canceledAt: new Date() });
      addRemote({ cancel_at_period_end: true });
      expect(await subscribe('r1', month, 'pm_2')).toMatchObject({ subscription: { id, status: 'ACTIVE', canceledAt: null }, subscriptionAction: 'reactivated' });
      expect(mockStripe.reactivateSubscription).toHaveBeenCalledWith('sub_1', 'pm_2');
      expect(mockStripe.createSubscription).not.toHaveBeenCalled();
    });

    it.each([['has ended at Stripe', true], ['is unknown to Stripe', false]])('starts a new one when the old one %s', async (_name, isKnown) => {
      await addLocal();
      if (isKnown) addRemote({ status: 'canceled' });
      expect(await subscribe()).toMatchObject({ subscriptionAction: 'created' });
      expect((await subscriptions()).map((row: any) => row.status)).toEqual(['EXPIRED', 'ACTIVE']);
    });

    it.each([['running', {}], ['cancelled', { cancel_at_period_end: true }]])('moves a %s subscription to another plan instead of adding one', async (_name, data) => {
      const { id } = await addLocal();
      addRemote(data);
      expect(await subscribe('r1', year)).toMatchObject({ subscription: { id, planId: 'year', status: 'ACTIVE' }, subscriptionAction: 'plan_changed' });
      expect([remote.size, (await subscriptions()).length]).toEqual([1, 1]);
    });

    it('replaces a never paid subscription to another plan', async () => {
      await addLocal({ status: 'PAST_DUE' });
      addRemote({ status: 'incomplete', latest_invoice: openInvoice });
      expect(await subscribe('r1', year)).toMatchObject({ subscription: { planId: 'year' }, subscriptionAction: 'created' });
      expect(remote.get('sub_1').status).toBe('canceled');
      expect((await subscriptions()).map((row: any) => row.status)).toEqual(['EXPIRED', 'ACTIVE']);
    });

    it('does not switch plans while a payment is overdue', async () => {
      await addLocal();
      addRemote({ status: 'past_due', latest_invoice: openInvoice });
      await expect(subscribe('r1', year)).rejects.toBeInstanceOf(ConflictError);
      expect(mockStripe.changeSubscriptionPrice).not.toHaveBeenCalled();
    });

    it.each(['APPLE', 'GOOGLE'])('refuses to bill next to a running %s subscription', async (provider) => {
      const { id } = await addLocal({ provider, stripeSubscriptionId: null });
      await expect(subscribe()).rejects.toBeInstanceOf(ConflictError);
      expect(remote.size).toBe(0);
      await db.subscription.update({ where: { id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
      await expect(subscribe()).resolves.toMatchObject({ subscriptionAction: 'created' });
    });

    describe('that another request stored in the meantime', () => {
      beforeEach(() => mockStripe.createSubscription.mockImplementationOnce(async (_customer, price, _card, options) => {
        await addLocal({ stripeSubscriptionId: 'sub_other' });
        return addRemote({ id: 'sub_new', price, metadata: options.metadata });
      }));

      it('cancels the duplicate at Stripe', async () => {
        addRemote({ id: 'sub_other' });
        await expect(subscribe()).rejects.toBeInstanceOf(ConflictError);
        expect(remote.get('sub_new').status).toBe('canceled');
        expect(await subscriptions()).toEqual([expect.objectContaining({ stripeSubscriptionId: 'sub_other', status: 'ACTIVE' })]);
        expect(track).not.toHaveBeenCalled();
      });

      it('reports it when the duplicate cannot be cancelled', async () => {
        addRemote({ id: 'sub_other' });
        mockStripe.cancelSubscriptionImmediately.mockRejectedValue(new Error('Stripe is down'));
        await expect(subscribe()).rejects.toThrow('Stripe is down');
        expect(await request()).toMatchObject({ status: 'FAILED', stripeSubscriptionId: 'sub_new' });
      });

      it('keeps the new one when the other has already ended', async () => {
        addRemote({ id: 'sub_other', status: 'canceled' });
        await expect(subscribe()).resolves.toMatchObject({ subscription: { stripeSubscriptionId: 'sub_new' }, subscriptionAction: 'created' });
      });
    });
  });
});

describe('listEntitledSubscriptions', () => {
  it('returns only what gives access, after asking Stripe', async () => {
    await addLocal({ id: 'renewed', currentPeriodEnd: new Date(Date.now() - DAY) });
    addRemote();
    await addLocal({ id: 'ended', planId: 'year', stripeSubscriptionId: 'sub_2' });
    addRemote({ id: 'sub_2', price: 'price_year', status: 'canceled' });
    await addLocal({ id: 'store', provider: 'APPLE', stripeSubscriptionId: null });
    await addLocal({ id: 'lapsed', provider: 'GOOGLE', stripeSubscriptionId: null, currentPeriodEnd: new Date(Date.now() - 1000) });
    await addLocal({ id: 'foreign', userId: 'other', provider: 'APPLE', stripeSubscriptionId: null });
    const ids = (await service.listEntitledSubscriptions('user')).map((row) => row.id);
    expect(ids.sort()).toEqual(['renewed', 'store']);
  });

  it('answers from the stored state while Stripe is down', async () => {
    await addLocal({ id: 'local' });
    mockStripe.retrieveSubscription.mockRejectedValue('offline');
    expect(await service.listEntitledSubscriptions('user')).toEqual([expect.objectContaining({ id: 'local', plan: expect.objectContaining({ id: 'month' }) })]);
  });
});

describe('cancelSubscription', () => {
  it('lets a paid subscription run until the end of the period', async () => {
    const subscription = await addLocal();
    addRemote();
    const result = await service.cancelSubscription(subscription);
    expect([result.status, isEntitledSubscription(result)]).toEqual(['CANCELED', true]);
    expect(remote.get('sub_1')).toMatchObject({ status: 'active', cancel_at_period_end: true });
  });

  it('ends an unpaid subscription at once, so the card is not charged later', async () => {
    const subscription = await addLocal({ status: 'PAST_DUE' });
    addRemote({ status: 'past_due', latest_invoice: openInvoice });
    expect((await service.cancelSubscription(subscription)).status).toBe('EXPIRED');
    expect(remote.get('sub_1').status).toBe('canceled');
  });

  it('closes the local row when Stripe no longer knows the subscription', async () => {
    expect((await service.cancelSubscription(await addLocal())).status).toBe('EXPIRED');
  });

  it('does not report a cancellation that Stripe refused', async () => {
    const subscription = await addLocal();
    addRemote();
    mockStripe.cancelSubscription.mockRejectedValue(new Error('Stripe is down'));
    await expect(service.cancelSubscription(subscription)).rejects.toThrow('Stripe is down');
    expect((await subscriptions())[0].status).toBe('ACTIVE');
  });

  it('cancels a subscription granted by an admin locally', async () => {
    const subscription = await addLocal({ provider: 'ADMIN', stripeSubscriptionId: null });
    expect(await service.cancelSubscription(subscription)).toMatchObject({ status: 'CANCELED', canceledAt: expect.any(Date) });
  });
});

describe.each(['APPLE', 'GOOGLE'] as const)('store subscriptions: %s', (provider) => {
  const start = new Date(Date.now() - DAY);
  const end = new Date(Date.now() + 29 * DAY);
  const reference = provider === 'APPLE' ? 'appleTransactionId' : 'googleOrderId';
  const orderEvidence = { amountCents: 999, currency: 'USD' };
  const store = ({ as = user, plan = month, id = 'store-id', expires = end, begins = start as Date | null, charge = 'charge-1' } = {}) => (provider === 'APPLE'
    ? service.createOrUpdateAppleSubscription(as, plan, id, expires, begins, charge, { orderEvidence })
    : service.createOrUpdateGoogleSubscription(as, plan, id, charge, expires, false, undefined, begins, { orderEvidence }));

  it('stores a new subscription with its charge and reports the purchase', async () => {
    await store();
    expect(await subscriptions()).toEqual([expect.objectContaining({
      userId: 'user', planId: 'month', provider, status: 'ACTIVE', currentPeriodStart: start, currentPeriodEnd: end, attribution: { utmSource: 'newsletter' },
    })]);
    expect(await transactions()).toEqual([expect.objectContaining({ type: 'CHARGE', status: 'SUCCEEDED', amountCents: 999, [reference]: 'charge-1' })]);
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ provider: `${provider.toLowerCase()}_iap`, insertId: expect.stringContaining('charge-1') }));
  });

  it('counts a repeated transaction once and a renewal again', async () => {
    await store();
    await store();
    expect(track).toHaveBeenCalledTimes(1);
    await store({ begins: end, expires: new Date(end.getTime() + 30 * DAY), charge: 'charge-2' });
    expect([(await subscriptions()).length, (await transactions()).length, track.mock.calls.length]).toEqual([1, 2, 2]);
  });

  it('stores an ended purchase without access and does not report a purchase', async () => {
    const subscription = await store({ expires: new Date(Date.now() - 1000), begins: new Date(Date.now() - 30 * DAY) });
    expect(subscription.status).toBe('EXPIRED');
    expect(track).not.toHaveBeenCalled();
  });

  it('refuses a purchase that belongs to another account, and changes nothing', async () => {
    await store();
    const other = await db.user.findUnique({ where: { id: 'other' } });
    await expect(store({ as: other, charge: 'charge-2', expires: new Date(end.getTime() + DAY) })).rejects.toThrow('Subscription belongs to another user');
    expect(await subscriptions()).toEqual([expect.objectContaining({ userId: 'user', currentPeriodEnd: end })]);
    expect(await transactions()).toHaveLength(1);
  });

  it('keeps the attribution of the first purchase', async () => {
    await store();
    user = await db.user.update({ where: { id: user.id }, data: { attribution: { utmSource: 'later' } } });
    await store({ charge: 'charge-2' });
    expect((await subscriptions())[0].attribution).toEqual({ utmSource: 'newsletter' });
  });

  it('derives the start from the plan when the store does not name it', async () => {
    const expires = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 15));
    const subscription = await store({ plan: year, begins: null, expires });
    expect(subscription.currentPeriodStart).toEqual(new Date(Date.UTC(expires.getUTCFullYear() - 1, 0, 15)));
  });

  it('applies the purchase when another request stored it first', async () => {
    const run = db.$transaction;
    jest.spyOn(db, '$transaction').mockImplementationOnce(async () => {
      await run(async () => store());
      throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    });
    await store();
    expect([(await subscriptions()).length, (await transactions()).length, track.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it('passes on other database errors', async () => {
    jest.spyOn(db, '$transaction').mockRejectedValue(new Error('database is down'));
    await expect(store()).rejects.toThrow('database is down');
    expect(track).not.toHaveBeenCalled();
  });
});

describe('Google purchases', () => {
  const end = new Date(Date.now() + 29 * DAY);
  const store = (options: any = {}, { orderId = 'GPA.1', cancelled = false, expires = end } = {}) =>
    service.createOrUpdateGoogleSubscription(user, month, 'token', orderId, expires, cancelled, undefined, new Date(Date.now() - DAY), options);

  it('does not count a payment that is still pending, and counts it once it is paid', async () => {
    expect((await store({ paymentPending: true })).status).toBe('PAST_DUE');
    expect([await transactions(), track.mock.calls]).toEqual([[], []]);
    expect((await store({ orderEvidence: { amountCents: 999, currency: 'USD' } })).status).toBe('ACTIVE');
    expect([(await transactions()).length, track.mock.calls.length]).toEqual([1, 1]);
  });

  it('does not record a charge without an order ID, because it could not be recognised again', async () => {
    expect((await store({}, { orderId: '  ' })).status).toBe('ACTIVE');
    expect(await transactions()).toEqual([]);
  });

  it('keeps the refunded current order revoked when a refresh omits the order ID', async () => {
    const subscription = await store();
    await db.transaction.create({ data: {
      userId: user.id, subscriptionId: subscription.id, provider: 'GOOGLE', type: 'REFUND',
      status: 'SUCCEEDED', googleOrderId: 'GPA.1', amountCents: 999, currency: 'USD',
    } });

    expect(await store({}, { orderId: '' })).toMatchObject({ status: 'EXPIRED', googleCurrentOrderId: 'GPA.1' });
    expect(await store({ paymentPending: true }, { orderId: 'GPA.2' }))
      .toMatchObject({ status: 'EXPIRED', googleCurrentOrderId: 'GPA.1' });
    expect(await store({}, { orderId: 'GPA.2' })).toMatchObject({ status: 'ACTIVE', googleCurrentOrderId: 'GPA.2' });
  });

  it('keeps the first cancellation time and clears it on a restart', async () => {
    const { canceledAt } = await store({}, { cancelled: true });
    expect(canceledAt).toEqual(expect.any(Date));
    expect(await store({}, { cancelled: true })).toMatchObject({ status: 'CANCELED', canceledAt });
    expect(await store()).toMatchObject({ status: 'ACTIVE', canceledAt: null });
  });

  it('ignores a read that is older than the stored one', async () => {
    await store({ readAt: new Date() });
    await store({ readAt: new Date(Date.now() - 60_000) }, { cancelled: true, expires: new Date(Date.now() - 1000) });
    expect(await subscriptions()).toEqual([expect.objectContaining({ status: 'ACTIVE', currentPeriodEnd: end })]);
  });
});
