import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  register,
  login,
  refreshToken,
  logout,
  phoneLoginRequest,
  phoneLoginVerify,
  phoneUpdateRequest,
  phoneUpdateVerify,
  googleAuth,
  appleAuth,
  appleWebCallback,
  facebookAuth,
  passwordResetRequest,
  passwordResetConfirm,
  verifyEmail,
  resendVerificationEmail,
  checkEmailVerificationStatus
} from '../../controllers/authController';
import { BadRequestError, UnauthorizedError } from '../../lib/errors';

// Mock external services
jest.mock('../../lib/database', () => ({
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
  user: {
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
  },
  devicePushToken: {
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
  emailVerification: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
}));
jest.mock('../../services/twilioService');
jest.mock('../../services/emailService');
jest.mock('../../services/tokenService');
jest.mock('../../services/appleAuthService');
jest.mock('../../services/socialAuthService');
jest.mock('../../utils/serializeUser');
jest.mock('../../services/userAnalyticsService');
jest.mock('bcryptjs');
jest.mock('jsonwebtoken');

import prisma from '../../lib/database';
import { TwilioService } from '../../services/twilioService';
import { EmailService } from '../../services/emailService';
import { TokenService } from '../../services/tokenService';
import { AppleAuthService } from '../../services/appleAuthService';
import { signInWithProvider } from '../../services/socialAuthService';
import { returnUserValues } from '../../utils/serializeUser';
import { trackAuthenticatedUser } from '../../services/userAnalyticsService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockBcrypt = bcrypt as jest.Mocked<typeof bcrypt>;
const mockJwt = jwt as jest.Mocked<typeof jwt>;
const mockTwilioService = TwilioService as jest.MockedClass<typeof TwilioService>;
const mockEmailService = EmailService as jest.MockedClass<typeof EmailService>;
const mockTokenService = TokenService as jest.MockedClass<typeof TokenService>;
const mockAppleAuthService = AppleAuthService as jest.MockedClass<typeof AppleAuthService>;
const mockSignInWithProvider = signInWithProvider as jest.MockedFunction<typeof signInWithProvider>;
const mockReturnUserValues = returnUserValues as jest.MockedFunction<typeof returnUserValues>;
const mockTrackAuthenticatedUser = trackAuthenticatedUser as jest.MockedFunction<typeof trackAuthenticatedUser>;

describe('Auth Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {
      get: jest.fn(),
      body: {},
      query: {},
      params: {},
      user: undefined,
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      redirect: jest.fn(),
      send: jest.fn(),
    };

    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
    mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.REFRESH_TOKEN_SECRET;
  });

  describe('register', () => {
    beforeEach(() => {
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
      });
    });

    it('should register user with email successfully', async () => {
      const userData = {
        email: 'test@example.com',
        name: 'Test User',
        password: 'password123',
      };

      mockReq.body = userData;
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockBcrypt.hash.mockResolvedValue('hashedPassword');

      const createdUser = {
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        passwordHash: 'hashedPassword',
      };

      mockPrisma.user.create.mockResolvedValue(createdUser as any);

      const mockEmailServiceInstance = {
        sendEmailSignupVerification: jest.fn(),
      };
      mockEmailService.mockImplementation(() => mockEmailServiceInstance as any);

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'access-token',
          refresh: 'refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      await register(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'test@example.com' }
      });
      expect(mockBcrypt.hash).toHaveBeenCalledWith('password123', 12);
      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          phoneNumber: null,
          name: 'Test User',
          passwordHash: 'hashedPassword',
        },
      });
      expect(mockEmailServiceInstance.sendEmailSignupVerification).toHaveBeenCalledWith(createdUser);
      expect(mockTokenServiceStatic.generateTokens).toHaveBeenCalledWith(createdUser);
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', email: 'test@example.com', name: 'Test User' },
        access: 'access-token',
        refresh: 'refresh-token',
      });
      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user: createdUser,
        authMethod: 'email',
        isNewUser: true,
      });
    });

    it('should reject phone registration through register endpoint', async () => {
      const userData = {
        phoneNumber: '+1234567890',
        name: 'Test User',
        password: 'password123',
      };

      mockReq.body = userData;

      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Phone registration requires SMS verification');
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
      expect(mockTokenService.generateTokens).not.toHaveBeenCalled();
    });

    it('should reject registration without password', async () => {
      const userData = {
        email: 'test@example.com',
        name: 'Test User',
      };

      mockReq.body = userData;

      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Email and password are required');
      expect(mockBcrypt.hash).not.toHaveBeenCalled();
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });

    it('should still register user when verification email sending fails', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      mockReq.body = {
        email: 'test@example.com',
        name: 'Test User',
        password: 'password123',
      };
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockBcrypt.hash.mockResolvedValue('hashedPassword');

      const createdUser = {
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        passwordHash: 'hashedPassword',
      };

      mockPrisma.user.create.mockResolvedValue(createdUser as any);

      const mockEmailServiceInstance = {
        sendEmailSignupVerification: jest.fn().mockRejectedValue(new Error('Mailgun unavailable')),
      };
      mockEmailService.mockImplementation(() => mockEmailServiceInstance as any);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await register(mockReq as Request, mockRes as Response);

      expect(mockEmailServiceInstance.sendEmailSignupVerification).toHaveBeenCalledWith(createdUser);
      expect(mockTokenService.generateTokens).toHaveBeenCalledWith(createdUser);
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', email: 'test@example.com', name: 'Test User' },
        access: 'access-token',
        refresh: 'refresh-token',
      });
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to send signup verification email:',
        expect.any(Error),
      );

      consoleErrorSpy.mockRestore();
    });

    it('stores attribution on registration when provided', async () => {
      mockReq.body = {
        email: 'test@example.com',
        name: 'Test User',
        password: 'password123',
        consent: { analytics: true, marketing: true },
        attribution: {
          utmSource: 'google',
          gclid: 'gclid-123',
        },
      };
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockBcrypt.hash.mockResolvedValue('hashedPassword');
      mockPrisma.user.create.mockResolvedValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        passwordHash: 'hashedPassword',
      } as any);
      mockEmailService.mockImplementation(() => ({
        sendEmailSignupVerification: jest.fn(),
      }) as any);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await register(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          analyticsConsent: true,
          marketingConsent: true,
          consentUpdatedAt: expect.any(Date),
          attribution: {
            utmSource: 'google',
            gclid: 'gclid-123',
          },
        }),
      });
    });

    it('should throw error if email already exists', async () => {
      const userData = {
        email: 'test@example.com',
        name: 'Test User',
        password: 'password123',
      };

      mockReq.body = userData;
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing' } as any);

      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow('User with this email already exists');
    });

    it('should reject phone registration before checking duplicates', async () => {
      const userData = {
        phoneNumber: '+1234567890',
        name: 'Test User',
        password: 'password123',
      };

      mockReq.body = userData;
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing' } as any);

      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(register(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Phone registration requires SMS verification');
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    beforeEach(() => {
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
      });
    });

    it('should login user successfully', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
        emailVerified: true,
      };

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'access-token',
          refresh: 'refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);

      await login(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          OR: [
            { email: 'test@example.com' },
            { phoneNumber: 'test@example.com' }
          ]
        }
      });
      expect(mockBcrypt.compare).toHaveBeenCalledWith('password123', 'hashedPassword');
      expect(mockTokenServiceStatic.generateTokens).toHaveBeenCalledWith(user);
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', email: 'test@example.com', name: 'Test User' },
        access: 'access-token',
        refresh: 'refresh-token',
      });
      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user,
        authMethod: 'email',
        isNewUser: false,
      });
    });

    it('tracks password logins with a phone identifier as phone auth', async () => {
      const loginData = {
        email: '+1234567890',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await login(mockReq as Request, mockRes as Response);

      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user,
        authMethod: 'phone',
        isNewUser: false,
      });
    });

    it('tracks malformed password login identifiers as email auth', async () => {
      const user = {
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
      };

      mockReq.body = {
        email: ['test@example.com'],
        password: 'password123',
      };
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await login(mockReq as Request, mockRes as Response);

      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user,
        authMethod: 'email',
        isNewUser: false,
      });
    });

    it('merges attribution on login when provided', async () => {
      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
        analyticsConsent: true,
        marketingConsent: true,
        attribution: {
          utmSource: 'google',
        },
      };
      const updatedUser = {
        ...user,
        attribution: {
          utmSource: 'google',
          latestGclid: 'gclid-456',
        },
      };

      mockReq.body = {
        email: 'test@example.com',
        password: 'password123',
        attribution: {
          latestGclid: 'gclid-456',
        },
      };
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockPrisma.user.findUnique.mockResolvedValue(user as any);
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);
      mockBcrypt.compare.mockResolvedValue(true);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await login(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: {
          attribution: {
            utmSource: 'google',
            latestGclid: 'gclid-456',
          },
        },
      });
      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user: updatedUser,
        authMethod: 'email',
        isNewUser: false,
      });
    });

    it('should throw error if user not found', async () => {
      const loginData = {
        email: 'nonexistent@example.com',
        password: 'password123',
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(null);

      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid credentials');
    });


    it('should throw error if no password hash', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: null,
        isActive: true,
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);

      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid credentials');
    });

    it('should throw error if password is incorrect', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'wrongpassword',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(false);

      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid credentials');
    });

    it('should reject inactive users', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: false,
        isDeleted: false,
        emailVerified: true,
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);

      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow('User not found or inactive');
    });

    it('should reject users with inactive status', async () => {
      mockReq.body = {
        email: 'test@example.com',
        password: 'password123',
      };
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
        status: 'INACTIVE',
      } as any);
      mockBcrypt.compare.mockResolvedValue(true);

      const promise = login(mockReq as Request, mockRes as Response);

      await expect(promise).rejects.toThrow(UnauthorizedError);
      await expect(promise)
        .rejects.toThrow('User not found or inactive');
      expect(mockTokenService.generateTokens).not.toHaveBeenCalled();
    });

    it('should reject deleted users', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: true,
        emailVerified: true,
      };

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);

      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(login(mockReq as Request, mockRes as Response))
        .rejects.toThrow('User not found or inactive');
    });

    it('should allow unverified email logins', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: 'test@example.com',
        passwordHash: 'hashedPassword',
        isActive: true,
        isDeleted: false,
        emailVerified: false,
      };

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'access-token',
          refresh: 'refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      mockReq.body = loginData;
      mockPrisma.user.findFirst.mockResolvedValue(user as any);
      mockBcrypt.compare.mockResolvedValue(true);

      await login(mockReq as Request, mockRes as Response);

      expect(mockTokenServiceStatic.generateTokens).toHaveBeenCalledWith(user);
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', email: 'test@example.com', name: 'Test User' },
        access: 'access-token',
        refresh: 'refresh-token',
      });
    });
  });

  describe('refreshToken', () => {
    beforeEach(() => {
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
      });

      mockTokenService.verifyRefreshToken.mockImplementation((token: string) => {
        return mockJwt.verify(token, 'test-refresh-secret') as any;
      });
    });

    it('should refresh token successfully', async () => {
      const refreshTokenData = { refreshToken: 'valid-refresh-token' };
      const decodedToken = { userId: 'user123', email: 'test@example.com', tokenType: 'refresh', tokenVersion: 0 };
      const user = { id: 'user123', email: 'test@example.com', name: 'Test User', isActive: true, isDeleted: false, tokenVersion: 0 };

      mockReq.body = refreshTokenData;
      mockJwt.verify.mockReturnValue(decodedToken);
      mockPrisma.user.findUnique.mockResolvedValue(user as any);

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'new-access-token',
          refresh: 'new-refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      await refreshToken(mockReq as Request, mockRes as Response);

      expect(mockJwt.verify).toHaveBeenCalledWith('valid-refresh-token', 'test-refresh-secret');
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user123' }
      });
      expect(mockTokenServiceStatic.generateTokens).toHaveBeenCalledWith(user);
      expect(mockRes.json).toHaveBeenCalledWith({
        access: 'new-access-token',
        refresh: 'new-refresh-token',
      });
    });

    it('should throw error for invalid refresh token', async () => {
      const refreshTokenData = { refreshToken: 'invalid-refresh-token' };

      mockReq.body = refreshTokenData;
      mockJwt.verify.mockImplementation(() => {
        throw new Error('Invalid token');
      });

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
    });

    it('should throw error when refresh token is missing', async () => {
      mockReq.body = {};

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Refresh token is required');
    });

    it('should throw error if user not found', async () => {
      const refreshTokenData = { refreshToken: 'valid-refresh-token' };
      const decodedToken = { userId: 'user123', email: 'test@example.com', tokenType: 'refresh' };

      mockReq.body = refreshTokenData;
      mockJwt.verify.mockReturnValue(decodedToken);
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
    });

    it('should throw error if user is inactive', async () => {
      const refreshTokenData = { refreshToken: 'valid-refresh-token' };
      const decodedToken = { userId: 'user123', email: 'test@example.com', tokenType: 'refresh' };
      const user = { id: 'user123', email: 'test@example.com', name: 'Test User', isActive: false, isDeleted: false };

      mockReq.body = refreshTokenData;
      mockJwt.verify.mockReturnValue(decodedToken);
      mockPrisma.user.findUnique.mockResolvedValue(user as any);

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
    });

    it('should throw error if user status is inactive', async () => {
      mockReq.body = { refreshToken: 'valid-refresh-token' };
      mockJwt.verify.mockReturnValue({
        userId: 'user123',
        email: 'test@example.com',
        tokenType: 'refresh',
        tokenVersion: 0,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        isActive: true,
        isDeleted: false,
        status: 'INACTIVE',
        tokenVersion: 0,
      } as any);

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      expect(mockTokenService.generateTokens).not.toHaveBeenCalled();
    });

    it('should throw error if user is deleted', async () => {
      const refreshTokenData = { refreshToken: 'valid-refresh-token' };
      const decodedToken = { userId: 'user123', email: 'test@example.com', tokenType: 'refresh' };
      const user = { id: 'user123', email: 'test@example.com', name: 'Test User', isActive: true, isDeleted: true };

      mockReq.body = refreshTokenData;
      mockJwt.verify.mockReturnValue(decodedToken);
      mockPrisma.user.findUnique.mockResolvedValue(user as any);

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
    });

    it('should throw error when refresh token version is stale', async () => {
      mockReq.body = { refreshToken: 'valid-refresh-token' };
      mockJwt.verify.mockReturnValue({
        userId: 'user123',
        email: 'test@example.com',
        tokenType: 'refresh',
        tokenVersion: 0,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        isActive: true,
        isDeleted: false,
        tokenVersion: 1,
      } as any);

      await expect(refreshToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      expect(mockTokenService.generateTokens).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    beforeEach(() => {
      mockReq.headers = { authorization: 'Bearer access-token' };
    });

    it('should end the sessions of the token owner and return 204', async () => {
      mockTokenService.verifyToken.mockReturnValue({ userId: 'user123', tokenType: 'access', tokenVersion: 3 });

      await logout(mockReq as Request, mockRes as Response);

      expect(mockTokenService.verifyToken).toHaveBeenCalledWith('access-token', 'access');
      expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user123', tokenVersion: 3 },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(mockRes.status).toHaveBeenCalledWith(204);
      expect(mockRes.send).toHaveBeenCalled();
    });

    it('should return 204 and change nothing when no token is valid', async () => {
      mockReq.body = { refreshToken: 'forged' };
      mockTokenService.verifyToken.mockImplementation(() => {
        throw new Error('invalid signature');
      });

      await logout(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(204);
    });
  });

  describe('phoneLoginRequest', () => {
    it('should send phone verification successfully', async () => {
      const phoneData = { phoneNumber: '+1234567890' };

      mockReq.body = phoneData;

      const mockTwilioInstance = {
        sendVerificationCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification code sent',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await phoneLoginRequest(mockReq as Request, mockRes as Response);

      expect(mockTwilioInstance.sendVerificationCode).toHaveBeenCalledWith('+1234567890');
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Verification code sent successfully',
        expiresAt: undefined,
      });
    });

    it('should handle Twilio service error', async () => {
      const phoneData = { phoneNumber: '+1234567890' };

      mockReq.body = phoneData;

      const mockTwilioInstance = {
        sendVerificationCode: jest.fn().mockResolvedValue({
          success: false,
          message: 'Failed to send verification code',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await expect(phoneLoginRequest(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(phoneLoginRequest(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Failed to send verification code');
    });
  });

  describe('phoneLoginVerify', () => {
    beforeEach(() => {
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        phoneNumber: '+1234567890',
        name: 'Test User',
      });
    });

    it('should verify phone and login successfully for existing user', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
      };

      const existingUser = {
        id: 'user123',
        phoneNumber: '+1234567890',
        name: 'Test User',
        isActive: true,
        isDeleted: false,
      };

      mockReq.body = verificationData;

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification successful',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      mockPrisma.user.findUnique.mockResolvedValue(existingUser as any);

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'access-token',
          refresh: 'refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      await phoneLoginVerify(mockReq as Request, mockRes as Response);

      expect(mockTwilioInstance.verifyCode).toHaveBeenCalledWith('+1234567890', '123456');
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { phoneNumber: '+1234567890' }
      });
      expect(mockTokenServiceStatic.generateTokens).toHaveBeenCalledWith(existingUser);
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', phoneNumber: '+1234567890', name: 'Test User' },
        isNewUser: false,
        access: 'access-token',
        refresh: 'refresh-token',
      });
      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user: existingUser,
        authMethod: 'phone',
        isNewUser: false,
      });
    });

    it('should create new user and login for verified phone', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
      };

      const newUser = {
        id: 'newuser123',
        phoneNumber: '+1234567890',
        name: 'user_1234567890',
        isActive: true,
        isDeleted: false,
      };

      mockReq.body = verificationData;

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification successful',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue(newUser as any);

      const mockTokenServiceStatic = {
        generateTokens: jest.fn().mockReturnValue({
          access: 'access-token',
          refresh: 'refresh-token',
        }),
      };
      mockTokenService.generateTokens = mockTokenServiceStatic.generateTokens;

      await phoneLoginVerify(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: {
          phoneNumber: '+1234567890',
          name: 'user_1234567890',
        },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        user: { id: 'user123', phoneNumber: '+1234567890', name: 'Test User' },
        isNewUser: true,
        access: 'access-token',
        refresh: 'refresh-token',
      });
      expect(mockTrackAuthenticatedUser).toHaveBeenCalledWith({
        user: newUser,
        authMethod: 'phone',
        isNewUser: true,
      });
    });

    it('should reject existing phone users with inactive status', async () => {
      mockReq.body = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
      };

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification successful',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user123',
        phoneNumber: '+1234567890',
        name: 'Test User',
        isActive: true,
        isDeleted: false,
        status: 'INACTIVE',
      } as any);

      const promise = phoneLoginVerify(mockReq as Request, mockRes as Response);

      await expect(promise).rejects.toThrow(UnauthorizedError);
      await expect(promise)
        .rejects.toThrow('User not found or inactive');
      expect(mockTokenService.generateTokens).not.toHaveBeenCalled();
    });

    it('should use provided name when creating verified phone user', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
        name: '  Test User  ',
      };

      const newUser = {
        id: 'newuser123',
        phoneNumber: '+1234567890',
        name: 'Test User',
        isActive: true,
        isDeleted: false,
      };

      mockReq.body = verificationData;

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification successful',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue(newUser as any);
      mockTokenService.generateTokens = jest.fn().mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await phoneLoginVerify(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: {
          phoneNumber: '+1234567890',
          name: 'Test User',
        },
      });
    });

    it('should throw error for invalid verification code', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '000000',
      };

      mockReq.body = verificationData;

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: false,
          message: 'Invalid verification code',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await expect(phoneLoginVerify(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
    });
  });

  describe('phoneUpdateRequest', () => {
    beforeEach(() => {
      mockReq.user = { id: 'user123', email: 'test@example.com' };
    });

    it('should send phone update verification successfully', async () => {
      const phoneData = { phoneNumber: '+1234567890' };

      mockReq.body = phoneData;
      mockPrisma.user.findFirst.mockResolvedValue(null);

      const mockTwilioInstance = {
        sendVerificationCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification code sent',
          expiresAt: new Date(),
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await phoneUpdateRequest(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          phoneNumber: '+1234567890',
          NOT: { id: 'user123' },
        },
      });
      expect(mockTwilioInstance.sendVerificationCode).toHaveBeenCalledWith('+1234567890');
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Verification code sent successfully',
        expiresAt: expect.any(Date),
      });
    });

    it('should throw error if phone number already in use', async () => {
      const phoneData = { phoneNumber: '+1234567890' };

      mockReq.body = phoneData;
      mockPrisma.user.findFirst.mockResolvedValue({ id: 'other-user' } as any);

      await expect(phoneUpdateRequest(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
    });

    it('should handle Twilio service error in phone update', async () => {
      const phoneData = { phoneNumber: '+1234567890' };

      mockReq.body = phoneData;
      mockPrisma.user.findFirst.mockResolvedValue(null);

      const mockTwilioInstance = {
        sendVerificationCode: jest.fn().mockResolvedValue({
          success: false,
          message: 'Twilio service error',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await expect(phoneUpdateRequest(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(phoneUpdateRequest(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Twilio service error');
    });
  });

  describe('phoneUpdateVerify', () => {
    beforeEach(() => {
      mockReq.user = { id: 'user123', email: 'test@example.com' };
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        phoneNumber: '+1234567890',
        name: 'Test User',
      });
    });

    it('should update phone number successfully', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
      };

      const updatedUser = {
        id: 'user123',
        phoneNumber: '+1234567890',
        name: 'Test User',
      };

      mockReq.body = verificationData;
      mockPrisma.user.findFirst.mockResolvedValue(null);

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: true,
          message: 'Verification successful',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await phoneUpdateVerify(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          phoneNumber: '+1234567890',
          NOT: { id: 'user123' },
        },
      });
      expect(mockTwilioInstance.verifyCode).toHaveBeenCalledWith('+1234567890', '123456');
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { phoneNumber: '+1234567890' },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Phone number updated successfully',
        user: { id: 'user123', phoneNumber: '+1234567890', name: 'Test User' },
      });
    });

    it('should not check the code or change the phone with a wrong password', async () => {
      const verifyCode = jest.fn();
      mockTwilioService.mockImplementation(() => ({ verifyCode }) as any);
      mockReq.user = { id: 'user123', passwordHash: 'hash' } as any;
      mockReq.body = { phoneNumber: '+1234567890', verificationCode: '123456', password: 'wrong' };
      mockBcrypt.compare.mockResolvedValue(false as never);

      await expect(phoneUpdateVerify(mockReq as Request, mockRes as Response))
        .rejects.toMatchObject({ statusCode: 400, publicCode: 'INVALID_PASSWORD' });
      expect(verifyCode).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should throw error if phone number already in use', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '123456',
      };

      mockReq.body = verificationData;
      mockPrisma.user.findFirst.mockResolvedValue({ id: 'other-user' } as any);

      await expect(phoneUpdateVerify(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
    });

    it('should throw error for invalid verification code', async () => {
      const verificationData = {
        phoneNumber: '+1234567890',
        verificationCode: '000000',
      };

      mockReq.body = verificationData;
      mockPrisma.user.findFirst.mockResolvedValue(null);

      const mockTwilioInstance = {
        verifyCode: jest.fn().mockResolvedValue({
          success: false,
          message: 'Invalid verification code',
        }),
      };
      mockTwilioService.mockImplementation(() => mockTwilioInstance as any);

      await expect(phoneUpdateVerify(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
    });
  });

  describe('appleWebCallback', () => {
    it('should return token data for web', async () => {
      const callbackData = {
        idToken: 'test-id-token',
        code: 'test-code',
        nonce: 'test-nonce',
      };

      mockReq.body = callbackData;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith('test-id-token', 'test-code', 'test-nonce', {
        consumeNonce: false,
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: 'test-code',
      });
    });

    it('should accept snake_case id_token', async () => {
      const callbackData = {
        id_token: 'test-id-token',
        code: 'test-code',
        nonce: 'test-nonce',
      };

      mockReq.body = callbackData;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith('test-id-token', 'test-code', 'test-nonce', {
        consumeNonce: false,
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: 'test-code',
      });
    });

    it('should accept id token from query params', async () => {
      const callbackData = {
        code: 'test-code',
        nonce: 'test-nonce',
      };

      mockReq.body = callbackData;
      mockReq.query = { id_token: 'test-id-token' };

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith('test-id-token', 'test-code', 'test-nonce', {
        consumeNonce: false,
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: 'test-code',
      });
    });

    it('should use nonce from web callback state when nonce is not posted separately', async () => {
      const callbackData = {
        idToken: 'test-id-token',
        code: 'test-code',
        state: 'nonce:test-nonce',
      };

      mockReq.body = callbackData;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith('test-id-token', 'test-code', 'test-nonce', {
        consumeNonce: false,
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: 'test-code',
      });
    });

    it('should accept code and state from query params', async () => {
      mockReq.body = {
        idToken: 'test-id-token',
      };
      mockReq.query = {
        code: 'query-code',
        state: 'nonce:query-nonce',
      };

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith(
        'test-id-token',
        'query-code',
        'query-nonce',
        { consumeNonce: false },
      );
      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: 'query-code',
      });
    });

    it('should throw error when token is missing', async () => {
      const callbackData = {
        code: 'test-code',
      };

      mockReq.body = callbackData;
      mockReq.query = {};

      await expect(appleWebCallback(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
      await expect(appleWebCallback(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Token validation failed');
    });

    it('should return empty code when not provided', async () => {
      const callbackData = {
        idToken: 'test-id-token',
        nonce: 'test-nonce',
      };

      mockReq.body = callbackData;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        id_token: 'test-id-token',
        code: '',
      });
    });

    it('should redirect for Android deep link', async () => {
      const callbackData = {
        idToken: 'test-id-token',
        code: 'test-code',
        state: 'android:test-nonce',
      };

      mockReq.body = callbackData;
      process.env.GOOGLE_PLAY_PACKAGE_NAME = 'com.test.app';

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await appleWebCallback(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateWebToken).toHaveBeenCalledWith('test-id-token', 'test-code', 'test-nonce', {
        consumeNonce: false,
      });
      expect(mockRes.redirect).toHaveBeenCalledWith(302, expect.stringContaining('intent://callback'));
      expect(mockRes.redirect).toHaveBeenCalledWith(302, expect.stringContaining('package=com.test.app;'));
      delete process.env.GOOGLE_PLAY_PACKAGE_NAME;
    });

    it('uses the package bound to the signed nonce and rejects a different package', async () => {
      const prior = process.env.APPLE_ANDROID_PACKAGE_NAMES;
      process.env.APPLE_ANDROID_PACKAGE_NAMES = 'com.test.flutter, com.test.react';
      const validateWebToken = jest.fn(
        async (_token: string, _code: string, nonce: string) =>
          nonce === 'com.test.react:raw-nonce' ? { id: 'apple123' } : null,
      );
      mockAppleAuthService.mockImplementation(() => ({ validateWebToken }) as any);
      try {
        mockReq.body = {
          id_token: 'identity-token',
          state: 'android:com.test.react:raw-nonce',
        };
        await appleWebCallback(mockReq as Request, mockRes as Response);
        expect(mockRes.redirect).toHaveBeenCalledWith(
          302, expect.stringContaining('#Intent;package=com.test.react;'),
        );

        mockReq.body = {
          id_token: 'identity-token',
          state: 'android:com.test.flutter:raw-nonce',
          nonce: 'com.test.react:raw-nonce',
        };
        await expect(appleWebCallback(mockReq as Request, mockRes as Response))
          .rejects.toThrow(UnauthorizedError);
        expect(mockRes.redirect).toHaveBeenCalledTimes(1);
      } finally {
        if (prior === undefined) delete process.env.APPLE_ANDROID_PACKAGE_NAMES;
        else process.env.APPLE_ANDROID_PACKAGE_NAMES = prior;
      }
    });

    it('should not send the token to a guessed Android package when none is configured', async () => {
      const callbackData = {
        idToken: 'test-id-token',
        state: 'android:test-nonce',
      };

      mockReq.body = callbackData;
      delete process.env.GOOGLE_PLAY_PACKAGE_NAME;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue({
          id: 'apple123',
          email: 'test@example.com',
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await expect(appleWebCallback(mockReq as Request, mockRes as Response))
        .rejects.toThrow('GOOGLE_PLAY_PACKAGE_NAME is required');
      expect(mockRes.redirect).not.toHaveBeenCalled();
    });

    it('should throw error for invalid token', async () => {
      const callbackData = {
        idToken: 'invalid-token',
        code: 'test-code',
        nonce: 'test-nonce',
      };

      mockReq.body = callbackData;

      const mockAppleServiceInstance = {
        validateWebToken: jest.fn().mockResolvedValue(null),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await expect(appleWebCallback(mockReq as Request, mockRes as Response))
        .rejects.toThrow(UnauthorizedError);
    });
  });

  describe('social authentication', () => {
    beforeEach(() => {
      mockReturnUserValues.mockReturnValue({
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
      });
    });

    describe('googleAuth', () => {
      it('should authenticate with Google successfully', async () => {
        const user = { id: 'user123', email: 'test@example.com', name: 'Test User' };
        const credentials = { authToken: 'google-auth-token', name: 'Test User', nonce: 'nonce', attribution: { utmSource: 'ad' } };
        mockReq.body = credentials;
        mockReturnUserValues.mockReturnValue(user as any);
        mockSignInWithProvider.mockResolvedValue({
          user,
          isNewUser: true,
          tokens: { access: 'access-token', refresh: 'refresh-token' },
        } as any);

        await googleAuth(mockReq as Request, mockRes as Response);

        expect(mockSignInWithProvider).toHaveBeenCalledWith('google', credentials);
        expect(mockRes.json).toHaveBeenCalledWith({
          user,
          isNewUser: true,
          access: 'access-token',
          refresh: 'refresh-token',
        });
      });
    });

    describe('appleAuth', () => {
      it('should authenticate with Apple successfully', async () => {
        const user = { id: 'user123', email: 'test@example.com', name: 'Test User' };
        const credentials = { authToken: 'apple-auth-token', name: 'Test User', nonce: 'nonce', attribution: { utmSource: 'ad' } };
        mockReq.body = credentials;
        mockReturnUserValues.mockReturnValue(user as any);
        mockSignInWithProvider.mockResolvedValue({
          user,
          isNewUser: true,
          tokens: { access: 'access-token', refresh: 'refresh-token' },
        } as any);

        await appleAuth(mockReq as Request, mockRes as Response);

        expect(mockSignInWithProvider).toHaveBeenCalledWith('apple', credentials);
        expect(mockRes.json).toHaveBeenCalledWith({
          user,
          isNewUser: true,
          access: 'access-token',
          refresh: 'refresh-token',
        });
      });
    });

    describe('facebookAuth', () => {
      it('should authenticate with Facebook successfully', async () => {
        const user = { id: 'user123', email: 'test@example.com', name: 'Test User' };
        const credentials = { authToken: 'facebook-auth-token', name: 'Test User', nonce: 'nonce', attribution: { utmSource: 'ad' } };
        mockReq.body = credentials;
        mockReturnUserValues.mockReturnValue(user as any);
        mockSignInWithProvider.mockResolvedValue({
          user,
          isNewUser: true,
          tokens: { access: 'access-token', refresh: 'refresh-token' },
        } as any);

        await facebookAuth(mockReq as Request, mockRes as Response);

        expect(mockSignInWithProvider).toHaveBeenCalledWith('facebook', credentials);
        expect(mockRes.json).toHaveBeenCalledWith({
          user,
          isNewUser: true,
          access: 'access-token',
          refresh: 'refresh-token',
        });
      });
    });
  });

  describe('password reset', () => {
    describe('passwordResetRequest', () => {
      it('should send password reset email successfully', async () => {
        const resetData = { email: 'test@example.com' };
        const user = { id: 'user123', email: 'test@example.com', name: 'Test User' };

        mockReq.body = resetData;
        mockPrisma.user.findUnique.mockResolvedValue(user as any);

        const mockEmailServiceInstance = {
          sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
        };
        mockEmailService.mockImplementation(() => mockEmailServiceInstance as any);

        await passwordResetRequest(mockReq as Request, mockRes as Response);

        expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
          where: { email: 'test@example.com' }
        });
        expect(mockEmailServiceInstance.sendPasswordResetEmail).toHaveBeenCalledWith(user);
        expect(mockRes.json).toHaveBeenCalledWith({
          message: 'Password reset email has been sent'
        });
      });

      it('should handle non-existent user gracefully', async () => {
        const resetData = { email: 'nonexistent@example.com' };

        mockReq.body = resetData;
        mockPrisma.user.findUnique.mockResolvedValue(null);

        await passwordResetRequest(mockReq as Request, mockRes as Response);

        expect(mockRes.json).toHaveBeenCalledWith({
          message: 'Password reset email has been sent'
        });
      });
    });

    describe('passwordResetConfirm', () => {
      beforeEach(() => {
        mockTokenService.decodeUserId.mockImplementation((id: string) => Buffer.from(id, 'base64').toString());
      });

      it('should reset password successfully', async () => {
        const resetData = { password: 'newpassword123' };
        const user = { id: 'user123', email: 'test@example.com', passwordHash: 'oldHash', emailVerified: true };

        mockReq.body = resetData;
        mockReq.params = { uidb64: Buffer.from('user123').toString('base64'), token: 'valid-reset-token' };

        const mockTokenServiceStatic = {
          verifyPasswordResetToken: jest.fn().mockReturnValue(true),
        };
        mockTokenService.verifyPasswordResetToken = mockTokenServiceStatic.verifyPasswordResetToken;

        mockPrisma.user.findUnique.mockResolvedValue(user as any);
        mockBcrypt.hash.mockResolvedValue('newHashedPassword');
        mockPrisma.user.update.mockResolvedValue({ ...user, passwordHash: 'newHashedPassword' } as any);

        await passwordResetConfirm(mockReq as Request, mockRes as Response);

        expect(mockTokenServiceStatic.verifyPasswordResetToken).toHaveBeenCalledWith('valid-reset-token', user);
        expect(mockBcrypt.hash).toHaveBeenCalledWith('newpassword123', 12);
        expect(mockPrisma.user.update).toHaveBeenCalledWith({
          where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
          data: {
            passwordHash: 'newHashedPassword',
            tokenVersion: { increment: 1 },
          },
        });
        expect(mockRes.json).toHaveBeenCalledWith({
          message: 'Password has been reset successfully'
        });
      });

      it('should also remove credentials of an unproven registrant when the address was never verified', async () => {
        mockReq.body = { password: 'newpassword123' };
        mockReq.params = { uidb64: Buffer.from('user123').toString('base64'), token: 'valid-reset-token' };
        mockTokenService.verifyPasswordResetToken = jest.fn().mockReturnValue(true) as any;
        mockPrisma.user.findUnique.mockResolvedValue({
          id: 'user123', email: 'test@example.com', passwordHash: 'oldHash', phoneNumber: '+15551234567', emailVerified: false,
        } as any);
        mockBcrypt.hash.mockResolvedValue('newHashedPassword' as never);

        await passwordResetConfirm(mockReq as Request, mockRes as Response);

        expect(mockPrisma.user.update).toHaveBeenCalledWith({
          where: { id: 'user123' },
          data: expect.objectContaining({
            passwordHash: 'newHashedPassword',
            phoneNumber: null,
            googleId: null,
            appleId: null,
            facebookId: null,
            emailVerified: true,
            tokenVersion: { increment: 1 },
          }),
        });
        expect(mockPrisma.devicePushToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user123' } });
      });

      it('should throw error for invalid reset link when user not found', async () => {
        const resetData = { password: 'newpassword123' };

        mockReq.body = resetData;
        mockReq.params = { uidb64: Buffer.from('nonexistent').toString('base64'), token: 'valid-token' };

        mockPrisma.user.findUnique.mockResolvedValue(null);

        await expect(passwordResetConfirm(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
        await expect(passwordResetConfirm(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Invalid reset link');
      });

      it('should throw error for invalid token', async () => {
        const resetData = { password: 'newpassword123' };

        mockReq.body = resetData;
        mockReq.params = { uidb64: Buffer.from('user123').toString('base64'), token: 'invalid-reset-token' };

        const mockTokenServiceStatic = {
          verifyPasswordResetToken: jest.fn().mockReturnValue(false),
        };
        mockTokenService.verifyPasswordResetToken = mockTokenServiceStatic.verifyPasswordResetToken;

        const user = { id: 'user123', email: 'test@example.com' };
        mockPrisma.user.findUnique.mockResolvedValue(user as any);

        await expect(passwordResetConfirm(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
        await expect(passwordResetConfirm(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Invalid or expired reset link');
      });

      it('should propagate unexpected password update failures', async () => {
        const resetData = { password: 'newpassword123' };
        const user = { id: 'user123', email: 'test@example.com', passwordHash: 'oldHash', emailVerified: true };

        mockReq.body = resetData;
        mockReq.params = { uidb64: Buffer.from('user123').toString('base64'), token: 'valid-reset-token' };

        const mockTokenServiceStatic = {
          verifyPasswordResetToken: jest.fn().mockReturnValue(true),
        };
        mockTokenService.verifyPasswordResetToken = mockTokenServiceStatic.verifyPasswordResetToken;

        mockPrisma.user.findUnique.mockResolvedValue(user as any);
        mockBcrypt.hash.mockResolvedValue('newHashedPassword');
        mockPrisma.user.update.mockRejectedValue(new Error('Database unavailable'));

        await expect(passwordResetConfirm(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Database unavailable');
      });
    });
  });

  describe('email verification', () => {
    describe('verifyEmail', () => {
      it('should verify email successfully for API clients', async () => {
        const verification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          token: 'valid-verification-token',
          isUsed: false,
          expiresAt: new Date(Date.now() + 86400000),
        };
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false,
          emailVerifiedAt: null,
        };

        mockReq.query = { token: 'valid-verification-token' };
        mockReq.accepts = jest.fn().mockReturnValue('json');

        mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 } as any);
        mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, emailVerified: true, emailVerifiedAt: new Date() } as any);
        mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

        await verifyEmail(mockReq as Request, mockRes as Response);

        expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
        expect(mockPrisma.emailVerification.findFirst).toHaveBeenCalledWith({
          where: {
            token: 'valid-verification-token',
            isUsed: false,
            expiresAt: { gt: expect.any(Date) },
          },
        });
        // Only the address the link was sent to may be marked as verified.
        expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
          where: { id: 'user123', email: 'test@example.com' },
          data: {
            emailVerified: true,
            emailVerifiedAt: expect.any(Date),
          },
        });
        expect(mockPrisma.emailVerification.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'verification123',
            isUsed: false,
            expiresAt: { gt: expect.any(Date) },
          },
          data: { isUsed: true },
        });
        expect(mockRes.json).toHaveBeenCalledWith({
          success: true,
          message: 'Email verified successfully',
          user: { id: 'user123', email: 'test@example.com', name: 'Test User' },
        });
      });

      it('should verify email successfully for web browser', async () => {
        const verification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          token: 'valid-verification-token',
          isUsed: false,
          expiresAt: new Date(Date.now() + 86400000),
        };
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false,
          emailVerifiedAt: null,
        };

        mockReq.query = { token: 'valid-verification-token' };
        mockReq.accepts = jest.fn().mockReturnValue('html');

        mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 } as any);
        mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, emailVerified: true, emailVerifiedAt: new Date() } as any);
        mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

        await verifyEmail(mockReq as Request, mockRes as Response);

        expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('Email Verified'));
        expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('<!DOCTYPE html>'));
      });

      it('should include FRONTEND_URL in web response when configured', async () => {
        const verification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          token: 'valid-verification-token',
          isUsed: false,
          expiresAt: new Date(Date.now() + 86400000),
        };
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false,
          emailVerifiedAt: null,
        };

        process.env.FRONTEND_URL = 'https://example.com';
        mockReq.query = { token: 'valid-verification-token' };
        mockReq.accepts = jest.fn().mockReturnValue('html');

        mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 } as any);
        mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, emailVerified: true, emailVerifiedAt: new Date() } as any);
        mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

        await verifyEmail(mockReq as Request, mockRes as Response);

        expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('https://example.com'));
        delete process.env.FRONTEND_URL;
      });

      it('should return HTML when browser accepts HTML', async () => {
        const verification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          token: 'valid-verification-token',
          isUsed: false,
          expiresAt: new Date(Date.now() + 86400000),
        };
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false,
          emailVerifiedAt: null,
        };

        mockReq.query = { token: 'valid-verification-token' };
        mockReq.accepts = jest.fn().mockReturnValue('html');

        mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 } as any);
        mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ ...user, emailVerified: true, emailVerifiedAt: new Date() } as any);
        mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

        await verifyEmail(mockReq as Request, mockRes as Response);

        expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('Email Verified'));
      });

      it('should throw error when token is missing', async () => {
        mockReq.query = {};

        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Invalid verification token');
      });

      it('should throw error when token is not a string', async () => {
        mockReq.query = { token: ['array-token'] };

        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Invalid verification token');
      });

      it('should throw error for invalid verification token', async () => {
        mockReq.query = { token: 'invalid-verification-token' };
        mockPrisma.emailVerification.findFirst.mockResolvedValue(null);

        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
      });

      it('should not update user when verification token cannot be claimed', async () => {
        const verification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          token: 'valid-verification-token',
          isUsed: false,
          expiresAt: new Date(Date.now() + 86400000),
        };

        mockReq.query = { token: 'valid-verification-token' };
        mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
        mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 0 } as any);

        await expect(verifyEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Invalid or expired verification token');
        expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
        expect(mockRes.json).not.toHaveBeenCalled();
        expect(mockRes.send).not.toHaveBeenCalled();
      });
    });

    describe('resendVerificationEmail', () => {
      it('should resend verification email successfully', async () => {
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false
        };

        mockReq.user = user as any;
        mockPrisma.emailVerification.findFirst.mockResolvedValue(null);

        const mockEmailServiceInstance = {
          sendEmailSignupVerification: jest.fn(),
        };
        mockEmailService.mockImplementation(() => mockEmailServiceInstance as any);

        await resendVerificationEmail(mockReq as Request, mockRes as Response);

        expect(mockPrisma.emailVerification.findFirst).toHaveBeenCalledWith({
          where: {
            userId: 'user123',
            email: 'test@example.com',
            createdAt: { gt: expect.any(Date) },
          },
        });
        expect(mockEmailServiceInstance.sendEmailSignupVerification).toHaveBeenCalledWith(user);
        expect(mockRes.json).toHaveBeenCalledWith({
          message: 'Verification email sent successfully',
          email: 'test@example.com',
        });
      });

      it('should throw error if no email address', async () => {
        const user = {
          id: 'user123',
          email: null,
          emailVerified: false
        };

        mockReq.user = user as any;

        await expect(resendVerificationEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
      });

      it('should throw error if email already verified', async () => {
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: true
        };

        mockReq.user = user as any;

        await expect(resendVerificationEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
      });

      it('should throw error for rate limiting when recent verification email sent', async () => {
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: false
        };
        const recentVerification = {
          id: 'verification123',
          userId: 'user123',
          email: 'test@example.com',
          createdAt: new Date(Date.now() - 2 * 60 * 1000), // 2 minutes ago
        };

        mockReq.user = user as any;
        mockPrisma.emailVerification.findFirst.mockResolvedValue(recentVerification as any);

        await expect(resendVerificationEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow(BadRequestError);
        await expect(resendVerificationEmail(mockReq as Request, mockRes as Response))
          .rejects.toThrow('Verification email was sent recently');
      });
    });

    describe('checkEmailVerificationStatus', () => {
      it('should return verification status for authenticated user', async () => {
        const user = {
          id: 'user123',
          email: 'test@example.com',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        };

        mockReq.user = user as any;

        await checkEmailVerificationStatus(mockReq as Request, mockRes as Response);

        expect(mockRes.json).toHaveBeenCalledWith({
          emailVerified: true,
          emailVerifiedAt: expect.any(Date),
          email: 'test@example.com',
        });
      });
    });
  });
});
