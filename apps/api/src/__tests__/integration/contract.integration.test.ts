import { responseSchemas } from '../../docs/responseSchemas';
import fs from 'fs';
import crypto from 'crypto';
import { AppleAuthService } from '../../services/appleAuthService';
import { AppleTransactionValidator } from '../../services/apple/appleTransactionValidator';
import { CallService } from '../../services/callService';
import { FirebaseService } from '../../services/firebaseService';
import { GoogleAuthService } from '../../services/googleAuthService';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { TokenService } from '../../services/tokenService';
import { TwilioService } from '../../services/twilioService';
import { TEST_TURNSTILE_TOKEN } from '../../services/turnstileService';
import { resetStripe, state } from './fakeStripe';
import {
  adminAuth, auth, DAY, makeAdmin, makeUser, newApp, prisma, request, reset, stubEmail, totp, uuid,
} from './helpers';

jest.mock('stripe', () => ({ __esModule: true, default: jest.requireActual('./fakeStripe').default }));

const contract = JSON.parse(fs.readFileSync(require.resolve('@saas-template/contracts/client-contract.json'), 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(require.resolve('@saas-template/contracts/response-fixtures.json'), 'utf8'));

let app: any;
let user: any;
let admin: any;
beforeEach(async () => {
  await reset();
  resetStripe();
  stubEmail();
  app = await newApp();
  user = await makeUser({ stripeCustomerId: 'cus_u', googleId: 'google-linked' }, 'password-1');
  admin = await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'password-1');
  state.pms.set('pm_u', 'cus_u');
  await prisma.paymentMethod.create({ data: { id: '99999999-9999-4999-8999-999999999999', userId: user.id, type: 'CARD', stripePaymentMethodId: 'pm_u', isDefault: true } });

  jest.spyOn(TwilioService.prototype, 'sendVerificationCode').mockResolvedValue({ success: true, message: 'sent', expiresAt: new Date().toISOString() });
  jest.spyOn(TwilioService.prototype, 'verifyCode').mockResolvedValue({ success: true, message: 'ok' });
  jest.spyOn(AppleAuthService.prototype, 'validateToken').mockResolvedValue({ appleId: 'apple-1', email: 'apple@example.com', emailVerified: true, name: 'Ada' });
  jest.spyOn(GoogleAuthService.prototype, 'validateToken').mockResolvedValue({ googleId: 'google-1', email: 'google@example.com', emailVerified: true, name: 'Ada' } as any);
  jest.spyOn(AppleTransactionValidator.prototype, 'validateSubscription').mockResolvedValue({
    status: 'valid', productId: 'sub.monthly', transactionId: '2000', originalTransactionId: '2000', appAccountToken: user.id, expiresDate: new Date(Date.now() + 30 * DAY),
  } as any);
  jest.spyOn(AppleTransactionValidator.prototype, 'validateOneTimePurchase').mockResolvedValue({
    status: 'valid', productId: 'credits', transactionId: '9', originalTransactionId: '9', appAccountToken: user.id,
  } as any);
  jest.spyOn(IapSubscriptionService.prototype, 'finalizeGoogleProductPurchase').mockResolvedValue({ acknowledged: true, consumed: true });
  jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockImplementation(async (_package: any, _product: any, token: any) => (
    token === 'gt'
      ? { kind: 'androidpublisher#subscriptionPurchase', obfuscatedExternalAccountId: user.id, orderId: 'GPA.1', startTimeMillis: String(Date.now()), expiryTimeMillis: String(Date.now() + 30 * DAY), paymentState: 1 }
      : { kind: 'androidpublisher#productPurchase', obfuscatedExternalAccountId: user.id, orderId: 'GPA.2', purchaseState: 0, consumptionState: 0, acknowledgementState: 1 }
  ) as any);
});
afterEach(() => jest.restoreAllMocks());

