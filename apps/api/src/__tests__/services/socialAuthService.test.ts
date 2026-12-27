import { appleAuth, facebookAuth, googleAuth } from '../../controllers/authController';
import { Prisma } from '../../lib/prisma';
import { signInWithProvider } from '../../services/socialAuthService';
import { GoogleAuthService } from '../../services/googleAuthService';
import { AppleAuthService } from '../../services/appleAuthService';
import { FacebookAuthService } from '../../services/facebookAuthService';
import { TokenService } from '../../services/tokenService';
import { UnauthorizedError } from '../../lib/errors';
import { returnUserValues } from '../../utils/serializeUser';
import { trackAuthenticatedUser } from '../../services/userAnalyticsService';
import prisma from '../../lib/database';
import { Request, Response } from 'express';

jest.mock('../../services/googleAuthService');
jest.mock('../../services/appleAuthService');
jest.mock('../../services/facebookAuthService');
jest.mock('../../services/tokenService');
jest.mock('../../utils/serializeUser');
jest.mock('../../services/userAnalyticsService');
jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    devicePushToken: { deleteMany: jest.fn() },
    emailVerification: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
  },
}));

const MockedGoogleAuthService = GoogleAuthService as jest.MockedClass<typeof GoogleAuthService>;
const MockedAppleAuthService = AppleAuthService as jest.MockedClass<typeof AppleAuthService>;
const MockedFacebookAuthService = FacebookAuthService as jest.MockedClass<typeof FacebookAuthService>;
const MockedTokenService = TokenService as jest.MockedClass<typeof TokenService>;
const mockReturnUserValues = returnUserValues as jest.MockedFunction<typeof returnUserValues>;
const mockTrackAuthenticatedUser = trackAuthenticatedUser as jest.MockedFunction<typeof trackAuthenticatedUser>;
const mockedPrisma = prisma as jest.Mocked<typeof prisma>;

/** Through the controllers, as a request arrives. An unknown provider has no route, so it goes to the service. */
const handleSocialAuth = (req: Request, res: Response, provider: string): Promise<unknown> => {
  const handlers: Record<string, typeof googleAuth> = { google: googleAuth, apple: appleAuth, facebook: facebookAuth };
  return handlers[provider]?.(req, res) ?? signInWithProvider(provider as any, req.body);
};

