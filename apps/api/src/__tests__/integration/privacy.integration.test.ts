/** What really leaves the API for PostHog and Sentry, read from the requests, and what stays in the database. */
import { spawn, type ChildProcess } from 'child_process';
import { once } from 'events';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import { createInterface } from 'readline';
import { deleteUserAccount } from '../../services/accountDeletionService';
import { trackPurchaseCompleted } from '../../services/userAnalyticsService';
import { auth, makeUser, newApp, prisma, request, reset, stubEmail, wait } from './helpers';

jest.mock('stripe', () => ({ __esModule: true, default: jest.requireActual('./fakeStripe').default }));

const attribution = {
  anonymousId: 'visitor-1', sessionId: 'session-1', utmSource: 'newsletter', landingPath: '/signup?gclid=click-1', gclid: 'click-1', appsflyerId: 'af-1',
};
const both = { analytics: true, marketing: true };
const purchase = { purchaseKind: 'one_time', provider: 'stripe', productId: 'credits', productName: 'Credits', priceCents: 500, currency: 'USD' } as const;

let received: string[] = [];
let collector: http.Server;
let collectorPort: number;
beforeAll(async () => {
  collector = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => { received.push(`${req.url}\n${Buffer.concat(chunks).toString()}`); res.end('{}'); });
  });
  await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
  collectorPort = (collector.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => collector.close(() => resolve()));
});

let app: http.Server;
beforeEach(async () => {
  await reset();
  stubEmail();
  received = [];
  process.env.POSTHOG_API_KEY = 'phc_test';
  process.env.POSTHOG_HOST = `http://127.0.0.1:${collectorPort}`;
  app = await newApp();
});
afterEach(() => {
  delete process.env.POSTHOG_API_KEY;
  delete process.env.POSTHOG_HOST;
  jest.restoreAllMocks();
});

const register = (over = {}) => request(app).post('/api/auth/register')
  .send({ name: 'Ada Lovelace', email: 'ada@example.com', password: 'password-1', attribution, ...over });
const chooses = (user: any, consent: object) => request(app).put('/api/users/consent').set('Authorization', auth(user)).send(consent);
const stored = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

