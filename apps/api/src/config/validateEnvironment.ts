const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER = /change[-_ ]?me|example|placeholder|your[-_ ]|replace|secret[-_ ]?key$|^(.)\1+$/i;

type Env = Record<string, string | undefined>;

function secretProblem(name: string, value: string | undefined): string | null {
  const secret = value?.trim();
  if (!secret) return `${name} is not set`;
  if (PLACEHOLDER.test(secret)) return `${name} is a placeholder`;
  if (secret.length < MIN_SECRET_LENGTH) return `${name} must be at least ${MIN_SECRET_LENGTH} characters`;
  return null;
}

function isHttpsUrl(value: string | undefined): boolean {
  try {
    return new URL(value ?? '').protocol === 'https:';
  } catch {
    return false;
  }
}

/** Only an explicit development or test environment gets relaxed rules. */
export function requiresSecureConfiguration(env: Env = process.env): boolean {
  return env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test';
}

/** Returns every problem at once. Values are never included in the messages. */
export function findConfigurationProblems(env: Env = process.env): string[] {
  if (!requiresSecureConfiguration(env)) return [];

  const problems = [
    env.NODE_ENV === 'production' ? null : 'NODE_ENV must be production, development or test',
    env.DATABASE_URL?.trim() ? null : 'DATABASE_URL is not set',
    secretProblem('JWT_SECRET', env.JWT_SECRET),
    secretProblem('REFRESH_TOKEN_SECRET', env.REFRESH_TOKEN_SECRET),
    secretProblem('ADMIN_MFA_ENCRYPTION_KEY', env.ADMIN_MFA_ENCRYPTION_KEY),
    env.JWT_SECRET && env.JWT_SECRET === env.REFRESH_TOKEN_SECRET
      ? 'JWT_SECRET and REFRESH_TOKEN_SECRET must be different'
      : null,
    env.REDIS_URL?.trim() ? null : 'REDIS_URL is not set (rate limits must be shared between instances)',
    ...['FRONTEND_URL', 'ADMIN_FRONTEND_URL', 'BACKEND_URL'].map((name) =>
      isHttpsUrl(env[name]) ? null : `${name} must be an https:// URL`),
    env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET
      ? 'STRIPE_WEBHOOK_SECRET is required when STRIPE_SECRET_KEY is set'
      : null,
    env.APPLE_APP_BUNDLE_ID && !(env.APPLE_ROOT_CA_PEM || env.APPLE_WEBHOOK_ROOT_CA_PEM)
      ? 'APPLE_ROOT_CA_PEM is required when App Store purchases (APPLE_APP_BUNDLE_ID) are configured'
      : null,
    env.APPLE_APP_BUNDLE_ID && env.APPLE_APP_STORE_SERVER_ENVIRONMENT !== 'sandbox'
      && !/^\d+$/.test(env.APPLE_APP_STORE_APP_ID?.trim() ?? '')
      ? 'APPLE_APP_STORE_APP_ID (numeric) is required when App Store purchases are configured'
      : null,
    env.TWILIO_ACCOUNT_SID && !(env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY)
      ? 'TURNSTILE_SECRET_KEY and TURNSTILE_SITE_KEY are required when phone login (Twilio) is configured'
      : null,
    ...['APPLE_SIGNED_DATA_SKIP_VERIFY', 'APPLE_WEBHOOK_SKIP_VERIFY'].map((name) =>
      env[name]?.trim().toLowerCase() === 'true' ? `${name} must not be enabled in production` : null),
  ];

  return problems.filter((problem): problem is string => problem !== null);
}

export function assertSecureConfiguration(env: Env = process.env): void {
  const problems = findConfigurationProblems(env);
  if (problems.length > 0) {
    throw new Error(`Refusing to start with insecure configuration:\n- ${problems.join('\n- ')}`);
  }
}
