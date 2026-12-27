import prisma from '../../../lib/database';
import { IapSubscriptionService } from '../../../services/iapSubscriptionService';
import { isEntitledSubscription } from '../../../services/subscription/entitlement';
import { GoogleWebhookHandler } from '../../../services/webhookHandlers/googleWebhookHandlers';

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

jest.mock('../../../lib/database', () => ({ __esModule: true, default: mockDatabase() }));
jest.mock('../../../services/userAnalyticsService', () => ({
  ...jest.requireActual('../../../services/userAnalyticsService'),
  trackPurchaseCompleted: jest.fn(),
}));

const db = prisma as any;
const DAY = 86_400_000;
const now = Date.now();

let verify: jest.SpyInstance;
let finalize: jest.SpyInstance;
let messageId = 0;

const handle = (data: any, id?: string) => {
  messageId += 1;
  return new GoogleWebhookHandler().handleNotification({ packageName: 'com.example.app', ...data }, id ?? `message-${messageId}`);
};
const notify = (notificationType: unknown, data: any = {}) => handle({
  subscriptionNotification: { notificationType, purchaseToken: 'token', subscriptionId: 'month', ...data },
});
const voided = (data: any) => handle({ voidedPurchaseNotification: { refundType: 1, ...data } });
const oneTime = (data: any = {}) => handle({
  oneTimeProductNotification: { notificationType: 1, purchaseToken: 'token', sku: 'credits', ...data },
});
/** What Google answers when the subscription is fetched. */
const googleSays = (data: any = {}) => verify.mockResolvedValue({
  kind: 'androidpublisher#subscriptionPurchase',
  obfuscatedExternalAccountId: 'user',
  orderId: 'GPA.1',
  startTimeMillis: String(now - DAY),
  expiryTimeMillis: String(now + 29 * DAY),
  paymentState: 1,
  ...data,
});
const googleSaysProduct = (data: any = {}) => verify.mockResolvedValue({
  kind: 'androidpublisher#productPurchase', obfuscatedExternalAccountId: 'user', orderId: 'GPA.9', purchaseState: 0, ...data,
});

const addSubscription = (data: any = {}) => db.subscription.create({
  data: {
    id: 'local',
    userId: 'user',
    planId: 'month',
    provider: 'GOOGLE',
    status: 'ACTIVE',
    googlePurchaseToken: 'token',
    currentPeriodStart: new Date(now - 29 * DAY),
    currentPeriodEnd: new Date(now + DAY),
    ...data,
  },
});
const addCharge = (googleOrderId: string, data: any = {}) => db.transaction.create({
  data: { userId: 'user', subscriptionId: 'local', provider: 'GOOGLE', type: 'CHARGE', status: 'SUCCEEDED', amountCents: 799, amountVerified: true, currency: 'EUR', googleOrderId, ...data },
});
const addPurchase = (data: any = {}) => db.oneTimePurchase.create({
  data: { userId: 'user', productId: 'credits', provider: 'GOOGLE', status: 'SUCCEEDED', grantedCredits: 10, amountCents: 500, amountVerified: true, currency: 'USD', iapReceiptData: 'token', googleOrderId: 'GPA.9', ...data },
});

const local = () => db.subscription.findFirst();
const hasAccess = async () => isEntitledSubscription(await local());
const refunds = () => db.transaction.findMany({ where: { type: 'REFUND' } });
const creditsOf = async (id = 'user') => (await db.user.findUnique({ where: { id } })).credits;

beforeEach(async () => {
  db.reset();
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  verify = jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt');
  finalize = jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase')
    .mockResolvedValue({ acknowledged: true, consumed: true });
  googleSays();
  for (const id of ['user', 'other']) await db.user.create({ data: { id, credits: 25 } });
  await db.subscriptionPlan.create({ data: { id: 'month', name: 'Monthly', priceCents: 999, currency: 'USD', interval: 'MONTH', googleProductId: 'month' } });
  await db.product.create({ data: { id: 'credits', name: 'Credits', value: 10, priceCents: 500, currency: 'USD', googleProductId: 'credits', isConsumable: true } });
  await db.product.create({ data: { id: 'premium_pack', name: 'Pack', value: 10, priceCents: 500, currency: 'USD', googleProductId: 'premium_pack' } });
});
afterEach(() => jest.restoreAllMocks());