describe('analytics', () => {
  it('stores and sends nothing about somebody who was never asked, whatever the client sends', async () => {
    const { body, status } = await register();
    expect(status).toBe(201);
    expect(body.user.consent).toBeNull();

    const user = await stored(body.user.id);
    await request(app).post('/api/auth/login').send({ email: 'ada@example.com', password: 'password-1', attribution });
    const saved = await request(app).post('/api/users/attribution').set('Authorization', auth(user)).send({ attribution });
    await trackPurchaseCompleted({ user, attribution, ...purchase });

    expect(saved.body).toEqual({ attribution: null });
    expect((await stored(user.id)).attribution).toBeNull();
    expect(received).toEqual([]);
  });

  it('sends the ID but no name, address or phone number after consent', async () => {
    const { body } = await register({ consent: both });
    expect(body.user.consent).toEqual(both);
    expect((await stored(body.user.id)).attribution).toEqual({ ...attribution, landingPath: '/signup' });

    const sent = received.join('\n');
    expect(sent).toContain('signup_success');
    expect(sent).toContain(body.user.id);
    expect(sent).toContain('click-1');
    expect(sent).not.toMatch(/Ada|Lovelace|example\.com|password-1/);
  });

  it('keeps advertising IDs out when only analytics was allowed', async () => {
    const { body } = await register({ consent: { analytics: true, marketing: false } });

    expect(received.join('\n')).toContain('newsletter');
    expect(received.join('\n')).not.toMatch(/click-1|af-1/);
    expect(JSON.stringify((await stored(body.user.id)).attribution)).not.toMatch(/click-1|af-1/);
  });

  it('does not let a sign-in change the choice of an existing account', async () => {
    const user = await makeUser({ email: 'old@example.com' }, 'password-1');
    const answer = await request(app).post('/api/auth/login').send({ email: 'old@example.com', password: 'password-1', consent: both });

    expect(answer.status).toBe(400);
    expect((await stored(user.id)).analyticsConsent).toBeNull();
  });

  it('refuses an incomplete choice', async () => {
    const user = await makeUser();
    expect((await chooses(user, { analytics: true })).status).toBe(400);
    expect((await chooses(user, { analytics: 'true', marketing: false })).status).toBe(400);
    expect((await request(app).put('/api/users/consent').send(both)).status).toBe(401);
  });

  it('stops and deletes on withdrawal, also for a purchase that was already running', async () => {
    const { body } = await register({ consent: both });
    const before = await stored(body.user.id);
    const other = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
    for (const userId of [before.id, other.id]) {
      await prisma.oneTimePurchase.create({ data: { userId, productId: 'credits', provider: 'STRIPE', amountCents: 500, currency: 'USD', status: 'SUCCEEDED', attribution } as any });
      await prisma.subscription.create({ data: { userId, planId: 'sub.monthly', provider: 'APPLE', attribution } as any });
    }
    received = [];

    expect((await chooses(before, { analytics: false, marketing: false })).body).toEqual({ consent: { analytics: false, marketing: false } });
    await trackPurchaseCompleted({ user: before, attribution, ...purchase });
    await request(app).post('/api/users/attribution').set('Authorization', auth(before)).send({ attribution });

    expect(received).toEqual([]);
    for (const [userId, expected] of [[before.id, null], [other.id, attribution]] as const) {
      expect((await stored(userId)).attribution).toEqual(expected);
      expect((await prisma.oneTimePurchase.findFirstOrThrow({ where: { userId } })).attribution).toEqual(expected);
      expect((await prisma.subscription.findFirstOrThrow({ where: { userId } })).attribution).toEqual(expected);
    }
  });

  it.each(['analytics', 'marketing'] as const)('checks current %s consent again after a slow profile capture', async (purpose) => {
    const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
    const posthog = await import('../../services/posthogService');
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const capture = jest.spyOn(posthog, 'capturePostHogEvent').mockResolvedValue(undefined);
    capture.mockImplementationOnce(async () => {
      started.resolve();
      await release.promise;
    });
    const delayed = trackPurchaseCompleted({ user, attribution, ...purchase });
    await started.promise;
    try {
      expect((await chooses(user, { ...both, [purpose]: false })).status).toBe(200);
    } finally {
      release.resolve();
    }
    await delayed;
    if (purpose === 'analytics') {
      expect(capture).toHaveBeenCalledTimes(1);
    } else {
      expect(capture).toHaveBeenCalledTimes(2);
      expect(capture.mock.calls[1][0]).toMatchObject({
        event: 'purchase_completed', properties: { anonymous_id: attribution.anonymousId },
      });
      expect(JSON.stringify(capture.mock.calls[1][0])).not.toMatch(/click-1|af-1/);
    }
  });

  it('does not write attribution back when the withdrawal arrives in between', async () => {
    const user = await makeUser({ analyticsConsent: true, marketingConsent: true });
    const { saveUserAttribution } = await import('../../services/userAttributionService');
    await chooses(user, { analytics: false, marketing: false });

    await saveUserAttribution(user, attribution); // `user` was read before the withdrawal
    expect((await stored(user.id)).attribution).toBeNull();
  });

  it('removes the IDs from payment records when the account is deleted', async () => {
    const user = await makeUser({ analyticsConsent: true, marketingConsent: true, attribution });
    await prisma.subscription.create({ data: { userId: user.id, planId: 'sub.monthly', provider: 'APPLE', status: 'EXPIRED', attribution } as any });

    await deleteUserAccount(user);
    expect((await prisma.subscription.findFirstOrThrow({ where: { userId: user.id } })).attribution).toBeNull();
    expect(await stored(user.id)).toMatchObject({ attribution: null, analyticsConsent: null });
  });
});

