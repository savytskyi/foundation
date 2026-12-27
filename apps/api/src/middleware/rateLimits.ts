import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { Request, Response } from 'express';
import { createRedisRateLimitStore } from '../lib/redisRateLimitStore';
import { TokenService } from '../services/tokenService';
import { getBearerToken } from '../utils/bearerToken';

export const API_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
// Per address, for visitors who are not signed in.
export const API_RATE_LIMIT_MAX = 100;
// Per signed-in user, so people behind one address (office, mobile carrier) do not share a budget.
export const API_USER_RATE_LIMIT_MAX = 1000;
export const CHAT_RATE_LIMIT_MAX = 1000;
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
// Failed logins per account from one address. Another address is not affected, so
// a stranger cannot lock the owner out by guessing.
export const AUTH_LOGIN_RATE_LIMIT_MAX = 10;
// Failed logins per account from everywhere: stops distributed guessing.
export const AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX = 100;
// Wrong passwords or codes from a signed-in user, all protected actions together.
export const CREDENTIAL_CHECK_RATE_LIMIT_MAX = 10;
export const AUTH_VERIFY_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const AUTH_VERIFY_RATE_LIMIT_MAX = 5;
export const SMS_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const SMS_RATE_LIMIT_MAX = 3;
// Limits on one account from every address together. High enough that a stranger
// cannot easily use them up, low enough to stop distributed abuse.
export const AUTH_VERIFY_ACCOUNT_RATE_LIMIT_MAX = 30;
export const SMS_ACCOUNT_RATE_LIMIT_MAX = 10;
export const PASSWORD_RESET_ACCOUNT_RATE_LIMIT_MAX = 10;
export const SMS_IP_RATE_LIMIT_MAX = 10;
export const PASSWORD_RESET_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const PASSWORD_RESET_RATE_LIMIT_MAX = 3;
export const PASSWORD_RESET_CONFIRM_RATE_LIMIT_MAX = 5;
export const AUTH_RATE_LIMIT_MESSAGE = 'Too many attempts. Please try again later.';
export const SMS_RATE_LIMIT_MESSAGE = 'Too many verification code requests. Please try again later.';
export const PASSWORD_RESET_RESPONSE_MESSAGE = 'Password reset email has been sent';

const rateLimitBody = (error: string) => ({ error, code: 'RATE_LIMITED' as const });

export const shouldSkipApiRateLimit = (path: string): boolean =>
  // Chat and call polling have their own budget. Webhooks are authenticated by
  // signature and must never be dropped because of other traffic.
  ['/api/chat', '/api/calls', '/api/webhooks'].some((prefix) => path.startsWith(prefix));

export const normalizeRateLimitIdentifier = (
  value: unknown,
  options: { lowercase?: boolean } = {},
): string => {
  if (typeof value !== 'string') {
    return 'missing';
  }

  const trimmed = value.trim();
  const normalized = options.lowercase === false ? trimmed : trimmed.toLowerCase();
  return normalized || 'missing';
};

export const normalizePhoneRateLimitIdentifier = (value: unknown): string => {
  if (typeof value !== 'string') {
    return 'missing';
  }

  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, '');

  if (!digits) {
    return 'missing';
  }

  return trimmed.startsWith('+') ? `+${digits}` : digits;
};

const identifierKey = (
  prefix: string,
  value: unknown,
  options?: { lowercase?: boolean },
): string => `${prefix}:${normalizeRateLimitIdentifier(value, options)}`;

const phoneIdentifierKey = (prefix: string, value: unknown): string =>
  `${prefix}:${normalizePhoneRateLimitIdentifier(value)}`;

/** Only a correctly signed token counts: a made-up one must not open a new budget. */
const getSignedInUserId = (req: Request): string | null => {
  const token = getBearerToken(req);
  if (!token) {
    return null;
  }
  try {
    return TokenService.verifyAccessToken(token).userId;
  } catch {
    return null;
  }
};

const addressKey = (req: Request): string => ipKeyGenerator(req.ip ?? 'unknown');

const clientKey = (req: Request): string => {
  const userId = getSignedInUserId(req);
  return userId ? `user:${userId}` : `ip:${addressKey(req)}`;
};

const createRedisStoreOptions = (prefix: string) => {
  const store = createRedisRateLimitStore(`rate-limit:${prefix}`);
  return store ? { store } : {};
};

const passwordResetLimitedHandler = (_req: Request, res: Response): void => {
  res.json({ message: PASSWORD_RESET_RESPONSE_MESSAGE });
};

export const createApiLimiter = () =>
  rateLimit({
    windowMs: API_RATE_LIMIT_WINDOW_MS,
    max: (req) => (getSignedInUserId(req) ? API_USER_RATE_LIMIT_MAX : API_RATE_LIMIT_MAX),
    keyGenerator: clientKey,
    message: rateLimitBody('Too many requests, please try again later.'),
    skip: (req) => shouldSkipApiRateLimit(req.originalUrl),
  });

