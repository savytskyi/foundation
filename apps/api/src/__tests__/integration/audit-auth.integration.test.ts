jest.mock('stripe', () => { const f = jest.requireActual('./fakeStripe'); return { __esModule: true, default: f.default }; });
import { prisma, request, reset, stubEmail, newApp, makeUser, makeAdmin, adminAuth, auth, totp, uuid, DAY } from './helpers';
import { resetStripe, makeSub, state } from './fakeStripe';
import { GoogleAuthService } from '../../services/googleAuthService';
import { TwilioService } from '../../services/twilioService';
import { TokenService } from '../../services/tokenService';
import { StripeService } from '../../services/stripeService';
import { StripeSubscriptionSync } from '../../services/subscription/stripeSubscriptionSync';

const reload = (user: any) => prisma.user.findUniqueOrThrow({ where: { id: user.id } });
let app: any;
beforeEach(async () => { await reset(); resetStripe(); stubEmail(); app = await newApp(); });
afterEach(() => jest.restoreAllMocks());
const google = (email: string) => jest.spyOn(GoogleAuthService.prototype, 'validateToken').mockResolvedValue({ googleId: 'g-' + email, email, emailVerified: true, name: 'V' } as any);

describe('Apple sign-in configuration', () => {
  it.each([
    ['', '', { native: false, web: false }],
    ['  ', 'com.example.services', { native: false, web: true }],
    ['com.example.native', '', { native: true, web: false }],
  ])('publishes the enabled flows with no provider identifiers', async (appId, clientId, expected) => {
    jest.replaceProperty(process, 'env', { ...process.env, APPLE_APP_ID: appId, APPLE_CLIENT_ID: clientId });
    await request(app).get('/api/auth/apple').expect('Cache-Control', 'no-store').expect(200, expected);
  });
});

describe('AUTH-1 pre-account hijack through social linking', () => {
  it('invalidates a password set by an unverified registrant when the real owner signs in with Google', async () => {
    const email = 'victim@example.com';
    const a = await request(app).post('/api/auth/register').send({ name: 'Attacker', email, password: 'attacker-pass1' });
    expect(a.status).toBeLessThan(300);
    google(email);
    const v = await request(app).post('/api/auth/google').send({ authToken: 't' });
    expect(v.status).toBe(200);
    expect(v.body.user.id).toBe(a.body.user.id); // both now share one account
    const again = await request(app).post('/api/auth/login').send({ email, password: 'attacker-pass1' });
    const old = await request(app).get('/api/users/me').set('Authorization', `Bearer ${a.body.access}`);
    expect({ attackerPasswordLogin: again.status, attackerOldToken: old.status }).toEqual({ attackerPasswordLogin: 401, attackerOldToken: 401 });
  });
});

describe('AUTH-2 e-mail change token verifies the wrong address', () => {
  it('does not mark the current, never-proven address as verified', async () => {
    const u = await makeUser({ email: 'not-mine@example.com', emailVerified: false });
    await request(app).post('/api/settings/email/request-update').set('Authorization', auth(u)).send({ newEmail: 'mine@example.com' }).expect(200);
    const rec = await prisma.emailVerification.findFirstOrThrow({ where: { userId: u.id } });
    await request(app).get('/api/auth/verify-email').query({ token: rec.token });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.email === 'not-mine@example.com' && after.emailVerified).toBe(false);
  });
});

