import { logger } from '../../lib/logger';
import { Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import jwt from 'jsonwebtoken';
import { resolveAppleAppStoreEnvironments } from './appleAppStoreEnvironment';

type SignedPayloadRecord = Record<string, any>;
export type AppleSignedDataKind = 'notification' | 'transaction' | 'renewalInfo';

const verifiers = new Map<string, SignedDataVerifier>();

/** Never in production, and only when the environment is named explicitly. */
function shouldSkipVerification(kind: AppleSignedDataKind): boolean {
  if (process.env.NODE_ENV === 'test') {
    return true;
  }

  return process.env.NODE_ENV === 'development' && (
    process.env.APPLE_SIGNED_DATA_SKIP_VERIFY === 'true' ||
    (process.env.APPLE_WEBHOOK_SKIP_VERIFY === 'true' && kind === 'notification')
  );
}

function getRootCertificates(): Buffer[] {
  const pemBundle = process.env.APPLE_ROOT_CA_PEM || process.env.APPLE_WEBHOOK_ROOT_CA_PEM;
  const certificates = pemBundle
    ?.replace(/\\n/g, '\n')
    .match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g);
  if (!certificates) {
    throw new Error('Apple root CA not configured. Set APPLE_ROOT_CA_PEM');
  }
  return certificates.map((pem) =>
    Buffer.from(pem.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, ''), 'base64'));
}

/** One verifier per environment: it caches certificates whose revocation was checked. */
function getVerifier(environment: Environment): SignedDataVerifier {
  const bundleId = process.env.APPLE_APP_BUNDLE_ID?.trim();
  const appId = Number(process.env.APPLE_APP_STORE_APP_ID?.trim() || NaN);
  if (!bundleId) {
    throw new Error('APPLE_APP_BUNDLE_ID is missing');
  }
  if (environment === Environment.PRODUCTION && !Number.isSafeInteger(appId)) {
    throw new Error('APPLE_APP_STORE_APP_ID (the numeric Apple ID of the app) is missing');
  }

  const roots = getRootCertificates();
  const key = [environment, bundleId, appId, ...roots.map((root) => root.toString('base64'))].join('|');
  let verifier = verifiers.get(key);
  if (!verifier) {
    verifier = new SignedDataVerifier(
      roots,
      true, // Also asks Apple whether a certificate was revoked.
      environment,
      bundleId,
      environment === Environment.PRODUCTION ? appId : undefined,
    );
    verifiers.set(key, verifier);
  }
  return verifier;
}

/** Reads which environment the data claims. The verifier then requires exactly that one. */
function getClaimedEnvironment(payload: SignedPayloadRecord): Environment {
  const claimed = payload.environment ?? payload.data?.environment ?? payload.summary?.environment;
  const allowed = resolveAppleAppStoreEnvironments(process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT);

  if (claimed === Environment.PRODUCTION && allowed.includes('production')) return Environment.PRODUCTION;
  if (claimed === Environment.SANDBOX && allowed.includes('sandbox')) return Environment.SANDBOX;
  throw new Error(`environment ${String(claimed)} is not accepted by this server`);
}

/**
 * Apple's own library checks the certificate chain, revocation, signature,
 * bundle ID, app ID and environment. Returns null for anything it refuses, also
 * when Apple's revocation service cannot be reached: the caller then answers
 * with an error, and Apple or the app sends the data again.
 */
export class AppleSignedDataVerifier {
  async verifyAndDecode<T extends SignedPayloadRecord>(
    signedPayload: string,
    kind: AppleSignedDataKind,
  ): Promise<T | null> {
    try {
      const decoded = jwt.decode(signedPayload);
      if (!decoded || typeof decoded === 'string' || Array.isArray(decoded)) {
        throw new Error('not a signed JSON payload');
      }
      if (shouldSkipVerification(kind)) {
        return decoded as T;
      }

      const verifier = getVerifier(getClaimedEnvironment(decoded));
      switch (kind) {
        case 'notification':
          return await verifier.verifyAndDecodeNotification(signedPayload) as unknown as T;
        case 'transaction':
          return await verifier.verifyAndDecodeTransaction(signedPayload) as unknown as T;
        case 'renewalInfo':
          return await verifier.verifyAndDecodeRenewalInfo(signedPayload) as unknown as T;
      }
    } catch (error) {
      const { status, message, cause } = error as { status?: number; message?: string; cause?: Error };
      logger.error(`Apple ${kind} refused: ${message || cause?.message || `verification status ${status}`}`);
      return null;
    }
  }
}
