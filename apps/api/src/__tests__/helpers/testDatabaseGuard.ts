import dotenv from 'dotenv';
import path from 'path';
import { testDatabaseProblem } from '../../config/testDatabase';

export const TEST_DATABASE_URL_ENV = 'TEST_DATABASE_URL';

type TestDatabaseGuardResult =
  | { status: 'ready'; testDatabaseUrl: string }
  | { status: 'missing'; message: string }
  | { status: 'unsafe'; message: string };

/** Only the tracked `.env.test`. A developer's `.env` and `.env.local` hold real credentials and are never opened. */
export function loadTestEnvironment(cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env) {
  dotenv.config({ path: path.join(cwd, '.env.test'), processEnv: env as Record<string, string>, quiet: true });
}

export function getTestDatabaseGuardResult(
  env: NodeJS.ProcessEnv = process.env,
): TestDatabaseGuardResult {
  const testDatabaseUrl = env[TEST_DATABASE_URL_ENV]?.trim();

  if (!testDatabaseUrl) {
    return {
      status: 'missing',
      message: 'TEST_DATABASE_URL is not set, so these tests run without a database.',
    };
  }

  const problem = testDatabaseProblem(testDatabaseUrl);
  return problem
    ? { status: 'unsafe', message: `TEST_DATABASE_URL is not a test database: ${problem}. No test was run.` }
    : { status: 'ready', testDatabaseUrl };
}

/** DATABASE_URL of the shell never survives: it is replaced by the test database, or removed. */
export function applySafeTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): TestDatabaseGuardResult {
  const guardResult = getTestDatabaseGuardResult(env);
  delete env.DATABASE_URL;

  if (guardResult.status === 'ready') {
    env.DATABASE_URL = guardResult.testDatabaseUrl;
  }

  return guardResult;
}
