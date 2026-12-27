import {
  cancelSubscription,
  createStripeSubscription,
  getSubscriptionDetail,
  getSubscriptionPlans,
  getUserSubscriptions,
  syncIAPSubscriptions,
} from '../../controllers/subscriptionsController';
import prisma from '../../lib/database';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { IAPReceiptValidator } from '../../services/iapReceiptValidator';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { SubscriptionService } from '../../services/subscriptionService';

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

jest.mock('../../lib/database', () => ({ __esModule: true, default: mockDatabase() }));
jest.mock('../../services/userAnalyticsService', () => ({
  ...jest.requireActual('../../services/userAnalyticsService'),
  trackPurchaseCompleted: jest.fn(),
}));

const db = prisma as any;
const DAY = 86_400_000;
const originalPackageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;

let user: any;
const call = async (handler: any, { body = {}, params = {} }: any = {}) => {
  const res: any = { statusCode: 200 };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (data: any) => { res.body = data; return res; };
  await handler({ user, body, params }, res);
  return res;
};
const addSubscription = (data: any = {}) => db.subscription.create({
  data: { id: 'local', userId: 'user', planId: 'month', provider: 'APPLE', status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + DAY), ...data },
});

beforeEach(async () => {
  db.reset();
  delete process.env.GOOGLE_PLAY_PACKAGE_NAME;
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  user = await db.user.create({ data: { id: 'user', credits: 0, attribution: null, analyticsConsent: true, marketingConsent: false } });
  await db.user.create({ data: { id: 'other', credits: 0 } });
  await db.subscriptionPlan.create({ data: { id: 'year', name: 'Annual', priceCents: 9900, currency: 'USD', interval: 'YEAR', stripePriceId: 'price_year' } });
  await db.subscriptionPlan.create({ data: { id: 'month', name: 'Monthly', priceCents: 999, currency: 'USD', interval: 'MONTH', stripePriceId: 'price_month', appleProductId: 'apple.month', googleProductId: 'google.month' } });
  await db.product.create({ data: { id: 'credits', name: 'Credits', value: 10, priceCents: 500, currency: 'USD', appleProductId: 'credits', googleProductId: 'credits', isConsumable: true } });
});
afterEach(() => {
  jest.restoreAllMocks();
  if (originalPackageName === undefined) delete process.env.GOOGLE_PLAY_PACKAGE_NAME;
  else process.env.GOOGLE_PLAY_PACKAGE_NAME = originalPackageName;
});

describe('reading', () => {
  it('lists the plans by price', async () => {
    expect((await call(getSubscriptionPlans)).body.map((plan: any) => plan.id)).toEqual(['month', 'year']);
  });

  it('lists only entitled subscriptions of the user, marked as such', async () => {
    await addSubscription();
    await addSubscription({ id: 'refunded', status: 'EXPIRED' });
    await addSubscription({ id: 'lapsed', currentPeriodEnd: new Date(Date.now() - 1000) });
    await addSubscription({ id: 'foreign', userId: 'other' });
    expect((await call(getUserSubscriptions)).body).toEqual([
      expect.objectContaining({ id: 'local', isEntitled: true, plan: expect.objectContaining({ id: 'month' }) }),
    ]);
  });

  it('shows an ended subscription in detail, without access', async () => {
    await addSubscription({ status: 'EXPIRED' });
    expect((await call(getSubscriptionDetail, { params: { subscriptionId: 'local' } })).body)
      .toMatchObject({ id: 'local', isEntitled: false, plan: { id: 'month' } });
  });

  it.each(['foreign', 'missing'])('hides a %s subscription', async (subscriptionId) => {
    await addSubscription({ id: 'foreign', userId: 'other' });
    await expect(call(getSubscriptionDetail, { params: { subscriptionId } })).rejects.toThrow(NotFoundError);
  });
});