/** What has to exist before a request makes sense, and its placeholders. */
const prepare: Record<string, () => Promise<Record<string, string>>> = {
  subscriptionDetail: async () => ({ ':subscriptionId': (await createExpiredSubscription()).id }),
  adminUserDetail: async () => {
    await createExpiredSubscription();
    await prisma.oneTimePurchase.create({ data: {
      userId: user.id, productId: 'credits', provider: 'ADMIN', status: 'SUCCEEDED', amountCents: 0, currency: 'USD',
    } });
    return {};
  },
  login: async () => { await makeUser({ email: 'ada@example.com' }, 'password-1'); return {}; },
  refresh: async () => ({ '<refresh>': TokenService.generateTokens(user).refresh }),
  logout: async () => ({ '<refresh>': TokenService.generateTokens(user).refresh }),
  webRefresh: async () => ({ '<userId>': user.id }),
  webLogout: async () => ({ '<userId>': user.id }),
  finalizeStripePurchase: async () => {
    const response = await send('purchaseWithStripe');
    return { '<purchaseId>': response.body.purchase.id };
  },
  cancelSubscription: async () => {
    const response = await send('createStripeSubscription');
    return { '<subscriptionId>': response.body.subscription.id };
  },
  adminMfaVerify: async () => {
    await prisma.user.update({ where: { id: admin.id }, data: { adminMfaEnabled: false } });
    return {};
  },
};

const createExpiredSubscription = () => prisma.subscription.create({ data: {
  userId: user.id, planId: 'sub.monthly', provider: 'STRIPE', status: 'EXPIRED', stripeSubscriptionId: 'sub_test',
} });

async function send(name: string) {
  const entry = contract.requests[name];
  const placeholders = { '<turnstileToken>': TEST_TURNSTILE_TOKEN, ...(await prepare[name]?.()) };
  let body = JSON.stringify(entry.body ?? {});
  for (const [placeholder, value] of Object.entries(placeholders)) body = body.split(placeholder).join(value);
  const parsed = JSON.parse(body);
  if (parsed.mfaCode) parsed.mfaCode = totp();

  const isAdmin = entry.clients.includes('admin');
  let path = entry.path.replace(':userId', user.id);
  for (const [placeholder, value] of Object.entries(placeholders)) path = path.replace(placeholder, value);
  const call = (request(app) as any)[entry.method.toLowerCase()](path);
  if (entry.auth) call.set('Authorization', isAdmin ? adminAuth(admin) : auth(user));
  if (entry.headers) call.set(entry.headers).set('Cookie', `web_refresh_token=${TokenService.generateTokens(user).refresh}`);
  return call.send(parsed);
}

