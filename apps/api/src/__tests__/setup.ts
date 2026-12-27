import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../lib/prisma';

declare global {
  var __PRISMA__: PrismaClient;
}

let prisma: PrismaClient | null = null;
const shouldUseDatabase = process.env.TEST_DATABASE_CLEANUP === 'true';

beforeAll(async () => {
  if (!shouldUseDatabase) {
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.warn('Test database URL not set; skipping database cleanup for tests.');
    return;
  }

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  prisma = new PrismaClient({ adapter });

  try {
    await prisma.$connect();
    global.__PRISMA__ = prisma;
  } catch (error) {
    console.warn('Unable to connect to database; skipping database setup for tests.', error);
    prisma = null;
  }
});

afterAll(async () => {
  if (!prisma) {
    return;
  }

  await prisma.$disconnect();
});

beforeEach(async () => {
  if (!shouldUseDatabase) {
    return;
  }

  await cleanDatabase();
});

async function cleanDatabase() {
  if (!prisma) {
    return;
  }

  const tablenames = await prisma.$queryRaw<
    Array<{ tablename: string }>
  >`SELECT tablename FROM pg_tables WHERE schemaname='public'`;

  const tables = tablenames
    .map(({ tablename }) => tablename)
    .filter((name) => name !== '_prisma_migrations')
    .map((name) => `"public"."${name}"`)
    .join(', ');

  if (!tables) {
    return;
  }

  try {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} CASCADE;`);
  } catch (error) {
    console.log({ error });
  }
}

export { prisma };
