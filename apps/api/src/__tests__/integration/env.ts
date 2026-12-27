import { getDatabaseUrl, getWorkerDatabase } from './testDatabase';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: getDatabaseUrl(getWorkerDatabase(process.env.JEST_WORKER_ID ?? 1)),
  JWT_SECRET: 'audit-access-secret',
  REFRESH_TOKEN_SECRET: 'audit-refresh-secret',
  STRIPE_SECRET_KEY: 'sk_test_audit_fake',
  STRIPE_WEBHOOK_SECRET: 'whsec_audit_fake',
  APPLE_APP_BUNDLE_ID: 'com.audit.app',
  GOOGLE_PLAY_PACKAGE_NAME: 'com.audit.app',
  FRONTEND_URL: 'http://localhost:5174',
  LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 'audit-livekit-secret-audit-livekit-secret', LIVEKIT_URL: 'ws://localhost:1',
});
for (const k of ['SENTRY_DSN', 'POSTHOG_API_KEY', 'REDIS_URL', 'APPLE_APP_STORE_SERVER_ENVIRONMENT']) delete process.env[k];
if (!process.env.TEST_VERBOSE) for (const m of ['log', 'warn', 'error', 'info'] as const) (console as any)[m] = () => undefined;