describe('notifications without effect', () => {
  it.each([
    ['a test notification', { testNotification: { version: '1.0' } }],
    ['an empty notification', {}],
    ['a subscription notification without a token', { subscriptionNotification: { notificationType: 2, purchaseToken: '  ' } }],
    ['a subscription notification without a package', { packageName: undefined, subscriptionNotification: { notificationType: 2, purchaseToken: 'token' } }],
    ['a voided purchase without identifiers', { voidedPurchaseNotification: {} }],
    ['a voided purchase with blank identifiers', { voidedPurchaseNotification: { purchaseToken: ' ', orderId: ' ' } }],
    ['a product notification without a product', { oneTimeProductNotification: { purchaseToken: 'token' } }],
    ['a product notification without a package', { packageName: undefined, oneTimeProductNotification: { purchaseToken: 'token', sku: 'credits' } }],
  ])('acknowledges %s', async (_name, data) => {
    await addSubscription();
    await addPurchase();
    expect(await handle(data)).toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect([(await local()).status, (await db.oneTimePurchase.findFirst()).status]).toEqual(['ACTIVE', 'SUCCEEDED']);
  });

  it.each([undefined, null, 8, 11, 17, 999])('acknowledges subscription type %s without reading Google', async (type) => {
    await addSubscription();
    expect(await notify(type)).toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect((await local()).status).toBe('ACTIVE');
  });
});

describe('repeated messages', () => {
  it('processes a message once, by its ID or else by its content', async () => {
    const data = { eventTimeMillis: '1', subscriptionNotification: { notificationType: 2, purchaseToken: 'token', subscriptionId: 'month' } };
    await handle(data, 'same');
    await handle(data, 'same');
    expect(verify).toHaveBeenCalledTimes(1);

    const withoutId = (eventTimeMillis: string) => new GoogleWebhookHandler().handleNotification({ packageName: 'com.example.app', ...data, eventTimeMillis });
    await withoutId('1');
    await withoutId('1');
    expect(verify).toHaveBeenCalledTimes(2);
    await withoutId('2');
    expect(verify).toHaveBeenCalledTimes(3);
  });
});

describe('subscription state', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 9, 10, 13])('type %i stores what Google says now', async (type) => {
    await addSubscription({ status: 'PAST_DUE', currentPeriodEnd: new Date(now - DAY) });
    expect(await notify(type)).toBe(true);
    expect(await local()).toMatchObject({ id: 'local', status: 'ACTIVE', currentPeriodEnd: new Date(now + 29 * DAY) });
  });

  it.each([
    ['canceled', { cancelReason: 0 }, 'CANCELED', true],
    ['ended', { cancelReason: 0, expiryTimeMillis: String(now - 1000) }, 'EXPIRED', false],
    ['in grace', { paymentState: 0 }, 'PAST_DUE', true],
    ['on hold', { paymentState: 0, expiryTimeMillis: String(now - 1000) }, 'PAST_DUE', false],
  ])('a subscription that is %s', async (_name, data, status, access) => {
    await addSubscription();
    googleSays(data);
    await notify(3);
    expect([(await local()).status, await hasAccess()]).toEqual([status, access]);
  });

  it('creates a new subscription for the account Google names', async () => {
    expect(await notify(4)).toBe(true);
    expect(await local()).toMatchObject({ userId: 'user', planId: 'month', status: 'ACTIVE', googlePurchaseToken: 'token' });
    expect(await db.transaction.findMany()).toEqual([expect.objectContaining({ type: 'CHARGE', googleOrderId: 'GPA.1', amountCents: 0, amountVerified: false })]);
  });

  it('takes the owner from the replaced subscription when Google names nobody', async () => {
    await addSubscription({ googlePurchaseToken: 'old' });
    googleSays({ obfuscatedExternalAccountId: undefined, linkedPurchaseToken: 'old' });
    expect(await notify(4)).toBe(true);
    expect(await db.subscription.findMany()).toEqual([expect.objectContaining({ userId: 'user', googlePurchaseToken: 'token' })]);
  });

  it('never moves a subscription to another account', async () => {
    await addSubscription({ googlePurchaseToken: 'old' });
    googleSays({ obfuscatedExternalAccountId: 'other', linkedPurchaseToken: 'old' });
    expect(await notify(4)).toBe(true);
    expect(await db.subscription.findMany()).toEqual([expect.objectContaining({ userId: 'user', googlePurchaseToken: 'old' })]);
  });

  it.each([
    ['has no owner', { obfuscatedExternalAccountId: undefined }],
    ['names an unknown account', { obfuscatedExternalAccountId: 'deleted' }],
    ['is not a subscription', { kind: 'androidpublisher#productPurchase' }],
    ['is gone', { error: true, gone: true }],
    ['is unknown and already over', { expiryTimeMillis: String(now - 1000) }],
  ])('acknowledges a purchase that %s', async (_name, data) => {
    googleSays(data);
    expect(await notify(4)).toBe(true);
    expect(await local()).toBeNull();
  });

  it.each([
    ['Google cannot be read', { error: true, message: 'unavailable' }],
    ['the expiry is missing', { expiryTimeMillis: undefined }],
  ])('asks for a retry when %s, and keeps the subscription', async (_name, data) => {
    await addSubscription();
    googleSays(data);
    expect(await notify(2)).toBe(false);
    expect(await hasAccess()).toBe(true);
  });

  it('keeps the known plan for a removed product, but does not guess one for a new purchase', async () => {
    expect(await notify(4, { subscriptionId: 'removed' })).toBe(false);
    await addSubscription();
    expect(await notify(2, { subscriptionId: 'removed' })).toBe(true);
    expect(await local()).toMatchObject({ planId: 'month', currentPeriodEnd: new Date(now + 29 * DAY) });
  });
});

