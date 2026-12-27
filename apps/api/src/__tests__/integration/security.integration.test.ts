import { createFirstAdmin } from '../../scripts/createAdmin';
import { reconcileBilling } from '../../scripts/reconcileBilling';
import { seedDatabase } from '../../scripts/seed';
import { AppleAppStoreApiClient } from '../../services/apple/appleAppStoreApiClient';
import { encryptAdminSecret } from '../../services/adminMfaService';
import { EmailService } from '../../services/emailService';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { TokenService } from '../../services/tokenService';
import {
  adminAuth, auth, DAY, makeAdmin, makeUser, newApp, prisma, request, reset, stubEmail, totp, TOTP_SECRET, uuid,
} from './helpers';

let app: any;
beforeEach(async () => {
  await reset();
  stubEmail();
  app = await newApp();
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
  delete process.env.APPLE_ISSUER_ID;
});
const reload = (user: any) => prisma.user.findUniqueOrThrow({ where: { id: user.id } });

it('leaves one usable sign-in method after concurrent social disconnections', async () => {
  const user = await makeUser({ passwordHash: null, phoneNumber: null, googleId: uuid(), appleId: uuid() });
  const remove = (provider: string) => request(app).delete(`/api/settings/social/${provider}`)
    .set('Authorization', auth(user));
  const responses = await Promise.all([remove('google'), remove('apple')]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  const stored = await reload(user);
  expect([stored.googleId, stored.appleId].filter(Boolean)).toHaveLength(1);
});

describe('admin MFA', () => {
  const login = (mfaCode: string) => request(app).post('/api/admin/auth/login')
    .send({ email: 'boss@example.com', password: 'password-1', mfaCode });

  it('lets a code sign in once, also when it is sent in parallel', async () => {
    await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'password-1');
    const code = totp();
    const statuses = (await Promise.all([login(code), login(code), login(code)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 401, 401]);
  });

  it('refuses a sign-in with a code that was used for an action', async () => {
    const admin = await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'password-1');
    const user = await makeUser();
    const code = totp();
    const patch = () => request(app).patch(`/api/admin/users/${user.id}`).set('Authorization', adminAuth(admin))
      .send({ credits: 5, mfaCode: code });
    expect([(await patch()).status, (await patch()).status, (await login(code)).status]).toEqual([200, 200, 401]);
  });

  it('stores the secret encrypted, and encrypts an old plain one at the next sign-in', async () => {
    process.env.ADMIN_MFA_ENCRYPTION_KEY = 'integration-test-encryption-key-0123456789';
    const admin = await makeAdmin('SUPER_ADMIN', { email: 'boss@example.com' }, 'password-1');
    expect((await login(totp())).status).toBe(200);
    const stored = (await reload(admin)).adminMfaSecret!;
    expect(stored).toMatch(/^enc:v1:/);
    expect(stored).not.toContain(TOTP_SECRET);

    await prisma.user.update({ where: { id: admin.id }, data: { adminMfaLastStep: null, adminMfaSecret: encryptAdminSecret(TOTP_SECRET) } });
    expect((await login(totp())).status).toBe(200);
  });

  it('answers a wrong password or code during enrolment without ending the session', async () => {
    const admin = await makeAdmin('SUPPORT', { adminMfaEnabled: false }, 'password-1');
    const post = (path: string, body: object) => request(app).post(`/api/admin/auth/mfa/${path}`).set('Authorization', auth(admin)).send(body);
    const wrongPassword = await post('setup', { password: 'wrong' });
    const wrongCode = await post('verify', { password: 'password-1', mfaCode: totp() === '000000' ? '000001' : '000000' });
    expect([wrongPassword.status, wrongPassword.body.code]).toEqual([400, 'INVALID_PASSWORD']);
    expect([wrongCode.status, wrongCode.body.code]).toEqual([403, 'ADMIN_MFA_INVALID_CODE']);
  });

  it('names the reason when the admin API is refused', async () => {
    const admin = await makeAdmin('SUPER_ADMIN');
    const list = (header: string) => request(app).get('/api/admin/users').set('Authorization', header);
    expect((await list(auth(admin))).body.code).toBe('ADMIN_MFA_SESSION_REQUIRED');
    expect((await list(auth(await makeUser()))).body.code).toBe('ADMIN_ACCESS_REQUIRED');
  });
});

