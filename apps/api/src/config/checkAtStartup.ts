import { loadEnvironment } from './env';
import { assertSecureConfiguration } from './validateEnvironment';

// Imported first by index.ts: other modules read their settings while they load
// and would stop at the first missing one, before all problems could be listed.
loadEnvironment();
try {
  assertSecureConfiguration();
} catch (error) {
  console.error('Startup failed:', (error as Error).message);
  process.exit(1);
}
