export type AppleAppStoreEnvironment = 'production' | 'sandbox';

const productionNodeEnv = 'production';

function normalizeString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim().toLowerCase();
  return trimmed || null;
}

export function normalizeAppleAppStoreEnvironment(
  value: unknown,
): AppleAppStoreEnvironment | null {
  const normalizedValue = normalizeString(value);
  if (normalizedValue === 'production' || normalizedValue === 'sandbox') {
    return normalizedValue;
  }

  return null;
}

export function resolveAppleAppStoreEnvironments(
  rawValue: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): AppleAppStoreEnvironment[] {
  const normalizedValue = normalizeString(rawValue);
  const isProduction = nodeEnv === productionNodeEnv;

  if (!normalizedValue) {
    return isProduction ? ['production'] : ['production', 'sandbox'];
  }

  if (normalizedValue === 'production' || normalizedValue === 'sandbox') {
    return [normalizedValue];
  }

  if (normalizedValue === 'both') {
    if (isProduction) {
      throw new Error(
        'APPLE_APP_STORE_SERVER_ENVIRONMENT must be set to production or sandbox in production',
      );
    }

    return ['production', 'sandbox'];
  }

  throw new Error(
    'APPLE_APP_STORE_SERVER_ENVIRONMENT must be one of production, sandbox, or both',
  );
}

export function isAppleAppStoreEnvironmentAllowed(
  value: unknown,
  allowedEnvironments: readonly AppleAppStoreEnvironment[],
): boolean {
  const normalizedValue = normalizeAppleAppStoreEnvironment(value);
  if (!normalizedValue) {
    return false;
  }

  return allowedEnvironments.includes(normalizedValue);
}