describe('admin changes', () => {
  it.each([
    ['subscriptions', { planId: 'sub.monthly', hours: 24 }, () => prisma.subscription.count()],
    ['purchases', { productId: 'credits', quantity: 2 }, () => prisma.oneTimePurchase.count()],
  ])('grants %s once per request ID', async (path, body, count) => {
    const admin = await makeAdmin('BILLING');
    const user = await makeUser();
    const grant = (extra: object) => request(app).post(`/api/admin/users/${user.id}/${path}`)
      .set('Authorization', adminAuth(admin)).send({ ...body, mfaCode: totp(), ...extra });
    const requestId = uuid();
    const responses = await Promise.all([grant({ requestId }), grant({ requestId }), grant({ requestId })]);
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(await count()).toBe(path === 'purchases' ? 2 : 1);
    expect(await prisma.adminAuditLog.count()).toBe(1);

    const other = await grant({ requestId, ...(path === 'purchases' ? { quantity: 3 } : { hours: 48 }) });
    expect([other.status, other.body.code]).toEqual([409, 'REQUEST_ENDED']);
  });

  it('lets a billing admin give nothing to staff, themselves included', async () => {
    const billing = await makeAdmin('BILLING');
    const support = await makeAdmin('SUPPORT', { email: 'support@example.com' });
    for (const staff of [billing, support]) {
      const send = (method: 'post' | 'patch', path: string, body: object) => request(app)[method](`/api/admin/users/${staff.id}${path}`)
        .set('Authorization', adminAuth(billing)).send({ ...body, mfaCode: totp() });
      const answers = [
        await send('post', '/subscriptions', { planId: 'sub.monthly', hours: 24, requestId: uuid() }),
        await send('post', '/purchases', { productId: 'credits', quantity: 1, requestId: uuid() }),
        await send('patch', '', { credits: 100 }),
        await send('patch', '', { name: 'Changed' }),
      ];
      expect(answers.map((r) => r.status)).toEqual([403, 403, 403, 403]);
      expect((await reload(staff)).credits).toBe(0);
    }
    expect([await prisma.subscription.count(), await prisma.oneTimePurchase.count(), await prisma.adminAuditLog.count()]).toEqual([0, 0, 0]);
  });

  it.each([
    ['post', '/users/:id/subscriptions', { planId: 'sub.monthly', hours: 24 }, 'BILLING'],
    ['post', '/users/:id/purchases', { productId: 'credits', quantity: 1 }, 'BILLING'],
    ['patch', '/users/:id', { credits: 5 }, 'BILLING'],
    ['patch', '/users/:id', { email: 'taken@example.com' }, 'SUPER_ADMIN'],
    ['patch', '/users/:id', { isStaff: true, adminRole: 'BILLING' }, 'SUPER_ADMIN'],
    ['patch', '/users/:id', { isActive: false }, 'SUPER_ADMIN'],
    ['post', '/subscription-plans', { name: 'New', priceCents: 100, currency: 'USD', interval: 'MONTH' }, 'BILLING'],
    ['patch', '/subscription-plans/sub.monthly', { description: 'Updated from billing' }, 'BILLING'],
    ['post', '/products', { name: 'New', priceCents: 100, currency: 'USD', isConsumable: true, value: 1 }, 'BILLING'],
    ['patch', '/products/credits', { priceCents: 1 }, 'BILLING'],
  ] as const)('%s %s %j needs the role %s and a fresh code', async (method, path, body, role) => {
    const user = await makeUser();
    const call = (admin: any, mfaCode?: string) => request(app)[method](`/api/admin${path.replace(':id', user.id)}`)
      .set('Authorization', adminAuth(admin)).send({ ...body, ...(mfaCode && { mfaCode }) });
    const lower = role === 'SUPER_ADMIN' ? ['SUPPORT', 'BILLING'] as const : ['SUPPORT'] as const;
    for (const other of lower) {
      expect((await call(await makeAdmin(other, { email: `${other}@example.com`.toLowerCase() }), totp())).status).toBe(403);
    }
    const allowed = await makeAdmin(role, { email: 'allowed@example.com' });
    for (const code of [undefined, '000000']) {
      const refused = await call(allowed, code);
      expect([400, 403]).toContain(refused.status);
    }
    expect(await prisma.adminAuditLog.count()).toBe(0);
    expect(await reload(user)).toMatchObject({ credits: 0, isStaff: false, isActive: true, email: user.email });
    expect((await call(allowed, totp())).status).toBeLessThan(300);
  });

  it('does not overwrite credits that changed in the meantime', async () => {
    const admin = await makeAdmin('BILLING');
    const user = await makeUser({ credits: 10 });
    const save = (expectedCredits: number) => request(app).patch(`/api/admin/users/${user.id}`)
      .set('Authorization', adminAuth(admin)).send({ credits: 20, expectedCredits, mfaCode: totp() });
    const stale = await save(5);
    expect([stale.status, stale.body.code, (await reload(user)).credits]).toEqual([409, 'CREDITS_CHANGED', 10]);
    expect([(await save(10)).status, (await reload(user)).credits]).toEqual([200, 20]);
  });

  it('records catalogue changes', async () => {
    const admin = await makeAdmin('BILLING');
    await request(app).patch('/api/admin/products/credits').set('Authorization', adminAuth(admin))
      .send({ priceCents: 150, mfaCode: totp() }).expect(200);
    expect(await prisma.adminAuditLog.findFirstOrThrow()).toMatchObject({
      action: 'PRODUCT_UPDATED', actorUserId: admin.id, details: { productId: 'credits', changes: { priceCents: { from: expect.any(Number), to: 150 } } },
    });
  });
});