describe('createStripeSubscription', () => {
  const body = { planId: 'month', paymentMethodId: ' pm_1 ', requestId: 'r1' };
  let create: jest.SpyInstance;
  beforeEach(async () => {
    await db.paymentMethod.create({ data: { userId: 'user', stripePaymentMethodId: 'pm_1' } });
    await db.paymentMethod.create({ data: { userId: 'other', stripePaymentMethodId: 'pm_other' } });
    create = jest.spyOn(SubscriptionService.prototype, 'createStripeSubscription').mockImplementation(async () => ({
      subscription: await addSubscription({ provider: 'STRIPE', status: 'PAST_DUE', currentPeriodEnd: new Date() }),
      paymentIntentClientSecret: 'secret',
      paymentIntentStatus: null,
      subscriptionAction: 'created',
    }));
  });

  it('returns the stored subscription, its access and the payment step', async () => {
    const response = await call(createStripeSubscription, { body });
    expect(response.statusCode).toBe(201);
    expect(response.body).toEqual({
      subscription: expect.objectContaining({ id: 'local', isEntitled: false, plan: expect.objectContaining({ id: 'month' }) }),
      paymentIntentClientSecret: 'secret',
      paymentIntentStatus: null,
      subscriptionAction: 'created',
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ id: 'user' }), expect.objectContaining({ id: 'month' }), 'pm_1', 'r1', { revision: undefined });
  });

  it('saves the attribution before it subscribes', async () => {
    await call(createStripeSubscription, { body: { ...body, attribution: { utmSource: 'newsletter' } } });
    expect((await db.user.findUnique({ where: { id: 'user' } })).attribution).toEqual({ utmSource: 'newsletter' });
    expect(create.mock.calls[0][0].attribution).toEqual({ utmSource: 'newsletter' });
  });

  it.each([
    ['a blank card', { paymentMethodId: '   ' }, BadRequestError],
    ['a card that is not text', { paymentMethodId: 123 }, BadRequestError],
    ['a card of another user', { paymentMethodId: 'pm_other' }, BadRequestError],
    ['an unknown plan', { planId: 'unknown' }, NotFoundError],
  ])('refuses %s', async (_name, over, error) => {
    await expect(call(createStripeSubscription, { body: { ...body, ...over } })).rejects.toThrow(error);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['a declined card is a 402', { type: 'StripeCardError', statusCode: 402 }, 402],
    ['a Stripe outage is a 503', { type: 'StripeConnectionError' }, 503],
    ['a wrong Stripe key does not log the customer out', { type: 'StripeAuthenticationError', statusCode: 401 }, 503],
    ['an unexpected error is not reported as bad input', {}, undefined],
  ])('%s', async (_name, details, statusCode) => {
    create.mockRejectedValue(Object.assign(new Error('failed'), details));
    const error = await call(createStripeSubscription, { body }).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error.statusCode).toBe(statusCode);
  });

  it('passes a conflict on unchanged', async () => {
    const conflict = new ConflictError('already processing', 'REQUEST_IN_PROGRESS');
    create.mockRejectedValue(conflict);
    await expect(call(createStripeSubscription, { body })).rejects.toBe(conflict);
  });
});

