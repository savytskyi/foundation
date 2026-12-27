import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { TokenService } from '../../services/tokenService';

const user = {
  id: 'user123',
  email: 'test@example.com',
  passwordHash: 'hashedPassword',
  tokenVersion: 3,
} as any;

describe('TokenService', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.JWT_SECRET;
    delete process.env.REFRESH_TOKEN_SECRET;
  });

  describe('generateTokens', () => {
    it('should sign access and refresh tokens with their own secret and lifetime', () => {
      const { access, refresh } = TokenService.generateTokens(user);
      const accessPayload = jwt.verify(access, 'test-secret') as any;
      const refreshPayload = jwt.verify(refresh, 'test-refresh-secret') as any;

      expect(accessPayload).toEqual({
        userId: 'user123', email: 'test@example.com', tokenType: 'access', tokenVersion: 3, iat: expect.any(Number), exp: accessPayload.iat + 3600,
      });
      expect(refreshPayload).toEqual({
        userId: 'user123', email: 'test@example.com', tokenType: 'refresh', tokenVersion: 3, iat: expect.any(Number), exp: refreshPayload.iat + 14 * 24 * 3600,
      });
    });

    it('should mark a session as MFA-checked only when asked', () => {
      const claims = (options?: { adminMfa?: boolean }) => {
        const { access, refresh } = TokenService.generateTokens(user, options);
        return [access, refresh].map((token) => (jwt.decode(token) as any).adminMfa);
      };

      expect(claims()).toEqual([undefined, undefined]);
      expect(claims({ adminMfa: false })).toEqual([undefined, undefined]);
      expect(claims({ adminMfa: true })).toEqual([true, true]);
    });

    it.each(['JWT_SECRET', 'REFRESH_TOKEN_SECRET'])('should throw error if %s is not configured', (name) => {
      delete process.env[name];

      expect(() => TokenService.generateTokens(user)).toThrow(`${name} not configured`);
    });
  });

  describe('verifyToken', () => {
    it('should verify each token as its own type, access by default', () => {
      const { access, refresh } = TokenService.generateTokens(user);

      expect(TokenService.verifyToken(access)).toMatchObject({ userId: 'user123', tokenVersion: 3 });
      expect(TokenService.verifyToken(refresh, 'refresh')).toMatchObject({ userId: 'user123', tokenVersion: 3 });
    });

    it('should not accept one type of token as the other', () => {
      // The same secret for both, so that only the type can tell them apart.
      process.env.REFRESH_TOKEN_SECRET = 'test-secret';
      const { access, refresh } = TokenService.generateTokens(user);

      expect(() => TokenService.verifyAccessToken(refresh)).toThrow('Invalid token type');
      expect(() => TokenService.verifyRefreshToken(access)).toThrow('Invalid token type');
    });

    it.each([
      ['another secret', () => jwt.sign({ tokenType: 'access' }, 'other-secret')],
      ['another algorithm', () => jwt.sign({ tokenType: 'access' }, 'test-secret', { algorithm: 'HS512' })],
      ['no signature', () => jwt.sign({ tokenType: 'access' }, '', { algorithm: 'none' })],
      ['an expiry in the past', () => jwt.sign({ tokenType: 'access' }, 'test-secret', { expiresIn: -1 })],
      ['no JWT format', () => 'invalid-token'],
    ])('should reject a token with %s', (_label, makeToken) => {
      expect(() => TokenService.verifyToken(makeToken())).toThrow();
    });

    it('should throw error if the secret is not configured', () => {
      delete process.env.JWT_SECRET;
      delete process.env.REFRESH_TOKEN_SECRET;

      expect(() => TokenService.verifyToken('token')).toThrow('JWT_SECRET not configured');
      expect(() => TokenService.verifyToken('token', 'refresh')).toThrow('REFRESH_TOKEN_SECRET not configured');
    });
  });

  describe('password reset token', () => {
    it.each([
      ['with a password', user],
      ['without a password', { ...user, passwordHash: null }],
    ])('should be valid for a user %s', (_label, owner) => {
      expect(TokenService.verifyPasswordResetToken(TokenService.generatePasswordResetToken(owner), owner)).toBe(true);
    });

    it.each([
      ['password', { passwordHash: 'newHash' }],
      ['e-mail address', { email: 'other@example.com' }],
      ['token version', { tokenVersion: 4 }],
      ['user', { id: 'user456' }],
    ])('should stop working when the %s is different', (_label, change) => {
      const token = TokenService.generatePasswordResetToken(user);

      expect(TokenService.verifyPasswordResetToken(token, { ...user, ...change })).toBe(false);
    });

    it('should expire after an hour, or after the given time', () => {
      const now = Date.now();
      const token = TokenService.generatePasswordResetToken(user);
      const clock = jest.spyOn(Date, 'now');

      clock.mockReturnValue(now + 59 * 60 * 1000);
      expect(TokenService.verifyPasswordResetToken(token, user)).toBe(true);
      expect(TokenService.verifyPasswordResetToken(token, user, 1000)).toBe(false);
      clock.mockReturnValue(now + 61 * 60 * 1000);
      expect(TokenService.verifyPasswordResetToken(token, user)).toBe(false);
    });

    it('should not accept a changed timestamp', () => {
      const [timestamp, signature] = TokenService.generatePasswordResetToken(user).split('.');

      expect(TokenService.verifyPasswordResetToken(`${Number(timestamp) + 1}.${signature}`, user)).toBe(false);
    });

    it('should reject malformed tokens', () => {
      const now = Date.now();
      const wrongSignature = crypto.randomBytes(32).toString('hex');

      for (const token of ['invalidtoken', 'not-a-number.sig', `${now}.`, `${now}.short`, `${now}.${wrongSignature}`]) {
        expect(TokenService.verifyPasswordResetToken(token, user)).toBe(false);
      }
    });

    it('should reject every token when the secret is not configured', () => {
      const token = TokenService.generatePasswordResetToken(user);
      delete process.env.JWT_SECRET;

      expect(TokenService.verifyPasswordResetToken(token, user)).toBe(false);
    });
  });

  describe('encodeUserId', () => {
    it('should encode user ID to base64', () => {
      const userId = 'user123';
      const expectedEncoded = Buffer.from(userId).toString('base64');

      const result = TokenService.encodeUserId(userId);

      expect(result).toBe(expectedEncoded);
    });

    it('should handle empty user ID', () => {
      const userId = '';
      const expectedEncoded = Buffer.from(userId).toString('base64');

      const result = TokenService.encodeUserId(userId);

      expect(result).toBe(expectedEncoded);
    });
  });

  describe('decodeUserId', () => {
    it('should decode base64 encoded user ID', () => {
      const userId = 'user123';
      const encodedUserId = Buffer.from(userId).toString('base64');

      const result = TokenService.decodeUserId(encodedUserId);

      expect(result).toBe(userId);
    });

    it('should handle empty encoded ID', () => {
      const encodedUserId = Buffer.from('').toString('base64');

      const result = TokenService.decodeUserId(encodedUserId);

      expect(result).toBe('');
    });

    it('should handle invalid base64 gracefully', () => {
      const invalidEncodedId = 'invalid-base64!@#';

      // Buffer.from with base64 doesn't throw for invalid input, it just decodes what it can
      const result = TokenService.decodeUserId(invalidEncodedId);

      expect(typeof result).toBe('string');
    });
  });
});
