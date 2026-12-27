import { createHmac } from 'node:crypto';
import { expect, type BrowserContext } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL || 'http://localhost:3100';

// Published by the backend's sandbox. These accounts exist nowhere else.
export const PASSWORD = 'sandbox-password';
export const SANDBOX_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const STEP_MS = 30_000;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function totp(secret = SANDBOX_TOTP_SECRET): string {
  const bits = [...secret].map((char) => BASE32.indexOf(char).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / STEP_MS)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash[19] & 15;

  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A code signs in only once, so a second sign-in has to wait for the next one. */
export const waitForNextCode = () => new Promise((resolve) => setTimeout(resolve, STEP_MS - (Date.now() % STEP_MS) + 500));

type Answer = {
  status: number;
  // The tests read many different answers, and check the parts they use.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  cookie: string | null;
};

export async function api(method: string, path: string, token?: string | null, body?: unknown): Promise<Answer> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();

  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get('set-cookie') };
}

export type AdminSession = { token: string; refreshToken: string; id: string; secret: string };

function toSession(answer: Answer, secret: string): AdminSession {
  return {
    token: answer.body.accessToken,
    refreshToken: /admin_refresh_token=([^;]+)/.exec(answer.cookie ?? '')![1],
    id: answer.body.user.id,
    secret,
  };
}

const sessions = new Map<string, Promise<AdminSession>>();

/** Signs a sandbox admin in once and shares the session between tests. */
export function adminSession(email: 'admin@example.com' | 'support@example.com'): Promise<AdminSession> {
  if (!sessions.has(email)) {
    sessions.set(email, (async () => {
      const login = () => api('POST', '/api/admin/auth/login', null, { email, password: PASSWORD, mfaCode: totp() });
      let answer = await login();

      if (answer.status === 401) {
        await waitForNextCode();
        answer = await login();
      }

      expect(answer.status, `Sign-in of ${email}. Is the sandbox running at ${API_URL}?`).toBe(200);
      return toSession(answer, SANDBOX_TOTP_SECRET);
    })());
  }

  return sessions.get(email)!;
}

export async function registerCustomer(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@example.com`;
  const answer = await api('POST', '/api/auth/register', null, { name, email, password: PASSWORD });
  expect(answer.status).toBe(201);

  return { email, id: answer.body.user.id as string, token: answer.body.access as string };
}

/** The sandbox has no billing admin, so this creates and enrolls one. */
export async function createBillingAdmin() {
  const boss = await adminSession('admin@example.com');
  const person = await registerCustomer('Billing');
  await api('PATCH', `/api/admin/users/${person.id}`, boss.token, {
    isStaff: true,
    adminRole: 'BILLING',
    emailVerified: true,
    mfaCode: totp(),
  });
  const login = await api('POST', '/api/admin/auth/login', null, { email: person.email, password: PASSWORD });
  const tokenBeforeMfa: string = login.body.accessToken;
  const setup = await api('POST', '/api/admin/auth/mfa/setup', tokenBeforeMfa, { password: PASSWORD });
  const secret: string = setup.body.secret;
  const verified = await api('POST', '/api/admin/auth/mfa/verify', tokenBeforeMfa, { password: PASSWORD, mfaCode: totp(secret) });

  return { session: toSession(verified, secret), tokenBeforeMfa };
}

/** Opens the panel as an admin who is already signed in. */
export async function openSession(context: BrowserContext, session: AdminSession) {
  await context.addCookies([
    {
      name: 'admin_refresh_token',
      value: session.refreshToken,
      domain: new URL(API_URL).hostname,
      path: '/api/admin/auth',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}
