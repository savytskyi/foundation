jest.mock('stripe', () => { const f = jest.requireActual('./fakeStripe'); return { __esModule: true, default: f.default }; });
import { X509Certificate } from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
import jwt from 'jsonwebtoken';
import { prisma, request, reset, newApp, makeUser, auth, appleNotification, DAY, uuid } from './helpers';
import { GoogleWebhookHandler } from '../../services/webhookHandlers/googleWebhookHandlers';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { IapProductService } from '../../services/iapProductService';
import { AppleSignedDataVerifier } from '../../services/apple/appleSignedDataVerifier';
import { AppleTransactionValidator } from '../../services/apple/appleTransactionValidator';
let app: any; let u: any;
beforeEach(async () => { await reset(); app = await newApp(); u = await makeUser(); });
afterEach(() => { jest.restoreAllMocks(); process.env.NODE_ENV = 'test'; });
const sub = (d: any = {}) => prisma.subscription.create({ data: { userId: u.id, planId: 'sub.monthly', provider: 'APPLE', status: 'ACTIVE', appleOriginalTransactionId: 'o1', currentPeriodEnd: new Date(Date.now() + DAY), ...d } });
const tx = (d: any = {}) => ({ originalTransactionId: 'o1', transactionId: 't2', productId: 'sub.monthly', appAccountToken: u.id, purchaseDate: Date.now(), expiresDate: Date.now() + 30 * DAY, ...d });
const apple = (b: any) => request(app).post('/api/webhooks/apple').send(b);
const cur = (id: string) => prisma.subscription.findUniqueOrThrow({ where: { id } });

describe('Apple', () => {
  it('APL-1 DID_FAIL_TO_RENEW/GRACE_PERIOD keeps the subscription usable', async () => {
    const s = await sub(); expect((await apple(appleNotification('DID_FAIL_TO_RENEW', 'GRACE_PERIOD', tx()))).status).toBe(200);
    expect((await cur(s.id)).status).toBe('PAST_DUE');
  });
  it('APL-2 SUBSCRIBED/RESUBSCRIBE reactivates an expired subscription', async () => {
    const s = await sub({ status: 'EXPIRED', currentPeriodEnd: new Date(Date.now() - DAY) });
    expect((await apple(appleNotification('SUBSCRIBED', 'RESUBSCRIBE', tx()))).status).toBe(200);
    const x = await cur(s.id); expect([x.status, x.currentPeriodEnd! > new Date()]).toEqual(['ACTIVE', true]);
  });
  it('APL-3 REFUND of a consumable is acknowledged and removes credits', async () => {
    await new IapProductService().processAppleOneTimePurchase(u, 'credits', 't-credits');
    const r = await apple(appleNotification('REFUND', undefined, tx({ originalTransactionId: 't-credits', transactionId: 't-credits', productId: 'credits', type: 'Consumable', expiresDate: undefined })));
    expect([r.status, (await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).credits]).toEqual([200, 0]);
  });
  it('APL-4 a sandbox notification is rejected when only production is allowed', async () => {
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT = 'production';
    try { const r = await apple(appleNotification('SUBSCRIBED', 'INITIAL_BUY', tx())); expect([r.status, await prisma.subscription.count()]).toEqual([400, 0]); } finally { delete process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT; }
  });
  it('APL-5 a late DID_RENEW does not shorten the paid period', async () => {
    const s = await sub(); await apple(appleNotification('DID_RENEW', undefined, tx({ transactionId: 't3', expiresDate: Date.now() + 60 * DAY })));
    await apple(appleNotification('DID_RENEW', undefined, tx({ transactionId: 't2', expiresDate: Date.now() + 30 * DAY })));
    expect((await cur(s.id)).currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 45 * DAY);
  });
  it('APL-6 the JWS verifier rejects a non-CA certificate used as an issuer', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-ca-')); const o = (...a: string[]) => execFileSync('openssl', a, { cwd: d, stdio: 'pipe' });
    const key = (k: string) => o('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${k}.key`);
    fs.writeFileSync(path.join(d, 'leaf.ext'), 'basicConstraints=critical,CA:FALSE\n');
    try {
      for (const k of ['root', 'dev', 'forged']) key(k);
      o('req', '-x509', '-new', '-key', 'root.key', '-subj', '/CN=Test Root', '-days', '30', '-out', 'root.pem');
      const sign = (n: string, ca: string) => { o('req', '-new', '-key', `${n}.key`, '-subj', `/CN=${n}`, '-out', `${n}.csr`); o('x509', '-req', '-in', `${n}.csr`, '-CA', `${ca}.pem`, '-CAkey', `${ca}.key`, '-set_serial', '7', '-days', '30', '-extfile', 'leaf.ext', '-out', `${n}.pem`); };
      sign('dev', 'root'); sign('forged', 'dev'); // "dev" is an ordinary end-entity certificate
      const pem = (n: string) => fs.readFileSync(path.join(d, n), 'utf8'); const der = (n: string) => new X509Certificate(pem(n)).raw.toString('base64');
      const jws = jwt.sign({ notificationType: 'SUBSCRIBED' }, pem('forged.key'), { algorithm: 'ES256', header: { alg: 'ES256', x5c: [der('forged.pem'), der('dev.pem'), der('root.pem')] } as any });
      process.env.NODE_ENV = 'production'; process.env.APPLE_ROOT_CA_PEM = pem('root.pem');
      expect(await new AppleSignedDataVerifier().verifyAndDecode(jws, 'transaction')).toBeNull();
    } finally { delete process.env.APPLE_ROOT_CA_PEM; fs.rmSync(d, { recursive: true, force: true }); }
  });
  it('control: duplicate Apple refund of a subscription records one refund', async () => {
    await sub(); const n = appleNotification('REFUND', undefined, tx()); await Promise.all([apple(n), apple(n), apple(n)]);
    expect(await prisma.transaction.count({ where: { type: 'REFUND' } })).toBe(1);
  });
});

