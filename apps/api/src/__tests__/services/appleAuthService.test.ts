import { AppleAuthService, APPLE_AUTH_REQUEST_TIMEOUT_MS } from '../../services/appleAuthService';
import axios from 'axios';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import jwkToPem from 'jwk-to-pem';

jest.mock('axios');
jest.mock('jsonwebtoken');
jest.mock('jwk-to-pem');

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedJwt = jwt as jest.Mocked<typeof jwt>;
const mockedJwkToPem = jwkToPem as jest.MockedFunction<typeof jwkToPem>;

/** The client sends the raw nonce here and only its SHA-256 to Apple, so the token holds the hash. */
const HASHED_NONCE = crypto.createHash('sha256').update('test-nonce').digest('hex');

describe('AppleAuthService', () => {
  let appleAuthService: AppleAuthService;
  let consoleErrorSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  const mockAppleKeys = [
    {
      kty: 'RSA',
      kid: 'test-key-id',
      use: 'sig',
      alg: 'RS256',
      n: 'test-n-value',
      e: 'AQAB'
    }
  ];

  const mockValidPayload = {
    iss: 'https://appleid.apple.com',
    aud: 'com.test.app',
    exp: Math.floor(Date.now() / 1000) + 3600,
    iat: Math.floor(Date.now() / 1000),
    sub: 'test-apple-id',
    email: 'test@example.com',
    email_verified: 'true',
    nonce: HASHED_NONCE
  };

  beforeEach(() => {
    appleAuthService = new AppleAuthService();
    (AppleAuthService as any).applePublicKeys = null;
    (AppleAuthService as any).keysFetchTimestamp = null;
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

    // Reset environment variables
    process.env.APPLE_APP_ID = 'com.test.app';
    process.env.APPLE_CLIENT_ID = 'com.test.service';
    (AppleAuthService as any).usedNonceExpirations.clear();

    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  describe('getApplePublicKeys', () => {
    it('should fetch and cache Apple public keys', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      // Access private method via any type
      const keys = await (appleAuthService as any).getApplePublicKeys();

      expect(keys).toEqual(mockAppleKeys);
      expect(mockedAxios.get).toHaveBeenCalledWith('https://appleid.apple.com/auth/keys', {
        timeout: APPLE_AUTH_REQUEST_TIMEOUT_MS,
      });
    });

    it('should use cached keys when they are fresh', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      // First call - should fetch
      await (appleAuthService as any).getApplePublicKeys();

      // Second call - should use cache
      await (appleAuthService as any).getApplePublicKeys();

      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    });

    it('should handle axios errors and use stale keys if available', async () => {
      // First successful call to populate cache
      mockedAxios.get.mockResolvedValueOnce({
        data: { keys: mockAppleKeys }
      });
      await (appleAuthService as any).getApplePublicKeys();

      // Make keys stale by manipulating timestamp
      (AppleAuthService as any).keysFetchTimestamp = Date.now() - 25 * 60 * 60 * 1000;

      // Second call fails
      mockedAxios.get.mockRejectedValue(new Error('Network error'));

      const keys = await (appleAuthService as any).getApplePublicKeys();

      expect(keys).toEqual(mockAppleKeys);
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error fetching Apple public keys: Network error');
      expect(consoleWarnSpy).toHaveBeenCalledWith('Error fetching Apple public keys, using stale keys due to fetch failure.');
    });

    it('should throw error when no keys available and fetch fails', async () => {
      mockedAxios.get.mockRejectedValue(new Error('Network error'));

      await expect((appleAuthService as any).getApplePublicKeys()).rejects.toThrow(
        'Could not fetch Apple public keys and no stale keys available. Original error: Network error'
      );
    });

    it('should handle non-Error failures when fetching keys', async () => {
      mockedAxios.get.mockRejectedValue('Network down');

      await expect((appleAuthService as any).getApplePublicKeys()).rejects.toThrow(
        'Could not fetch Apple public keys and no stale keys available. Original error: Network down'
      );
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error fetching Apple public keys: Network down');
    });

    it('should use stale keys when response format is invalid', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { keys: mockAppleKeys }
      });

      await (appleAuthService as any).getApplePublicKeys();

      (AppleAuthService as any).keysFetchTimestamp = Date.now() - 25 * 60 * 60 * 1000;
      mockedAxios.get.mockResolvedValueOnce({ data: { keys: [] } });

      const keys = await (appleAuthService as any).getApplePublicKeys();

      expect(keys).toEqual(mockAppleKeys);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        'Failed to refresh Apple public keys (invalid format from Apple), using stale keys.'
      );
    });

    it('should throw when response format is invalid and no stale keys exist', async () => {
      mockedAxios.get.mockResolvedValue({ data: { keys: [] } });

      await expect((appleAuthService as any).getApplePublicKeys()).rejects.toThrow(
        'Failed to fetch Apple public keys or keys format is invalid, and no stale keys available.'
      );
    });
  });

  describe('validateToken', () => {
    beforeEach(() => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      mockedJwt.verify.mockReturnValue(mockValidPayload as any);
      mockedJwkToPem.mockReturnValue('mock-pem-key');
    });

    it('should validate token successfully with userName', async () => {
      const result = await appleAuthService.validateToken('valid-token', 'John Doe', 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: 'John Doe'
      });
    });

    it('should validate token successfully without userName', async () => {
      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: ''
      });
    });

    it('should return null when expected nonce is missing', async () => {
      const result = await appleAuthService.validateToken('valid-token');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple token validation failed: Missing nonce for replay protection.'
      );
    });

    it('should return null when token nonce claim is missing', async () => {
      const payloadWithoutNonce = { ...mockValidPayload };
      delete (payloadWithoutNonce as any).nonce;
      mockedJwt.verify.mockReturnValue(payloadWithoutNonce as any);

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple token validation failed: Token is missing nonce claim.'
      );
    });

    it('should return null when token nonce does not match expected nonce', async () => {
      const result = await appleAuthService.validateToken('valid-token', undefined, 'wrong-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple token validation failed: Nonce mismatch.'
      );
    });

    it('should not accept the hashed nonce, which anybody can read in the token', async () => {
      expect(await appleAuthService.validateToken('valid-token', undefined, HASHED_NONCE)).toBeNull();
    });

    it.each([
      [true, true], ['true', true], [false, false], ['false', false], [undefined, false],
    ])('should read email_verified %p as %p', async (claim, emailVerified) => {
      mockedJwt.verify.mockReturnValue({ ...mockValidPayload, email_verified: claim } as any);

      expect(await appleAuthService.validateToken('valid-token', undefined, 'test-nonce')).toMatchObject({ emailVerified });
    });

    it('should reject replayed Apple token nonce', async () => {
      const firstResult = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');
      const secondResult = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(firstResult).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: ''
      });
      expect(secondResult).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple token validation failed: Nonce has already been used.'
      );
    });

    it('should purge expired nonce replay entries before storing the new nonce', async () => {
      const nonceExpirations = (AppleAuthService as any).usedNonceExpirations as Map<string, number>;
      nonceExpirations.set('old-nonce', Date.now() - 1000);

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: ''
      });
      expect(nonceExpirations.has('old-nonce')).toBe(false);
      expect(nonceExpirations.has(HASHED_NONCE)).toBe(true);
    });

    it('should use validateNonce default consume behavior when omitted', async () => {
      const nonceExpirations = (AppleAuthService as any).usedNonceExpirations as Map<string, number>;

      const result = await (appleAuthService as any).validateNonce(
        mockValidPayload,
        'test-nonce'
      );

      expect(result).toBe(true);
      expect(nonceExpirations.has(HASHED_NONCE)).toBe(true);
    });

    it('should return null when no audience environment variables are set', async () => {
      delete process.env.APPLE_APP_ID;
      delete process.env.APPLE_CLIENT_ID;

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple audience environment variables (APPLE_APP_ID and/or APPLE_CLIENT_ID) are not configured correctly for native token validation.'
      );
    });

    it('should return null when token header is invalid', async () => {
      mockedJwt.decode.mockReturnValue(null);

      const result = await appleAuthService.validateToken('invalid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Apple token: Missing header or KID in header.');
    });

    it('should use default internal verification settings when isWebToken is omitted', async () => {
      mockedJwt.decode.mockReturnValue(null);

      const result = await (appleAuthService as any)._verifyAppleTokenInternal(
        'invalid-token',
        ['com.test.app'],
      );

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Apple token: Missing header or KID in header.');
    });

    it('should handle JWT verification errors', async () => {
      mockedJwt.verify.mockImplementation(() => {
        throw new jwt.TokenExpiredError('Token expired', new Date());
      });

      const result = await appleAuthService.validateToken('expired-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple token validation failed: Token has expired.', '');
    });

    it('should handle key not found and retry with fresh keys', async () => {
      const freshKeys = [
        {
          kty: 'RSA',
          kid: 'fresh-key-id',
          use: 'sig',
          alg: 'RS256',
          n: 'fresh-n-value',
          e: 'AQAB'
        }
      ];

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'fresh-key-id' },
        payload: mockValidPayload
      } as any);

      // First call returns old keys without matching kid
      mockedAxios.get
        .mockResolvedValueOnce({ data: { keys: mockAppleKeys } })
        .mockResolvedValueOnce({ data: { keys: freshKeys } });

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: ''
      });
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        'No matching Apple public key found for kid: fresh-key-id. Invalidating cache and retrying once.'
      );
    });

    it('should return null when fetching Apple public keys fails', async () => {
      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      jest.spyOn(appleAuthService as any, 'getApplePublicKeys')
        .mockRejectedValue(new Error('Key fetch failed'));

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to retrieve Apple public keys for token validation: Key fetch failed'
      );
    });

    it('should return null when key is missing after cache refresh', async () => {
      mockedJwt.decode.mockReturnValue({
        header: { kid: 'missing-key' },
        payload: mockValidPayload
      } as any);

      mockedAxios.get
        .mockResolvedValueOnce({ data: { keys: mockAppleKeys } })
        .mockResolvedValueOnce({ data: { keys: mockAppleKeys } });

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'No matching Apple public key found for kid: missing-key even after cache refresh.'
      );
    });

    it('should return null when cache refresh fails', async () => {
      mockedJwt.decode.mockReturnValue({
        header: { kid: 'missing-key' },
        payload: mockValidPayload
      } as any);

      mockedAxios.get
        .mockResolvedValueOnce({ data: { keys: mockAppleKeys } })
        .mockRejectedValueOnce(new Error('Refresh failed'));

      const result = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to get fresh Apple public keys after cache invalidation:')
      );
    });
  });

  describe('validateWebToken', () => {
    beforeEach(() => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      mockedJwt.verify.mockReturnValue(mockValidPayload as any);
      mockedJwkToPem.mockReturnValue('mock-pem-key');
    });

    it('should validate web token successfully', async () => {
      const result = await appleAuthService.validateWebToken('valid-web-token', undefined, 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: undefined
      });
    });

    it('should return null when APPLE_CLIENT_ID is not set', async () => {
      delete process.env.APPLE_CLIENT_ID;

      const result = await appleAuthService.validateWebToken('valid-web-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'APPLE_CLIENT_ID environment variable is not set or is empty for web token validation.'
      );
    });

    it('should validate web token with authorization code', async () => {
      const result = await appleAuthService.validateWebToken('valid-web-token', 'auth-code', 'test-nonce');

      expect(result).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: undefined
      });
    });

    it('should allow callback validation without consuming nonce before login exchange', async () => {
      const callbackResult = await appleAuthService.validateWebToken(
        'valid-web-token',
        'auth-code',
        'test-nonce',
        { consumeNonce: false }
      );
      const loginResult = await appleAuthService.validateToken('valid-token', undefined, 'test-nonce');

      expect(callbackResult).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: undefined
      });
      expect(loginResult).toEqual({
        appleId: 'test-apple-id',
        email: 'test@example.com',
        emailVerified: true,
        name: ''
      });
    });

    it('should return null when no valid audiences are provided', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });
      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);
      mockedJwt.verify.mockReturnValue(mockValidPayload as any);
      mockedJwkToPem.mockReturnValue('mock-pem-key');

      const result = await (appleAuthService as any)._verifyAppleTokenInternal(
        'valid-token',
        [' ', ''],
        false,
        undefined,
        'test-nonce'
      );

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'No valid audience provided for Apple token verification. Ensure APPLE_APP_ID or APPLE_CLIENT_ID are set.'
      );
    });
  });

  describe('error handling', () => {
    it('should handle JsonWebTokenError', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      mockedJwt.verify.mockImplementation(() => {
        throw new jwt.JsonWebTokenError('Invalid signature');
      });

      mockedJwkToPem.mockReturnValue('mock-pem-key');

      const result = await appleAuthService.validateToken('invalid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Apple token validation failed (Error): '
      );
    });

    it('should handle unexpected non-Error failures during verification', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      mockedJwt.verify.mockImplementation(() => {
        throw 'Unexpected verification failure';
      });

      mockedJwkToPem.mockReturnValue('mock-pem-key');

      const result = await appleAuthService.validateToken('invalid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'An unexpected error occurred during Apple token validation: Unexpected verification failure'
      );
    });

    it('should handle unexpected errors', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { keys: mockAppleKeys }
      });

      mockedJwt.decode.mockReturnValue({
        header: { kid: 'test-key-id' },
        payload: mockValidPayload
      } as any);

      mockedJwt.verify.mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      mockedJwkToPem.mockReturnValue('mock-pem-key');

      const result = await appleAuthService.validateToken('invalid-token', undefined, 'test-nonce');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'An unexpected error occurred during Apple token validation: Unexpected error'
      );
    });
  });
});