describe('client contract', () => {
  it('limits recent purchase history without changing the existing account-scoped array', async () => {
    const other = await makeUser();
    const history = ['a', 'b', 'c'].map((id) => ({
      id, userId: user.id, productId: 'credits', provider: 'ADMIN' as const,
      status: 'SUCCEEDED' as const, amountCents: 0, currency: 'USD', createdAt: new Date(0),
    }));
    await prisma.oneTimePurchase.createMany({ data: [...history, { ...history[0], id: 'foreign', userId: other.id }] });
    const list = (query = '') => request(app).get(`/api/users/purchases${query}`).set('Authorization', auth(user));
    expect((await list().expect(200)).body.map((row: { id: string }) => row.id)).toEqual(['c', 'b', 'a']);
    expect((await list('?limit=2').expect(200)).body.map((row: { id: string }) => row.id)).toEqual(['c', 'b']);
    for (const invalid of ['0', '101', '1.5', '1&limit=2']) await list(`?limit=${invalid}`).expect(400);
  });

  it.each(Object.keys(contract.requests))('%s: the documented request gets the documented answer', async (name) => {
    const { status, responseKeys, method, path, headers, responseFixture } = contract.requests[name];
    const response = await send(name);
    expect([response.status, response.body.error ?? null]).toEqual([status, null]);
    for (const key of responseKeys) expect(response.body).toHaveProperty(key);
    const schema = Object.entries(responseSchemas).find(([operation]) =>
      new RegExp(`^${operation.replace(/\{[^}]+\}/g, '[^/]+').replace(/:[a-zA-Z]+/g, '[^/]+')}$`)
        .test(`${method} ${path}`))?.[1];
    if (schema) expect(schema.validate(response.body, { convert: false }).error?.message).toBeUndefined();
    if (responseFixture) {
      expect(schema).toBeDefined();
      expect(fixtures[responseFixture]).toBeDefined();
      expect(schema!.validate(fixtures[responseFixture], { convert: false }).error?.message).toBeUndefined();
    }
    if (name === 'customerProducts' || name === 'adminProducts') {
      expect(response.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'credits', value: 10 })]));
    }
    if (name === 'adminUserDetail') expect(response.body._count).toEqual({ subscriptions: 1, oneTimePurchases: 1 });
    if (name === 'subscriptionDetail') expect(response.body).toMatchObject({ currentPeriodStart: null, currentPeriodEnd: null, isEntitled: false });
    if (name === 'disconnectGoogle') expect(response.body.user.googleId).toBeNull();
    if (name === 'setDefaultPaymentMethod' || name === 'addPaymentMethod') {
      expect(response.body).toMatchObject({ isDefault: true, stripePaymentMethodId: name === 'addPaymentMethod' ? 'pm_new' : 'pm_u' });
    }
    if (name === 'refresh') expect(response.body.refresh).toEqual(expect.any(String));
    if (headers?.['X-Session-Transport'] === 'cookie') expect(response.body).not.toHaveProperty('refresh');
    if (response.body.iapSync) expect(response.body.iapSync.failures).toEqual([]);
  });

  it('pauses new checkout while allowing existing attempts and store reconciliation', async () => {
    expect((await send('purchaseWithStripe')).status).toBe(201);
    const previous = process.env.API_CHECKOUT_ENABLED;
    process.env.API_CHECKOUT_ENABLED = 'false';
    try {
      app = await newApp();
    } finally {
      if (previous === undefined) delete process.env.API_CHECKOUT_ENABLED;
      else process.env.API_CHECKOUT_ENABLED = previous;
    }

    expect((await send('purchaseWithStripe')).status).toBe(201);
    expect((await send('createStripeSubscription')).status).toBe(503);
    expect((await send('finalizeStripePurchase')).status).toBe(200);
    expect((await send('syncGoogle')).status).toBe(200);

    const blockedPurchase = await request(app).post('/api/products/purchase-with-stripe')
      .set('Authorization', auth(user)).send({ ...contract.requests.purchaseWithStripe.body, requestId: uuid() });
    expect(blockedPurchase.status).toBe(503);
    expect(state.calls.filter((call: any) => call[0] === 'paymentIntents.create')).toHaveLength(1);
  });

  it('refuses a Stripe purchase without a request ID', async () => {
    const response = await request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(user))
      .send({ productId: 'credits', stripeProductId: 'credits', paymentMethodId: 'pm_u' });
    expect(response.status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it('charges once when the same purchase arrives many times at once', async () => {
    const body = { productId: 'credits', stripeProductId: 'credits', paymentMethodId: 'pm_u', requestId: uuid() };
    const responses = await Promise.all(Array.from({ length: 8 }, () =>
      request(app).post('/api/products/purchase-with-stripe').set('Authorization', auth(user)).send(body)));
    expect(responses.some((r) => r.status === 201)).toBe(true);
    for (const response of responses.filter((r) => r.status !== 201)) {
      expect([response.status, response.body.code]).toEqual([409, 'REQUEST_IN_PROGRESS']);
    }
    expect(state.calls.filter((call: any) => call[0] === 'paymentIntents.create')).toHaveLength(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits).toBe(10);
  });

  it('answers 5xx, not 4xx, when something unexpected happens around a charge', async () => {
    const { IapProductService } = await import('../../services/iapProductService');
    jest.spyOn(IapProductService.prototype, 'createStripePurchase').mockRejectedValue(new Error('connection lost'));
    expect((await send('purchaseWithStripe')).status).toBe(500);
  });

  it('tells the client when a request ID cannot be used again', async () => {
    const requestId = uuid();
    const post = (planId: string) => request(app).post('/api/subscriptions/create-stripe-subscription')
      .set('Authorization', auth(user)).send({ planId, paymentMethodId: 'pm_u', requestId });
    expect((await post('sub.monthly')).status).toBe(201);
    const second = await post('sub.annual');
    expect([second.status, second.body.code]).toEqual([409, 'REQUEST_ENDED']);
  });

  it('resolves a Google receipt to the Google mapping even when Apple uses the same ID', async () => {
    await prisma.subscriptionPlan.update({
      where: { id: 'sub.monthly' },
      data: { googleProductId: null },
    });
    const googlePlan = await prisma.subscriptionPlan.create({
      data: { name: 'Google offer', interval: 'MONTH', priceCents: 999, googleProductId: 'sub.monthly' },
    });
    const response = await send('syncGoogle');
    expect(response.status).toBe(200);
    expect(response.body.iapSync.failures).toEqual([]);
    expect(response.body.subscriptions).toEqual([
      expect.objectContaining({ provider: 'GOOGLE', plan: expect.objectContaining({ id: googlePlan.id }) }),
    ]);
  });

  it('does not list a refunded subscription as current', async () => {
    await prisma.subscription.create({ data: { userId: user.id, planId: 'sub.monthly', provider: 'APPLE', status: 'EXPIRED', appleOriginalTransactionId: '1', currentPeriodEnd: new Date(Date.now() + 20 * DAY) } });
    const response = await request(app).post('/api/subscriptions/sync-iap-subscriptions').set('Authorization', auth(user)).send({});
    expect(response.body.subscriptions).toEqual([]);
  });
});

