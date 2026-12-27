import fs from 'fs';
import os from 'os';
import path from 'path';
import { applySafeTestDatabaseUrl, getTestDatabaseGuardResult, loadTestEnvironment } from './testDatabaseGuard';

describe('testDatabaseGuard', () => {
  it('returns missing when TEST_DATABASE_URL is not configured', () => {
    expect(getTestDatabaseGuardResult({ DATABASE_URL: 'postgresql://localhost:5432/app_dev' }).status).toBe('missing');
  });

  it.each([
    'postgresql://localhost:5432/app_dev',
    'postgresql://user:real-password@db.example.com/unit_tests',
    'postgresql://localhost:5433/unit_tests?host=db.example.com',
  ])('refuses %s without showing the address', (TEST_DATABASE_URL) => {
    const env = { DATABASE_URL: 'postgresql://localhost:5432/app_dev', TEST_DATABASE_URL };
    const result = applySafeTestDatabaseUrl(env);

    expect(result.status).toBe('unsafe');
    expect(result).toEqual({ status: 'unsafe', message: expect.not.stringMatching(/example\.com|real-password|app_dev/) });
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('replaces DATABASE_URL by the test database', () => {
    const env = {
      DATABASE_URL: 'postgresql://localhost:5432/app_dev',
      TEST_DATABASE_URL: 'postgresql://localhost:5433/unit_tests',
    };

    expect(applySafeTestDatabaseUrl(env).status).toBe('ready');
    expect(env.DATABASE_URL).toBe('postgresql://localhost:5433/unit_tests');
  });

  it('removes DATABASE_URL when TEST_DATABASE_URL is missing', () => {
    const env = { DATABASE_URL: 'postgresql://localhost:5432/app_dev' };

    expect(applySafeTestDatabaseUrl(env).status).toBe('missing');
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('reads nothing from the .env and .env.local of a developer', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'test-env-'));
    fs.writeFileSync(path.join(cwd, '.env.test'), 'TEST_DATABASE_URL=postgresql://localhost:5433/unit_tests\n');
    for (const file of ['.env', '.env.local']) {
      fs.writeFileSync(path.join(cwd, file), 'DATABASE_URL=postgresql://localhost:5432/app\nPROD_DATABASE_URL=postgresql://db/app\nTWILIO_AUTH_TOKEN=real\n');
    }
    const env: NodeJS.ProcessEnv = {};

    loadTestEnvironment(cwd, env);
    fs.rmSync(cwd, { recursive: true });

    expect(env).toEqual({ TEST_DATABASE_URL: 'postgresql://localhost:5433/unit_tests' });
  });
});
