import { jest } from '@jest/globals';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const query = jest.fn<(sql: string) => Promise<{ rows: { datname: string }[]; rowCount: number }>>();
const connect = jest.fn(async () => undefined);
const end = jest.fn(async () => undefined);
jest.mock('pg', () => ({ Client: jest.fn(() => ({ query, connect, end })) }));

import { connectToTestServer, getDatabaseUrl, recreateDatabase } from '../integration/testDatabase';

function serverHolds(databases: string[], tablesInPostgres = 0) {
  query.mockImplementation(async (sql) => (sql.includes('pg_tables')
    ? { rows: [], rowCount: tablesInPostgres }
    : { rows: databases.map((datname) => ({ datname })), rowCount: databases.length }));
}
const changes = () => query.mock.calls.filter(([sql]) => !sql.startsWith('SELECT'));

describe('test database server', () => {
  const original = process.env.TEST_DATABASE_SERVER_URL;

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    if (original === undefined) delete process.env.TEST_DATABASE_SERVER_URL;
    else process.env.TEST_DATABASE_SERVER_URL = original;
  });

  it.each([
    'postgresql://admin:s3cret@db.example.com:5432',
    'postgresql://admin:s3cret@localhost:5433/?host=db.example.com',
    'not a url',
  ])('does not even connect to %s', async (url) => {
    process.env.TEST_DATABASE_SERVER_URL = url;

    await expect(connectToTestServer()).rejects.toThrow('must point to a local PostgreSQL server');
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ['another database', ['integration_test_1', 'template_app'], 0],
    ['tables in the maintenance database', [], 1],
  ])('leaves a server alone that holds %s', async (_name, databases, tables) => {
    serverHolds(databases, tables);

    await expect(connectToTestServer()).rejects.toThrow('also holds other data');
    expect(changes()).toEqual([]);
    expect(end).toHaveBeenCalled();
  });

  it('accepts a server that is only for tests', async () => {
    serverHolds(['integration_test_1', 'unit_tests']);

    await expect(connectToTestServer()).resolves.toBeDefined();
  });

  it('drops and names only test databases', async () => {
    const admin = { query } as never;

    await expect(recreateDatabase(admin, 'template_app')).rejects.toThrow('not for tests');
    expect(query).not.toHaveBeenCalled();
    expect(() => getDatabaseUrl('postgres')).toThrow('Refusing to use this database in tests');
  });
});

describe('prisma command line', () => {
  const api = path.resolve(__dirname, '../../..');
  let cwd: string;

  // A developer's folder. Port 1 is closed, so nothing is reached if a check fails to stop the command.
  beforeAll(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-env-'));
    for (const file of ['.env', '.env.local']) {
      fs.writeFileSync(path.join(cwd, file), 'DATABASE_URL=postgresql://dev:s3cret@127.0.0.1:1/template_app\n');
    }
  });
  afterAll(() => fs.rmSync(cwd, { recursive: true }));

  const migrate = (env: Record<string, string>) => {
    const { PATH, HOME } = process.env;
    const result = spawnSync(
      path.join(api, 'node_modules/.bin/prisma'),
      ['migrate', 'deploy', '--config', path.join(api, 'prisma.config.ts')],
      { cwd, env: { PATH, HOME, ...env } as NodeJS.ProcessEnv, encoding: 'utf8' },
    );
    return `${result.status} ${result.stdout}${result.stderr}`;
  };

  it('refuses to migrate a developer\'s database in test mode', () => {
    const output = migrate({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://dev:s3cret@127.0.0.1:1/template_app' });

    expect(output).toMatch(/^[1-9][^]*Refusing to use this database in tests/);
    expect(output).not.toContain('s3cret');
  });

  it('does not take the address from .env.local in test mode', () => {
    expect(migrate({ NODE_ENV: 'test' })).not.toMatch(/template_app|127\.0\.0\.1:1/);
  });

  it('uses the address of the shell, not the one in .env.local', () => {
    const output = migrate({ DATABASE_URL: 'postgresql://dev:s3cret@127.0.0.1:1/from_shell' });

    expect(output).toContain('from_shell');
    expect(output).not.toContain('template_app');
  });
});
