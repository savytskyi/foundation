import { User } from '../lib/prisma';

// Extend Express Request type to include user
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the only way to extend Express types
  namespace Express {
    interface Request {
      user?: User;
      /** A TOTP code was checked for this very request. */
      adminMfaVerified?: boolean;
      /** The session was opened through the admin login with a TOTP code. */
      adminMfaSession?: boolean;
      adminSessionExpired?: boolean;
    }
  }
}

export interface JWTPayload {
  userId: string;
  email?: string;
  tokenType?: 'access' | 'refresh';
  tokenVersion?: number;
  adminMfa?: boolean;
  adminAuthenticatedAt?: number;
  iat?: number;
  exp?: number;
}

export interface GoogleUserData {
  googleId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  profilePhotoUrl?: string;
}

export interface AppleUserData {
  appleId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

export interface FacebookUserData {
  facebookId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  profilePhotoUrl?: string;
}

export interface TwilioVerificationResult {
  success: boolean;
  /** Not the user's fault: no settings, an outage, or refused credentials. */
  unavailable?: boolean;
  message: string;
  expiresAt?: string;
}

export interface IAPReceiptValidationResult {
  status: 'valid' | 'expired' | 'invalid' | 'error';
  message?: string;
  appAccountToken?: string;
  originalTransactionId?: string;
  expiresDate?: Date;
  productId?: string;
  orderId?: string;
  purchaseToken?: string;
  autoRenewing?: boolean;
  isCancelled?: boolean;
  linkedPurchaseToken?: string;
  startDate?: Date | null;
  isNewPurchase?: boolean;
  transactionId?: string;
  obfuscatedExternalAccountId?: string;
  obfuscatedExternalProfileId?: string;
}

export interface AppleTransactionData {
  transactionId: string;
  originalTransactionId?: string;
  productId?: string;
  appAccountToken?: string;
}

export interface GoogleReceiptData {
  purchaseToken: string;
  productId: string;
  packageName: string;
}

export interface NotificationData {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushNotificationResult {
  success: boolean;
  successCount?: number;
  failureCount?: number;
  message?: string;
}