describe('revoked and voided subscriptions', () => {
  it('ends access at once when Google revokes it', async () => {
    await addSubscription();
    expect(await notify(12)).toBe(true);
    expect((await local()).status).toBe('EXPIRED');
    expect((await local()).currentPeriodEnd.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await notify(12, { purchaseToken: 'unknown' })).toBe(true);
  });

  it.each([
    ['its token', { purchaseToken: 'token', orderId: 'GPA.1' }],
    ['only its order', { orderId: 'GPA.1' }],
  ])('refunds the current order, found by %s, for what was charged', async (_name, ids) => {
    await addSubscription();
    await addCharge('GPA.1');
    expect(await voided(ids)).toBe(true);
    expect(await voided(ids)).toBe(true);
    expect(await hasAccess()).toBe(false);
    expect(await refunds()).toEqual([expect.objectContaining({ googleOrderId: 'GPA.1', amountCents: -799, currency: 'EUR' })]);
  });

  it('keeps access when an earlier order is refunded', async () => {
    await addSubscription();
    await addCharge('GPA.1');
    await addCharge('GPA.1..0');
    googleSays({ orderId: 'GPA.1..0' });
    expect(await voided({ purchaseToken: 'token', orderId: 'GPA.1' })).toBe(true);
    expect(await hasAccess()).toBe(true);
    expect(await refunds()).toHaveLength(1);
  });
});

describe('voided one-time purchases', () => {
  it.each([{ purchaseToken: 'token' }, { orderId: 'GPA.9' }])('takes the credits back once (%j)', async (ids) => {
    await addPurchase();
    expect(await voided(ids)).toBe(true);
    expect(await voided(ids)).toBe(true);
    expect(await db.oneTimePurchase.findFirst()).toMatchObject({ status: 'REFUNDED', refundedAmountCents: 500 });
    expect(await creditsOf()).toBe(15);
  });

  it('does not touch credits for a product that gave none', async () => {
    await addPurchase({ grantedCredits: 0, productId: 'premium_pack' });
    await voided({ purchaseToken: 'token' });
    expect([(await db.oneTimePurchase.findFirst()).status, await creditsOf()]).toEqual(['REFUNDED', 25]);
  });

  it('changes nothing for a partial quantity refund or an unknown purchase', async () => {
    await addPurchase();
    expect(await voided({ purchaseToken: 'token', refundType: 2 })).toBe(true);
    expect(await voided({ purchaseToken: 'unknown', orderId: 'unknown' })).toBe(true);
    expect([(await db.oneTimePurchase.findFirst()).status, await creditsOf()]).toEqual(['SUCCEEDED', 25]);
  });
});

describe('one-time products', () => {
  it('grants a paid purchase once and consumes it at Google', async () => {
    googleSaysProduct();
    expect(await oneTime()).toBe(true);
    expect(await oneTime()).toBe(true);
    expect(await creditsOf()).toBe(35);
    expect(await db.oneTimePurchase.findMany()).toEqual([expect.objectContaining({ userId: 'user', status: 'SUCCEEDED', iapReceiptData: 'token', googleOrderId: 'GPA.9' })]);
    expect(finalize).toHaveBeenCalledWith('com.example.app', 'credits', 'token', true);
  });

  it('grants a purchase without an order ID, such as a promo code', async () => {
    googleSaysProduct({ orderId: undefined });
    expect(await oneTime()).toBe(true);
    expect(await creditsOf()).toBe(35);
  });

  it.each([
    ['is canceled', { purchaseState: 1 }],
    ['is not paid yet', { purchaseState: 2 }],
    ['is not a product', { kind: 'androidpublisher#subscriptionPurchase' }],
    ['is gone', { error: true, gone: true }],
    ['has no owner', { obfuscatedExternalAccountId: undefined }],
    ['names an unknown account', { obfuscatedExternalAccountId: 'deleted' }],
  ])('acknowledges a purchase that %s and grants nothing', async (_name, data) => {
    googleSaysProduct(data);
    expect(await oneTime()).toBe(true);
    expect(await db.oneTimePurchase.count()).toBe(0);
  });

  it('does not grant a purchase that is linked to another account', async () => {
    await addPurchase({ userId: 'other' });
    googleSaysProduct();
    expect(await oneTime()).toBe(true);
    expect([await creditsOf('user'), await creditsOf('other')]).toEqual([25, 25]);
    expect((await db.oneTimePurchase.findFirst()).userId).toBe('other');
  });

  it('asks for a retry when Google cannot be read or the product is unknown', async () => {
    googleSaysProduct({ error: true, message: 'unavailable' });
    expect(await oneTime()).toBe(false);
    googleSaysProduct();
    expect(await oneTime({ sku: 'unknown' })).toBe(false);
  });
});
