// The mobile app's own code against the same backend. FLUTTER selects the Flutter command, for
// example FLUTTER="fvm flutter". Uses a running backend when there is one.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import config from '../lib/config.js';

const { apps, urls } = config;
const startupBudgetMs = 60_000;
const isUp = () => fetch(`${urls.api}/health`, { signal: AbortSignal.timeout(1_000) })
  .then((response) => response.ok, () => false);
let backend;
let closed;
let exitReason;

async function ensureBackendReady() {
  if (await isUp()) return;

  let listening = false;
  const listeningMessage = `Ecosystem API on ${urls.api}, control on ${urls.control}`;
  const diagnostics = new Set();
  const knownDiagnostics = [
    ['No test database server', 'local test database unavailable'],
    ['PostgreSQL server also holds other data', 'database safety check failed'],
    ['must point to a local PostgreSQL server', 'invalid test database address'],
    ['P1001', 'Prisma could not reach PostgreSQL'],
    ['EADDRINUSE', 'a fixture port is already in use'],
    ['ERR_MODULE_NOT_FOUND', 'a backend dependency is unavailable'],
  ];
  backend = spawn(process.execPath, [path.join(import.meta.dirname, 'start-backend.mjs')], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend.on('error', () => { exitReason = 'could not spawn the backend process'; });
  closed = new Promise((resolve) => {
    backend.once('close', (code, signal) => {
      exitReason ??= `backend exited with code ${code}, signal ${signal}`;
      resolve();
    });
  });
  for (const stream of [backend.stdout, backend.stderr]) {
    createInterface({ input: stream }).on('line', (line) => {
      if (line === listeningMessage) listening = true;
      // Report known startup conditions without printing a URL, stack or provider data.
      for (const [pattern, description] of knownDiagnostics) {
        if (line.includes(pattern)) diagnostics.add(description);
      }
    });
  }

  const deadline = performance.now() + startupBudgetMs;
  while (!exitReason && performance.now() < deadline) {
    if (listening && await isUp() && !exitReason) return;
    if (!exitReason) await delay(250);
  }
  const details = diagnostics.size ? ` (${[...diagnostics].join(', ')})` : '';
  throw new Error(`Ecosystem backend did not become ready: ${exitReason ?? 'startup deadline exceeded'}${details}`);
}

try {
  await ensureBackendReady();
  const [command, ...args] = (process.env.FLUTTER || 'flutter').split(' ');
  const billingFree = process.env.ECO_BILLING_FREE === '1';
  const suite = billingFree ? 'test/billing_free_smoke_test.dart' : 'test/ecosystem_test.dart';
  const result = spawnSync(command, [...args, 'test', suite, ...(billingFree ? ['--dart-define=FEATURE_BILLING=false'] : []), `--dart-define=ECO_API_URL=${urls.api}`, `--dart-define=ECO_CONTROL_URL=${urls.control}`], { cwd: apps.mobile, stdio: 'inherit' });
  if (result.error) console.error(`Unable to start Flutter (${result.error.code ?? 'unknown error'})`);
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (backend) {
    if (!exitReason) backend.kill('SIGTERM');
    const forceStop = setTimeout(() => backend.kill('SIGKILL'), 5_000);
    await closed;
    clearTimeout(forceStop);
  }
}