describe('cancelSubscription', () => {
  const cancel = () => call(cancelSubscription, { body: { subscriptionId: 'local' } });
  let service: jest.SpyInstance;
  beforeEach(() => {
    service = jest.spyOn(SubscriptionService.prototype, 'cancelSubscription').mockImplementation(({ id }) =>
      db.subscription.update({ where: { id }, data: { status: 'CANCELED' } }));
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE'])('cancels a %s Stripe subscription', async (status) => {
    await addSubscription({ provider: 'STRIPE', status });
    expect((await cancel()).body).toMatchObject({ id: 'local', status: 'CANCELED', isEntitled: true, plan: { id: 'month' } });
  });

  it.each(['APPLE', 'GOOGLE'])('refers the user to the store for %s', async (provider) => {
    await addSubscription({ provider });
    await expect(cancel()).rejects.toThrow(BadRequestError);
    expect(service).not.toHaveBeenCalled();
  });

  it.each([['of another user', { userId: 'other' }], ['that has ended', { status: 'EXPIRED' }]])('does not find a subscription %s', async (_name, data) => {
    await addSubscription({ provider: 'STRIPE', ...data });
    await expect(cancel()).rejects.toThrow(NotFoundError);
    expect(service).not.toHaveBeenCalled();
  });

  it('reports a Stripe outage as 503', async () => {
    await addSubscription({ provider: 'STRIPE' });
    service.mockRejectedValue(Object.assign(new Error('offline'), { type: 'StripeConnectionError' }));
    await expect(cancel()).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('syncIAPSubscriptions', () => {
  const future = new Date(Date.now() + 20 * DAY);
  type Kind = 'appleSubscriptions' | 'appleProducts' | 'googleSubscriptions' | 'googleProducts';
  const kinds: Kind[] = ['appleSubscriptions', 'appleProducts', 'googleSubscriptions', 'googleProducts'];
  const isApple = (kind: Kind) => kind.startsWith('apple');
  const isSubscription = (kind: Kind) => kind.endsWith('Subscriptions');

  /** What the store says about every purchase in the test. */
  let answer: any;
  let validators: jest.SpyInstance[];
  let finalize: jest.SpyInstance;
  beforeEach(() => {
    answer = {};
    const { prototype } = IAPReceiptValidator;
    validators = [
      jest.spyOn(prototype, 'validateAppleReceipt').mockImplementation(async () => answer),
      jest.spyOn(prototype, 'validateAppleReceiptForOneTimePurchase').mockImplementation(async () => answer),
      jest.spyOn(prototype, 'validateGoogleReceipt').mockImplementation(async () => answer),
    ];
    finalize = jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase').mockResolvedValue({ acknowledged: true, consumed: true });
  });

  const owned = (kind: Kind, owner?: string) => (isApple(kind) ? { appAccountToken: owner } : { obfuscatedExternalAccountId: owner });
  const valid = (kind: Kind, over: any = {}) => ({
    status: 'valid',
    ...(isApple(kind)
      ? { productId: isSubscription(kind) ? 'apple.month' : 'credits', transactionId: 't1', originalTransactionId: isSubscription(kind) ? 'o1' : 't1' }
      : { orderId: 'GPA.1' }),
    ...(isSubscription(kind) ? { expiresDate: future } : {}),
    ...owned(kind, 'user'),
    ...over,
  });
  const sync = async (kind: Kind, item: any = {}) => {
    const base = isApple(kind)
      ? { transactionId: 't1' }
      : { purchaseToken: 'token', productId: isSubscription(kind) ? 'google.month' : 'credits', packageName: 'com.example.app' };
    const { body } = await call(syncIAPSubscriptions, { body: { [kind]: [{ ...base, ...item }] } });
    return body;
  };
  /** Stores the same purchase for somebody else, or for the user. */
  const store = (kind: Kind, userId: string) => (isSubscription(kind)
    ? addSubscription({ userId, ...(isApple(kind) ? { appleOriginalTransactionId: 'o1' } : { provider: 'GOOGLE', googlePurchaseToken: 'token' }) })
    : db.oneTimePurchase.create({ data: { userId, productId: 'credits', status: 'SUCCEEDED', amountCents: 500, currency: 'USD', ...(isApple(kind) ? { provider: 'APPLE', appleTransactionId: 't1' } : { provider: 'GOOGLE', iapReceiptData: 'token' }) } }));
  const processed = (body: any) => [...body.iapSync.appleTransactionIds, ...body.iapSync.googlePurchaseTokens];
  const stored = async () => [...await db.subscription.findMany(), ...await db.oneTimePurchase.findMany()];
  const failure = (kind: Kind, code: string, retryable: boolean) => ({
    provider: isApple(kind) ? 'APPLE' : 'GOOGLE',
    kind: isSubscription(kind) ? 'subscription' : 'product',
    reference: isApple(kind) ? 't1' : 'token',
    code,
    retryable,
  });

  describe.each(kinds)('%s', (kind) => {
    it('delivers a purchase of the user and confirms it to the client', async () => {
      answer = valid(kind);
      const body = await sync(kind);
      expect(body.iapSync.failures).toEqual([]);
      expect(processed(body)).toEqual([isApple(kind) ? 't1' : 'token']);
      expect(await stored()).toEqual([expect.objectContaining({ userId: 'user', provider: isApple(kind) ? 'APPLE' : 'GOOGLE' })]);
      expect(body.subscriptions).toEqual(isSubscription(kind) ? [expect.objectContaining({ isEntitled: true, currentPeriodEnd: future })] : []);
      expect((await db.user.findUnique({ where: { id: 'user' } })).credits).toBe(isSubscription(kind) ? 0 : 10);
    });

    it.each([
      ['the store names another account', 'other', undefined],
      ['nobody proves who bought it', undefined, undefined],
      ['it is stored for another account', undefined, 'other'],
      ['it is stored for another account, whatever the store says', 'user', 'other'],
    ])('refuses it when %s', async (_name, verifiedOwner, storedOwner) => {
      answer = valid(kind, owned(kind, verifiedOwner));
      if (storedOwner) await store(kind, storedOwner);
      const before = await stored();
      const body = await sync(kind);
      expect(body.iapSync.failures).toEqual([failure(kind, 'NOT_OWNED', false)]);
      expect(processed(body)).toEqual([]);
      expect(await stored()).toEqual(before);
      expect((await db.user.findUnique({ where: { id: 'user' } })).credits).toBe(0);
    });

    it('accepts one without a named account when it is already stored for the user', async () => {
      answer = valid(kind, owned(kind, undefined));
      await store(kind, 'user');
      expect((await sync(kind)).iapSync.failures).toEqual([]);
      expect(await stored()).toHaveLength(1);
    });

    it.each([
      ['the store cannot be asked', { status: 'error', message: 'unavailable' }, 'VALIDATION_FAILED', true],
      ['the payment is pending', { status: 'invalid', paymentPending: true }, 'VALIDATION_FAILED', true],
      ['the store took it back', { status: 'invalid' }, 'INVALID', false],
    ])('reports it when %s', async (_name, result, code, retryable) => {
      answer = { ...valid(kind), ...result };
      const body = await sync(kind);
      expect(body.iapSync).toEqual({ appleTransactionIds: [], googlePurchaseTokens: [], failures: [failure(kind, code, retryable)] });
      expect(await stored()).toEqual([]);
    });

    it('lets the client try again after an unexpected error', async () => {
      answer = valid(kind);
      jest.spyOn(db, '$transaction').mockRejectedValue(new Error('database is down'));
      const body = await sync(kind);
      expect(body.iapSync.failures).toEqual([failure(kind, 'PROCESSING_FAILED', true)]);
      expect(processed(body)).toEqual([]);
    });
  });

  it.each(['appleSubscriptions', 'googleSubscriptions'] as const)('%s: needs a known plan and an end date', async (kind) => {
    answer = valid(kind, { expiresDate: undefined });
    expect((await sync(kind)).iapSync.failures).toEqual([failure(kind, 'PROCESSING_FAILED', true)]);
    answer = valid(kind, isApple(kind) ? { productId: 'unknown' } : {});
    expect((await sync(kind, { productId: 'unknown' })).iapSync.failures).toEqual([failure(kind, 'PROCESSING_FAILED', true)]);
    expect(await stored()).toEqual([]);
  });

  it.each(['appleSubscriptions', 'googleSubscriptions'] as const)('%s: stores an ended subscription without access', async (kind) => {
    answer = valid(kind, { status: 'expired', expiresDate: new Date(Date.now() - 1000) });
    const body = await sync(kind);
    expect([body.iapSync.failures, body.subscriptions]).toEqual([[], []]);
    expect(await stored()).toEqual([expect.objectContaining({ status: 'EXPIRED' })]);
  });

  describe('Apple details', () => {
    it('trims what the client sends and uses it where Apple left something out', async () => {
      answer = { status: 'valid', appAccountToken: 'user', expiresDate: future };
      const body = await sync('appleSubscriptions', { transactionId: ' t1 ', originalTransactionId: ' o1 ', productId: ' apple.month ', appAccountToken: '  ' });
      expect(validators[0]).toHaveBeenCalledWith({ transactionId: 't1', originalTransactionId: 'o1', productId: 'apple.month', appAccountToken: undefined });
      expect(processed(body)).toEqual(['t1']);
      expect(await stored()).toEqual([expect.objectContaining({ appleOriginalTransactionId: 'o1', planId: 'month' })]);
    });

    it('believes Apple, not the client, about the product and the account', async () => {
      answer = valid('appleProducts', { productId: 'unknown' });
      expect((await sync('appleProducts', { productId: 'credits' })).iapSync.failures).toEqual([failure('appleProducts', 'PROCESSING_FAILED', true)]);
      answer = valid('appleProducts', { appAccountToken: 'other' });
      expect((await sync('appleProducts', { appAccountToken: 'user' })).iapSync.failures).toEqual([failure('appleProducts', 'NOT_OWNED', false)]);
    });
  });

  describe('Google package name', () => {
    it('uses the configured app, whatever the client claims', async () => {
      process.env.GOOGLE_PLAY_PACKAGE_NAME = 'com.configured.app';
      answer = valid('googleProducts');
      await sync('googleProducts');
      expect(validators[2]).toHaveBeenCalledWith({ purchaseToken: 'token', productId: 'credits', packageName: 'com.configured.app' });
      expect(finalize).toHaveBeenCalledWith('com.configured.app', 'credits', 'token', true);
    });

    it.each(['googleSubscriptions', 'googleProducts'] as const)('%s: keeps the purchase retryable when no app is known', async (kind) => {
      expect((await sync(kind, { packageName: undefined })).iapSync.failures).toEqual([failure(kind, 'PROCESSING_FAILED', true)]);
      expect(validators[2]).not.toHaveBeenCalled();
    });
  });

  it('delivers the other purchases when one fails, and names every transaction once', async () => {
    validators[0].mockResolvedValueOnce({ status: 'error' });
    answer = valid('appleSubscriptions');
    const { body } = await call(syncIAPSubscriptions, { body: { appleSubscriptions: [{ transactionId: 'bad' }, { transactionId: 't1' }, { transactionId: 't1' }] } });
    expect(body.iapSync.appleTransactionIds).toEqual(['t1']);
    expect(body.iapSync.failures).toEqual([expect.objectContaining({ reference: 'bad', retryable: true })]);
    expect(body.subscriptions).toHaveLength(1);
  });

  it('does not end subscriptions that the client left out', async () => {
    await addSubscription({ appleOriginalTransactionId: 'not-sent' });
    const { body } = await call(syncIAPSubscriptions, { body: { isFullSync: true } });
    expect(body.subscriptions).toEqual([expect.objectContaining({ id: 'local', status: 'ACTIVE', isEntitled: true })]);
    expect(body.iapSync).toEqual({ appleTransactionIds: [], googlePurchaseTokens: [], failures: [] });
  });

  it('saves the attribution first, so the purchase carries it', async () => {
    answer = valid('appleSubscriptions');
    await call(syncIAPSubscriptions, { body: { attribution: { utmSource: 'newsletter' }, appleSubscriptions: [{ transactionId: 't1' }] } });
    expect((await stored())[0].attribution).toEqual({ utmSource: 'newsletter' });
  });
});
