import { ServiceUnavailableError } from '../lib/errors';
import { logger } from '../lib/logger';
import { getRedisClient, isRedisConfigured } from '../lib/redis';
import jwt from 'jsonwebtoken';
import axios from 'axios';
import jwkToPem from 'jwk-to-pem';
import crypto from 'crypto';
import {AppleUserData} from "../types";

export const APPLE_AUTH_REQUEST_TIMEOUT_MS = 5000;
const APPLE_NONCE_REPLAY_WINDOW_MS = 10 * 60 * 1000;


interface AppleTokenPayload {
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  sub: string; // User's unique Apple ID
  c_hash?: string;
  email?: string;
  email_verified?: string | boolean; // Can be 'true' (string) or true (boolean)
  auth_time?: number;
  nonce?: string;
  nonce_supported?: boolean;
  is_private_email?: string | boolean; // For private relay emails
  real_user_status?: number; // Indicates if Apple believes the user is real
}

export class AppleAuthService {
  private static usedNonceExpirations = new Map<string, number>();

  // Shared: an instance lives for one request only.
  private static applePublicKeys: jwkToPem.JWK[] | null = null;
  private static keysFetchTimestamp: number | null = null;
  private readonly APPLE_KEYS_URI = 'https://appleid.apple.com/auth/keys';
  private readonly CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours in milliseconds

