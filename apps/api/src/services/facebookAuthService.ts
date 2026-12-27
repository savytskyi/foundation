import { logger } from '../lib/logger';
import jwt from 'jsonwebtoken';
import axios from 'axios';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getRedisClient, isRedisConfigured } from '../lib/redis';
import jwkToPem from 'jwk-to-pem';
import {FacebookUserData} from "../types";
import { errorMessage } from '../utils/errorMessage';

export const FACEBOOK_GRAPH_API_VERSION = 'v25.0';
export const FACEBOOK_AUTH_REQUEST_TIMEOUT_MS = 5000;
const FACEBOOK_GRAPH_API_BASE_URL = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;

function isEmailVerified(value: unknown): boolean {
  return value === true || value === 'true';
}

const usedNonces = new Map<string, number>();

async function claimNonce(nonce: string, expiresAt: number): Promise<boolean> {
  const now = Date.now();
  if (expiresAt <= now) return false;
  if (isRedisConfigured()) {
    const redis = await getRedisClient();
    return await redis.set(`facebook-nonce:${nonce}`, '1', { NX: true, PX: expiresAt - now }) === 'OK';
  }
  for (const [used, expiry] of usedNonces) {
    if (expiry <= now) usedNonces.delete(used);
  }
  if (usedNonces.has(nonce)) return false;
  usedNonces.set(nonce, expiresAt);
  return true;
}

export class FacebookAuthService {
  // Shared: an instance lives for one request only.
  private static facebookPublicKeys: jwkToPem.JWK[] | null = null;
  private static keysFetchTimestamp: number | null = null;
  private readonly JWKS_URL = process.env.FACEBOOK_JWKS_URL || 'https://www.facebook.com/.well-known/oauth/openid/jwks/';
  private readonly CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

  async validateToken(token: string, nonce?: string): Promise<FacebookUserData | null> {
    try {
      const appId = process.env.FACEBOOK_APP_ID;
      const appSecret = process.env.FACEBOOK_APP_SECRET;

      // Check if token is JWT format (iOS) or regular access token
      const isJWT = token.includes('.') && token.split('.').length === 3;

      if (isJWT) {
        if (!appId) {
          logger.error('Facebook app credentials not configured');
          return null;
        }

        return await this.validateJwtToken(token, appId, nonce);
      } else {
        if (!appId || !appSecret) {
          logger.error('Facebook app credentials not configured');
          return null;
        }

        // Handle regular access token - verify with Facebook Graph API
        const debugUrl = `${FACEBOOK_GRAPH_API_BASE_URL}/debug_token`;
        const debugResponse = await axios.get(debugUrl, {
          timeout: FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
          params: {
            input_token: token,
            access_token: `${appId}|${appSecret}`,
          },
        });

        const debugData = debugResponse.data;

        if (!debugData.data?.is_valid) {
          logger.error('Invalid Facebook token:', debugData.data?.error);
          return null;
        }

        if (String(debugData.data.app_id) !== appId) {
          logger.error('Facebook token app mismatch');
          return null;
        }

        if (debugData.data.type !== 'USER') {
          logger.error('Facebook token is not a user token');
          return null;
        }

        const userId = debugData.data.user_id;

        if (!userId) {
          logger.error('Facebook token missing user id');
          return null;
        }

        // Get user data from Facebook Graph API
        const userResponse = await axios.get(`${FACEBOOK_GRAPH_API_BASE_URL}/${userId}`, {
          timeout: FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
          params: {
            fields: 'name,picture',
            access_token: token,
          },
        });

        const userData = userResponse.data;

        return {
          facebookId: userId,
          email: undefined,
          emailVerified: false,
          name: userData.name,
          profilePhotoUrl: userData.picture?.data?.url,
        };
      }
    } catch (error) {
      logger.error('Facebook token validation error:', errorMessage(error));
      return null;
    }
  }

  private async validateJwtToken(token: string, appId: string, nonce?: string): Promise<FacebookUserData | null> {
    try {
      const decodedHeader = jwt.decode(token, { complete: true });
      if (!decodedHeader || typeof decodedHeader === 'string' || !decodedHeader.header?.kid) {
        logger.error('Invalid Facebook JWT token');
        return null;
      }

      let keys = await this.getFacebookPublicKeys();
      let signingKey = keys.find((key: any) => key.kid === decodedHeader.header.kid);

      if (!signingKey) {
        FacebookAuthService.facebookPublicKeys = null;
        FacebookAuthService.keysFetchTimestamp = null;
        keys = await this.getFacebookPublicKeys();
        signingKey = keys.find((key: any) => key.kid === decodedHeader.header.kid);
        if (!signingKey) {
          logger.error('No matching Facebook public key found for JWT');
          return null;
        }
      }

      const publicKey = jwkToPem(signingKey);
      const payload = jwt.verify(token, publicKey, {
        algorithms: ['RS256'],
        audience: appId,
        issuer: ['https://facebook.com', 'https://www.facebook.com'],
      });
      if (typeof payload !== 'object' || typeof payload?.sub !== 'string' || !payload.sub) {
        logger.error('Invalid Facebook JWT payload');
        return null;
      }

      const expected = nonce && createHash('sha256').update(nonce).digest('hex');
      if (!expected || typeof payload.nonce !== 'string' || !/^[a-f0-9]{64}$/.test(payload.nonce)
        || !timingSafeEqual(Buffer.from(expected), Buffer.from(payload.nonce))
        || typeof payload.exp !== 'number' || !Number.isSafeInteger(payload.exp)
        || !await claimNonce(expected, payload.exp * 1000)) {
        return null;
      }

      const emailVerified = isEmailVerified(payload.email_verified);
      const picture =
        typeof payload.picture === 'string'
          ? payload.picture
          : payload.picture?.data?.url;

      return {
        facebookId: payload.sub,
        email: emailVerified && typeof payload.email === 'string' ? payload.email : undefined,
        emailVerified,
        name: typeof payload.name === 'string' ? payload.name : undefined,
        profilePhotoUrl: typeof picture === 'string' ? picture : undefined,
      };
    } catch (error) {
      logger.error('Facebook JWT validation error:', error);
      return null;
    }
  }

  private async getFacebookPublicKeys(): Promise<jwkToPem.JWK[]> {
    const now = Date.now();
    if (FacebookAuthService.facebookPublicKeys && FacebookAuthService.keysFetchTimestamp &&
      now - FacebookAuthService.keysFetchTimestamp < this.CACHE_MAX_AGE_MS) {
      return FacebookAuthService.facebookPublicKeys;
    }

    try {
      const response = await axios.get<{ keys: jwkToPem.JWK[] }>(this.JWKS_URL, {
        timeout: FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
      });
      if (response.data?.keys?.length) {
        FacebookAuthService.facebookPublicKeys = response.data.keys;
        FacebookAuthService.keysFetchTimestamp = now;
        return FacebookAuthService.facebookPublicKeys;
      }
      throw new Error('Facebook JWKS response did not include keys');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Error fetching Facebook JWKS: ${errorMessage}`);
      if (FacebookAuthService.facebookPublicKeys) {
        logger.warn('Using cached Facebook JWKS due to fetch failure');
        return FacebookAuthService.facebookPublicKeys;
      }
      throw error;
    }
  }
}
