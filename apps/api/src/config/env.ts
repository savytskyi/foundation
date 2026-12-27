import dotenv from 'dotenv';

export function shouldLoadLocalEnv(nodeEnv = process.env.NODE_ENV): boolean {
  return nodeEnv !== 'production' && nodeEnv !== 'test';
}

/**
 * Reads the settings of this computer: the environment first, then `.env.local`, then `.env`. What is set in the
 * environment always wins, so that a command runs against the database it was given.
 *
 * Tests read no file, because these files hold real credentials. SKIP_ENV_FILES=true does the same elsewhere.
 */
export function loadEnvironment(): void {
  if (process.env.NODE_ENV === 'test' || process.env.SKIP_ENV_FILES === 'true') {
    return;
  }

  if (shouldLoadLocalEnv()) {
    dotenv.config({ path: '.env.local', quiet: true });
  }

  dotenv.config({ quiet: true });
}