describe('sensitive account changes', () => {
  it.each([
    ['post', '/api/settings/email/request-update', { newEmail: 'new@example.com' }],
    ['post', '/api/auth/phone/update/verify', { phoneNumber: '+15005550006', verificationCode: '123456' }],
    ['post', '/api/settings/social/connect', { provider: 'google', authToken: 't' }],
    ['delete', '/api/settings/account', {}],
  ])('%s %s needs the current password', async (method, path, body) => {
    const user = await makeUser({}, 'password-1');
    const send = (extra: object) => (request(app) as any)[method](path).set('Authorization', auth(user)).send({ ...body, ...extra });
    const missing = await send({});
    const wrong = await send({ password: 'nope' });
    expect([missing.status, missing.body.code]).toEqual([400, 'PASSWORD_REQUIRED']);
    expect([wrong.status, wrong.body.code]).toEqual([400, 'INVALID_PASSWORD']);
    expect(await reload(user)).toMatchObject({ email: user.email, phoneNumber: null, isDeleted: false });
  });

  it('tells the current address about the change', async () => {
    const user = await makeUser({}, 'password-1');
    await request(app).post('/api/settings/email/request-update').set('Authorization', auth(user))
      .send({ newEmail: 'new@example.com', password: 'password-1' }).expect(200);
    expect(EmailService.prototype.sendEmailChangeNotice).toHaveBeenCalledWith(expect.objectContaining({ email: user.email }));
  });
});

describe('logout', () => {
  it('ends all sessions with only a refresh token, and an old copy cannot do it again', async () => {
    const user = await makeUser();
    const { refresh } = TokenService.generateTokens(user);
    const logout = () => request(app).post('/api/auth/logout').set('Authorization', 'Bearer expired').send({ refreshToken: refresh });
    expect((await logout()).status).toBe(204);
    expect((await reload(user)).tokenVersion).toBe(user.tokenVersion + 1);
    expect((await logout()).status).toBe(204);
    expect((await reload(user)).tokenVersion).toBe(user.tokenVersion + 1);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: refresh })).status).toBe(401);
  });

  it('works without any token', async () => {
    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
  });

  it('ends an admin session with only the cookie', async () => {
    const admin = await makeAdmin('SUPPORT', { email: 'boss@example.com' }, 'password-1');
    const login = await request(app).post('/api/admin/auth/login').send({ email: 'boss@example.com', password: 'password-1', mfaCode: totp() });
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    const response = await request(app).post('/api/admin/auth/logout').set('Cookie', cookie);
    expect(response.status).toBe(204);
    expect(response.headers['set-cookie'][0]).toMatch(/=;/);
    expect((await reload(admin)).tokenVersion).toBe(admin.tokenVersion + 1);
  });
});

