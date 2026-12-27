import request from 'supertest';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import http from 'http';
import jwt from 'jsonwebtoken';
import prisma, { disconnectDatabases } from '../../lib/database';
import { createApp } from '../../index';
import { TokenService } from '../../services/tokenService';
import { EmailService } from '../../services/emailService';
import { iapProducts, subscriptionPlans } from '../../scripts/seedIAPs';

export { prisma, request };
export const DAY = 86400_000;
export const uuid = () => crypto.randomUUID();

let server: http.Server | undefined;
/**
 * Starts the app on 127.0.0.1. Left to itself, supertest listens on all addresses,
 * and then another program that holds the same port on 127.0.0.1 answers instead.
 */
export async function newApp({ trustProxy = false } = {}): Promise<http.Server> {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  const app = createApp();
  if (trustProxy) app.set('trust proxy', true);
  server = http.createServer(app);
  await new Promise<void>((resolve, reject) => server!.once('error', reject).listen(0, '127.0.0.1', resolve));
  return server;
}
if (typeof afterAll === 'function') {
  afterAll(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    await disconnectDatabases();
  });
}

export async function reset() {
  const t = await prisma.$queryRawUnsafe<any[]>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`);
  await prisma.$executeRawUnsafe(`TRUNCATE ${t.map((x) => `"${x.tablename}"`).join(',')} CASCADE`);
  for (const p of iapProducts) await prisma.product.create({ data: p as any });
  for (const p of subscriptionPlans) await prisma.subscriptionPlan.create({ data: { ...p, stripePriceId: `price_${p.id}` } as any });
}
export function stubEmail() {
  for (const m of ['sendPasswordResetEmail', 'sendWelcomeEmail', 'sendEmailSignupVerification', 'sendEmailChangeVerification', 'sendEmailChangeNotice', 'sendSupportRequestEmail'] as const)
    jest.spyOn(EmailService.prototype, m as any).mockResolvedValue(undefined as any);
}
let n = 0;
export async function makeUser(d: any = {}, password?: string) {
  n += 1;
  return prisma.user.create({ data: { name: `U${n}`, email: `u${n}-${Date.now()}@example.com`, emailVerified: true,
    ...(password ? { passwordHash: await bcrypt.hash(password, 4) } : {}), ...d } });
}
export const auth = (u: any) => `Bearer ${TokenService.generateTokens(u).access}`;
/** A session that passed the MFA check, as the admin login issues it. */
export const adminAuth = (u: any) => `Bearer ${TokenService.generateTokens(u, { adminMfa: true }).access}`;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
export function totp(secret = TOTP_SECRET) {
  let bits = ''; for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(c).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const makeAdmin = (role: string, d: any = {}, pw?: string) =>
  makeUser({ isStaff: true, adminRole: role, adminMfaEnabled: true, adminMfaSecret: TOTP_SECRET, ...d }, pw);
// Unsigned-by-Apple fixture; the backend skips Apple signature checks when NODE_ENV=test.
export const appleJws = (p: any) => jwt.sign(p, 'fixture');
export function appleNotification(type: string, subtype: string | undefined, tx: any, renewal: any = {}, data: any = {}) {
  return { signedPayload: appleJws({ notificationType: type, ...(subtype ? { subtype } : {}), notificationUUID: uuid(), version: '2.0', signedDate: Date.now(),
    data: { bundleId: 'com.audit.app', environment: 'Sandbox', signedTransactionInfo: appleJws({ bundleId: 'com.audit.app', ...tx }), signedRenewalInfo: appleJws(renewal), ...data } }) };
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
