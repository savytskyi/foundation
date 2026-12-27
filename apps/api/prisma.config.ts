import { defineConfig } from 'prisma/config';
import { loadEnvironment } from './src/config/env';
import { assertTestDatabase } from './src/config/testDatabase';

loadEnvironment();

// Before any command can connect. `prisma generate` needs no address.
if (process.env.NODE_ENV === 'test' && process.env.DATABASE_URL) {
  assertTestDatabase(process.env.DATABASE_URL);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx src/scripts/seed.ts',
  },
  datasource: {
    // Empty is fine for `prisma generate`; commands that need a database report it themselves.
    url: process.env.DATABASE_URL ?? '',
  },
});