describe('ADMIN-1 SUPPORT can rewrite any login identifier', () => {
  it('blocks a SUPPORT admin from changing a SUPER_ADMIN e-mail without MFA', async () => {
    const support = await makeAdmin('SUPPORT'); const boss = await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'boss-password-1');
    const r = await request(app).patch(`/api/admin/users/${boss.id}`).set('Authorization', auth(support)).send({ email: 'evil@example.com' });
    expect(r.status).toBe(403);
  });
  it('cannot be chained into a SUPER_ADMIN session through e-mail', async () => {
    const support = await makeAdmin('SUPPORT'); const boss = await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'boss-password-1');
    await request(app).patch(`/api/admin/users/${boss.id}`).set('Authorization', auth(support)).send({ email: 'evil@example.com' });
    // Everything below is what the owner of evil@example.com can do: use the mailed reset link, then the mailed verification link.
    const tok = TokenService.generatePasswordResetToken(await prisma.user.findUniqueOrThrow({ where: { id: boss.id } }));
    await request(app).post(`/api/auth/password-reset/confirm/${encodeURIComponent(TokenService.encodeUserId(boss.id))}/${tok}`).send({ password: 'evil-pass-123' });
    const login = await request(app).post('/api/auth/login').send({ email: 'evil@example.com', password: 'evil-pass-123' });
    await prisma.emailVerification.create({ data: { userId: boss.id, email: 'evil@example.com', token: 'mailed-to-evil', expiresAt: new Date(Date.now() + DAY) } }); // what resend-verification stores and mails
    await request(app).get('/api/auth/verify-email').query({ token: 'mailed-to-evil' });
    expect((await request(app).get('/api/admin/users').set('Authorization', `Bearer ${login.body.access}`)).status).not.toBe(200);
  });
  it('cannot be chained into a SUPER_ADMIN session through phone login', async () => {
    const support = await makeAdmin('SUPPORT'); const boss = await makeAdmin('SUPER_ADMIN');
    await request(app).patch(`/api/admin/users/${boss.id}`).set('Authorization', auth(support)).send({ phoneNumber: '+15005550006' });
    jest.spyOn(TwilioService.prototype, 'verifyCode').mockResolvedValue({ success: true, message: 'ok' } as any); // attacker owns this phone
    const login = await request(app).post('/api/auth/phone/verify').send({ phoneNumber: '+15005550006', verificationCode: '123456' });
    expect((await request(app).get('/api/admin/users').set('Authorization', `Bearer ${login.body.access}`)).status).not.toBe(200);
  });
  it('control: SUPPORT is blocked from changing credits', async () => {
    const s = await makeAdmin('SUPPORT'); const u = await makeUser();
    expect((await request(app).patch(`/api/admin/users/${u.id}`).set('Authorization', auth(s)).send({ credits: 5, mfaCode: totp() })).status).toBe(403);
  });
});

