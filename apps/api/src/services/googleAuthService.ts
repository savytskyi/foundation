import { logger } from '../lib/logger';
import { OAuth2Client } from 'google-auth-library';
import {GoogleUserData} from "../types";

export class GoogleAuthService {
  private client: OAuth2Client;
  private clientIds: string[];

  constructor() {
    this.clientIds = [
      process.env.GOOGLE_CLIENT_ID_IOS,
      process.env.GOOGLE_CLIENT_ID_ANDROID,
      process.env.GOOGLE_CLIENT_ID_ANDROID_DEBUG,
      process.env.GOOGLE_CLIENT_ID_WEB,
    ].filter(Boolean) as string[];

    this.client = new OAuth2Client({ transporterOptions: { timeout: 10_000 } });
  }

  async validateToken(token: string): Promise<GoogleUserData | null> {
    try {
      const ticket = await this.client.verifyIdToken({
        idToken: token,
        audience: this.clientIds,
      });

      const payload = ticket.getPayload();

      if (!payload) {
        logger.error('No payload in Google token');
        return null;
      }

      // Check issuer
      if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) {
        logger.error('Invalid Google token issuer');
        return null;
      }

      const emailVerified = payload.email_verified === true;

      return {
        googleId: payload.sub,
        email: emailVerified ? payload.email : undefined,
        emailVerified,
        name: payload.name,
        profilePhotoUrl: payload.picture,
      };
    } catch (error) {
      logger.error('Google token validation error:', error);
      return null;
    }
  }
}
