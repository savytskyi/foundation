import { applySafeTestDatabaseUrl, loadTestEnvironment } from './helpers/testDatabaseGuard';

const TEST_DATABASE_WARNING_SHOWN_ENV = '__TEST_DATABASE_WARNING_SHOWN__';
const TEST_DATABASE_ERROR_SHOWN_ENV = '__TEST_DATABASE_ERROR_SHOWN__';

loadTestEnvironment();

const databaseGuardResult = applySafeTestDatabaseUrl();

if (
  databaseGuardResult.status === 'missing' &&
  process.env[TEST_DATABASE_WARNING_SHOWN_ENV] !== 'true'
) {
  process.env[TEST_DATABASE_WARNING_SHOWN_ENV] = 'true';
  console.warn(databaseGuardResult.message);
}

if (databaseGuardResult.status === 'unsafe') {
  if (process.env[TEST_DATABASE_ERROR_SHOWN_ENV] !== 'true') {
    process.env[TEST_DATABASE_ERROR_SHOWN_ENV] = 'true';
    console.error(databaseGuardResult.message);
  }

  throw new Error(databaseGuardResult.message);
}
