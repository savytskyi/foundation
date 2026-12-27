import { claimUnverifiedAccount } from '../services/claimUnverifiedAccount';
import { currentSessionWhere, handleEndedSession } from '../services/currentAccount';
import { logger } from '../lib/logger';
import { errorMessage } from '../utils/errorMessage';
import type { JWTPayload, TwilioVerificationResult } from '../types';
import {Request, Response} from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../lib/database';
import { BadRequestError, ServiceUnavailableError, UnauthorizedError } from '../lib/errors';
import {TwilioService} from '../services/twilioService';
import {EmailService} from '../services/emailService';
import {TokenService} from '../services/tokenService';
import {AppleAuthService} from "../services/appleAuthService";
import {returnUserValues} from '../utils/serializeUser';
import {signInWithProvider, type SocialProvider} from '../services/socialAuthService';
import {getRouteParam} from '../utils/requestParams';
import {newAccountConsent} from '../services/consentService';
import {saveUserAttribution} from '../services/userAttributionService';
import {claimEmailToken} from '../services/emailVerificationService';
import {renderConfirmationPage} from '../views/pages';
import {trackAuthenticatedUser} from '../services/userAnalyticsService';
import {isUserEnabled} from '../utils/userStatus';
import {markEmailVerified} from '../utils/identity';
import { endSessions } from '../services/endSessions';
import { getBearerToken } from '../utils/bearerToken';
import { clearWebRefreshCookie, deliverTokens, getWebRefreshToken, usesSessionCookie } from '../utils/webSession';
import {requireCurrentPassword} from '../utils/reauthenticate';

export const register = async (req: Request, res: Response): Promise<void> => {
  const {email, phoneNumber, name, password} = req.body;

  if (phoneNumber !== undefined && phoneNumber !== null) {
    throw new BadRequestError(
      'Phone registration requires SMS verification. Use /api/auth/phone/request and /api/auth/phone/verify.',
    );
  }

  if (!email || !password) {
    throw new BadRequestError('Email and password are required');
  }

  // Check if user already exists
  const existingUser = await prisma.user.findUnique({where: {email}});
  if (existingUser) {
    throw new BadRequestError('User with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  // Create user
  const user = await prisma.user.create({
    data: {
      email,
      phoneNumber: null,
      name,
      passwordHash,
      ...newAccountConsent(req.body.consent, req.body.attribution),
    },
  });

  // Keep signup successful even if verification email setup fails.
  const emailService = new EmailService();

  try {
    await emailService.sendEmailSignupVerification(user);
  } catch (error) {
    logger.error('Failed to send signup verification email:', error);
  }

  // Generate tokens
  const tokens = TokenService.generateTokens(user);

  await trackAuthenticatedUser({
    user,
    authMethod: 'email',
    isNewUser: true,
  });

  res.status(201).json({
    user: returnUserValues(user),
    ...deliverTokens(req, res, tokens),
  });
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const {email, password} = req.body;

  // Find user by email or phone
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        {email},
        {phoneNumber: email}, // Allow login with phone as email field
      ],
    },
  });

  if (!user || !user.passwordHash) {
    throw new UnauthorizedError('Invalid credentials');
  }

  // Check password
  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    throw new UnauthorizedError('Invalid credentials');
  }

  if (!isUserEnabled(user)) {
    throw new UnauthorizedError('User not found or inactive');
  }

  const authenticatedUser = await saveUserAttribution(user, req.body.attribution);
  const normalizedIdentifier = typeof email === 'string' ? email.trim() : '';
  const authMethod =
    normalizedIdentifier && authenticatedUser.phoneNumber?.trim() === normalizedIdentifier
      ? 'phone'
      : 'email';

  // Generate tokens
  const tokens = TokenService.generateTokens(authenticatedUser);

  await trackAuthenticatedUser({
    user: authenticatedUser,
    authMethod,
    isNewUser: false,
  });

  res.json({
    user: returnUserValues(authenticatedUser),
    ...deliverTokens(req, res, tokens),
  });
};

