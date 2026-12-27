import {
  FacebookAuthService,
  FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
  FACEBOOK_GRAPH_API_VERSION,
} from '../../services/facebookAuthService';
import axios from 'axios';
import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import jwkToPem from 'jwk-to-pem';

jest.mock('axios');
jest.mock('jsonwebtoken');
jest.mock('jwk-to-pem', () => jest.fn(() => 'mock-pem'));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedJwt = jwt as jest.Mocked<typeof jwt>;
const mockedJwkToPem = jwkToPem as jest.MockedFunction<typeof jwkToPem>;
const originalEnv = { ...process.env };
const facebookGraphApiBaseUrl = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;

describe('FacebookAuthService', () => {
  let facebookAuthService: FacebookAuthService;
  let consoleErrorSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    facebookAuthService = new FacebookAuthService();
    (FacebookAuthService as any).facebookPublicKeys = null;
    (FacebookAuthService as any).keysFetchTimestamp = null;
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

    // Set up environment variables
    process.env.FACEBOOK_APP_ID = 'test-app-id';
    process.env.FACEBOOK_APP_SECRET = 'test-app-secret';

    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    process.env = { ...originalEnv };
  });

  describe('validateToken', () => {
    describe('when Facebook app credentials are not configured', () => {
      it('should return null and log error when app ID is missing', async () => {
        delete process.env.FACEBOOK_APP_ID;

        const result = await facebookAuthService.validateToken('test-token');

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook app credentials not configured');
      });

      it('should return null and log error when app secret is missing', async () => {
        delete process.env.FACEBOOK_APP_SECRET;

        const result = await facebookAuthService.validateToken('test-token');

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook app credentials not configured');
      });
    });

    describe('when token is JWT format (iOS)', () => {
      const jwtToken = 'header.payload.signature';

      let nonce: string;
      beforeEach(() => { nonce = randomUUID(); });

      it('should successfully validate JWT token', async () => {
        const mockPayload = {
          sub: 'facebook123',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          exp: Math.floor(Date.now() / 1000) + 60,
          email: 'test@facebook.com',
          email_verified: true,
          name: 'John Doe',
          picture: 'https://example.com/photo.jpg'
        };

        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedJwt.verify.mockReturnValue(mockPayload as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [
              { kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' },
            ],
          },
        });

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toEqual({
          facebookId: 'facebook123',
          email: 'test@facebook.com',
          emailVerified: true,
          name: 'John Doe',
          profilePhotoUrl: 'https://example.com/photo.jpg'
        });
        expect(mockedJwt.decode).toHaveBeenCalledWith(jwtToken, { complete: true });
        expect(mockedJwkToPem).toHaveBeenCalled();
        expect(mockedJwt.verify).toHaveBeenCalledWith(jwtToken, 'mock-pem', {
          algorithms: ['RS256'],
          audience: 'test-app-id',
          issuer: ['https://facebook.com', 'https://www.facebook.com'],
        });
      });

      it('rejects missing, mismatched and replayed nonces', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedJwt.verify.mockReturnValue({
          sub: 'facebook123',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          exp: Math.floor(Date.now() / 1000) + 60,
        } as any);
        mockedAxios.get.mockResolvedValueOnce({ data: { keys: [{ kid: 'kid123' }] } });

        await expect(facebookAuthService.validateToken(jwtToken)).resolves.toBeNull();
        await expect(facebookAuthService.validateToken(jwtToken, randomUUID())).resolves.toBeNull();
        await expect(facebookAuthService.validateToken(jwtToken, nonce)).resolves.toMatchObject({ facebookId: 'facebook123' });
        await expect(facebookAuthService.validateToken(jwtToken, nonce)).resolves.toBeNull();
      });

      it('should return null when app ID is missing for JWT token', async () => {
        delete process.env.FACEBOOK_APP_ID;

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook app credentials not configured');
      });

      it('should return null when JWT header is invalid', async () => {
        mockedJwt.decode.mockReturnValue(null);

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Facebook JWT token');
      });

      it('should return null when JWT verification fails', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [
              { kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' },
            ],
          },
        });
        mockedJwt.verify.mockImplementation(() => {
          throw new Error('Bad JWT');
        });

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook JWT validation error:', expect.any(Error));
      });

      it('should return null when no matching signing key exists after refresh', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedAxios.get
          .mockResolvedValueOnce({
            data: {
              keys: [{ kid: 'other', kty: 'RSA', n: 'test', e: 'AQAB' }],
            },
          })
          .mockResolvedValueOnce({
            data: {
              keys: [{ kid: 'another', kty: 'RSA', n: 'test', e: 'AQAB' }],
            },
          });

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('No matching Facebook public key found for JWT');
      });

      it('should recover when signing key is available after refresh', async () => {
        const mockPayload = {
          sub: 'facebook123',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          exp: Math.floor(Date.now() / 1000) + 60,
          email: 'test@facebook.com',
          name: 'John Doe',
        };

        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedJwt.verify.mockReturnValue(mockPayload as any);
        mockedAxios.get
          .mockResolvedValueOnce({
            data: {
              keys: [{ kid: 'other', kty: 'RSA', n: 'test', e: 'AQAB' }],
            },
          })
          .mockResolvedValueOnce({
            data: {
              keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
            },
          });

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result?.facebookId).toBe('facebook123');
        expect(mockedJwt.verify).toHaveBeenCalled();
      });

      it('should return null when JWT payload is missing sub', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
          },
        });
        mockedJwt.verify.mockReturnValue({ email: 'test@facebook.com' } as any);

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Facebook JWT payload');
      });

      it('should not return JWT email without email_verified', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
          },
        });
        mockedJwt.verify.mockReturnValue({
          sub: 'facebook123',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          exp: Math.floor(Date.now() / 1000) + 60,
          email: 'test@facebook.com',
          name: 'John Doe',
        } as any);

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toEqual({
          facebookId: 'facebook123',
          email: undefined,
          emailVerified: false,
          name: 'John Doe',
          profilePhotoUrl: undefined,
        });
      });

      it('should accept JWT email when email_verified is string true', async () => {
        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
          },
        });
        mockedJwt.verify.mockReturnValue({
          sub: 'facebook123',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          exp: Math.floor(Date.now() / 1000) + 60,
          email: 'test@facebook.com',
          email_verified: 'true',
          name: 'John Doe',
        } as any);

        const result = await facebookAuthService.validateToken(jwtToken, nonce);

        expect(result).toEqual({
          facebookId: 'facebook123',
          email: 'test@facebook.com',
          emailVerified: true,
          name: 'John Doe',
          profilePhotoUrl: undefined,
        });
      });
    });

    describe('when token is regular access token', () => {
      const accessToken = 'regular-access-token';

      it('should successfully validate access token', async () => {
        const mockDebugResponse = {
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'USER',
              user_id: 'facebook123'
            }
          }
        };

        const mockUserResponse = {
          data: {
            name: 'John Doe',
            email: 'test@facebook.com',
            picture: {
              data: {
                url: 'https://example.com/photo.jpg'
              }
            }
          }
        };

        mockedAxios.get
          .mockResolvedValueOnce(mockDebugResponse)
          .mockResolvedValueOnce(mockUserResponse);

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toEqual({
          facebookId: 'facebook123',
          email: undefined,
          emailVerified: false,
          name: 'John Doe',
          profilePhotoUrl: 'https://example.com/photo.jpg'
        });

        // Verify debug token call
        expect(mockedAxios.get).toHaveBeenCalledWith(
          `${facebookGraphApiBaseUrl}/debug_token`,
          {
            timeout: FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
            params: {
              input_token: accessToken,
              access_token: 'test-app-id|test-app-secret'
            }
          }
        );

        // Verify user data call
        expect(mockedAxios.get).toHaveBeenCalledWith(
          `${facebookGraphApiBaseUrl}/facebook123`,
          {
            timeout: FACEBOOK_AUTH_REQUEST_TIMEOUT_MS,
            params: {
              fields: 'name,picture',
              access_token: accessToken
            }
          }
        );
      });

      it('should return null when token is invalid', async () => {
        const mockDebugResponse = {
          data: {
            data: {
              is_valid: false,
              error: 'Invalid token'
            }
          }
        };

        mockedAxios.get.mockResolvedValueOnce(mockDebugResponse);

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Facebook token:', 'Invalid token');
      });

      it('should return null when token belongs to another app', async () => {
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            data: {
              is_valid: true,
              app_id: 'other-app-id',
              type: 'USER',
              user_id: 'facebook123'
            }
          }
        });

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook token app mismatch');
      });

      it('should return null when token is not a user token', async () => {
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'PAGE',
              user_id: 'facebook123'
            }
          }
        });

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook token is not a user token');
      });

      it('should return null when token is missing user id', async () => {
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'USER',
            }
          }
        });

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toBeNull();
        expect(mockedAxios.get).toHaveBeenCalledTimes(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook token missing user id');
      });

      it('should handle missing profile picture gracefully', async () => {
        const mockDebugResponse = {
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'USER',
              user_id: 'facebook123'
            }
          }
        };

        const mockUserResponse = {
          data: {
            name: 'John Doe',
            email: 'test@facebook.com'
            // No picture field
          }
        };

        mockedAxios.get
          .mockResolvedValueOnce(mockDebugResponse)
          .mockResolvedValueOnce(mockUserResponse);

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toEqual({
          facebookId: 'facebook123',
          email: undefined,
          emailVerified: false,
          name: 'John Doe',
          profilePhotoUrl: undefined
        });
      });

      it('should handle axios errors gracefully', async () => {
        // An Axios error also carries the request, with the access token in it.
        mockedAxios.get.mockRejectedValue(Object.assign(new Error('Network error'), { config: { params: { input_token: accessToken } } }));

        const result = await facebookAuthService.validateToken(accessToken);

        expect(result).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith('Facebook token validation error:', 'Network error');
      });
    });

    describe('token format detection', () => {
      it('should detect JWT token format correctly', async () => {
        const jwtToken = 'header.payload.signature';
        const mockPayload = {
          sub: 'facebook123',
          email: 'test@facebook.com',
          name: 'John Doe'
        };

        mockedJwt.decode.mockReturnValue({ header: { kid: 'kid123' } } as any);
        mockedJwt.verify.mockReturnValue(mockPayload as any);
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [
              { kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' },
            ],
          },
        });

        await facebookAuthService.validateToken(jwtToken);

        expect(mockedJwt.decode).toHaveBeenCalledWith(jwtToken, { complete: true });
        expect(mockedAxios.get).toHaveBeenCalled();
      });

      it('should detect regular access token format correctly', async () => {
        const accessToken = 'regular-token-without-dots';
        const mockDebugResponse = {
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'USER',
              user_id: 'facebook123'
            }
          }
        };

        const mockUserResponse = {
          data: {
            name: 'John Doe',
            email: 'test@facebook.com'
          }
        };

        mockedAxios.get
          .mockResolvedValueOnce(mockDebugResponse)
          .mockResolvedValueOnce(mockUserResponse);

        await facebookAuthService.validateToken(accessToken);

        expect(mockedAxios.get).toHaveBeenCalled();
        expect(mockedJwt.decode).not.toHaveBeenCalled();
      });

      it('should handle token with dots but not JWT format', async () => {
        const tokenWithDots = 'token.with.only.two.parts'; // Not 3 parts, so not JWT
        const mockDebugResponse = {
          data: {
            data: {
              is_valid: true,
              app_id: 'test-app-id',
              type: 'USER',
              user_id: 'facebook123'
            }
          }
        };

        const mockUserResponse = {
          data: {
            name: 'John Doe',
            email: 'test@facebook.com'
          }
        };

        mockedAxios.get
          .mockResolvedValueOnce(mockDebugResponse)
          .mockResolvedValueOnce(mockUserResponse);

        await facebookAuthService.validateToken(tokenWithDots);

        expect(mockedAxios.get).toHaveBeenCalled();
        expect(mockedJwt.decode).not.toHaveBeenCalled();
      });
    });

    describe('getFacebookPublicKeys', () => {
      it('returns cached keys when still fresh', async () => {
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
          },
        });

        const firstKeys = await (facebookAuthService as any).getFacebookPublicKeys();
        const secondKeys = await (facebookAuthService as any).getFacebookPublicKeys();

        expect(firstKeys).toEqual(secondKeys);
        expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      });

      it('uses cached keys when refresh fails', async () => {
        mockedAxios.get.mockResolvedValueOnce({
          data: {
            keys: [{ kid: 'kid123', kty: 'RSA', n: 'test', e: 'AQAB' }],
          },
        });

        const cachedKeys = await (facebookAuthService as any).getFacebookPublicKeys();
        (FacebookAuthService as any).keysFetchTimestamp =
          Date.now() - 25 * 60 * 60 * 1000;

        mockedAxios.get.mockResolvedValueOnce({
          data: { keys: [] },
        });

        const result = await (facebookAuthService as any).getFacebookPublicKeys();

        expect(result).toEqual(cachedKeys);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('Error fetching Facebook JWKS:')
        );
        expect(consoleWarnSpy).toHaveBeenCalledWith(
          'Using cached Facebook JWKS due to fetch failure'
        );
      });

      it('throws when refresh fails and no cached keys exist', async () => {
        mockedAxios.get.mockRejectedValue(new Error('Network error'));

        await expect((facebookAuthService as any).getFacebookPublicKeys()).rejects.toThrow(
          'Network error'
        );

        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('Error fetching Facebook JWKS:')
        );
      });

      it('stringifies non-Error failures when fetching keys', async () => {
        mockedAxios.get.mockRejectedValue('bad');

        await expect((facebookAuthService as any).getFacebookPublicKeys()).rejects.toBe('bad');

        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Error fetching Facebook JWKS: bad'
        );
      });
    });
  });
});
