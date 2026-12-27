import { jest } from '@jest/globals';

jest.mock('express-rate-limit', () => {
  const rateLimit = jest.fn((options) => {
    const middleware = jest.fn();
    (middleware as any).options = options;
    return middleware;
  });

  return {
    __esModule: true,
    default: rateLimit,
    ipKeyGenerator: (ip: string) => ip,
  };
});

import {
  AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX,
  AUTH_LOGIN_RATE_LIMIT_MAX,
  AUTH_RATE_LIMIT_MESSAGE,
  AUTH_RATE_LIMIT_WINDOW_MS,
  AUTH_VERIFY_ACCOUNT_RATE_LIMIT_MAX,
  AUTH_VERIFY_RATE_LIMIT_MAX,
  AUTH_VERIFY_RATE_LIMIT_WINDOW_MS,
  API_RATE_LIMIT_MAX,
  API_RATE_LIMIT_WINDOW_MS,
  CHAT_RATE_LIMIT_MAX,
  createAdminMfaEnrollmentLimiter,
  createApiLimiter,
  createChatLimiter,
  createLoginLimiters,
  createPasswordResetConfirmLimiter,
  createPasswordResetRequestLimiter,
  createPhoneVerificationLimiter,
  createSmsIpLimiter,
  createSmsRequestLimiter,
  normalizeRateLimitIdentifier,
  normalizePhoneRateLimitIdentifier,
  PASSWORD_RESET_ACCOUNT_RATE_LIMIT_MAX,
  PASSWORD_RESET_CONFIRM_RATE_LIMIT_MAX,
  PASSWORD_RESET_RATE_LIMIT_MAX,
  PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
  PASSWORD_RESET_RESPONSE_MESSAGE,
  shouldSkipApiRateLimit,
  SMS_ACCOUNT_RATE_LIMIT_MAX,
  SMS_IP_RATE_LIMIT_MAX,
  SMS_RATE_LIMIT_MAX,
  SMS_RATE_LIMIT_MESSAGE,
  SMS_RATE_LIMIT_WINDOW_MS,
} from '../../middleware/rateLimits';

