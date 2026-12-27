import jwt from 'jsonwebtoken';
import prisma from '../../../lib/database';
import { isEntitledSubscription } from '../../../services/subscription/entitlement';
import { AppleWebhookHandler } from '../../../services/webhookHandlers/appleWebhookHandlers';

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
const originalEnv = { ...process.env };

// Signatures are not checked under NODE_ENV=test. appleSignature.integration.test.ts covers them.
const sign = (payload: object) => jwt.sign(payload, 'fixture', { noTimestamp: true });
const subscriptionTransaction = {
  type: 'Auto-Renewable Subscription',
  originalTransactionId: 'original',
  transactionId: 'current',
  productId: 'month',
  appAccountToken: 'user',
  purchaseDate: now - DAY,
  expiresDate: now + 29 * DAY,
};
const consumable = { type: 'Consumable', originalTransactionId: 'c1', transactionId: 'c1', productId: 'credits', appAccountToken: 'user', purchaseDate: now };

let notificationId = 0;
/** `root` changes the notification, `data` its data object. Undefined values are left out by JSON. */
const notification = (type: string, { subtype, transaction = {}, renewal = {}, data = {}, root = {} }: any = {}) => {
  notificationId += 1;
  return {
    signedPayload: sign(JSON.parse(JSON.stringify({
      notificationType: type,
      subtype,
      notificationUUID: `uuid-${notificationId}`,
      signedDate: now,
      data: {
        bundleId: 'com.example.app',
        environment: 'Sandbox',
        signedTransactionInfo: sign(JSON.parse(JSON.stringify({ bundleId: 'com.example.app', ...subscriptionTransaction, ...transaction }))),
        signedRenewalInfo: sign(renewal),
        ...data,
      },
      ...root,
    }))),
  };
};
const deliver = (event: ReturnType<typeof notification>) => new AppleWebhookHandler().handleNotification(event);
const send = (type: string, options?: Parameters<typeof notification>[1]) => deliver(notification(type, options));

const addSubscription = (data: any = {}) => db.subscription.create({
  data: {
    id: 'local',
    userId: 'user',
    planId: 'month',
    provider: 'APPLE',
    status: 'ACTIVE',
    appleOriginalTransactionId: 'original',
    currentPeriodStart: new Date(now - DAY),
    currentPeriodEnd: new Date(now + 29 * DAY),
    ...data,
  },
});
const addPurchase = (data: any = {}) => db.oneTimePurchase.create({
  data: { userId: 'user', productId: 'credits', provider: 'APPLE', status: 'SUCCEEDED', grantedCredits: 10, amountCents: 500, currency: 'USD', appleTransactionId: 'c1', ...data },
});
const local = () => db.subscription.findFirst();
const hasAccess = async () => isEntitledSubscription(await local());
const creditsOf = async (id = 'user') => (await db.user.findUnique({ where: { id } })).credits;

