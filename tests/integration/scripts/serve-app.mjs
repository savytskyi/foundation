// Builds one front end for production and serves it: node scripts/serve-app.mjs web|admin|landing
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import config from '../lib/config.js';

const { apps, ports, urls } = config;
const app = process.argv[2];
const cwd = apps[app];
const outDir = path.resolve(import.meta.dirname, '../.build', app);

// All values are set, also the empty ones, so that a local .env of an application cannot change the result.
const minimal = process.env.ECO_BILLING_FREE === '1';
const environments = {
  web: {
    VITE_APP_NAME: 'Ecosystem', VITE_API_BASE_URL: urls.api, VITE_STRIPE_PUBLISHABLE_KEY: minimal ? '' : 'pk_test_ecosystem',
    VITE_FEATURE_BILLING: String(!minimal),
    VITE_FEATURE_STORE: 'true', VITE_FEATURE_SUBSCRIPTIONS: 'true', VITE_FEATURE_ATTRIBUTION: 'true', VITE_GOOGLE_CLIENT_ID: 'eco-google',
    VITE_APPLE_SERVICE_ID: 'eco.apple', VITE_APPLE_REDIRECT_URI: `${urls.web}/login`, VITE_TURNSTILE_SITE_KEY: 'eco-site-key',
    VITE_SENTRY_DSN: '', VITE_POSTHOG_API_KEY: '', VITE_FIREBASE_API_KEY: '', SENTRY_AUTH_TOKEN: '',
  },
  admin: { VITE_FEATURE_BILLING: String(!minimal), VITE_APP_NAME: 'Ecosystem Admin', VITE_API_BASE_URL: urls.api, VITE_SENTRY_DSN: '', SENTRY_AUTH_TOKEN: '' },
  landing: {
    SITE_URL: urls.landing, PUBLIC_APP_URL: urls.web, POSTHOG_API_KEY: 'phc_ecosystem', POSTHOG_HOST: 'https://posthog.eco.test',
    GOOGLE_TAG_ID: 'G-ECOSYSTEM', META_PIXEL_ID: '1234567890', LINKEDIN_PARTNER_ID: '', SENTRY_DSN: '', SENTRY_AUTH_TOKEN: '',
    FIREBASE_SERVICE_ACCOUNT: '', MAILGUN_API_KEY: '', VERCEL_ENV: '',
    LANDING_CATALOG_FILE: path.join(apps.api, 'src/scripts/demo-catalog.json'),
  },
};
const env = { ...process.env, NODE_ENV: 'production', ...environments[app] };
const bin = (name) => path.join(cwd, 'node_modules/.bin', name);

const build = app === 'landing'
  ? spawnSync(bin('astro'), ['build'], { cwd, env, encoding: 'utf8' })
  : spawnSync(bin('vite'), ['build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd, env, encoding: 'utf8' });
if (build.status !== 0) {
  console.error(build.stdout, build.stderr);
  process.exit(1);
}

if (app === 'landing') {
  const root = path.join(cwd, '.vercel/output/static');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
  http.createServer((req, res) => {
    const name = path.normalize(decodeURIComponent(new URL(req.url, urls.landing).pathname));
    const file = [name, `${name}.html`, path.join(name, 'index.html')].map((f) => path.join(root, f)).find((f) => f.startsWith(root) && existsSync(f) && statSync(f).isFile());
    res.writeHead(file ? 200 : 404, { 'Content-Type': types[path.extname(file ?? '')] ?? 'application/octet-stream' });
    if (file) createReadStream(file).pipe(res); else res.end('Not found');
  }).listen(ports.landing);
} else {
  // `vite preview` also sends the security headers that the admin README asks a host to send.
  const preview = spawn(bin('vite'), ['preview', '--outDir', outDir, '--port', String(ports[app]), '--strictPort'], { cwd, env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => preview.kill(signal));
  preview.on('exit', (code) => process.exit(code ?? 1));
}
