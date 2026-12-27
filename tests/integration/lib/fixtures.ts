import { randomInt, createHmac } from 'node:crypto';
import { expect, test as base, type Page } from '@playwright/test';
import { urls } from './config';
import { installProviders } from './providers';

export { expect, urls };
export const PASSWORD = 'ecosystem-password';

export type Account = { id: string; email: string; password: string; card: string };
export type Admin = { id: string; email: string; password: string; secret: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Answer = { status: number; body: any; headers: Headers };

export async function control<T = unknown>(operation: string, body: object = {}): Promise<T> {
  const response = await fetch(`${urls.control}/${operation}`, { method: 'POST', body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(`Control ${operation}: ${result.error}`);
  return result as T;
}

export function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export class Api {
  constructor(private readonly address: string) {}

  async send(method: string, path: string, token?: string | null, body?: unknown): Promise<Answer> {
    const response = await fetch(`${urls.api}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': this.address, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
  }

  tryLogin({ email, password }: Pick<Account, 'email' | 'password'>) {
    return this.send('POST', '/api/auth/login', null, { email, password });
  }

  async login(account: Pick<Account, 'email' | 'password'>): Promise<{ access: string; refresh: string }> {
    const answer = await this.tryLogin(account);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body;
  }

  async adminLogin({ email, password, secret }: Admin): Promise<string> {
    const answer = await this.send('POST', '/api/admin/auth/login', null, { email, password, mfaCode: totp(secret) });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body.accessToken;
  }
}

type Seen = { url: string; method: string; status: number };
type Fixtures = {
  address: string;
  api: Api;
  /** Every request the browser sent to the API, with the answer. */
  traffic: Seen[];
  /** Hosts outside this computer that a page asked for. They are never contacted. */
  outside: Set<string>;
};

export const test = base.extend<Fixtures>({
  address: async ({}, provide) => provide(`10.${randomInt(1, 255)}.${randomInt(1, 255)}.${randomInt(1, 255)}`),
  api: async ({ address }, provide) => provide(new Api(address)),
  outside: async ({}, provide) => provide(new Set()),
  traffic: [
    async ({ context, address, outside }, provide) => {
      const seen: Seen[] = [];
      await context.setExtraHTTPHeaders({ 'X-Forwarded-For': address });
      await installProviders(context, outside);
      context.on('response', (response) => {
        const url = new URL(response.url());
        if (url.origin === urls.api) seen.push({ url: url.pathname, method: response.request().method(), status: response.status() });
      });
      await provide(seen);
      // An unknown route or a crash is a broken contract, whatever the page made of it.
      expect(seen.filter(({ status }) => status === 404 || status === 500)).toEqual([]);
    },
    { auto: true },
  ],
});

export async function signIn(page: Page, account: Pick<Account, 'email' | 'password'>, path = '/dashboard') {
  await page.goto(`${urls.web}${path}`);
  await page.getByLabel('Email address').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${urls.web}${path}`);
}

export async function signUp(page: Page, name = 'Ada Visitor') {
  const email = `visitor-${Date.now().toString(36)}${randomInt(1e6)}@example.com`;
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  return { email, password: PASSWORD };
}

export async function openAdmin(page: Page, admin: Admin, path = '/users') {
  await page.goto(`${urls.admin}${path}`);
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Password').fill(admin.password);
  const code = page.getByLabel(/code/i);
  if (await code.count()) await code.first().fill(totp(admin.secret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`${urls.admin}${path}`);
}

/** Subscribes through the API and lets the bank confirm the first payment. */
export async function subscribe(api: Api, account: Account, token: string, planId = 'sub.monthly') {
  const answer = await api.send('POST', '/api/subscriptions/create-stripe-subscription', token, {
    planId, paymentMethodId: account.card, requestId: crypto.randomUUID(),
  });
  expect(answer.status, JSON.stringify(answer.body)).toBeLessThan(300);
  if (answer.body.paymentIntentClientSecret) await control('stripe/confirm', { clientSecret: answer.body.paymentIntentClientSecret });
  return answer;
}

/** The plans that give this customer access now, by the server's decision. */
export async function entitledPlans(api: Api, token: string): Promise<string[]> {
  const { body } = await api.send('GET', '/api/subscriptions/user-subscriptions', token);
  return body.filter((s: { isEntitled: boolean }) => s.isEntitled).map((s: { plan: { id: string } }) => s.plan.id);
}

export const credits = async (api: Api, token: string): Promise<number> => (await api.send('GET', '/api/users/credits', token)).body.credits;

export const plan = (page: Page, name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