describe('rate limits', () => {
  it('skips the global limiter for chat routes', () => {
    expect(shouldSkipApiRateLimit('/api/chat/config')).toBe(true);
    expect(shouldSkipApiRateLimit('/api/chat/rooms/123')).toBe(true);
    expect(shouldSkipApiRateLimit('/api/users/me')).toBe(false);
  });

  it('uses a higher limit for chat traffic', () => {
    expect(CHAT_RATE_LIMIT_MAX).toBeGreaterThan(API_RATE_LIMIT_MAX);
  });

  it('uses the expected rate limit window', () => {
    expect(API_RATE_LIMIT_WINDOW_MS).toBe(15 * 60 * 1000);
  });

  it('creates limiter middleware', () => {
    expect(typeof createApiLimiter()).toBe('function');
    expect(typeof createChatLimiter()).toBe('function');
  });

  it('exposes a skip callback for API routes', () => {
    const limiter = createApiLimiter() as any;
    const { skip } = limiter.options;

    expect(skip({ originalUrl: '/api/chat/rooms/123' })).toBe(true);
    expect(skip({ originalUrl: '/api/users/me' })).toBe(false);
  });

  it('normalizes identifiers for per-account limits', () => {
    expect(normalizeRateLimitIdentifier(' User@Example.COM ')).toBe('user@example.com');
    expect(normalizeRateLimitIdentifier(' +15551234567 ')).toBe('+15551234567');
    expect(normalizeRateLimitIdentifier(' AbC123 ', { lowercase: false })).toBe('AbC123');
    expect(normalizeRateLimitIdentifier('   ')).toBe('missing');
    expect(normalizeRateLimitIdentifier(undefined)).toBe('missing');
  });

  it('normalizes phone identifiers for SMS limits', () => {
    expect(normalizePhoneRateLimitIdentifier(' +1 (555) 123-4567 ')).toBe('+15551234567');
    expect(normalizePhoneRateLimitIdentifier('1 555 123 4567')).toBe('15551234567');
    expect(normalizePhoneRateLimitIdentifier('   ')).toBe('missing');
    expect(normalizePhoneRateLimitIdentifier(undefined)).toBe('missing');
  });

  const optionsOf = (limiters: unknown) => (Array.isArray(limiters) ? limiters : [limiters])
    .map((limiter: any) => limiter.options);
  const LIMITED = { error: AUTH_RATE_LIMIT_MESSAGE, code: 'RATE_LIMITED' };
  const SMS_LIMITED = { error: SMS_RATE_LIMIT_MESSAGE, code: 'RATE_LIMITED' };
  const ip = '203.0.113.10';

  // Pairs: a strict limit per target and address, and a looser one per target from
  // everywhere, so that a stranger cannot lock the owner out.
  it.each([
    ['login', createLoginLimiters, { email: 'USER@Example.COM' }, true, LIMITED, AUTH_RATE_LIMIT_WINDOW_MS,
      [AUTH_LOGIN_RATE_LIMIT_MAX, 'login:user@example.com:203.0.113.10'],
      [AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX, 'login-account:user@example.com']],
    ['SMS request', createSmsRequestLimiter, { phoneNumber: ' +1 (555) 123-4567 ' }, undefined, SMS_LIMITED, SMS_RATE_LIMIT_WINDOW_MS,
      [SMS_RATE_LIMIT_MAX, 'sms-phone:+15551234567:203.0.113.10'],
      [SMS_ACCOUNT_RATE_LIMIT_MAX, 'sms-phone-total:+15551234567']],
    ['phone verification', createPhoneVerificationLimiter, { phoneNumber: '+15551234567' }, true, LIMITED, AUTH_VERIFY_RATE_LIMIT_WINDOW_MS,
      [AUTH_VERIFY_RATE_LIMIT_MAX, 'phone-verify:+15551234567:203.0.113.10'],
      [AUTH_VERIFY_ACCOUNT_RATE_LIMIT_MAX, 'phone-verify-total:+15551234567']],
    ['password reset request', createPasswordResetRequestLimiter, { email: 'USER@Example.COM' }, undefined, undefined, PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
      [PASSWORD_RESET_RATE_LIMIT_MAX, 'password-reset:user@example.com:203.0.113.10'],
      [PASSWORD_RESET_ACCOUNT_RATE_LIMIT_MAX, 'password-reset-total:user@example.com']],
  ] as const)('limits %s per target and address, and per target overall', (_name, create, body, skipSuccessfulRequests, message, windowMs, perAddress, overall) => {
    const limiters = optionsOf(create());

    expect(limiters.map((o) => [o.max, o.keyGenerator({ body, ip })])).toEqual([perAddress, overall]);
    expect(overall[0]).toBeGreaterThan(perAddress[0]);
    for (const options of limiters) {
      expect(options).toMatchObject({ windowMs });
      expect(options.skipSuccessfulRequests).toBe(skipSuccessfulRequests);
      expect(options.message).toEqual(message);
    }
  });

  it('counts requests without a target together', () => {
    const [perAddress, overall] = optionsOf(createLoginLimiters());

    expect(perAddress.keyGenerator({ body: {}, ip })).toBe('login:missing:203.0.113.10');
    expect(overall.keyGenerator({ body: {}, ip })).toBe('login-account:missing');
  });

  it('answers a limited password reset like an accepted one', () => {
    for (const { handler } of optionsOf(createPasswordResetRequestLimiter())) {
      const res = { json: jest.fn() };
      handler({}, res);
      expect(res.json).toHaveBeenCalledWith({ message: PASSWORD_RESET_RESPONSE_MESSAGE });
    }
  });

  it('creates an SMS request limiter keyed by IP address', () => {
    const [options] = optionsOf(createSmsIpLimiter());

    expect(options.windowMs).toBe(SMS_RATE_LIMIT_WINDOW_MS);
    expect(options.max).toBe(SMS_IP_RATE_LIMIT_MAX);
    expect(options.message).toEqual(SMS_LIMITED);
    expect(options.keyGenerator({ ip })).toBe('sms-ip:203.0.113.10');
  });

  it('checks the address before the phone number for SMS requests', () => {
    const keys = optionsOf([createSmsIpLimiter(), ...createSmsRequestLimiter()])
      .map((options) => options.keyGenerator({ ip, body: { phoneNumber: '+15551234567' } }).split(':')[0]);

    expect(keys).toEqual(['sms-ip', 'sms-phone', 'sms-phone-total']);
  });

  it('creates an admin MFA enrollment limiter keyed by authenticated admin id', () => {
    const [options] = optionsOf(createAdminMfaEnrollmentLimiter());

    expect(options.windowMs).toBe(AUTH_VERIFY_RATE_LIMIT_WINDOW_MS);
    expect(options.max).toBe(AUTH_VERIFY_RATE_LIMIT_MAX);
    expect(options.skipSuccessfulRequests).toBe(true);
    expect(options.message).toEqual(LIMITED);
    expect(options.keyGenerator({ user: { id: 'Admin-1' } })).toBe('admin-mfa-enrollment:Admin-1');
  });

  it('creates a password reset confirm limiter keyed by reset user id and address', () => {
    const [options] = optionsOf(createPasswordResetConfirmLimiter());

    expect(options.windowMs).toBe(AUTH_RATE_LIMIT_WINDOW_MS);
    expect(options.max).toBe(PASSWORD_RESET_CONFIRM_RATE_LIMIT_MAX);
    expect(options.skipSuccessfulRequests).toBe(true);
    expect(options.keyGenerator({ params: { uidb64: 'USER-ID' }, ip })).toBe('password-reset-confirm:USER-ID:203.0.113.10');
  });
});