export const refreshToken = async (req: Request, res: Response): Promise<void> => {
  const isBrowser = usesSessionCookie(req);
  // Older versions of the web app kept the token themselves, and hand it over once.
  const refreshToken = req.body?.refreshToken || getWebRefreshToken(req);

  if (!refreshToken) {
    throw isBrowser ? new UnauthorizedError('Not signed in') : new BadRequestError('Refresh token is required');
  }

  let decoded: JWTPayload;
  try {
    decoded = TokenService.verifyRefreshToken(refreshToken);
  } catch {
    throw new UnauthorizedError('Invalid refresh token');
  }

  // All tabs share the cookie. A tab must not get the tokens of whoever signed in in another one.
  if (isBrowser && decoded.userId !== req.body?.userId) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  // Outside the try: a database outage is a 5xx. A 401 would sign the user out.
  const user = await prisma.user.findUnique({
    where: {id: decoded.userId},
  });

  if (!isUserEnabled(user) || decoded.tokenVersion === undefined || decoded.tokenVersion !== user.tokenVersion) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  res.json(deliverTokens(req, res, TokenService.generateTokens(user)));
};

function isRefreshTokenOf(token: string, userId: unknown): boolean {
  try {
    return TokenService.verifyRefreshToken(token).userId === userId;
  } catch {
    return true; // An outdated token is nobody's session.
  }
}

/** Always succeeds for the client: a session that is already invalid is a finished logout. */
export const logout = async (req: Request, res: Response): Promise<void> => {
  const cookieToken = getWebRefreshToken(req);
  // Somebody else may have signed in since. Their session, and their cookie, stay.
  const isOwnCookie = !cookieToken || isRefreshTokenOf(cookieToken, req.body?.userId);

  await endSessions(getBearerToken(req), req.body?.refreshToken || (isOwnCookie ? cookieToken : null));

  if (usesSessionCookie(req) && isOwnCookie) {
    clearWebRefreshCookie(res);
  }
  res.status(204).send();
};

/** Twilio's own words may name our account, so they are only for the log unless the user can act on them. */
function assertSmsAccepted(result: TwilioVerificationResult): void {
  if (result.unavailable) {
    throw new ServiceUnavailableError('Verification by SMS is not available right now. Please try again later.');
  }
  if (!result.success) {
    throw new BadRequestError(result.message);
  }
}

export const phoneLoginRequest = async (req: Request, res: Response): Promise<void> => {
  const {phoneNumber} = req.body;

  const twilioService = new TwilioService();
  const result = await twilioService.sendVerificationCode(phoneNumber);

  assertSmsAccepted(result);

  res.json({
    message: 'Verification code sent successfully',
    expiresAt: result.expiresAt,
  });
};

export const phoneLoginVerify = async (req: Request, res: Response): Promise<void> => {
  const {phoneNumber, verificationCode, name} = req.body;

  const twilioService = new TwilioService();
  const verificationResult = await twilioService.verifyCode(phoneNumber, verificationCode);

  assertSmsAccepted(verificationResult);

  // Get or create user
  let user = await prisma.user.findUnique({where: {phoneNumber}});
  let isNewUser = false;

  if (!user) {
    const fallbackName = `user_${phoneNumber.replace(/[^\d]/g, '')}`;
    const displayName = typeof name === 'string' && name.trim() ? name.trim() : fallbackName;
    user = await prisma.user.create({
      data: {
        phoneNumber,
        name: displayName,
        ...newAccountConsent(req.body.consent, req.body.attribution),
      },
    });
    isNewUser = true;
  }

  if (!isUserEnabled(user)) {
    throw new UnauthorizedError('User not found or inactive');
  }

  if (!isNewUser) {
    user = await saveUserAttribution(user, req.body.attribution);
  }

  const tokens = TokenService.generateTokens(user);

  await trackAuthenticatedUser({
    user,
    authMethod: 'phone',
    isNewUser,
  });

  res.json({
    user: returnUserValues(user),
    isNewUser,
    ...deliverTokens(req, res, tokens),
  });
};

export const phoneUpdateRequest = async (req: Request, res: Response): Promise<void> => {
  const {phoneNumber} = req.body;
  const userId = req.user!.id;

  // Check if phone number is already in use by another user
  const existingUser = await prisma.user.findFirst({
    where: {
      phoneNumber,
      NOT: {id: userId},
    },
  });

  if (existingUser) {
    throw new BadRequestError('This phone number is already in use');
  }

  const twilioService = new TwilioService();
  const result = await twilioService.sendVerificationCode(phoneNumber);

  assertSmsAccepted(result);

  res.json({
    message: 'Verification code sent successfully',
    expiresAt: result.expiresAt,
  });
};

