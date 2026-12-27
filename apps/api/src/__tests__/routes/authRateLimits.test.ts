import express from 'express';
import type { Server } from 'http';
import request from 'supertest';
import { errorHandler } from '../../middleware/errorHandler';
import { AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX, AUTH_LOGIN_RATE_LIMIT_MAX, PASSWORD_RESET_RESPONSE_MESSAGE } from '../../middleware/rateLimits';

const mockAuthenticate = jest.fn((req: any, _res: any, next: any) => {
  req.user = { id: 'user-1' };
  next();
});

const mockRegister = jest.fn();
const mockLogin = jest.fn();
const mockRefreshToken = jest.fn();
const mockLogout = jest.fn();
const mockVerifyEmail = jest.fn();
const mockResendVerificationEmail = jest.fn();
const mockCheckEmailVerificationStatus = jest.fn();
const mockPhoneLoginRequest = jest.fn();
const mockPhoneLoginVerify = jest.fn();
const mockPhoneUpdateRequest = jest.fn();
const mockPhoneUpdateVerify = jest.fn();
const mockGoogleAuth = jest.fn();
const mockAppleAuth = jest.fn();
const mockAppleWebCallback = jest.fn();
const mockFacebookAuth = jest.fn();
const mockPasswordResetRequest = jest.fn();
const mockPasswordResetConfirm = jest.fn();

jest.mock('../../middleware/auth', () => ({
  authenticate: (...args: any[]) => mockAuthenticate(...args),
}));

jest.mock('../../controllers/authController', () => ({
  register: (...args: any[]) => mockRegister(...args),
  login: (...args: any[]) => mockLogin(...args),
  refreshToken: (...args: any[]) => mockRefreshToken(...args),
  logout: (...args: any[]) => mockLogout(...args),
  verifyEmail: (...args: any[]) => mockVerifyEmail(...args),
  resendVerificationEmail: (...args: any[]) => mockResendVerificationEmail(...args),
  checkEmailVerificationStatus: (...args: any[]) => mockCheckEmailVerificationStatus(...args),
  phoneLoginRequest: (...args: any[]) => mockPhoneLoginRequest(...args),
  phoneLoginVerify: (...args: any[]) => mockPhoneLoginVerify(...args),
  phoneUpdateRequest: (...args: any[]) => mockPhoneUpdateRequest(...args),
  phoneUpdateVerify: (...args: any[]) => mockPhoneUpdateVerify(...args),
  googleAuth: (...args: any[]) => mockGoogleAuth(...args),
  appleAuth: (...args: any[]) => mockAppleAuth(...args),
  appleWebCallback: (...args: any[]) => mockAppleWebCallback(...args),
  facebookAuth: (...args: any[]) => mockFacebookAuth(...args),
  passwordResetRequest: (...args: any[]) => mockPasswordResetRequest(...args),
  passwordResetConfirm: (...args: any[]) => mockPasswordResetConfirm(...args),
}));

import authRoutes from '../../routes/auth';

const TURNSTILE_TOKEN = 'test-turnstile-token';

const createApp = () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use(errorHandler);
  return app;
};

