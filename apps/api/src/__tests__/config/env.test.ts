import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadEnvironment, shouldLoadLocalEnv } from '../../config/env';

describe('environment loading', () => {
  const originalEnv = process.env;
  const originalCwd = process.cwd();
  let cwd: string;

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'env-'));
    fs.writeFileSync(path.join(cwd, '.env'), 'DATABASE_URL=from-env\nONLY_ENV=1\n');
    fs.writeFileSync(path.join(cwd, '.env.local'), 'DATABASE_URL=from-env-local\nONLY_LOCAL=1\n');
    process.chdir(cwd);
    process.env = {};
  });

  afterEach(() => {
    process.env = originalEnv;
    process.chdir(originalCwd);
    fs.rmSync(cwd, { recursive: true });
  });

  it('prefers .env.local to .env in development', () => {
    process.env.NODE_ENV = 'development';
    loadEnvironment();

    expect(process.env).toEqual({ NODE_ENV: 'development', DATABASE_URL: 'from-env-local', ONLY_ENV: '1', ONLY_LOCAL: '1' });
  });

  it('never replaces a value of the shell, so a command uses the database it was given', () => {
    process.env.DATABASE_URL = 'from-shell';
    loadEnvironment();

    expect(process.env.DATABASE_URL).toBe('from-shell');
  });

  it('ignores .env.local in production', () => {
    process.env.NODE_ENV = 'production';
    loadEnvironment();

    expect(process.env).toEqual({ NODE_ENV: 'production', DATABASE_URL: 'from-env', ONLY_ENV: '1' });
  });

  it.each([{ NODE_ENV: 'test' }, { NODE_ENV: 'production', SKIP_ENV_FILES: 'true' }])('reads no file with %o', (env) => {
    process.env = { ...env };
    loadEnvironment();

    expect(process.env).toEqual(env);
  });

  it('treats only production and test as unsafe for local overrides', () => {
    expect(shouldLoadLocalEnv('development')).toBe(true);
    expect(shouldLoadLocalEnv('production')).toBe(false);
    expect(shouldLoadLocalEnv('test')).toBe(false);
    expect(shouldLoadLocalEnv()).toBe(true);
  });
});