describe('Apple sign-in nonce', () => {
  const rawNonce = 'raw-nonce-0123456789';
  const hash = crypto.createHash('sha256').update(rawNonce).digest('hex');
  const validate = (claim: string, sent?: string) => (new AppleAuthService() as any)
    .validateNonce({ sub: 'x', nonce: claim, exp: Date.now() / 1000 + 600 }, sent);

  it('accepts the raw nonce whose hash is in the token, once', async () => {
    expect(await validate(hash, rawNonce)).toBe(true);
    expect(await validate(hash, rawNonce)).toBe(false);
  });

  it('refuses a missing nonce and the value anybody can read in the token', async () => {
    expect(await validate(hash)).toBe(false);
    expect(await validate(hash, hash)).toBe(false);
  });
});

it('CALL-1 the LiveKit token is a string', async () => {
  const token = await (new CallService() as any).buildToken('room', { id: 'u', name: 'n' }, {
    callsEnabled: true, provider: 'livekit', audioEnabled: true, videoEnabled: true, livekitApiKey: 'k', livekitApiSecret: 'x'.repeat(40), livekitUrl: 'ws://localhost',
  });
  expect(typeof JSON.parse(JSON.stringify({ token })).token).toBe('string');
});

it.each([
  ['messaging/server-unavailable', true],
  ['messaging/registration-token-not-registered', false],
])('PUSH-1 after %s the device stays active: %s', async (code, isActive) => {
  const firebase = (await import('firebase-admin')) as any;
  await prisma.devicePushToken.create({ data: { userId: user.id, token: 'tk', deviceType: 'IOS' } });
  const service = new FirebaseService();
  (FirebaseService as any).initialized = true;
  jest.spyOn(firebase.default ?? firebase, 'messaging').mockReturnValue({
    sendEachForMulticast: async () => ({ failureCount: 1, successCount: 0, responses: [{ success: false, error: { code } }] }),
  });
  await service.sendPushNotification({ title: 't', body: 'b' } as any, ['tk']);
  expect((await prisma.devicePushToken.findFirstOrThrow()).isActive).toBe(isActive);
});