  /**
   * Fetches Apple's public keys for verifying ID tokens.
   * Implements caching to avoid excessive requests.
   */
  private async getApplePublicKeys(): Promise<jwkToPem.JWK[]> {
    const now = Date.now();
    if (AppleAuthService.applePublicKeys && AppleAuthService.keysFetchTimestamp && (now - AppleAuthService.keysFetchTimestamp < this.CACHE_MAX_AGE_MS)) {
      return AppleAuthService.applePublicKeys;
    }

    try {
      const response = await axios.get<{ keys: jwkToPem.JWK[] }>(this.APPLE_KEYS_URI, {
        timeout: APPLE_AUTH_REQUEST_TIMEOUT_MS,
      });
      if (response.data && response.data.keys && response.data.keys.length > 0) {
        AppleAuthService.applePublicKeys = response.data.keys;
        AppleAuthService.keysFetchTimestamp = now;
        return AppleAuthService.applePublicKeys;
      }

      // If response format is unexpected but stale keys exist, use them with a warning
      if (AppleAuthService.applePublicKeys) {
        logger.warn('Failed to refresh Apple public keys (invalid format from Apple), using stale keys.');
        return AppleAuthService.applePublicKeys;
      }
      throw new Error('Failed to fetch Apple public keys or keys format is invalid, and no stale keys available.');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Error fetching Apple public keys: ${errorMessage}`);
      // If fetching fails but stale keys exist, use them with a warning
      if (AppleAuthService.applePublicKeys) {
        logger.warn('Error fetching Apple public keys, using stale keys due to fetch failure.');
        return AppleAuthService.applePublicKeys;
      }
      throw new Error(`Could not fetch Apple public keys and no stale keys available. Original error: ${errorMessage}`);
    }
  }

  private safeCompare(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);

    return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
  }

  /** False when somebody already signed in with it. Shared by all servers when Redis is configured. */
  private async claimNonce(nonce: string, tokenExpiresAt: number): Promise<boolean> {
    const now = Date.now();
    const expiresAt = Math.min(tokenExpiresAt, now + APPLE_NONCE_REPLAY_WINDOW_MS);

    if (isRedisConfigured()) {
      try {
        const redis = await getRedisClient();
        const ttlMs = Math.max(expiresAt - now, 1);
        return await redis.set(`apple-nonce:${nonce}`, '1', { NX: true, PX: ttlMs }) === 'OK';
      } catch (error) {
        logger.error('Apple nonce store unavailable:', error);
        throw new ServiceUnavailableError('This service is temporarily unavailable. Please try again shortly.');
      }
    }

    const used = AppleAuthService.usedNonceExpirations;
    for (const [usedNonce, usedUntil] of used) {
      if (usedUntil <= now) used.delete(usedNonce);
    }
    if (used.has(nonce)) {
      return false;
    }
    used.set(nonce, expiresAt);
    return true;
  }

  private async validateNonce(
    payload: AppleTokenPayload,
    expectedNonce?: string,
    consumeNonce: boolean = true,
  ): Promise<boolean> {
    const nonce = typeof payload.nonce === 'string' ? payload.nonce.trim() : '';
    const expected = typeof expectedNonce === 'string' ? expectedNonce.trim() : '';

    if (!expected) {
      logger.error('Apple token validation failed: Missing nonce for replay protection.');
      return false;
    }

    if (!nonce) {
      logger.error('Apple token validation failed: Token is missing nonce claim.');
      return false;
    }

    // Apple was given the hash. Whoever steals the token sees only that, not the raw value.
    const expectedHash = crypto.createHash('sha256').update(expected).digest('hex');
    if (!this.safeCompare(nonce, expectedHash)) {
      logger.error('Apple token validation failed: Nonce mismatch.');
      return false;
    }

    if (consumeNonce && !await this.claimNonce(nonce, payload.exp * 1000)) {
      logger.error('Apple token validation failed: Nonce has already been used.');
      return false;
    }

    return true;
  }

  /**
   * Core logic to verify an Apple ID token.
   * @param token The JWT ID token from Apple.
   * @param expectedAudiences An array of allowed audience values (client IDs/app IDs).
   * @param isWebToken Flag to differentiate minor logic, e.g., name handling.
   * @param userNameFromRequest Optional user name, typically from native client's first auth.
   * @param expectedNonce Nonce originally sent with the Apple auth request.
   * @param consumeNonce Whether the nonce should be marked as used after validation.
   */
  private async _verifyAppleTokenInternal(
    token: string,
    expectedAudiences: string[],
    isWebToken: boolean = false,
    userNameFromRequest?: string,
    expectedNonce?: string,
    consumeNonce: boolean = true,
  ): Promise<AppleUserData | null> {
    try {
      const decodedHeader = jwt.decode(token, { complete: true });
      if (!decodedHeader || typeof decodedHeader === 'string' || !decodedHeader.header || !decodedHeader.header.kid) {
        logger.error('Invalid Apple token: Missing header or KID in header.');
        return null;
      }
      const kid = decodedHeader.header.kid;

      let appleKeys: jwkToPem.JWK[];
      try {
        appleKeys = await this.getApplePublicKeys();
      } catch (e: any) {
        logger.error(`Failed to retrieve Apple public keys for token validation: ${e.message}`);
        return null; // Cannot proceed without keys
      }

      let signingKeyJwk = appleKeys.find((key: any) => key.kid === kid);

      // If key not found, try refreshing the cache once, as keys might have rotated
      if (!signingKeyJwk) {
        logger.warn(`No matching Apple public key found for kid: ${kid}. Invalidating cache and retrying once.`);
        AppleAuthService.applePublicKeys = null;
        AppleAuthService.keysFetchTimestamp = null;
        try {
            appleKeys = await this.getApplePublicKeys(); // Fetch fresh keys
        } catch (e: any) {
            logger.error(`Failed to get fresh Apple public keys after cache invalidation: ${e.message}`);
            return null; // Cannot proceed if fresh keys also fail
        }
        signingKeyJwk = appleKeys.find((key: any) => key.kid === kid);

        if (!signingKeyJwk) {
          logger.error(`No matching Apple public key found for kid: ${kid} even after cache refresh.`);
          return null;
        }
      }

      const publicKey = jwkToPem(signingKeyJwk);

      const validAudiences = expectedAudiences.filter(aud => aud && aud.trim() !== '');
      if (validAudiences.length === 0) {
          logger.error('No valid audience provided for Apple token verification. Ensure APPLE_APP_ID or APPLE_CLIENT_ID are set.');
          return null;
      }

      const payload = jwt.verify(token, publicKey, {
        issuer: 'https://appleid.apple.com', // Apple's issuer URL
        algorithms: ['RS256'], // Apple uses RS256
        audience: validAudiences as [string, ...string[]],
      }) as AppleTokenPayload; // Cast to your defined payload type

      if (!await this.validateNonce(payload, expectedNonce, consumeNonce)) {
        return null;
      }

      let nameToStore: string | undefined;
      if (!isWebToken) { // For native tokens (validateToken)
        nameToStore = userNameFromRequest || ''; // Keep original behavior: empty string if name not provided
      } else { // For web tokens (validateWebToken)
        nameToStore = undefined; // Name is not typically passed/expected this way for web ID tokens
      }

      return {
        appleId: payload.sub,
        email: payload.email, // Email may be undefined (e.g., if user hides it or not requested)
        // Apple sends a boolean or a string, and "false" for unverified Work & School accounts.
        emailVerified: payload.email_verified === true || payload.email_verified === 'true',
        name: nameToStore,
      };

    } catch (error) {
      if (error instanceof ServiceUnavailableError) {
        throw error;
      }
      if (error instanceof jwt.TokenExpiredError) {
        logger.error('Apple token validation failed: Token has expired.', error.message);
      } else if (error instanceof jwt.JsonWebTokenError) { // Broad category for JWT errors (e.g., invalid signature, audience, issuer)
        logger.error(`Apple token validation failed (${error.name}): ${error.message}`);
      } else {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logger.error(`An unexpected error occurred during Apple token validation: ${errorMessage}`);
      }
      return null;
    }
  }

  /**
   * Validates an Apple ID token, typically obtained from a native iOS/macOS client.
   * The token's audience can be the app's bundle ID (APPLE_APP_ID) or a services ID (APPLE_CLIENT_ID).
   * @param identityToken The Apple ID token (JWT).
   * @param userName Optional. The user's full name, usually available on the first sign-in from the client.
   *                 Apple only provides this on the initial authorization.
   * @param expectedNonce The unique nonce that was sent with the Apple auth request.
   * @returns {Promise<AppleUserData | null>} User data if validation is successful, otherwise null.
   */
  async validateToken(identityToken: string, userName?: string, expectedNonce?: string): Promise<AppleUserData | null> {
    const audiences: string[] = [];
    // Native app tokens usually have the Bundle ID as audience.
    if (process.env.APPLE_APP_ID) {
        audiences.push(process.env.APPLE_APP_ID);
    }
    // Some setups might use a Service ID (Client ID) for native apps, or you might want to accept both.
    if (process.env.APPLE_CLIENT_ID) {
        audiences.push(process.env.APPLE_CLIENT_ID);
    }

    if (audiences.filter(aud => aud && aud.trim() !== '').length === 0) {
      logger.error('Apple audience environment variables (APPLE_APP_ID and/or APPLE_CLIENT_ID) are not configured correctly for native token validation.');
      return null;
    }
    return this._verifyAppleTokenInternal(identityToken, audiences, false, userName, expectedNonce);
  }

  /**
   * Validates an Apple ID token, typically obtained from a web client (Sign in with Apple JS).
   * The token's audience is the Service ID (APPLE_CLIENT_ID).
   * @param idToken The Apple ID token (JWT).
   * @param _code Optional. The authorization code. Not used in this ID token validation logic
   *              but often part of the Apple Sign In response on the web. It can be used to
   *              fetch refresh tokens and more user info from Apple's token endpoint.
   * @param expectedNonce The unique nonce that was sent with the Apple auth request.
   * @param options Optional validation behavior. Callback-only validation should not consume the nonce.
   * @returns {Promise<AppleUserData | null>} User data if validation is successful, otherwise null.
   *                                        The 'name' field in AppleUserData will typically be undefined,
   *                                        as name is usually part of the initial POST data from Apple, not the id_token itself.
   */
  async validateWebToken(
    idToken: string,
    _code?: string,
    expectedNonce?: string,
    options?: { consumeNonce?: boolean },
  ): Promise<AppleUserData | null> {
    const clientId = process.env.APPLE_CLIENT_ID;
    if (!clientId || clientId.trim() === '') {
      logger.error('APPLE_CLIENT_ID environment variable is not set or is empty for web token validation.');
      return null;
    }
    // For web tokens, userName is not passed directly with the ID token in this manner.
    // Name (if provided by user) comes in the initial POST from Apple along with id_token.
    return this._verifyAppleTokenInternal(
      idToken,
      [clientId],
      true,
      undefined,
      expectedNonce,
      options?.consumeNonce ?? true,
    );
  }
}
