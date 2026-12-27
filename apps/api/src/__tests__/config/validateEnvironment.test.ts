import { spawnSync } from 'child_process';
import path from 'path';
import { findConfigurationProblems } from '../../config/validateEnvironment';

const safe = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://db/app',
  REDIS_URL: 'redis://cache',
  JWT_SECRET: 'k3J9vQ7xT2mW8pL5nR4sB6yH1dF0gZcA',
  REFRESH_TOKEN_SECRET: 'Zq8Wn4Xe7Rb2Tm9Yv5Uc1Ik6Op3Lj0Hs',
  ADMIN_MFA_ENCRYPTION_KEY: 'Mb5Nv8Cx2Zl7Kj4Hg9Fd1Sa6Pq3Wo0Eu',
  FRONTEND_URL: 'https://app.test',
  ADMIN_FRONTEND_URL: 'https://admin.test',
  BACKEND_URL: 'https://api.test',
};

describe('production configuration', () => {
  it('accepts safe settings', () => {
    expect(findConfigurationProblems(safe)).toEqual([]);
  });

  it.each([
    ['the published example secret', { JWT_SECRET: 'your-super-secret-jwt-key-change-this-in-production' }, 'JWT_SECRET is a placeholder'],
    ['a missing secret', { REFRESH_TOKEN_SECRET: '' }, 'REFRESH_TOKEN_SECRET is not set'],
    ['a short secret', { ADMIN_MFA_ENCRYPTION_KEY: 'k3J9vQ7x' }, 'ADMIN_MFA_ENCRYPTION_KEY must be at least'],
    ['one secret used twice', { REFRESH_TOKEN_SECRET: safe.JWT_SECRET }, 'must be different'],
    ['no database', { DATABASE_URL: undefined }, 'DATABASE_URL is not set'],
    ['no Redis', { REDIS_URL: undefined }, 'REDIS_URL is not set'],
    ['plain http', { FRONTEND_URL: 'http://app.test' }, 'FRONTEND_URL must be an https'],
    ['Stripe without a webhook secret', { STRIPE_SECRET_KEY: 'x' }, 'STRIPE_WEBHOOK_SECRET is required'],
    ['switched-off Apple signatures', { APPLE_WEBHOOK_SKIP_VERIFY: 'true' }, 'must not be enabled'],
    ['a misspelled NODE_ENV', { NODE_ENV: 'prod' }, 'NODE_ENV must be'],
  ])('refuses %s', (_name, change, message) => {
    const problems = findConfigurationProblems({ ...safe, ...change });
    expect(problems).toEqual([expect.stringContaining(message)]);
  });

  it.each(['development', 'test'])('allows local services in %s', (NODE_ENV) => {
    expect(findConfigurationProblems({ NODE_ENV, FRONTEND_URL: 'http://localhost:5173' })).toEqual([]);
  });

  it('requires readable service URLs and both Twilio challenge settings', () => {
    expect(findConfigurationProblems({
      ...safe, FRONTEND_URL: 'invalid-url', ADMIN_FRONTEND_URL: undefined,
      TWILIO_ACCOUNT_SID: 'test', TURNSTILE_SECRET_KEY: 'test',
    })).toEqual([
      'FRONTEND_URL must be an https:// URL',
      'ADMIN_FRONTEND_URL must be an https:// URL',
      'TURNSTILE_SECRET_KEY and TURNSTILE_SITE_KEY are required when phone login (Twilio) is configured',
    ]);
  });

  it.each([
    [{ APPLE_APP_BUNDLE_ID: 'test' }, [/APPLE_ROOT_CA_PEM/, /APPLE_APP_STORE_APP_ID/]],
    [{ APPLE_APP_BUNDLE_ID: 'test', APPLE_WEBHOOK_ROOT_CA_PEM: 'test', APPLE_APP_STORE_APP_ID: 'non-numeric' }, [/APPLE_APP_STORE_APP_ID/]],
    [{ APPLE_APP_BUNDLE_ID: 'test', APPLE_ROOT_CA_PEM: 'test', APPLE_APP_STORE_APP_ID: ' 123 ' }, []],
    [{ APPLE_APP_BUNDLE_ID: 'test', APPLE_ROOT_CA_PEM: 'test', APPLE_APP_STORE_SERVER_ENVIRONMENT: 'sandbox' }, []],
    [{ APPLE_SIGNED_DATA_SKIP_VERIFY: ' TRUE ' }, [/APPLE_SIGNED_DATA_SKIP_VERIFY must not be enabled/]],
  ])('validates App Store settings (%j)', (settings, messages) => {
    expect(findConfigurationProblems({ ...safe, ...settings })).toEqual(messages.map((message) => expect.stringMatching(message)));
  });

  it('accepts configured provider pairs without reporting an incomplete deployment', () => {
    expect(findConfigurationProblems({
      ...safe, STRIPE_SECRET_KEY: 'test', STRIPE_WEBHOOK_SECRET: 'test',
      TWILIO_ACCOUNT_SID: 'test', TURNSTILE_SITE_KEY: 'test', TURNSTILE_SECRET_KEY: 'test',
    })).toEqual([]);
  });

  it('stops the real process and lists every problem, without values', () => {
    const root = path.resolve(__dirname, '../../..');
    const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(root, 'src/index.ts')], {
      cwd: root,
      encoding: 'utf8',
      timeout: 60_000,
      // Empty values also keep a developer's .env file from filling them in.
      env: { PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: '', REDIS_URL: '', JWT_SECRET: 'example-value', REFRESH_TOKEN_SECRET: '' },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL is not set');
    expect(result.stderr).toContain('REDIS_URL is not set');
    expect(result.stderr).toContain('REFRESH_TOKEN_SECRET is not set');
    expect(result.stderr).toContain('JWT_SECRET is a placeholder');
    expect(result.stderr).not.toContain('example-value');
  }, 90_000);
});