describe('Auth route rate limits', () => {
  // Bound to 127.0.0.1: a wildcard port may already belong to another local program, which would then answer.
  let server: Server;
  beforeAll((done) => { server = createApp().listen(0, '127.0.0.1', () => done()); });
  afterAll((done) => { server.close(() => done()); });

  beforeEach(() => {
    jest.clearAllMocks();

    mockLogin.mockImplementation(async (_req: any, res: any) => {
      res.status(401).json({ error: 'Invalid credentials' });
    });
    mockPhoneLoginRequest.mockImplementation(async (_req: any, res: any) => {
      res.json({ message: 'Verification code sent successfully' });
    });
    mockPhoneUpdateRequest.mockImplementation(async (_req: any, res: any) => {
      res.json({ message: 'Verification code sent successfully' });
    });
    mockPhoneLoginVerify.mockImplementation(async (_req: any, res: any) => {
      res.status(400).json({ error: 'Verification failed' });
    });
    mockPhoneUpdateVerify.mockImplementation(async (_req: any, res: any) => {
      res.status(400).json({ error: 'Verification failed' });
    });
    mockPasswordResetRequest.mockImplementation(async (_req: any, res: any) => {
      res.json({ message: PASSWORD_RESET_RESPONSE_MESSAGE });
    });
    mockPasswordResetConfirm.mockImplementation(async (_req: any, res: any) => {
      res.status(400).json({ error: 'Invalid or expired reset link' });
    });
  });

  it('limits failed password logins per normalized identifier and address', async () => {
    const login = (email: string, address: string) => request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', address)
      .send({ email, password: 'wrong-password' });

    for (let attempt = 0; attempt < AUTH_LOGIN_RATE_LIMIT_MAX; attempt += 1) {
      await login('Victim@Example.com', '198.51.100.10').expect(401);
    }

    const limitedResponse = await login('victim@example.com', '198.51.100.10');
    expect(limitedResponse.status).toBe(429);
    expect(limitedResponse.body.code).toBe('RATE_LIMITED');
    expect(mockLogin).toHaveBeenCalledTimes(AUTH_LOGIN_RATE_LIMIT_MAX);

    await login('other@example.com', '198.51.100.10').expect(401);
    // The owner, at another address, is not locked out by somebody else's guesses.
    await login('victim@example.com', '198.51.100.11').expect(401);
    expect(mockLogin).toHaveBeenCalledTimes(AUTH_LOGIN_RATE_LIMIT_MAX + 2);
  });

  it('limits failed password logins for one account from many addresses together', async () => {
    const attempt = (n: number) => request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', `203.0.113.${n}`)
      .send({ email: 'distributed@example.com', password: 'wrong-password' });

    for (let n = 0; n < AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX; n += 1) {
      await attempt(n).expect(401);
    }
    await attempt(AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX).expect(429);
  });

  it('does not count successful password logins against the failed-login limit', async () => {
    mockLogin.mockImplementation(async (_req: any, res: any) => {
      res.json({ ok: true });
    });

    for (let attempt = 0; attempt < AUTH_LOGIN_RATE_LIMIT_MAX + 1; attempt += 1) {
      const response = await request(server)
        .post('/api/auth/login')
        .send({ email: 'success-login@example.com', password: 'correct-password' });

      expect(response.status).toBe(200);
    }

    expect(mockLogin).toHaveBeenCalledTimes(AUTH_LOGIN_RATE_LIMIT_MAX + 1);
  });

  it('limits SMS requests for the same phone number across login and phone update routes', async () => {
    const phoneNumber = '+15559990001';

    await request(server).post('/api/auth/phone/request').send({ phoneNumber, turnstileToken: TURNSTILE_TOKEN }).expect(200);
    await request(server).post('/api/auth/phone/update').send({ phoneNumber }).expect(200);
    await request(server).post('/api/auth/phone/request').send({ phoneNumber, turnstileToken: TURNSTILE_TOKEN }).expect(200);

    await request(server).post('/api/auth/phone/update').send({ phoneNumber }).expect(429);

    expect(mockPhoneLoginRequest).toHaveBeenCalledTimes(2);
    expect(mockPhoneUpdateRequest).toHaveBeenCalledTimes(1);

    await request(server)
      .post('/api/auth/phone/request')
      .send({ phoneNumber: '+15559990002', turnstileToken: TURNSTILE_TOKEN })
      .expect(200);
    expect(mockPhoneLoginRequest).toHaveBeenCalledTimes(3);
  });

  it('limits SMS requests by IP across different phone numbers', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(server)
        .post('/api/auth/phone/request')
        .set('X-Forwarded-For', '198.51.100.20')
        .send({
          phoneNumber: `+15550001${attempt.toString().padStart(2, '0')}`,
          turnstileToken: TURNSTILE_TOKEN,
        })
        .expect(200);
    }

    await request(server)
      .post('/api/auth/phone/request')
      .set('X-Forwarded-For', '198.51.100.20')
      .send({ phoneNumber: '+1555000199', turnstileToken: TURNSTILE_TOKEN })
      .expect(429);

    expect(mockPhoneLoginRequest).toHaveBeenCalledTimes(10);
  });

  it('requires Turnstile before sending an unauthenticated SMS code', async () => {
    await request(server)
      .post('/api/auth/phone/request')
      .send({ phoneNumber: '+15559990003' })
      .expect(400);

    expect(mockPhoneLoginRequest).not.toHaveBeenCalled();
  });

  it('does not consume the phone-number SMS quota when Turnstile is missing', async () => {
    const phoneNumber = '+15559990004';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await request(server)
        .post('/api/auth/phone/request')
        .set('X-Forwarded-For', '198.51.100.40')
        .send({ phoneNumber })
        .expect(400);
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await request(server)
        .post('/api/auth/phone/request')
        .set('X-Forwarded-For', '198.51.100.40')
        .send({ phoneNumber, turnstileToken: TURNSTILE_TOKEN })
        .expect(200);
    }

    await request(server)
      .post('/api/auth/phone/request')
      .set('X-Forwarded-For', '198.51.100.40')
      .send({ phoneNumber, turnstileToken: TURNSTILE_TOKEN })
      .expect(429);

    expect(mockPhoneLoginRequest).toHaveBeenCalledTimes(3);
  });

  it('limits failed phone verification attempts per phone number', async () => {
    const phoneNumber = '+15550000003';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(server)
        .post('/api/auth/phone/verify')
        .send({ phoneNumber, verificationCode: '000000' })
        .expect(400);
    }

    await request(server)
      .post('/api/auth/phone/update/verify')
      .send({ phoneNumber, verificationCode: '000000' })
      .expect(429);

    expect(mockPhoneLoginVerify).toHaveBeenCalledTimes(5);
    expect(mockPhoneUpdateVerify).not.toHaveBeenCalled();

    await request(server)
      .post('/api/auth/phone/verify')
      .send({ phoneNumber: '+15550000004', verificationCode: '000000' })
      .expect(400);
    expect(mockPhoneLoginVerify).toHaveBeenCalledTimes(6);
  });

  it('does not count successful phone verification attempts against the failed-verify limit', async () => {
    mockPhoneLoginVerify.mockImplementation(async (_req: any, res: any) => {
      res.json({ ok: true });
    });

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await request(server)
        .post('/api/auth/phone/verify')
        .send({ phoneNumber: '+15550000005', verificationCode: '123456' })
        .expect(200);
    }

    expect(mockPhoneLoginVerify).toHaveBeenCalledTimes(6);
  });

  it('limits password reset emails without revealing that the identifier was limited', async () => {
    const email = 'reset-limited@example.com';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await request(server).post('/api/auth/password-reset').send({ email }).expect(200);
    }

    const limitedResponse = await request(server).post('/api/auth/password-reset').send({ email });
    expect(limitedResponse.status).toBe(200);
    expect(limitedResponse.body).toEqual({ message: PASSWORD_RESET_RESPONSE_MESSAGE });
    expect(mockPasswordResetRequest).toHaveBeenCalledTimes(3);
  });

  it('limits failed password reset confirmation attempts per reset user id', async () => {
    const uidb64 = Buffer.from('user-rate-limit').toString('base64');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(server)
        .post(`/api/auth/password-reset/confirm/${uidb64}/bad-token`)
        .send({ password: 'newpassword123' })
        .expect(400);
    }

    await request(server)
      .post(`/api/auth/password-reset/confirm/${uidb64}/another-bad-token`)
      .send({ password: 'newpassword123' })
      .expect(429);

    expect(mockPasswordResetConfirm).toHaveBeenCalledTimes(5);

    await request(server)
      .post(`/api/auth/password-reset/confirm/${uidb64.toLowerCase()}/bad-token`)
      .send({ password: 'newpassword123' })
      .expect(400);
    expect(mockPasswordResetConfirm).toHaveBeenCalledTimes(6);

    const otherUidb64 = Buffer.from('other-user-rate-limit').toString('base64');
    await request(server)
      .post(`/api/auth/password-reset/confirm/${otherUidb64}/bad-token`)
      .send({ password: 'newpassword123' })
      .expect(400);
    expect(mockPasswordResetConfirm).toHaveBeenCalledTimes(7);
  });
});