describe('error reports', () => {
  let server: ChildProcess | undefined;
  afterEach(async () => {
    const child = server;
    server = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close');
    const forceStop = setTimeout(() => child.kill('SIGKILL'), 5_000);
    child.kill('SIGTERM');
    try {
      await closed;
    } finally {
      clearTimeout(forceStop);
    }
  });

  async function startFixtureApi(databaseUrl = process.env.DATABASE_URL): Promise<string> {
    const api = path.resolve(__dirname, '../../..');
    // Load tsx in the API process so the shutdown signal reaches the API itself.
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: api, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH, NODE_ENV: 'test', PORT: '0', LOG_FORMAT: 'text',
        DATABASE_URL: databaseUrl, JWT_SECRET: process.env.JWT_SECRET,
        REFRESH_TOKEN_SECRET: process.env.REFRESH_TOKEN_SECRET,
        SENTRY_DSN: `http://key@127.0.0.1:${collectorPort}/1`,
      },
    });
    server = child;
    const stdout = createInterface({ input: child.stdout });
    const stderr = createInterface({ input: child.stderr });
    const diagnostics = new Set<string>();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const port = await new Promise<string>((resolve, reject) => {
        const fail = (reason: string) => reject(new Error(
          `Privacy fixture API did not become ready (${reason}). ${[...diagnostics].join(', ') || 'No startup diagnostics'}.`,
        ));
        stdout.on('line', (line) => {
          const port = /^Server running on port ([1-9][0-9]*)$/.exec(line)?.[1];
          if (port) resolve(port);
        });
        stderr.on('line', (line) => {
          // Keep fixed diagnostic labels and recognized codes, never raw environment or exception text.
          if (line.startsWith('Startup failed:')) diagnostics.add('API startup check failed');
          for (const code of ['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND', 'EADDRINUSE', 'EACCES', 'ECONNREFUSED', 'P1001']) {
            if (line.includes(code)) diagnostics.add(code);
          }
        });
        child.once('error', () => fail('could not spawn child process'));
        child.once('close', (code, signal) => fail(`exit ${code}, signal ${signal}`));
        deadline = setTimeout(() => fail('startup deadline exceeded'), 45_000);
      });
      const base = `http://127.0.0.1:${port}`;
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3_000) });
      if (!response.ok) throw new Error(`Privacy fixture API readiness returned HTTP ${response.status}`);
      return base;
    } finally {
      clearTimeout(deadline);
      stdout.close();
      stderr.close();
    }
  }

  it('reports database startup failure without disclosing connection details', async () => {
    const databaseUrl = 'postgresql://test:startup-fixture-secret@127.0.0.1:1/integration_test_missing';
    await expect(startFixtureApi(databaseUrl)).rejects.toThrow(
      /^Privacy fixture API did not become ready \(exit 1, signal null\)\. API startup check failed\.$/,
    );
  });

  // A process of its own: the SDK hooks into Node's http module, which Jest replaces.
  it('contain neither what the user sent nor who it was', async () => {
    const base = await startFixtureApi();
    const user = await makeUser({ email: 'grace@example.com' }, 'password-1');
    const headers = { 'Content-Type': 'application/json', Cookie: 'c=cookie-secret', 'User-Agent': 'agent-of-user' };
    await fetch(`${base}/api/auth/register?ref=query-secret`, { method: 'POST', headers, body: JSON.stringify({ name: 'Ada', email: 'ada@example', password: 'pass-secret-1' }) });
    await fetch(`${base}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ email: 'grace@example.com', password: 'pass-secret-2' }) });
    await fetch(`${base}/api/users/consent`, { method: 'PUT', headers: { ...headers, Authorization: auth(user) }, body: '{}' });
    const reports = () => received.filter((entry) => entry.includes('"type":"event"'));
    for (let i = 0; i < 60 && reports().length < 3; i += 1) await wait(250);

    expect(reports()).toHaveLength(3);
    expect(reports().join('\n')).toContain('/api/auth/login');
    expect(received.join('\n')).not.toMatch(/grace@|ada@|pass-secret|query-secret|cookie-secret|agent-of-user|Bearer|eyJ/);
    expect(received.join('\n')).not.toContain(user.id);
  });
});