export const phoneUpdateVerify = async (req: Request, res: Response): Promise<void> => {
  const {phoneNumber, verificationCode, password} = req.body;
  const userId = req.user!.id;

  await requireCurrentPassword(req.user!, password);

  // Check if phone number is already in use by another user
  const existingUser = await prisma.user.findFirst({
    where: {
      phoneNumber,
      NOT: {id: userId},
    },
  });

  if (existingUser) {
    throw new BadRequestError('This phone number is already in use');
  }

  const twilioService = new TwilioService();
  const verificationResult = await twilioService.verifyCode(phoneNumber, verificationCode);

  assertSmsAccepted(verificationResult);

  // Update user's phone number
  const user = await prisma.user.update({
    where: { ...currentSessionWhere(req.user!), AND: { phoneNumber: req.user!.phoneNumber } },
    data: {phoneNumber},
  }).catch(handleEndedSession);

  res.json({
    message: 'Phone number updated successfully',
    user: returnUserValues(user),
  });
};

const signInWith = async (provider: SocialProvider, req: Request, res: Response): Promise<void> => {
  const {authToken, name, nonce, attribution, consent} = req.body;
  const {user, isNewUser, tokens} = await signInWithProvider(provider, {authToken, name, nonce, attribution, consent});

  res.json({
    user: returnUserValues(user),
    isNewUser,
    ...deliverTokens(req, res, tokens),
  });
};

export const googleAuth = async (req: Request, res: Response): Promise<void> => {
  await signInWith('google', req, res);
};

export const appleAuth = async (req: Request, res: Response): Promise<void> => {
  await signInWith('apple', req, res);
};

export const appleWebCallback = async (req: Request, res: Response): Promise<void> => {
  const code = typeof req.body.code === 'string'
    ? req.body.code
    : typeof req.query?.code === 'string'
      ? req.query.code
      : undefined;
  const state = typeof req.body.state === 'string'
    ? req.body.state
    : typeof req.query?.state === 'string'
      ? req.query.state
      : undefined;
  const nonceFromState = state?.startsWith('android:')
    ? state.slice('android:'.length)
    : state?.startsWith('nonce:')
      ? state.slice('nonce:'.length)
      : undefined;
  const idToken =
    req.body.idToken ||
    req.body.id_token ||
    (req.query && (req.query.idToken || req.query.id_token));
  const nonce =
    nonceFromState ||
    req.body.nonce ||
    req.body.rawNonce ||
    req.body.raw_nonce ||
    (req.query && (req.query.nonce || req.query.rawNonce || req.query.raw_nonce));

  if (!idToken) {
    throw new UnauthorizedError('Token validation failed');
  }

  const appleService = new AppleAuthService();
  const userData = await appleService.validateWebToken(idToken, code, nonce, {
    consumeNonce: false,
  });

  if (!userData) {
    throw new UnauthorizedError('Token validation failed');
  }

  // For Android deep link redirect
  if (state?.startsWith('android:')) {
    const legacyPackage = process.env.APPLE_ANDROID_PACKAGE_NAMES?.split(',')[0].trim()
      || process.env.GOOGLE_PLAY_PACKAGE_NAME;
    // The full package:nonce value was checked against Apple's signed nonce.
    const packageId = nonceFromState?.includes(':') ? nonceFromState.split(':', 1)[0] : legacyPackage;
    if (!legacyPackage) {
      throw new Error('GOOGLE_PLAY_PACKAGE_NAME is required for Apple sign-in on Android when APPLE_ANDROID_PACKAGE_NAMES is unset');
    }
    const allowedPackages = (process.env.APPLE_ANDROID_PACKAGE_NAMES || legacyPackage)
      .split(',').map((entry) => entry.trim());
    if (!packageId || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(packageId)
      || !allowedPackages.includes(packageId)) {
      throw new UnauthorizedError('Invalid Android application identifier');
    }
    const params = new URLSearchParams({
      id_token: idToken,
      code: code || '',
    });
    params.set('state', state);

    const redirectUrl = `intent://callback?${params.toString()}#Intent;package=${packageId};scheme=signinwithapple;end`;

    res.redirect(302, redirectUrl);
    return;
  }

  // Return token data for web
  res.json({
    id_token: idToken,
    code: code || '',
  });
};

