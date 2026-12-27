import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { User } from '../lib/prisma';
import { JWTPayload } from '../types';

export class TokenService {
  private static getAccessSecret(): string {
    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET not configured');
    }
    return process.env.JWT_SECRET;
  }

  private static getRefreshSecret(): string {
    if (!process.env.REFRESH_TOKEN_SECRET) {
      throw new Error('REFRESH_TOKEN_SECRET not configured');
    }
    return process.env.REFRESH_TOKEN_SECRET;
  }

  /**
   * `adminMfa` may only be set by the admin login after a TOTP check (and by its
   * refresh). Customer login, social and phone tokens never carry it, so they
   * cannot be used on admin routes.
   */
  static generateTokens(user: User, options: { adminMfa?: boolean; adminAuthenticatedAt?: number | null } = {}) {
    const accessSecret = this.getAccessSecret();
    const refreshSecret = this.getRefreshSecret();
    const adminAuthenticatedAt = options.adminAuthenticatedAt === undefined
      ? Math.floor(Date.now() / 1000)
      : options.adminAuthenticatedAt;
    const adminClaims = options.adminMfa ? {
      adminMfa: true,
      ...(adminAuthenticatedAt === null ? {} : { adminAuthenticatedAt }),
    } : {};

    const payload = {
      userId: user.id,
      email: user.email,
      tokenType: 'access' as const,
      tokenVersion: user.tokenVersion ?? 0,
      ...adminClaims,
    };

    const access = jwt.sign(payload, accessSecret, {
      expiresIn: '1h',
    });

    const refresh = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        tokenType: 'refresh' as const,
        tokenVersion: user.tokenVersion ?? 0,
        ...adminClaims,
      },
      refreshSecret,
      {
      expiresIn: '14d',
      }
    );

    return {
      access,
      refresh,
    };
  }

  static verifyToken(token: string, expectedType: 'access' | 'refresh' = 'access') {
    return expectedType === 'access'
      ? this.verifyAccessToken(token)
      : this.verifyRefreshToken(token);
  }

  static verifyAccessToken(token: string): JWTPayload {
    const decoded = jwt.verify(token, this.getAccessSecret(), { algorithms: ['HS256'] }) as JWTPayload;
    if (decoded.tokenType !== 'access') {
      throw new Error('Invalid token type');
    }
    return decoded;
  }

  static verifyRefreshToken(token: string): JWTPayload {
    const decoded = jwt.verify(token, this.getRefreshSecret(), { algorithms: ['HS256'] }) as JWTPayload;
    if (decoded.tokenType !== 'refresh') {
      throw new Error('Invalid token type');
    }
    return decoded;
  }

  // Bound to the password, address and token version, so a link dies as soon as any of them changes.
  private static passwordResetPayload(user: User, timestamp: number): string {
    return `${user.id}:${timestamp}:${user.passwordHash || ''}:${user.email || ''}:${user.tokenVersion ?? 0}`;
  }

  static generatePasswordResetToken(user: User): string {
    const secret = this.getAccessSecret();
    const timestamp = Date.now();
    const data = this.passwordResetPayload(user, timestamp);
    const signature = crypto
      .createHmac('sha256', secret)
      .update(data)
      .digest('hex');
    return `${timestamp}.${signature}`;
  }

  static verifyPasswordResetToken(
    token: string,
    user: User,
    expiryMs: number = 60 * 60 * 1000
  ): boolean {
    try {
      const [timestampStr, signature] = token.split('.');
      if (!timestampStr || !signature) {
        return false;
      }

      const timestamp = Number(timestampStr);
      if (!Number.isFinite(timestamp)) {
        return false;
      }

      if (Date.now() - timestamp > expiryMs) {
        return false;
      }

      const secret = this.getAccessSecret();
      const data = this.passwordResetPayload(user, timestamp);
      const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(data)
        .digest('hex');

      return crypto.timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(expectedSignature)
      );
    } catch (error) {
      return false;
    }
  }

  static encodeUserId(userId: string): string {
    return Buffer.from(userId).toString('base64');
  }

  static decodeUserId(encodedId: string): string {
    return Buffer.from(encodedId, 'base64').toString('utf-8');
  }
}