export const createChatLimiter = () =>
  rateLimit({
    windowMs: API_RATE_LIMIT_WINDOW_MS,
    max: CHAT_RATE_LIMIT_MAX,
    keyGenerator: clientKey,
    message: rateLimitBody('Too many requests, please try again later.'),
  });

export const createLoginLimiters = (): RateLimitRequestHandler[] => [
  rateLimit({
    windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
    max: AUTH_LOGIN_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) =>
      `${identifierKey('login', req.body?.email)}:${addressKey(req)}`,
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('login'),
  }),
  rateLimit({
    windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
    max: AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => identifierKey('login-account', req.body?.email),
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('login-account'),
  }),
];

export const createAdminMfaEnrollmentLimiter = () =>
  rateLimit({
    windowMs: AUTH_VERIFY_RATE_LIMIT_WINDOW_MS,
    max: AUTH_VERIFY_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => identifierKey('admin-mfa-enrollment', req.user?.id, { lowercase: false }),
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('admin-mfa-enrollment'),
  });

/**
 * A stolen session must not be able to guess the password or MFA code that
 * protects sensitive actions. Only wrong ones count. Needs authenticate first.
 */
export const createCredentialCheckLimiter = () =>
  rateLimit({
    windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
    max: CREDENTIAL_CHECK_RATE_LIMIT_MAX,
    skip: (req) => req.method === 'GET',
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.locals.wrongCredential !== true,
    keyGenerator: (req) => identifierKey('credential-check', req.user?.id, { lowercase: false }),
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('credential-check'),
  });

/** The phone or account from this address first; only what passes counts towards the shared limit. */
export const createSmsRequestLimiter = (): RateLimitRequestHandler[] => [
  rateLimit({
    windowMs: SMS_RATE_LIMIT_WINDOW_MS,
    max: SMS_RATE_LIMIT_MAX,
    keyGenerator: (req) => `${phoneIdentifierKey('sms-phone', req.body?.phoneNumber)}:${addressKey(req)}`,
    message: rateLimitBody(SMS_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('sms-phone'),
  }),
  rateLimit({
    windowMs: SMS_RATE_LIMIT_WINDOW_MS,
    max: SMS_ACCOUNT_RATE_LIMIT_MAX,
    keyGenerator: (req) => phoneIdentifierKey('sms-phone-total', req.body?.phoneNumber),
    message: rateLimitBody(SMS_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('sms-phone-total'),
  }),
];

export const createSmsIpLimiter = () =>
  rateLimit({
    windowMs: SMS_RATE_LIMIT_WINDOW_MS,
    max: SMS_IP_RATE_LIMIT_MAX,
    keyGenerator: (req) => `sms-ip:${addressKey(req)}`,
    message: rateLimitBody(SMS_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('sms-ip'),
  });

export const createPhoneVerificationLimiter = (): RateLimitRequestHandler[] => [
  rateLimit({
    windowMs: AUTH_VERIFY_RATE_LIMIT_WINDOW_MS,
    max: AUTH_VERIFY_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${phoneIdentifierKey('phone-verify', req.body?.phoneNumber)}:${addressKey(req)}`,
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('phone-verify'),
  }),
  rateLimit({
    windowMs: AUTH_VERIFY_RATE_LIMIT_WINDOW_MS,
    max: AUTH_VERIFY_ACCOUNT_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => phoneIdentifierKey('phone-verify-total', req.body?.phoneNumber),
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('phone-verify-total'),
  }),
];

export const createPasswordResetRequestLimiter = (): RateLimitRequestHandler[] => [
  rateLimit({
    windowMs: PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
    max: PASSWORD_RESET_RATE_LIMIT_MAX,
    keyGenerator: (req) => `${identifierKey('password-reset', req.body?.email)}:${addressKey(req)}`,
    handler: passwordResetLimitedHandler,
    ...createRedisStoreOptions('password-reset'),
  }),
  rateLimit({
    windowMs: PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
    max: PASSWORD_RESET_ACCOUNT_RATE_LIMIT_MAX,
    keyGenerator: (req) => identifierKey('password-reset-total', req.body?.email),
    handler: passwordResetLimitedHandler,
    ...createRedisStoreOptions('password-reset-total'),
  }),
];

/** Links are signed and cannot be guessed, so the address is part of the key and nobody can block the owner. */
export const createPasswordResetConfirmLimiter = () =>
  rateLimit({
    windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
    max: PASSWORD_RESET_CONFIRM_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    keyGenerator: (req) =>
      `${identifierKey('password-reset-confirm', req.params?.uidb64, { lowercase: false })}:${addressKey(req)}`,
    message: rateLimitBody(AUTH_RATE_LIMIT_MESSAGE),
    ...createRedisStoreOptions('password-reset-confirm'),
  });
