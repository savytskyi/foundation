import { execFileSync } from 'child_process';
import path from 'path';
import { Client } from 'pg';
import { assertTestDatabase, isTestDatabaseName, testServerProblem } from '../../config/testDatabase';

/**
 * Test databases live on their own server (docker compose service `postgres-test`) and have fixed names.
 * TEST_DATABASE_SERVER_URL is the only setting that is read, and only from the environment, never from a file.
 */
const DEFAULT_SERVER_URL = 'postgresql://postgres:postgres@127.0.0.1:5433';

export const TEMPLATE_DATABASE = 'integration_test_template';

export function getTestServerUrl(): URL {
  const value = process.env.TEST_DATABASE_SERVER_URL || DEFAULT_SERVER_URL;
  const problem = testServerProblem(value);
  if (problem) {
    throw new Error(`TEST_DATABASE_SERVER_URL must point to a local PostgreSQL server for tests: ${problem}`);
  }
  return new URL(value);
}

export function getDatabaseUrl(name: string): string {
  const url = getTestServerUrl();
  url.pathname = `/${name}`;
  const address = url.toString();
  assertTestDatabase(address);
  return address;
}

export const getWorkerDatabase = (worker: string | number): string => `integration_test_${worker}`;

/**
 * A local address can still lead to a real database, for example through an SSH tunnel. So look before touching
 * anything: a server that holds any other database, or tables in `postgres`, is not a test server.
 */
async function assertServerIsOnlyForTests(admin: Client): Promise<void> {
  const databases = await admin.query<{ datname: string }>(
    "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'",
  );
  const tables = await admin.query(
    "SELECT 1 FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') LIMIT 1",
  );

  if (tables.rowCount || databases.rows.some(({ datname }) => !isTestDatabaseName(datname))) {
    throw new Error(
      'This PostgreSQL server also holds other data, so tests must not use it. Nothing was changed. '
      + 'Start a separate one with: npm run test:db',
    );
  }
}

/** A connection for creating and dropping test databases, after the server has proved to be a test server. */
export async function connectToTestServer(): Promise<Client> {
  const url = getTestServerUrl();
  url.pathname = '/postgres';
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect().catch((error: Error) => {
    throw new Error(`No test database server (${error.message}). Start it with: npm run test:db`);
  });

  try {
    await assertServerIsOnlyForTests(admin);
  } catch (error) {
    await admin.end();
    throw error;
  }
  return admin;
}

export async function recreateDatabase(admin: Client, name: string, template?: string): Promise<void> {
  if (!isTestDatabaseName(name)) {
    throw new Error('Refusing to drop a database that is not for tests');
  }
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ''}`);
}

/** NODE_ENV=test makes prisma.config.ts ignore env files and check the address once more. */
export function migrate(name: string): void {
  const { PATH, HOME } = process.env;
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: path.resolve(__dirname, '../../..'),
    env: { PATH, HOME, NODE_ENV: 'test', DATABASE_URL: getDatabaseUrl(name) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