describe('ADMIN-2 admin MFA bypass through the customer login', () => {
  it('rejects admin API calls made with a password-only session', async () => {
    await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'boss-password-1');
    await request(app).post('/api/admin/auth/login').send({ email: 'boss@example.com', password: 'boss-password-1' }).expect(401); // no code
    const l = await request(app).post('/api/auth/login').send({ email: 'boss@example.com', password: 'boss-password-1' });
    const r = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${l.body.access}`);
    expect(r.status).toBe(403);
  });
  it('control: a plain user gets 403 and an anonymous caller 401', async () => {
    expect((await request(app).get('/api/admin/users').set('Authorization', auth(await makeUser()))).status).toBe(403);
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
  });
});

describe('ADMIN-3 seeded catalogue cannot be granted', () => {
  it('grants the seeded monthly plan and credits', async () => {
    const a = await makeAdmin('SUPER_ADMIN'); const u = await makeUser();
    const s = await request(app).post(`/api/admin/users/${u.id}/subscriptions`).set('Authorization', adminAuth(a)).send({ planId: 'sub.monthly', hours: 24, mfaCode: totp() });
    const p = await request(app).post(`/api/admin/users/${u.id}/purchases`).set('Authorization', adminAuth(a)).send({ productId: 'credits', quantity: 1, mfaCode: totp() });
    expect([s.status, p.status, s.body.error ?? null, p.body.error ?? null]).toEqual([201, 201, null, null]);
  });
});

describe('AUTH-3 e-mail identity is case-sensitive', () => {
  it('does not create a second account for a different letter case', async () => {
    await request(app).post('/api/auth/register').send({ name: 'A', email: 'Case@example.com', password: 'password-1' });
    await request(app).post('/api/auth/register').send({ name: 'B', email: 'case@example.com', password: 'password-1' });
    expect(await prisma.user.count()).toBe(1);
  });
});

describe('AUTH-4 account deletion', () => {
  it('stops Stripe billing and push delivery', async () => {
    const u = await makeUser({ stripeCustomerId: 'cus_1' });
    const s = makeSub();
    await prisma.subscription.create({ data: { userId: u.id, planId: 'sub.monthly', provider: 'STRIPE', stripeSubscriptionId: s.id, currentPeriodEnd: new Date(Date.now() + DAY) } });
    await prisma.devicePushToken.create({ data: { userId: u.id, token: 'tok', deviceType: 'IOS' } });
    await request(app).delete('/api/settings/account').set('Authorization', auth(u)).send({}).expect(200);
    const stopped = state.canceled.includes(s.id) || state.subs.get(s.id).cancel_at_period_end === true;
    expect({ billingStopped: stopped, activePushTokens: await prisma.devicePushToken.count({ where: { isActive: true } }) }).toEqual({ billingStopped: true, activePushTokens: 0 });
  });

  it('stops a subscription that is created while the account is being deleted', async () => {
    const u = await makeUser({ stripeCustomerId: 'cus_1' });
    state.pms.set('pm_1', 'cus_1');
    await prisma.paymentMethod.create({ data: { userId: u.id, type: 'CARD', stripePaymentMethodId: 'pm_1', isDefault: true } });
    const list = StripeService.prototype.listBillableSubscriptionIds;
    jest.spyOn(StripeService.prototype, 'listBillableSubscriptionIds').mockImplementationOnce(async function (this: StripeService, customer: string) {
      const found = await list.call(this, customer);
      const created = await request(app).post('/api/subscriptions/create-stripe-subscription').set('Authorization', auth(u))
        .send({ planId: 'sub.monthly', paymentMethodId: 'pm_1', requestId: uuid() });
      expect(created.body.subscriptionAction).toBe('created');
      return found;
    });
    await request(app).delete('/api/settings/account').set('Authorization', auth(u)).send({}).expect(200);
    expect([...state.subs.values()].map((s: any) => s.status)).toEqual(['canceled']);
  });

  it('stops it later when Stripe fails right after the deletion', async () => {
    const u = await makeUser({ stripeCustomerId: 'cus_1' });
    state.pms.set('pm_1', 'cus_1');
    await prisma.paymentMethod.create({ data: { userId: u.id, type: 'CARD', stripePaymentMethodId: 'pm_1', isDefault: true } });
    jest.spyOn(StripeService.prototype, 'listBillableSubscriptionIds').mockImplementationOnce(async () => {
      await request(app).post('/api/subscriptions/create-stripe-subscription').set('Authorization', auth(u))
        .send({ planId: 'sub.monthly', paymentMethodId: 'pm_1', requestId: uuid() }).expect(201);
      return []; // Read just before it existed.
    });
    const cancel = jest.spyOn(StripeService.prototype, 'cancelSubscriptionImmediately');
    const local = () => prisma.subscription.findFirstOrThrow({ where: { userId: u.id } });
    cancel.mockRejectedValue(new Error('Stripe is down'));
    await request(app).delete('/api/settings/account').set('Authorization', auth(u)).send({});
    cancel.mockRestore();
    const remote: any = [...state.subs.values()][0];
    Object.assign(remote, { status: 'active' });
    expect([(await reload(u)).isDeleted, (await local()).status]).toEqual([true, 'EXPIRED']);

    // The nightly job, or the next event from Stripe.
    await new StripeSubscriptionSync().syncById(remote.id);
    expect([state.subs.get(remote.id).status, (await local()).status]).toEqual(['canceled', 'EXPIRED']);
  });
});

describe('Isolation controls', () => {
  it('control: users cannot read or cancel another user\'s subscription, card or push token', async () => {
    const a = await makeUser(); const b = await makeUser();
    const s = await prisma.subscription.create({ data: { userId: a.id, planId: 'sub.monthly', provider: 'STRIPE', stripeSubscriptionId: 'sub_a', currentPeriodEnd: new Date(Date.now() + DAY) } });
    const t = await prisma.devicePushToken.create({ data: { userId: a.id, token: 'x', deviceType: 'IOS' } });
    const pm = await prisma.paymentMethod.create({ data: { userId: a.id, type: 'CARD', stripePaymentMethodId: 'pm_a' } });
    const h = auth(b);
    const out = [
      (await request(app).get(`/api/subscriptions/${s.id}`).set('Authorization', h)).status,
      (await request(app).post('/api/subscriptions/cancel-subscription').set('Authorization', h).send({ subscriptionId: s.id })).status,
      (await request(app).delete(`/api/users/push-tokens/${t.id}`).set('Authorization', h)).status,
      (await request(app).delete(`/api/payments/payment-methods/${pm.id}`).set('Authorization', h).send({})).status,
    ];
    expect(out.every((x) => x >= 400)).toBe(true);
    expect(await prisma.devicePushToken.count()).toBe(1); expect(await prisma.paymentMethod.count()).toBe(1);
  });
  it('control: profile update cannot set credits or roles; refresh token is not an access token', async () => {
    const u = await makeUser();
    await request(app).put('/api/users/profile').set('Authorization', auth(u)).send({ name: 'n', credits: 999, isStaff: true, adminRole: 'SUPER_ADMIN' });
    const x = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect([x.credits, x.isStaff, x.adminRole]).toEqual([0, false, null]);
    expect((await request(app).get('/api/users/me').set('Authorization', `Bearer ${TokenService.generateTokens(u).refresh}`)).status).toBe(401);
  });
});

describe('API-1 rate limiting', () => {
  it('adds CORS headers to 429 responses', async () => {
    let r: any; for (let i = 0; i < 101; i += 1) r = await request(app).get('/api/subscriptions/plans').set('Origin', 'http://localhost:5174');
    expect(r.status).toBe(429);
    expect(r.headers['access-control-allow-origin']).toBe('http://localhost:5174');
  });
  it('does not rate-limit provider webhooks with the public API budget', async () => {
    const codes = new Set<number>(); for (let i = 0; i < 101; i += 1) codes.add((await request(app).post('/api/webhooks/stripe').set('Content-Type', 'application/json').send('{}')).status);
    expect([...codes]).not.toContain(429);
  });
});
describe('AUTH-5 login limiter', () => {
  it('an attacker cannot lock a victim out by sending wrong passwords', async () => {
    await makeUser({ email: 'lock@example.com' }, 'right-pass-1');
    for (let i = 0; i < 5; i += 1) await request(app).post('/api/auth/login').send({ email: 'lock@example.com', password: 'wrong' });
    expect((await request(app).post('/api/auth/login').send({ email: 'lock@example.com', password: 'right-pass-1' })).status).toBe(200);
  });
});
describe('Data exposure controls', () => {
  it('control: no response leaks password hashes or MFA secrets', async () => {
    const a = await makeAdmin('SUPER_ADMIN', {}, 'pw-123456'); const u = await makeUser({}, 'pw-123456');
    const out = await Promise.all([request(app).get('/api/users/me').set('Authorization', adminAuth(a)), request(app).get(`/api/admin/users/${a.id}`).set('Authorization', adminAuth(a)), request(app).get('/api/admin/users').set('Authorization', adminAuth(a)), request(app).patch(`/api/admin/users/${u.id}`).set('Authorization', adminAuth(a)).send({ name: 'Zed' })]);
    expect(out.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(JSON.stringify(out.map((r) => r.body))).not.toMatch(/passwordHash|adminMfaSecret|\$2[aby]\$/);
  });
});
void uuid;

describe('absolute staff session age', () => {
  it('carries the original MFA time through repeated refresh and refuses both tokens at the cutoff', async () => {
    const staff = await makeAdmin('SUPPORT', { email: 'staff@example.com' }, 'staff-password');
    const clock = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(clock);
    jest.replaceProperty(process, 'env', { ...process.env, ADMIN_SESSION_MAX_AGE_SECONDS: '120' });
    const login = await request(app).post('/api/admin/auth/login').send({
      email: staff.email, password: 'staff-password', mfaCode: totp(),
    }).expect(200);
    let cookie = login.headers['set-cookie'][0].split(';')[0];
    let access = login.body.accessToken;
    for (const seconds of [60, 119]) {
      now.mockReturnValue(clock + seconds * 1000);
      const refreshed = await request(app).post('/api/admin/auth/refresh').set('Cookie', cookie).expect(200);
      cookie = refreshed.headers['set-cookie'][0].split(';')[0];
      access = refreshed.body.accessToken;
      expect(TokenService.verifyAccessToken(access).adminAuthenticatedAt).toBe(Math.floor(clock / 1000));
      await request(app).get('/api/admin/users').set('Authorization', `Bearer ${access}`).expect(200);
    }
    now.mockReturnValue(clock + 120_000);
    await request(app).get('/api/admin/users').set('Authorization', `Bearer ${access}`).expect(401);
    await request(app).post('/api/admin/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('requires a new MFA sign-in for existing cookies only when the policy is enabled', async () => {
    const staff = await makeAdmin('SUPPORT');
    const legacy = TokenService.generateTokens(staff, { adminMfa: true, adminAuthenticatedAt: null });
    const cookie = `admin_refresh_token=${legacy.refresh}`;
    jest.replaceProperty(process, 'env', { ...process.env, ADMIN_SESSION_MAX_AGE_SECONDS: '' });
    const refreshed = await request(app).post('/api/admin/auth/refresh').set('Cookie', cookie).expect(200);
    expect(TokenService.verifyAccessToken(refreshed.body.accessToken).adminAuthenticatedAt).toBeUndefined();
    process.env.ADMIN_SESSION_MAX_AGE_SECONDS = '43200';
    await request(app).post('/api/admin/auth/refresh').set('Cookie', cookie).expect(401);
    await request(app).get('/api/admin/users').set('Authorization', `Bearer ${legacy.access}`).expect(401);
  });
});