describe('social sign-in', () => {
  let mockGoogleService: jest.Mocked<GoogleAuthService>;
  let mockAppleService: jest.Mocked<AppleAuthService>;
  let mockFacebookService: jest.Mocked<FacebookAuthService>;
  let mockTokenService: jest.Mocked<TokenService>;

  const mockUser = {
    id: 'user123',
    email: 'test@example.com',
    name: 'Test User',
    googleId: null,
    appleId: null,
    facebookId: null,
    profilePhotoUrl: null,
    emailVerified: true,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    mockGoogleService = {
      validateToken: jest.fn(),
    } as any;

    mockAppleService = {
      validateToken: jest.fn(),
    } as any;

    mockFacebookService = {
      validateToken: jest.fn(),
    } as any;

    mockTokenService = {
      generateTokens: jest.fn(),
    } as any;

    MockedGoogleAuthService.mockImplementation(() => mockGoogleService);
    MockedAppleAuthService.mockImplementation(() => mockAppleService);
    MockedFacebookAuthService.mockImplementation(() => mockFacebookService);
    MockedTokenService.mockImplementation(() => mockTokenService);

    jest.clearAllMocks();
    mockedPrisma.$transaction.mockImplementation(async (work: any) => work(mockedPrisma));
  });


  describe('handleSocialAuth', () => {
    let mockReq: Partial<Request>;
    let mockRes: Partial<Response>;
    let mockJson: jest.Mock;

    const mockTokens = {
      token: 'access-token',
      refreshToken: 'refresh-token',
    };

    const mockUserResponse = {
      id: 'user-123',
      email: 'test@example.com',
      name: 'Test User',
    };

    beforeEach(() => {
      mockJson = jest.fn();
      mockReq = {
        get: jest.fn(),
        body: {},
      };
      mockRes = {
        json: mockJson,
      };

      MockedTokenService.generateTokens = jest.fn().mockReturnValue(mockTokens);
      mockReturnUserValues.mockReturnValue(mockUserResponse);
    });

    describe('Google authentication', () => {
      it('should handle successful Google auth for new user', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, googleId: 'google-123' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockGoogleService.validateToken).toHaveBeenCalledWith('google-token');
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: 'test@example.com',
            name: 'Test User',
            googleId: 'google-123',
            profilePhotoUrl: 'https://example.com/photo.jpg',
            emailVerified: true,
            emailVerifiedAt: expect.any(Date),
          },
        });
        expect(mockJson).toHaveBeenCalledWith({
          user: mockUserResponse,
          isNewUser: true,
          ...mockTokens,
        });
        expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
          user: expect.objectContaining({
            id: 'user123',
            googleId: 'google-123',
          }),
          authMethod: 'google',
          isNewUser: true,
        });
      });

      it('stores attribution for new Google users when provided', async () => {
        mockReq.body = {
          authToken: 'google-token',
          consent: { analytics: true, marketing: true },
          attribution: {
            utmSource: 'google',
            latestGclid: 'gclid-123',
          },
        };

        mockGoogleService.validateToken.mockResolvedValue({
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          googleId: 'google-123',
        });
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({
          ...mockUser,
          googleId: 'google-123',
        } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            attribution: {
              utmSource: 'google',
              latestGclid: 'gclid-123',
            },
          }),
        });
      });

      it('should handle existing Google user', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        const existingUser = { ...mockUser, googleId: 'google-123' };
        mockedPrisma.user.findUnique.mockResolvedValue(existingUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.findUnique).toHaveBeenCalledWith({
          where: { googleId: 'google-123' },
        });
        expect(mockJson).toHaveBeenCalledWith({
          user: mockUserResponse,
          isNewUser: false,
          ...mockTokens,
        });
      });

      it('merges attribution into existing social users', async () => {
        mockReq.body = {
          authToken: 'google-token',
          attribution: {
            latestGclid: 'gclid-latest',
          },
        };

        mockGoogleService.validateToken.mockResolvedValue({
          email: 'test@example.com',
          emailVerified: true,
          googleId: 'google-123',
        });
        const existingUser = {
          ...mockUser,
          googleId: 'google-123',
          analyticsConsent: false,
          marketingConsent: true,
          attribution: {
            gclid: 'gclid-initial',
          },
        };
        const updatedUser = {
          ...existingUser,
          attribution: {
            gclid: 'gclid-initial',
            latestGclid: 'gclid-latest',
          },
        };
        mockedPrisma.user.findUnique.mockResolvedValue(existingUser as any);
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: { id: 'user123' },
          data: {
            attribution: {
              gclid: 'gclid-initial',
              latestGclid: 'gclid-latest',
            },
          },
        });
        expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
          user: updatedUser,
          authMethod: 'google',
          isNewUser: false,
        });
      });

      it('should reject existing social users with inactive status', async () => {
        mockReq.body = { authToken: 'google-token' };
        mockGoogleService.validateToken.mockResolvedValue({
          email: 'test@example.com',
          emailVerified: true,
          googleId: 'google-123',
        });
        mockedPrisma.user.findUnique.mockResolvedValue({
          ...mockUser,
          googleId: 'google-123',
          status: 'INACTIVE',
        } as any);

        const promise = handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        await expect(promise).rejects.toThrow(UnauthorizedError);
        await expect(promise).rejects.toThrow('User not found or inactive');
        expect(MockedTokenService.generateTokens).not.toHaveBeenCalled();
      });

      it('should link Google account to existing email user', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = { ...mockUser, googleId: null, emailVerified: true };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, googleId: 'google-123' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            googleId: 'google-123',
            profilePhotoUrl: 'https://example.com/photo.jpg',
          },
        });
        expect(mockJson).toHaveBeenCalledWith({
          user: mockUserResponse,
          isNewUser: false,
          ...mockTokens,
        });
      });

      it('merges attribution when linking a provider to an existing email user', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          googleId: 'google-456',
        };

        mockReq.body = {
          authToken: 'google-token',
          attribution: {
            latestUtmCampaign: 'spring',
          },
        };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = {
          ...mockUser,
          googleId: null,
          emailVerified: true,
          analyticsConsent: true,
          marketingConsent: false,
          attribution: {
            utmSource: 'google',
          },
        };
        const updatedUser = {
          ...existingEmailUser,
          googleId: 'google-456',
          attribution: {
            utmSource: 'google',
            latestUtmCampaign: 'spring',
          },
        };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any)
          .mockResolvedValueOnce(updatedUser as any);
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            googleId: 'google-456',
            profilePhotoUrl: 'https://example.com/photo.jpg',
          },
        });
        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: { id: mockUser.id },
          data: {
            attribution: {
              utmSource: 'google',
              latestUtmCampaign: 'spring',
            },
          },
        });
        expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
          user: updatedUser,
          authMethod: 'google',
          isNewUser: false,
        });
      });

      it('does not use unverified Google email for matching or creating users', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: false,
          name: 'Test User',
          googleId: 'google-unverified',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        mockedPrisma.user.findUnique.mockResolvedValueOnce(null);
        mockedPrisma.user.create.mockResolvedValue({
          ...mockUser,
          email: null,
          googleId: 'google-unverified',
        } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.findUnique).toHaveBeenCalledTimes(1);
        expect(mockedPrisma.user.findUnique).toHaveBeenCalledWith({
          where: { googleId: 'google-unverified' },
        });
        expect(mockedPrisma.user.update).not.toHaveBeenCalled();
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: null,
            name: 'Test User',
            googleId: 'google-unverified',
          },
        });
      });

      it('removes everything an unproven registrant added when the real owner of the address signs in', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          googleId: 'google-999',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = { ...mockUser, googleId: null, emailVerified: false, passwordHash: 'attacker', phoneNumber: '+15551234567', facebookId: 'attacker-fb' };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any)
          .mockResolvedValueOnce(existingEmailUser as any);

        mockedPrisma.user.update.mockResolvedValue({
          ...existingEmailUser,
          googleId: 'google-999',
          emailVerified: true,
        } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: { id: mockUser.id },
          data: {
            googleId: 'google-999',
            appleId: null,
            facebookId: null,
            passwordHash: null,
            phoneNumber: null,
            profilePhotoUrl: 'https://example.com/photo.jpg',
            emailVerified: true,
            attribution: Prisma.DbNull,
            analyticsConsent: null,
            marketingConsent: null,
            consentUpdatedAt: null,
            emailVerifiedAt: expect.any(Date),
            tokenVersion: { increment: 1 },
          },
        });
        expect(mockedPrisma.devicePushToken.deleteMany).toHaveBeenCalledWith({ where: { userId: mockUser.id } });
        expect(mockedPrisma.emailVerification.deleteMany).toHaveBeenCalledWith({ where: { userId: mockUser.id } });
      });

      it('should reject email-matched users with inactive status', async () => {
        mockReq.body = { authToken: 'google-token' };
        mockGoogleService.validateToken.mockResolvedValue({
          email: 'test@example.com',
          emailVerified: true,
          googleId: 'google-123',
        });
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            ...mockUser,
            googleId: null,
            status: 'INACTIVE',
          } as any);

        const promise = handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        await expect(promise).rejects.toThrow(UnauthorizedError);
        await expect(promise).rejects.toThrow('User not found or inactive');
        expect(mockedPrisma.user.update).not.toHaveBeenCalled();
      });

      it('does not update email verification when already verified', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Test User',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          googleId: 'google-888',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = { ...mockUser, googleId: null, emailVerified: true };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        mockedPrisma.user.update.mockResolvedValue({
          ...existingEmailUser,
          googleId: 'google-888',
        } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        const updateData = mockedPrisma.user.update.mock.calls[0][0].data;
        expect(updateData.emailVerified).toBeUndefined();
        expect(updateData.emailVerifiedAt).toBeUndefined();
      });
    });

    describe('Apple authentication', () => {
      it('should handle Apple auth with provided name', async () => {
        const mockAppleUser = {
          email: 'test@example.com',
          emailVerified: true,
          appleId: 'apple-123',
        };

        mockReq.body = { authToken: 'apple-token', name: 'John Doe', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz' };

        mockAppleService.validateToken.mockResolvedValue(mockAppleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, appleId: 'apple-123' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'apple');

        expect(mockAppleService.validateToken).toHaveBeenCalledWith(
          'apple-token',
          'John Doe',
          'apple-nonce-abcdefghijklmnopqrstuvwxyz'
        );
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: 'test@example.com',
            name: 'John Doe',
            appleId: 'apple-123',
            emailVerified: true,
            emailVerifiedAt: expect.any(Date),
          },
        });
      });

      it('should handle Apple auth without name (use default)', async () => {
        const mockAppleUser = {
          email: 'test@example.com',
          emailVerified: true,
          appleId: 'apple-123',
        };

        mockReq.body = { authToken: 'apple-token', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz' };

        mockAppleService.validateToken.mockResolvedValue(mockAppleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, appleId: 'apple-123' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'apple');

        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: 'test@example.com',
            name: 'Apple User',
            appleId: 'apple-123',
            emailVerified: true,
            emailVerifiedAt: expect.any(Date),
          },
        });
      });

      it('should preserve existing name when linking Apple account', async () => {
        const mockAppleUser = {
          email: 'test@example.com',
          emailVerified: true,
          appleId: 'apple-123',
        };

        mockReq.body = { authToken: 'apple-token', name: 'New Name', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz' };

        mockAppleService.validateToken.mockResolvedValue(mockAppleUser);

        const existingEmailUser = { ...mockUser, appleId: null, name: 'Existing Name', emailVerified: true };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, appleId: 'apple-123' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'apple');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            appleId: 'apple-123',
            name: 'Existing Name', // Should preserve existing name
          },
        });
      });

      it('should use provided name when existing name is empty', async () => {
        const mockAppleUser = {
          email: 'test@example.com',
          emailVerified: true,
          appleId: 'apple-123',
        };

        mockReq.body = { authToken: 'apple-token', name: 'Provided Name', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz' };

        mockAppleService.validateToken.mockResolvedValue(mockAppleUser);

        const existingEmailUser = { ...mockUser, appleId: null, name: '', emailVerified: true };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, appleId: 'apple-123', name: 'Provided Name' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'apple');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            appleId: 'apple-123',
            name: 'Provided Name',
          },
        });
      });

      it('does not use an Apple email that Apple does not vouch for', async () => {
        mockReq.body = { authToken: 'apple-token', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz' };
        mockAppleService.validateToken.mockResolvedValue({
          email: 'test@example.com', emailVerified: false, appleId: 'apple-unverified',
        });
        mockedPrisma.user.findUnique.mockResolvedValueOnce(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, email: null, appleId: 'apple-unverified' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'apple');

        expect(mockedPrisma.user.findUnique).toHaveBeenCalledTimes(1);
        expect(mockedPrisma.user.update).not.toHaveBeenCalled();
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: { email: null, name: 'Apple User', appleId: 'apple-unverified' },
        });
      });
    });

    describe('Facebook authentication', () => {
      it('should handle Facebook auth with profile photo', async () => {
        const mockFacebookUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Facebook User',
          profilePhotoUrl: 'https://facebook.com/photo.jpg',
          facebookId: 'facebook-123',
        };

        mockReq.body = { authToken: 'facebook-token' };

        mockFacebookService.validateToken.mockResolvedValue(mockFacebookUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, facebookId: 'facebook-123' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'facebook');

        expect(mockFacebookService.validateToken).toHaveBeenCalledWith('facebook-token');
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: 'test@example.com',
            name: 'Facebook User',
            facebookId: 'facebook-123',
            profilePhotoUrl: 'https://facebook.com/photo.jpg',
            emailVerified: true,
            emailVerifiedAt: expect.any(Date),
          },
        });
      });

      it('does not use unverified Facebook email for matching or creating users', async () => {
        const mockFacebookUser = {
          email: 'test@example.com',
          emailVerified: false,
          name: 'Facebook User',
          profilePhotoUrl: 'https://facebook.com/photo.jpg',
          facebookId: 'facebook-unverified',
        };

        mockReq.body = { authToken: 'facebook-token' };

        mockFacebookService.validateToken.mockResolvedValue(mockFacebookUser);
        mockedPrisma.user.findUnique.mockResolvedValueOnce(null);
        mockedPrisma.user.create.mockResolvedValue({
          ...mockUser,
          email: null,
          facebookId: 'facebook-unverified',
        } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'facebook');

        expect(mockedPrisma.user.findUnique).toHaveBeenCalledTimes(1);
        expect(mockedPrisma.user.findUnique).toHaveBeenCalledWith({
          where: { facebookId: 'facebook-unverified' },
        });
        expect(mockedPrisma.user.update).not.toHaveBeenCalled();
        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: null,
            name: 'Facebook User',
            facebookId: 'facebook-unverified',
            profilePhotoUrl: 'https://facebook.com/photo.jpg',
          },
        });
      });
    });

    describe('Error handling', () => {
      it('should throw UnauthorizedError when token validation fails', async () => {
        mockReq.body = { authToken: 'invalid-token' };

        mockGoogleService.validateToken.mockResolvedValue(null);

        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow(UnauthorizedError);
        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow('Token validation failed');
      });

      it('should throw UnauthorizedError when social ID is missing', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);

        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow(UnauthorizedError);
        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow('Failed to create or find user');
      });

      it('should throw UnauthorizedError when user creation fails', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue(null);

        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow(UnauthorizedError);
        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'google')
        ).rejects.toThrow('Failed to create or find user');
      });
    });

    describe('Edge cases', () => {
      it('should handle user data without email', async () => {
        const mockGoogleUser = {
          name: 'Test User',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);
        mockedPrisma.user.findUnique.mockResolvedValue(null);
        mockedPrisma.user.create.mockResolvedValue({ ...mockUser, googleId: 'google-123' } as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.create).toHaveBeenCalledWith({
          data: {
            email: null,
            name: 'Test User',
            googleId: 'google-123',
            profilePhotoUrl: undefined,
          },
        });
      });

      it('should preserve existing profile photo when available', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          profilePhotoUrl: 'https://google.com/new-photo.jpg',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = {
          ...mockUser,
          googleId: null,
          profilePhotoUrl: 'https://existing.com/photo.jpg',
          emailVerified: true,
        };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, googleId: 'google-123' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            googleId: 'google-123',
            profilePhotoUrl: 'https://existing.com/photo.jpg', // Should preserve existing photo
          },
        });
      });

      it('should use new photo when no existing photo', async () => {
        const mockGoogleUser = {
          email: 'test@example.com',
          emailVerified: true,
          profilePhotoUrl: 'https://google.com/new-photo.jpg',
          googleId: 'google-123',
        };

        mockReq.body = { authToken: 'google-token' };

        mockGoogleService.validateToken.mockResolvedValue(mockGoogleUser);

        const existingEmailUser = {
          ...mockUser,
          googleId: null,
          profilePhotoUrl: null,
          emailVerified: true,
        };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, googleId: 'google-123' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'google');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            googleId: 'google-123',
            profilePhotoUrl: 'https://google.com/new-photo.jpg', // Should use new photo
          },
        });
      });

      it('should handle linking Facebook account to existing email user', async () => {
        const mockFacebookUser = {
          email: 'test@example.com',
          emailVerified: true,
          name: 'Facebook User',
          profilePhotoUrl: 'https://facebook.com/photo.jpg',
          facebookId: 'facebook-123',
        };

        mockReq.body = { authToken: 'facebook-token' };

        mockFacebookService.validateToken.mockResolvedValue(mockFacebookUser);

        const existingEmailUser = { ...mockUser, facebookId: null, emailVerified: true };
        mockedPrisma.user.findUnique
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingEmailUser as any);

        const updatedUser = { ...existingEmailUser, facebookId: 'facebook-123' };
        mockedPrisma.user.update.mockResolvedValue(updatedUser as any);

        await handleSocialAuth(mockReq as Request, mockRes as Response, 'facebook');

        expect(mockedPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: mockUser.id, isDeleted: false, status: 'ACTIVE' }),
          data: {
            facebookId: 'facebook-123',
            profilePhotoUrl: 'https://facebook.com/photo.jpg',
          },
        });
        expect(mockJson).toHaveBeenCalledWith({
          user: mockUserResponse,
          isNewUser: false,
          ...mockTokens,
        });
      });

      it('should reject unknown providers', async () => {
        mockReq.body = { authToken: 'token' };

        await expect(
          handleSocialAuth(mockReq as Request, mockRes as Response, 'unknown' as any)
        ).rejects.toThrow(UnauthorizedError);
      });
    });
  });
});