export const facebookAuth = async (req: Request, res: Response): Promise<void> => {
  await signInWith('facebook', req, res);
};

export const passwordResetRequest = async (req: Request, res: Response): Promise<void> => {
  const {email} = req.body;

  const user = await prisma.user.findUnique({where: {email}});

  // Always return success for security (don't reveal if email exists)
  if (user && isUserEnabled(user)) {
    // Not awaited: an error or a longer wait would show that the account exists.
    new EmailService().sendPasswordResetEmail(user).catch((error) => {
      logger.error(`Password reset email for user ${user.id} was not sent:`, errorMessage(error));
    });
  }

  res.json({message: 'Password reset email has been sent'});
};

export const passwordResetConfirm = async (req: Request, res: Response): Promise<void> => {
  const uidb64 = getRouteParam(req, 'uidb64');
  const token = getRouteParam(req, 'token');
  const {password} = req.body;

  const userId = TokenService.decodeUserId(uidb64);

  // Anything that is not a plain ID cannot come from a link we sent.
  const user = /^[\w-]{1,64}$/.test(userId)
    ? await prisma.user.findUnique({where: {id: userId}})
    : null;
  if (!user || !isUserEnabled(user)) {
    throw new BadRequestError('Invalid reset link');
  }

  const isValidToken = TokenService.verifyPasswordResetToken(token, user);
  if (!isValidToken) {
    throw new BadRequestError('Invalid or expired reset link');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  if (user.emailVerified) {
    await prisma.user.update({
      where: currentSessionWhere(user),
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
      },
    }).catch(handleEndedSession);
  } else {
    // The mailed link proves the address, so credentials added by an earlier, unproven registrant go.
    await prisma.$transaction((tx) => claimUnverifiedAccount(tx, user, {passwordHash}));
  }

  res.json({message: 'Password has been reset successfully'});
};

export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  const {token} = req.query;

  if (!token || typeof token !== 'string') {
    throw new BadRequestError('Invalid verification token');
  }

  const user = await prisma.$transaction(async (tx) => {
    const verification = await claimEmailToken(tx, token);

    // A link sent for another address (an e-mail change) proves nothing about the current one.
    if (!(await markEmailVerified(tx, verification.userId, verification.email))) {
      throw new BadRequestError('Invalid or expired verification token');
    }

    return tx.user.findUniqueOrThrow({where: {id: verification.userId}});
  });

  // Return HTML for browsers or JSON for API clients
  const preferredType = req.accepts(['json', 'html']);

  if (preferredType !== 'json') {
    res.send(renderConfirmationPage(
      'Email Verified',
      'Your email has been successfully verified. You can now close this window and return to the app.',
    ));
  } else {
    // Return JSON for mobile app
    res.json({
      success: true,
      message: 'Email verified successfully',
      user: returnUserValues(user),
    });
  }
};

export const resendVerificationEmail = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const user = req.user!;

  if (!user.email) {
    throw new BadRequestError('No email address associated with this account');
  }

  if (user.emailVerified) {
    throw new BadRequestError('Email is already verified');
  }

  // Check if there's a recent verification email sent (within last 5 minutes)
  const recentVerification = await prisma.emailVerification.findFirst({
    where: {
      userId,
      email: user.email,
      createdAt: {gt: new Date(Date.now() - 5 * 60 * 1000)}, // 5 minutes ago
    },
  });

  if (recentVerification) {
    throw new BadRequestError('Verification email was sent recently. Please wait a few minutes before requesting another one.');
  }

  // Send new verification email
  const emailService = new EmailService();
  await emailService.sendEmailSignupVerification(user);

  res.json({
    message: 'Verification email sent successfully',
    email: user.email,
  });
};

export const checkEmailVerificationStatus = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;

  res.json({
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt,
    email: user.email,
  });
};