const g = (notificationType: number, token = 'gt') => new GoogleWebhookHandler().handleNotification({ version: '1.0', packageName: 'com.audit.app', eventTimeMillis: String(Date.now()), subscriptionNotification: { version: '1.0', notificationType, purchaseToken: token, subscriptionId: 'sub.monthly' } }, uuid());
const verify = (d: any) => jest.spyOn(IapSubscriptionService.prototype, 'verifyGoogleReceipt').mockResolvedValue({ kind: 'androidpublisher#subscriptionPurchase', obfuscatedExternalAccountId: u.id, orderId: 'GPA.1', startTimeMillis: String(Date.now() - 30 * DAY), ...d } as any);
const gsub = (d: any = {}) => sub({ provider: 'GOOGLE', appleOriginalTransactionId: null, googlePurchaseToken: 'gt', ...d });
describe('Google', () => {
  it('GGL-1 grace period keeps access: the extended expiry is stored', async () => {
    const s = await gsub({ currentPeriodEnd: new Date(Date.now() - 1000) }); verify({ expiryTimeMillis: String(Date.now() + 3 * DAY), paymentState: 0 });
    await g(6);
    const r = await request(app).get('/api/subscriptions/user-subscriptions').set('Authorization', auth(u));
    expect([(await cur(s.id)).status, r.body.length]).toEqual(['PAST_DUE', 1]);
  });
  it('GGL-2 SUBSCRIPTION_RECOVERED restores access', async () => {
    await gsub({ status: 'PAST_DUE', currentPeriodEnd: new Date(Date.now() - DAY) }); verify({ expiryTimeMillis: String(Date.now() + 30 * DAY), paymentState: 1 });
    await g(1);
    expect((await request(app).get('/api/subscriptions/user-subscriptions').set('Authorization', auth(u))).body).toHaveLength(1);
  });
  it('GGL-3 newer, unknown notification types are acknowledged instead of retried forever', async () => { await gsub(); expect(await g(19)).toBe(true); });
  it('GGL-4 a renewal is recorded as a charge', async () => {
    await gsub(); verify({ expiryTimeMillis: String(Date.now() + 30 * DAY), paymentState: 1, orderId: 'GPA.1..0' }); expect(await g(2)).toBe(true);
    expect(await prisma.transaction.count({ where: { provider: 'GOOGLE', type: 'CHARGE' } })).toBe(1);
  });
  it('GGL-5 concurrent voided purchases remove all refunded credits', async () => {
    for (let i = 0; i < 6; i += 1) await prisma.oneTimePurchase.create({ data: { userId: u.id, productId: 'credits', amountCents: 99, currency: 'USD', status: 'SUCCEEDED', grantedCredits: 10, provider: 'GOOGLE', iapReceiptData: `v${i}`, googleOrderId: `o${i}` } });
    await prisma.user.update({ where: { id: u.id }, data: { credits: 60 } });
    await Promise.all(Array.from({ length: 6 }, (_, i) => new GoogleWebhookHandler().handleNotification({ packageName: 'com.audit.app', voidedPurchaseNotification: { purchaseToken: `v${i}`, orderId: `o${i}`, productType: 2, refundType: 1 } }, uuid())));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).credits).toBe(0);
  });
});
describe('IAP sync', () => {
  it('IAP-1 one failing item does not discard the other purchases', async () => {
    jest.spyOn(AppleTransactionValidator.prototype, 'validateSubscription').mockResolvedValue({ status: 'error', message: 'Apple 500' } as any);
    jest.spyOn(AppleTransactionValidator.prototype, 'validateOneTimePurchase').mockResolvedValue({ status: 'valid', productId: 'credits', transactionId: 'c1', originalTransactionId: 'c1', appAccountToken: u.id } as any);
    await request(app).post('/api/subscriptions/sync-iap-subscriptions').set('Authorization', auth(u)).send({ appleSubscriptions: [{ transactionId: 'bad', productId: 'sub.monthly' }], appleProducts: [{ transactionId: 'c1', productId: 'credits' }] });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).credits).toBe(10);
  });
  it('CRD-1 (latent, no caller) concurrent consumeCredits cannot overspend', async () => {
    await prisma.user.update({ where: { id: u.id }, data: { credits: 10 } });
    await Promise.all(Array.from({ length: 6 }, () => new IapProductService().consumeCredits(u.id, 10)));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).credits).toBeGreaterThanOrEqual(0);
  });
});
