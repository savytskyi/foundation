import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './prisma';
import { loadEnvironment } from '../config/env';
import { assertTestDatabase } from '../config/testDatabase';
import { positiveIntegerFromEnv } from '../config/numbers';

loadEnvironment();

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to initialize Prisma');
}
if (process.env.NODE_ENV === 'test') {
  assertTestDatabase(databaseUrl);
}

const connectionOptions = {
  connectionString: databaseUrl,
  // Without these a full pool or a stuck query makes requests wait for ever.
  connectionTimeoutMillis: positiveIntegerFromEnv('DATABASE_CONNECTION_TIMEOUT_MS', 10_000),
  statement_timeout: positiveIntegerFromEnv('DATABASE_STATEMENT_TIMEOUT_MS', 30_000),
};

const prisma = createClient(positiveIntegerFromEnv('DATABASE_POOL_MAX', 10));

// Stripe mutations sometimes need a row lock across a provider call. Keep those
// transactions and card operations waiting on their locks out of the API pool.
export const stripeDatabase = createClient(
  positiveIntegerFromEnv('DATABASE_STRIPE_POOL_MAX', 2),
  'stripe-transactions',
);

function createClient(max: number, applicationName?: string) {
  return new PrismaClient({
    adapter: new PrismaPg({ ...connectionOptions, max, ...(applicationName && { application_name: applicationName }) }),
    log: process.env.NODE_ENV === 'development' ? ['info', 'warn', 'error'] : ['error'],
  });
}

export async function disconnectDatabases(): Promise<void> {
  await Promise.allSettled([prisma.$disconnect(), stripeDatabase.$disconnect()]);
}

process.on('beforeExit', disconnectDatabases);

export default prisma;
