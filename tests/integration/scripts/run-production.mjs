// The compiled server with NODE_ENV=production, Redis and HTTPS on separate subdomains, as deployed.
// Only this shows whether the Secure, SameSite=Strict cookies work between app.*, admin.* and api.*.
// Needs Docker and openssl. Starts and removes its own PostgreSQL and Redis.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { chromium } from '@playwright/test';
import config from '../lib/config.js';

const { apps } = config;
const PORT = Number(process.env.ECO_HTTPS_PORT) || 8453;
const API_PORT = PORT + 1;
const build = path.resolve(import.meta.dirname, '../.build');
const origin = (name) => `https://${name}.eco.example.test:${PORT}`;
const names = { db: `eco-prod-db-${process.pid}`, redis: `eco-prod-redis-${process.pid}` };
const PASSWORD = 'a long production password';
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
const wait = async (what, check) => {
  for (let i = 0; i < 120; i += 1) {
    if (await Promise.resolve().then(check).catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out: ${what}`);
};
const step = async (name, action) => { await action(); console.log(`  ok  ${name}`); };

function totp(secret) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

let server;
let front;
let browser;
try {
  mkdirSync(build, { recursive: true });
  run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=eco.example.test', '-keyout', path.join(build, 'key.pem'), '-out', path.join(build, 'cert.pem')]);
  run('docker', ['run', '-d', '--rm', '--name', names.db, '-e', 'POSTGRES_PASSWORD=postgres', '--tmpfs', '/var/lib/postgresql/data', '-p', '127.0.0.1::5432', 'postgres:16-alpine']);
  run('docker', ['run', '-d', '--rm', '--name', names.redis, '-p', '127.0.0.1::6379', 'redis:7-alpine']);
  const portOf = (name, port) => run('docker', ['port', name, String(port)]).trim().split(':').at(-1);

  const { PATH, HOME } = process.env; // Nothing else, so that a developer's settings cannot help.
  const env = {
    PATH, HOME, SKIP_ENV_FILES: 'true', NODE_ENV: 'production', PORT: String(API_PORT), TRUST_PROXY: '1',
    DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${portOf(names.db, 5432)}/postgres`,
    REDIS_URL: `redis://127.0.0.1:${portOf(names.redis, 6379)}`,
    JWT_SECRET: randomBytes(48).toString('base64'), REFRESH_TOKEN_SECRET: randomBytes(48).toString('base64'), ADMIN_MFA_ENCRYPTION_KEY: randomBytes(48).toString('base64'),
    FRONTEND_URL: origin('app'), ADMIN_FRONTEND_URL: origin('admin'), BACKEND_URL: origin('api'),
  };
  // An empty working directory: `.env` of the API must not be read.
  const cwd = path.join(build, 'empty');
  mkdirSync(cwd, { recursive: true });
  const main = JSON.parse(readFileSync(path.join(apps.api, 'package.json'), 'utf8')).scripts.start.replace(/^node\s+/, '').split(' ').at(-1);
  const api = path.join(apps.api, main);
  let log = '';
  const startApi = async () => {
    const startLogIndex = log.length;
    const child = spawn(process.execPath, [api], { cwd, env });
    server = child;
    let exitReason;
    child.on('error', () => { exitReason = 'could not spawn the API'; });
    const closed = new Promise((resolve) => {
      child.once('close', (code, signal) => {
        exitReason ??= `exit code ${code}, signal ${signal}`;
        resolve();
      });
    });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { log += chunk; });
    const listeningMessage = `Server running on port ${API_PORT}`;
    const deadline = performance.now() + 30_000;
    while (!exitReason && performance.now() < deadline) {
      if (log.includes(listeningMessage, startLogIndex)) {
        const healthy = await fetch(`http://127.0.0.1:${API_PORT}/health`, { signal: AbortSignal.timeout(1_000) })
          .then((response) => response.ok, () => false);
        if (healthy && !exitReason) return;
      }
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 250))]);
    }
    const diagnostics = ['Startup failed', 'P1001', 'EADDRINUSE', 'ERR_MODULE_NOT_FOUND']
      .filter((entry) => log.includes(entry, startLogIndex));
    const details = diagnostics.length ? ` (${diagnostics.join(', ')})` : '';
    throw new Error(`Production fixture API did not become ready: ${exitReason ?? 'startup deadline exceeded'}${details}`);
  };
  const stopApi = () => new Promise((resolve) => { server.once('exit', (code) => resolve(code)); server.kill('SIGTERM'); });

  // Vite reads the .env files of an application too, but prefers what is set here.
  const withoutProviders = Object.fromEntries(['VITE_SENTRY_DSN', 'VITE_POSTHOG_API_KEY', 'VITE_FIREBASE_API_KEY', 'VITE_STRIPE_PUBLISHABLE_KEY', 'VITE_GOOGLE_CLIENT_ID', 'VITE_APPLE_SERVICE_ID', 'VITE_TURNSTILE_SITE_KEY', 'SENTRY_AUTH_TOKEN'].map((name) => [name, '']));

  // Builds run side by side. The build of the API does not need a database.
  const vite = (app) => ['npx', ['vite', 'build', '--outDir', path.join(build, `prod-${app}`), '--emptyOutDir', '--logLevel', 'error'], { cwd: apps[app], env: { PATH, HOME, ...withoutProviders, VITE_API_BASE_URL: origin('api') } }];
  await Promise.all([['npm', ['run', 'build'], { cwd: apps.api, env: { PATH, HOME } }], vite('web'), vite('admin')].map(([command, args, options]) => new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(command, args, options);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')}\n${output}`))));
  })));

  await step('refuses to start with the values of .env.example', () => {
    const example = Object.fromEntries(readFileSync(path.join(apps.api, '.env.example'), 'utf8').split('\n').filter((line) => /^[A-Z_]+=./.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const refused = spawnSync(process.execPath, [api], { cwd, env: { ...example, PATH, NODE_ENV: 'production' }, encoding: 'utf8', timeout: 20_000 });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout + refused.stderr, /insecure configuration/);
  });

  await wait('PostgreSQL', () => { run('docker', ['exec', names.db, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); return true; });
  run('npm', ['run', 'db:deploy'], { cwd: apps.api, env });
  run('npm', ['run', 'db:seed'], { cwd: apps.api, env });
  run(process.execPath, [path.join(apps.api, 'dist/scripts/createAdmin.js')], { cwd, env: { ...env, ADMIN_BOOTSTRAP_EMAIL: 'boss@example.com', ADMIN_BOOTSTRAP_PASSWORD: PASSWORD } });
  await startApi();
  await step('starts with secure values and reaches the database and Redis', async () => {
    const { checks } = await (await fetch(`http://127.0.0.1:${API_PORT}/health`)).json();
    assert.deepEqual(checks, { database: 'ok', redis: 'ok' });
  });

  // One TLS proxy in front, which serves the two single-page apps and forwards api.* like a load balancer.
  front = https.createServer({ key: readFileSync(path.join(build, 'key.pem')), cert: readFileSync(path.join(build, 'cert.pem')) }, (req, res) => {
    const app = { app: 'web', admin: 'admin' }[req.headers.host.split('.')[0]];
    if (!app) {
      const forwarded = http.request({ port: API_PORT, host: '127.0.0.1', path: req.url, method: req.method, headers: { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress, 'x-forwarded-proto': 'https' } }, (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
      forwarded.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(forwarded);
      return;
    }
    const root = path.join(build, `prod-${app}`);
    const file = path.join(root, path.normalize(new URL(req.url, origin(app)).pathname));
    const found = file.startsWith(root) && existsSync(file) && statSync(file).isFile() ? file : path.join(root, 'index.html');
    res.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(found)] ?? 'text/html' });
    createReadStream(found).pipe(res);
  });
  await new Promise((resolve) => front.listen(PORT, '127.0.0.1', resolve));

  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.eco.example.test 127.0.0.1'] });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);

  await step('admin: first sign-in, authenticator, and a session that survives a reload', async () => {
    await page.goto(`${origin('admin')}/users`);
    await page.getByLabel('Email').fill('boss@example.com');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Current password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Start MFA setup' }).click();
    await page.getByLabel('Verification code').fill(totp(await page.locator('.field-value').innerText()));
    await page.getByRole('button', { name: 'Verify and continue' }).click();
    await page.getByRole('region', { name: 'Users' }).waitFor();
    const [cookie] = await context.cookies(`${origin('api')}/api/admin/auth`);
    assert.deepEqual([cookie.secure, cookie.httpOnly, cookie.sameSite], [true, true, 'Strict']);
    await page.reload();
    await page.getByRole('region', { name: 'Users' }).waitFor();
  });

  await step('customer: registration, and a session that survives a reload', async () => {
    await page.goto(`${origin('app')}/signup`);
    await page.getByLabel('Full name').fill('Ada');
    await page.getByLabel('Email address').fill('ada@example.com');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForURL('**/dashboard');
    const [cookie] = await context.cookies(`${origin('api')}/api/auth/refresh`);
    assert.deepEqual([cookie.name, cookie.secure, cookie.httpOnly, cookie.sameSite, cookie.path], ['web_refresh_token', true, true, 'Strict', '/api/auth']);
    assert.ok(!(await page.evaluate(() => JSON.stringify([{ ...localStorage }, document.cookie]))).includes('eyJ'));
    await page.reload();
    await page.getByRole('heading', { name: 'Hello, Ada' }).waitFor();
  });

  await step('another website can neither renew nor end the session of a customer', async () => {
    const evil = await context.newPage();
    const sent = [];
    evil.on('request', (request) => { if (request.url().includes('/api/auth/')) sent.push(request); });
    await evil.route('https://evil.other.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Evil</h1>' }));
    await evil.goto('https://evil.other.test/');
    const attack = (headers) => evil.evaluate(async ([url, extra]) => Promise.all(['refresh', 'logout'].map((name) => fetch(`${url}/api/auth/${name}`, { method: 'POST', credentials: 'include', headers: extra }).then(() => 'answered', () => 'blocked'))), [origin('api'), headers]);
    assert.deepEqual(await attack({ 'X-Session-Transport': 'cookie' }), ['blocked', 'blocked']);
    assert.deepEqual(await attack({}), ['blocked', 'blocked']);
    assert.ok(sent.length > 0);
    for (const request of sent) assert.ok(!((await request.allHeaders()).cookie ?? '').includes('web_refresh_token'));
    await evil.close();
    await page.reload();
    await page.getByRole('heading', { name: 'Hello, Ada' }).waitFor();
  });

  const post = (url, body, headers = {}) => fetch(`http://127.0.0.1:${API_PORT}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9', ...headers }, body: JSON.stringify(body) });

  await step('other websites get no CORS permission, and forged store notifications are refused', async () => {
    const answer = await post('/api/auth/login', { email: 'x@example.com', password: 'x' }, { Origin: 'https://evil.example' });
    assert.equal(answer.headers.get('access-control-allow-origin'), null);
    const forged = await post('/api/webhooks/apple', { signedPayload: 'a.b.c' });
    assert.ok(forged.status >= 400);
    assert.ok((await post('/api/webhooks/stripe', {}, { 'stripe-signature': 't=1,v1=00' })).status >= 400);
  });

  await step('login limits are in Redis and survive a restart; SIGTERM ends cleanly', async () => {
    const attempt = async () => (await post('/api/auth/login', { email: 'ada@example.com', password: 'wrong-password' })).status;
    const answers = [];
    for (let i = 0; i < 11; i += 1) answers.push(await attempt());
    assert.equal(answers.at(-1), 429);
    assert.equal(await stopApi(), 0);
    await startApi();
    assert.equal(await attempt(), 429);
  });

  await step('logs are JSON and contain no password or token', () => {
    const lines = log.split('\n').filter(Boolean);
    lines.forEach((line) => JSON.parse(line));
    assert.ok(!log.includes(PASSWORD) && !log.includes('eyJ') && !log.includes('wrong-password'));
  });
  console.log('Production mode works.');
} finally {
  await browser?.close();
  front?.close();
  server?.kill('SIGKILL');
  spawnSync('docker', ['rm', '-f', names.db, names.redis], { stdio: 'ignore' });
}