describe('rate limits', () => {
  it('do not let a stranger lock somebody out of password reset', async () => {
    app = await newApp({ trustProxy: true });
    const user = await makeUser();
    const ask = (address: string) => request(app).post('/api/auth/password-reset').set('X-Forwarded-For', address).send({ email: user.email });
    for (let i = 0; i < 6; i += 1) await ask('203.0.113.1');
    (EmailService.prototype.sendPasswordResetEmail as jest.Mock).mockClear();
    await ask('203.0.113.2');
    expect(EmailService.prototype.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
  });

  it('give signed-in users their own budget and answer with JSON', async () => {
    for (let i = 0; i < 100; i += 1) await request(app).get('/api/nothing');
    const anonymous = await request(app).get('/api/nothing');
    expect([anonymous.status, anonymous.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect(anonymous.headers['retry-after']).toBeDefined();
    expect((await request(app).get('/api/nothing').set('Authorization', 'Bearer made-up')).status).toBe(429);
    expect((await request(app).get('/api/nothing').set('Authorization', auth(await makeUser()))).status).toBe(404);
  });
});

describe('operations', () => {
  it('reports the database state', async () => {
    expect((await request(app).get('/health')).body).toMatchObject({ status: 'OK', checks: { database: 'ok', redis: 'not_configured' } });
    jest.spyOn(prisma, '$queryRaw').mockRejectedValue(new Error('down') as never);
    expect((await request(app).get('/health')).status).toBe(503);
    expect((await request(app).get('/health/live')).status).toBe(200);
  });

  it('answers malformed input with 4xx', async () => {
    const admin = await makeAdmin('SUPER_ADMIN');
    const get = (path: string) => request(app).get(path).set('Authorization', adminAuth(admin));
    expect((await get('/api/admin/users/not-an-id')).status).toBe(404);
    expect((await get('/api/admin/users/a%00b')).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'a\u0000b' })).status).toBe(400);
  });

  it('seeds repeatedly without touching purchases or edited FAQs', async () => {
    await seedDatabase();
    const user = await makeUser();
    await prisma.oneTimePurchase.create({ data: { userId: user.id, productId: 'credits', amountCents: 1, currency: 'USD', provider: 'STRIPE', status: 'SUCCEEDED' } });
    const faq = await prisma.fAQ.findFirstOrThrow();
    await prisma.fAQ.update({ where: { id: faq.id }, data: { answer: 'edited' } });
    await seedDatabase();
    expect(await prisma.oneTimePurchase.count()).toBe(1);
    expect((await prisma.fAQ.findUniqueOrThrow({ where: { id: faq.id } })).answer).toBe('edited');
  });

  it('creates the first admin once and never promotes an existing account', async () => {
    const input = { email: 'First@example.com', password: 'a-long-password' };
    await makeUser({ email: 'taken@example.com' });
    await expect(createFirstAdmin({ ...input, email: 'taken@example.com' })).rejects.toThrow('already registered');
    await expect(createFirstAdmin({ ...input, password: 'short' })).rejects.toThrow('ADMIN_BOOTSTRAP');
    expect(await createFirstAdmin(input)).toMatchObject({ email: 'first@example.com', adminRole: 'SUPER_ADMIN', adminMfaEnabled: false });
    await expect(createFirstAdmin({ ...input, email: 'second@example.com' })).rejects.toThrow('already exists');
  });
});

