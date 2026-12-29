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

function grep(pattern, ...extra) {
  const { status, stdout, error } = spawnSync('git', ['grep', '-znIoE', ...extra, '-e', pattern, '--', '.', ...SKIP], {
    cwd: config.root, encoding: 'utf8', maxBuffer: 1e8,
  });
  // Status 1 means no matches. Git's error output may include a private pattern.
  if (error || (status !== 0 && status !== 1)) {
    console.error('git grep failed. Check the repository and ECO_PRIVATE_NAMES regular expression.');
    process.exit(1);
  }
  // With -z, paths and line numbers end in NUL, even for paths containing colons or newlines.
  return Array.from(stdout.matchAll(/([^\0]+)\0(\d+)\0([^\n]*)\n/g), ([, file, line, match]) => ({
    file, location: `${JSON.stringify(file)}:${line}`, match,
  }));
}

const problems = [];
for (const { file, location, match } of grep('https?://[A-Za-z0-9.-]+')) {
  if (/__tests__|(^|\/)tests?\/|\.test\./.test(file)) continue; // Invented hosts, never contacted.
  const host = match.replace(/^https?:\/\//, '').replace(/\.+$/, '').toLowerCase();
  if (host && !PLACEHOLDER.test(host) && !PUBLIC.some((name) => host === name || host.endsWith(`.${name}`))) {
    problems.push(`unexpected host: ${location}`);
  }
}
for (const key of KEYS) {
  for (const { location } of grep(key)) problems.push(`looks like a key: ${location}`);
}
if (process.env.ECO_PRIVATE_NAMES) {
  for (const { location } of grep(process.env.ECO_PRIVATE_NAMES, '-i')) problems.push(`private name: ${location}`);
}
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log('No private address, key or name in the tracked files.');
