// Starts the real API with simulated providers and a control port. See backend/server.ts.
import { spawn } from 'node:child_process';
import path from 'node:path';
import config from '../lib/config.js';

const child = spawn(process.execPath, ['--import', 'tsx', path.resolve(import.meta.dirname, '../backend/server.ts')], {
  cwd: config.apps.api,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', () => {
  console.error('Ecosystem backend process could not start');
  process.exitCode = 1;
});
child.on('exit', (code) => process.exit(code ?? 1));
