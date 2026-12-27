import fs from 'fs';
import {
  AppleAppStoreEnvironment,
  resolveAppleAppStoreEnvironments,
} from './appleAppStoreEnvironment';

export type { AppleAppStoreEnvironment } from './appleAppStoreEnvironment';

export interface AppleAppStoreConfig {
  issuerId: string;
  keyId: string;
  bundleId: string;
  privateKey: string;
  environments: AppleAppStoreEnvironment[];
}

function normalizePrivateKey(value: string): string {
  return value.includes('\\n') ? value.replace(/\\n/g, '\n') : value;
}

function loadPrivateKey(): string {
  const envPrivateKey = process.env.APPLE_SUBSCRIPTIONS_PRIVATE_KEY?.trim();
  if (envPrivateKey) {
    return normalizePrivateKey(envPrivateKey);
  }

  const keyPath = process.env.APPLE_SUBSCRIPTIONS_KEY_PATH?.trim();
  if (!keyPath) {
    throw new Error('Apple subscriptions private key is not configured');
  }

  return fs.readFileSync(keyPath, 'utf8');
}

function resolveEnvironments(): AppleAppStoreEnvironment[] {
  return resolveAppleAppStoreEnvironments(
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT,
  );
}

export function loadAppleAppStoreConfig(): AppleAppStoreConfig {
  const issuerId = process.env.APPLE_ISSUER_ID?.trim();
  const keyId = process.env.APPLE_SUBSCRIPTIONS_KEY_ID?.trim();
  const bundleId = process.env.APPLE_APP_BUNDLE_ID?.trim();

  if (!issuerId) {
    throw new Error('APPLE_ISSUER_ID is missing');
  }

  if (!keyId) {
    throw new Error('APPLE_SUBSCRIPTIONS_KEY_ID is missing');
  }

  if (!bundleId) {
    throw new Error('APPLE_APP_BUNDLE_ID is missing');
  }

  return {
    issuerId,
    keyId,
    bundleId,
    privateKey: loadPrivateKey(),
    environments: resolveEnvironments(),
  };
}