describe('store reconciliation', () => {
  const ended = (data: object) => makeUser().then((user) => prisma.subscription.create({
    data: { userId: user.id, planId: 'sub.monthly', status: 'ACTIVE', provider: 'APPLE', currentPeriodStart: new Date(Date.now() - 31 * DAY), currentPeriodEnd: new Date(Date.now() - DAY), ...data },
  }));
  const load = (id: string) => prisma.subscription.findUniqueOrThrow({ where: { id } });

  it('applies a missed Apple renewal and a missed refund', async () => {
    process.env.APPLE_ISSUER_ID = 'issuer';
    process.env.STRIPE_SECRET_KEY = '';
    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: 'sub.monthly' } });
    const renewed = await ended({ appleOriginalTransactionId: 'o1' });
    const refunded = await ended({ appleOriginalTransactionId: 'o2', currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 29 * DAY) });
    jest.spyOn(AppleAppStoreApiClient.prototype, 'getSubscriptionState').mockImplementation(async (id) => ({
      status: id === 'o1' ? 1 : 5,
      transaction: {
        transactionId: `${id}-t`, originalTransactionId: id, productId: plan.appleProductId, purchaseDate: Date.now() - DAY, expiresDate: Date.now() + 29 * DAY,
        ...(id === 'o2' && { revocationDate: Date.now() - 1000 }),
      },
      renewal: { autoRenewStatus: 1 },
    }));

    expect((await reconcileBilling()).failed).toBe(0);
    expect((await load(renewed.id)).currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now());
    expect((await load(refunded.id)).status).toBe('EXPIRED');
  });

  it('applies a missed Google renewal and reports an outage', async () => {
    process.env.STRIPE_SECRET_KEY = '';
    const subscription = await ended({ provider: 'GOOGLE', googlePurchaseToken: 'gt' });
    const google = jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt');
    google.mockResolvedValue({ error: true, message: 'unavailable' });
    expect((await reconcileBilling()).failed).toBe(1);
    expect((await load(subscription.id)).status).toBe('ACTIVE');

    google.mockResolvedValue({ kind: 'androidpublisher#subscriptionPurchase', orderId: 'GPA.1..1', startTimeMillis: String(Date.now() - 31 * DAY), expiryTimeMillis: String(Date.now() + 29 * DAY), paymentState: 1 });
    expect((await reconcileBilling()).failed).toBe(0);
    expect((await load(subscription.id)).currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('guessing inside a session', () => {
  it('stops wrong passwords across all protected actions, for this user only', async () => {
    const [user, other] = [await makeUser({}, 'password-1'), await makeUser({}, 'password-1')];
    const remove = (u: any, password: string) =>
      request(app).delete('/api/settings/account').set('Authorization', auth(u)).send({ password });
    const change = (password: string) => request(app).post('/api/settings/email/request-update')
      .set('Authorization', auth(user)).send({ newEmail: 'new@example.com', password });
    for (let i = 0; i < 5; i += 1) {
      expect((await remove(user, 'wrong-pass')).body.code).toBe('INVALID_PASSWORD');
      expect((await change('wrong-pass')).body.code).toBe('INVALID_PASSWORD');
    }
    const blocked = await remove(user, 'password-1');
    expect([blocked.status, blocked.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect((await remove(other, 'password-1')).status).toBeLessThan(300);
  });

  it('stops wrong MFA codes, but does not count other admin errors', async () => {
    const [admin, user] = [await makeAdmin('SUPER_ADMIN'), await makeUser()];
    const patch = (body: any) => request(app).patch(`/api/admin/users/${user.id}`).set('Authorization', adminAuth(admin)).send(body);
    for (let i = 0; i < 12; i += 1) expect((await patch({ unknown: 1 })).status).toBe(400);
    for (let i = 0; i < 10; i += 1) expect((await patch({ isStaff: true, mfaCode: '000000' })).body.code).toBe('ADMIN_MFA_INVALID_CODE');
    expect((await patch({ isStaff: true, mfaCode: totp() })).status).toBe(429);
  });
});

describe('outages', () => {
  it('keep customers and admins signed in when a refresh cannot reach the database', async () => {
    const [user, admin] = [await makeUser(), await makeAdmin('SUPER_ADMIN')];
    const find = jest.spyOn(prisma.user, 'findUnique').mockRejectedValue(new Error('database is down'));
    const customer = await request(app).post('/api/auth/refresh').send({ refreshToken: TokenService.generateTokens(user).refresh });
    const cookie = `admin_refresh_token=${TokenService.generateTokens(admin, { adminMfa: true }).refresh}`;
    const staff = await request(app).post('/api/admin/auth/refresh').set('Cookie', cookie);
    find.mockRestore();
    expect([customer.status, staff.status, staff.headers['set-cookie']]).toEqual([500, 500, undefined]);
  });

  it('do not reveal which addresses have an account', async () => {
    const user = await makeUser();
    jest.spyOn(EmailService.prototype, 'sendPasswordResetEmail').mockRejectedValue(new Error('mail is down'));
    const ask = (email: string) => request(app).post('/api/auth/password-reset').send({ email });
    const [known, unknown] = [await ask(user.email!), await ask('nobody@example.com')];
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    expect(known.status).toBe(200);
  });
});