beforeEach(async () => {
  db.reset();
  process.env.APPLE_APP_BUNDLE_ID = 'com.example.app';
  delete process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT;
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  for (const id of ['user', 'other']) await db.user.create({ data: { id, credits: 25 } });
  await db.subscriptionPlan.create({ data: { id: 'month', name: 'Monthly', priceCents: 999, currency: 'USD', interval: 'MONTH', appleProductId: 'month' } });
  await db.product.create({ data: { id: 'credits', name: 'Credits', value: 10, priceCents: 500, currency: 'USD', appleProductId: 'credits' } });
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe('refused notifications', () => {
  it.each([
    ['another app', { data: { bundleId: 'com.other.app' } }],
    ['no app', { data: { bundleId: undefined } }],
    ['a transaction of another app', { transaction: { bundleId: 'com.other.app' } }],
    ['no environment', { data: { environment: undefined } }],
    ['an unreadable transaction', { data: { signedTransactionInfo: 'garbage' } }],
    ['unreadable renewal information', { data: { signedRenewalInfo: 'garbage' } }],
    ['no signing date', { root: { signedDate: undefined } }],
    ['no data', { root: { data: undefined } }],
  ])('refuses a notification with %s', async (_name, over) => {
    expect(await send('SUBSCRIBED', over)).toBe(false);
    expect(await local()).toBeNull();
  });

  it('refuses a missing or unreadable payload', async () => {
    expect(await new AppleWebhookHandler().handleNotification({})).toBe(false);
    expect(await new AppleWebhookHandler().handleNotification({ signedPayload: 'garbage' })).toBe(false);
  });

  it('refuses everything while the bundle ID is not configured', async () => {
    delete process.env.APPLE_APP_BUNDLE_ID;
    expect(await send('SUBSCRIBED')).toBe(false);
    expect(await local()).toBeNull();
  });

  it('accepts only the configured environment', async () => {
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT = 'production';
    expect(await send('SUBSCRIBED')).toBe(false);
    expect(await send('SUBSCRIBED', { data: { environment: 'Production' } })).toBe(true);
    expect(await hasAccess()).toBe(true);
  });
});

describe('repeated notifications', () => {
  it.each([
    ['its ID', { notificationUUID: 'same' }],
    ['its content when it has no ID', { notificationUUID: ' ' }],
  ])('applies a notification once, recognised by %s', async (_name, root) => {
    const event = notification('ONE_TIME_CHARGE', { transaction: { ...consumable, expiresDate: undefined }, root });
    expect(await deliver(event)).toBe(true);
    await db.oneTimePurchase.deleteMany();
    expect(await deliver(event)).toBe(true);
    expect(await creditsOf()).toBe(35);
  });

  it('grants the same purchase once across separately signed notifications without an ID', async () => {
    const transaction = { ...consumable, expiresDate: undefined };
    const first = notification('ONE_TIME_CHARGE', { transaction, root: { notificationUUID: ' ', signedDate: now } });
    const second = notification('ONE_TIME_CHARGE', { transaction, root: { notificationUUID: ' ', signedDate: now + 1_000 } });
    expect(second.signedPayload).not.toBe(first.signedPayload);
    expect(await deliver(first)).toBe(true);
    expect(await deliver(second)).toBe(true);
    expect(await db.oneTimePurchase.findMany()).toEqual([expect.objectContaining({ appleTransactionId: 'c1' })]);
    expect(await creditsOf()).toBe(35);
  });

  it('reports a database error, and applies the same notification on the retry', async () => {
    const root = { notificationUUID: 'same' };
    jest.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('connection lost'));
    await expect(send('SUBSCRIBED', { root })).rejects.toThrow('connection lost');
    expect(await send('SUBSCRIBED', { root })).toBe(true);
    expect(await hasAccess()).toBe(true);
  });
});

describe('paid periods', () => {
  it.each([
    ['SUBSCRIBED', 'INITIAL_BUY'], ['DID_RENEW', undefined], ['RENEWAL_EXTENDED', undefined], ['OFFER_REDEEMED', undefined], ['DID_CHANGE_RENEWAL_PREF', 'UPGRADE'],
  ])('%s %s stores a missing subscription and its charge', async (type, subtype) => {
    expect(await send(type, { subtype, transaction: { price: 9990, currency: 'USD' } })).toBe(true);
    expect(await local()).toMatchObject({
      userId: 'user', planId: 'month', status: 'ACTIVE', currentPeriodStart: new Date(now - DAY), currentPeriodEnd: new Date(now + 29 * DAY),
    });
    expect(await db.transaction.findMany()).toEqual([expect.objectContaining({ type: 'CHARGE', appleTransactionId: 'current', amountCents: 999 })]);
  });

  it('does not store a downgrade that only takes effect at the renewal', async () => {
    expect(await send('OFFER_REDEEMED', { subtype: 'DOWNGRADE' })).toBe(true);
    expect(await local()).toBeNull();
  });

  it('never applies a purchase of one account to the subscription of another', async () => {
    await addSubscription({ userId: 'other', currentPeriodEnd: new Date(now + DAY) });
    expect(await send('DID_RENEW')).toBe(true);
    expect(await local()).toMatchObject({ userId: 'other', currentPeriodEnd: new Date(now + DAY) });
    expect(await db.transaction.count()).toBe(0);
  });

  it('renews for the stored owner when Apple does not name the account', async () => {
    await addSubscription({ currentPeriodEnd: new Date(now + DAY) });
    await send('DID_RENEW', { transaction: { appAccountToken: undefined } });
    expect(await local()).toMatchObject({ userId: 'user', currentPeriodEnd: new Date(now + 29 * DAY) });
  });

  it.each([undefined, 'deleted'])('acknowledges a new subscription without a known account (%s)', async (appAccountToken) => {
    expect(await send('SUBSCRIBED', { transaction: { appAccountToken } })).toBe(true);
    expect(await local()).toBeNull();
  });

  it('asks for a retry when expiresDate is missing', async () => {
    await expect(send('SUBSCRIBED', { transaction: { expiresDate: undefined } })).rejects.toThrow('no expiresDate');
    expect(await local()).toBeNull();
  });

  it.each(['productId', 'transactionId'])('asks for a retry when %s is missing', async (field) => {
    expect(await send('SUBSCRIBED', { transaction: { [field]: undefined } })).toBe(false);
    expect(await local()).toBeNull();
  });

  it('asks for a retry when no plan has the product', async () => {
    await expect(send('SUBSCRIBED', { transaction: { productId: 'unknown' } })).rejects.toThrow('No plan for Apple product ID');
  });
});

describe('status changes', () => {
  it('keeps access after auto-renewal is switched off, and undoes it when it is switched on', async () => {
    await addSubscription();
    await send('DID_CHANGE_RENEWAL_STATUS', { renewal: { autoRenewStatus: 0 } });
    expect(await local()).toMatchObject({ status: 'CANCELED', canceledAt: new Date(now) });
    expect(await hasAccess()).toBe(true);
    await send('DID_CHANGE_RENEWAL_STATUS', { renewal: { autoRenewStatus: 1 }, root: { signedDate: now + 1000 } });
    expect(await local()).toMatchObject({ status: 'ACTIVE', canceledAt: null });
  });

  it.each([
    ['ACTIVE', {}],
    ['ACTIVE', { autoRenewStatus: 1 }],
    ['EXPIRED', { autoRenewStatus: 1 }],
    ['PAST_DUE', { autoRenewStatus: 0 }],
  ])('leaves %s as it is for renewal information %j', async (status, renewal) => {
    await addSubscription({ status });
    expect(await send('DID_CHANGE_RENEWAL_STATUS', { renewal })).toBe(true);
    expect((await local()).status).toBe(status);
  });

  it('ignores a status that is older than the last applied event', async () => {
    await addSubscription({ lastProviderEventAt: new Date(now + 1000) });
    expect(await send('EXPIRED')).toBe(true);
    expect((await local()).status).toBe('ACTIVE');
  });

  it.each([
    ['EXPIRED', 'VOLUNTARY'], ['GRACE_PERIOD_EXPIRED', undefined], ['DID_FAIL_TO_RENEW', undefined],
  ])('%s ends access', async (type, subtype) => {
    await addSubscription();
    expect(await send(type, { subtype })).toBe(true);
    expect((await local()).status).toBe('EXPIRED');
  });

  it('keeps the known end when the grace period has no date', async () => {
    await addSubscription();
    await send('DID_FAIL_TO_RENEW', { subtype: 'GRACE_PERIOD' });
    expect(await local()).toMatchObject({ status: 'PAST_DUE', currentPeriodEnd: new Date(now + 29 * DAY) });
  });

  it('acknowledges a status for a subscription that belongs to nobody we know', async () => {
    expect(await send('EXPIRED', { transaction: { appAccountToken: undefined } })).toBe(true);
    expect(await local()).toBeNull();
  });
});

describe('refunds', () => {
  it('ends the subscription and records what was really charged, once', async () => {
    await addSubscription();
    await db.transaction.create({ data: { userId: 'user', subscriptionId: 'local', provider: 'APPLE', type: 'CHARGE', status: 'SUCCEEDED', amountCents: 799, amountVerified: true, currency: 'EUR', appleTransactionId: 'current' } });
    expect(await send('REFUND', { transaction: { revocationDate: now } })).toBe(true);
    expect(await send('REFUND', { transaction: { revocationDate: now } })).toBe(true);
    expect((await local()).status).toBe('EXPIRED');
    expect(await db.transaction.findMany({ where: { type: 'REFUND' } })).toEqual([
      expect.objectContaining({ amountCents: -799, currency: 'EUR', appleTransactionId: 'current', subscriptionId: 'local' }),
    ]);
  });

  it('keeps access when only some seats are refunded', async () => {
    await addSubscription();
    expect(await send('REFUND', { subtype: 'SEATS' })).toBe(true);
    expect(await hasAccess()).toBe(true);
  });

  it('acknowledges a refund that belongs to nobody we know', async () => {
    expect(await send('REFUND', { transaction: { appAccountToken: undefined, revocationDate: now } })).toBe(true);
    expect(await send('REFUND', { transaction: { ...consumable, appAccountToken: undefined, expiresDate: undefined } })).toBe(true);
    expect(await db.transaction.count()).toBe(0);
  });

  it('takes the credits of a one-time purchase back once, and never below zero', async () => {
    await addPurchase();
    await db.user.update({ where: { id: 'user' }, data: { credits: 4 } });
    const refund = { transaction: { ...consumable, expiresDate: undefined, revocationDate: now } };
    await send('REFUND', refund);
    expect([(await db.oneTimePurchase.findFirst()).status, await creditsOf()]).toEqual(['REFUNDED', 0]);
    await db.user.update({ where: { id: 'user' }, data: { credits: 7 } });
    await send('REFUND', refund);
    expect(await creditsOf()).toBe(7);
  });
});

describe('ONE_TIME_CHARGE', () => {
  const charge = (transaction: any = {}) => send('ONE_TIME_CHARGE', { transaction: { ...consumable, expiresDate: undefined, ...transaction } });

  it('grants the purchase once, also with a new notification ID', async () => {
    expect(await charge()).toBe(true);
    expect(await charge()).toBe(true);
    expect(await creditsOf()).toBe(35);
  });

  it.each([
    ['has no account', { appAccountToken: undefined }],
    ['names an unknown account', { appAccountToken: 'deleted' }],
    ['was already revoked', { revocationDate: now }],
  ])('acknowledges a purchase that %s and grants nothing', async (_name, transaction) => {
    expect(await charge(transaction)).toBe(true);
    expect(await db.oneTimePurchase.count()).toBe(0);
  });

  it('does not grant a purchase that is linked to another account', async () => {
    await addPurchase({ userId: 'other' });
    expect(await charge()).toBe(true);
    expect([await creditsOf('user'), await creditsOf('other')]).toEqual([25, 25]);
  });

  it('asks for a retry when the product is unknown', async () => {
    await expect(charge({ productId: 'unknown' })).rejects.toThrow();
  });
});
