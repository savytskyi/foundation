// The applications must run on the accounts of whoever uses them. Fails on addresses outside this
// list, and on keys, in the tracked files. ECO_PRIVATE_NAMES adds own names to look for, as a
// regular expression; it is not written here because that would publish them.
import { spawnSync } from 'node:child_process';
import config from '../lib/config.js';

const PUBLIC = [
  // Providers that a user configures with own keys
  'stripe.com', 'apple.com', 'mzstatic.com', 'google.com', 'googleapis.com', 'googletagmanager.com', 'facebook.com', 'facebook.net', 'licdn.com', 'linkedin.com',
  'cdn-apple.com', 'posthog.com', 'mailgun.net', 'mailgun.com', 'cloudflare.com', 'pndsn.com', 'pubnub.com', 'livekit.io', 'twilio.com', 'sentry.io', 'appsflyer.com', 'firebase.google.com', 'vercel.sh', 'vercel.com',
  // Documentation, standards, tools
  'w3.org', 'schema.org', 'github.com', 'flutter.dev', 'dart.dev', 'mozilla.org', 'microsoft.com', 'android.com', 'gnome.org', 'pris.ly', 'prisma.io', 'cocoapods.org', 'gradle.org', 'maven.org', 'jitpack.io', 'fvm.app', 'openfontlicense.org', 'keepachangelog.com', 'nodejs.org', 'xmlsoap.org', 'purl.org', 'gradle.com', 'eslint.org', 'docker.com', 'astro.build', 'json-schema.org', 'inkscape.org', 'cmake.org', 'sodipodi.sourceforge.net', 'owasp.org', 'ietf.org', 'apache.org', 'githubusercontent.com', 'registry.npmjs.org', 'rubygems.org', 'scripts.sil.org',
];
const PLACEHOLDER = /(^|\.)(example|test|local|localhost|invalid|dev|internal)$|^(localhost|key|yourdomain.*|x|\d+\.\d+\.\d+\.\d+)$|(^|\.)(example|yourdomain|your-domain|other|evil|attacker)\.(com|org|net|app|io)$|^[^.]+$/;
const KEYS = ['AIza[0-9A-Za-z_-]{35}', '[0-9]{6,}-[0-9a-z]{20,}\\.apps\\.googleusercontent\\.com', '(sk|rk|pk)_live_[0-9A-Za-z]{8}', 'whsec_[0-9A-Za-z]{24,}', 'phc_[0-9A-Za-z]{30,}', 'AC[0-9a-f]{32}', '-----BEGIN (RSA |EC )?PRIVATE KEY-----\\\\n[A-Za-z0-9+/]{40}', '[a-z0-9]{8,}@o[0-9]+\\.ingest', '[a-z0-9-]+\\.(firebaseapp\\.com|supabase\\.co|firebasestorage\\.app|appspot\\.com)'];
const SKIP = [':!*package-lock.json', ':!*pubspec.lock', ':!*Podfile.lock'];

const grep = (cwd, pattern, ...extra) => spawnSync('git', ['grep', '-nIoE', ...extra, '-e', pattern, '--', '.', ...SKIP], { cwd, encoding: 'utf8', maxBuffer: 1e8 }).stdout.split('\n').filter(Boolean);
const problems = [];
for (const line of grep(config.root, 'https?://[A-Za-z0-9.-]+')) {
  if (/__tests__|(^|\/)tests?\/|\.test\./.test(line.split(':')[0])) continue; // Invented hosts, never contacted.
  const host = /https?:\/\/([A-Za-z0-9.-]+)$/.exec(line)?.[1].replace(/\.+$/, '').toLowerCase();
  if (host && !PLACEHOLDER.test(host) && !PUBLIC.some((name) => host === name || host.endsWith(`.${name}`))) problems.push(line);
}
for (const key of KEYS) problems.push(...grep(config.root, key).map((line) => `looks like a key: ${line.slice(0, 90)}`));
if (process.env.ECO_PRIVATE_NAMES) problems.push(...grep(config.root, process.env.ECO_PRIVATE_NAMES, '-i').map((line) => `private name: ${line}`));
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log('No private address, key or name in the tracked files.');
