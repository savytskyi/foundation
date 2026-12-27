import { deliverSupportNotification } from '../../services/supportNotifications';

jest.mock('../../services/supportNotifications', () => ({ deliverSupportNotification: jest.fn() }));
import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import {
  updateUserProfile,
  requestEmailUpdate,
  verifyEmailUpdate,
  verifyEmailUpdateFromLink,
  connectSocialAccount,
  disconnectSocialAccount,
  deleteAccount,
  getPrivacyPolicy,
  getTermsOfService,
  submitSupportRequest,
  getFAQs,
} from '../../controllers/settingsController';
import { Prisma } from '../../lib/prisma';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../../lib/errors';

// Mock external services and dependencies
jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomUUID: jest.fn(),
}));
jest.mock('../../lib/database', () => ({
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  user: {
    update: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
  },
  emailVerification: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
  subscription: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
  },
  oneTimePurchase: {
    updateMany: jest.fn(),
  },
  devicePushToken: {
    deleteMany: jest.fn(),
  },
  paymentMethod: {
    deleteMany: jest.fn(),
  },
  supportRequest: {
    create: jest.fn(),
    updateMany: jest.fn(),
  },
  fAQ: {
    findMany: jest.fn(),
  },
}));

const mockCancelSubscriptionImmediately = jest.fn<(id: string) => Promise<void>>();
jest.mock('../../services/stripeService', () => ({
  StripeService: jest.fn(() => ({
    isConfigured: () => true,
    listBillableSubscriptionIds: async () => [],
    cancelSubscriptionImmediately: mockCancelSubscriptionImmediately,
  })),
}));
jest.mock('../../services/emailService');
jest.mock('../../services/googleAuthService');
jest.mock('../../services/appleAuthService');
jest.mock('../../services/facebookAuthService');
jest.mock('bcryptjs');

import crypto from 'crypto';
import prisma from '../../lib/database';
import { EmailService } from '../../services/emailService';
import { GoogleAuthService } from '../../services/googleAuthService';
import { AppleAuthService } from '../../services/appleAuthService';
import { FacebookAuthService } from '../../services/facebookAuthService';
import bcrypt from 'bcryptjs';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockEmailService = EmailService as jest.MockedClass<typeof EmailService>;
const mockGoogleAuthService = GoogleAuthService as jest.MockedClass<typeof GoogleAuthService>;
const mockAppleAuthService = AppleAuthService as jest.MockedClass<typeof AppleAuthService>;
const mockFacebookAuthService = FacebookAuthService as jest.MockedClass<typeof FacebookAuthService>;
const mockRandomUUID = crypto.randomUUID as jest.MockedFunction<typeof crypto.randomUUID>;
const mockBcrypt = bcrypt as jest.Mocked<typeof bcrypt>;
const PASSWORD = 'current-password';
const VERIFICATION_TOKEN = '22222222-2222-4222-8222-222222222222';

describe('Settings Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  const mockUser = {
    id: 'user123',
    email: 'test@example.com',
    phoneNumber: '+1234567890',
    name: 'Test User',
    bio: 'Test bio',
    birthdate: new Date('1990-01-01'),
    profilePhotoUrl: 'https://example.com/photo.jpg',
    googleId: 'google123',
    appleId: null,
    facebookId: null,
    passwordHash: 'hashedPassword',
    isActive: true,
    isDeleted: false,
    deletedAt: null,
  };

  beforeEach(() => {
    mockReq = {
      user: mockUser,
      body: {},
      params: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };

    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (work: any) => (
      typeof work === 'function' ? work(mockPrisma) : Promise.all(work)
    ));
    mockPrisma.user.findUnique.mockImplementation(async () => mockReq.user as any);
    mockBcrypt.compare.mockImplementation((async (password: string) => password === PASSWORD) as any);
  });

  describe('updateUserProfile', () => {
    it('should update user profile successfully', async () => {
      const updateData = {
        name: 'Updated Name',
        bio: 'Updated bio',
        birthdate: '1995-05-15',
      };

      const updatedUser = {
        ...mockUser,
        name: 'Updated Name',
        bio: 'Updated bio',
        birthdate: new Date('1995-05-15'),
      };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: {
          name: 'Updated Name',
          bio: 'Updated bio',
          birthdate: new Date('1995-05-15'),
        },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Updated Name',
        bio: 'Updated bio',
        birthdate: new Date('1995-05-15'),
        profilePhotoUrl: 'https://example.com/photo.jpg',
        googleId: 'connected',
        appleId: null,
        facebookId: null,
      });
    });

    it('should update only provided fields', async () => {
      const updateData = { name: 'New Name' };

      const updatedUser = { ...mockUser, name: 'New Name' };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { name: 'New Name' },
      });
    });

    it('should handle empty bio', async () => {
      const updateData = { bio: '' };

      const updatedUser = { ...mockUser, bio: '' };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { bio: '' },
      });
    });

    it('should handle null bio', async () => {
      const updateData = { bio: null };

      const updatedUser = { ...mockUser, bio: null };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { bio: null },
      });
    });

    it('should clear birthdate when null is provided', async () => {
      const updateData = { birthdate: null };

      const updatedUser = { ...mockUser, birthdate: null };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { birthdate: null },
      });
    });

    it('should clear birthdate when an empty string is provided', async () => {
      const updateData = { birthdate: '' };

      const updatedUser = { ...mockUser, birthdate: null };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { birthdate: null },
      });
    });

    it('should return connected status for all social accounts', async () => {
      const updateData = { name: 'Updated Name' };
      const updatedUser = {
        ...mockUser,
        name: 'Updated Name',
        appleId: 'apple123',
        facebookId: 'facebook123',
      };

      mockReq.body = updateData;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Updated Name',
        bio: 'Test bio',
        birthdate: new Date('1990-01-01'),
        profilePhotoUrl: 'https://example.com/photo.jpg',
        googleId: 'connected',
        appleId: 'connected',
        facebookId: 'connected',
      });
    });

    it('should return null for disconnected social accounts', async () => {
      const updatedUser = {
        ...mockUser,
        googleId: null,
        appleId: null,
        facebookId: null,
      };

      mockReq.body = { name: 'Updated Name' };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateUserProfile(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          googleId: null,
          appleId: null,
          facebookId: null,
        })
      );
    });
  });

  describe('requestEmailUpdate', () => {
    let mockEmailServiceInstance: any;

    beforeEach(() => {
      mockEmailServiceInstance = {
        sendEmailChangeVerification: jest.fn(),
        sendEmailChangeNotice: jest.fn(),
      };
      mockEmailService.mockImplementation(() => mockEmailServiceInstance);
      mockRandomUUID.mockReturnValue(VERIFICATION_TOKEN);
    });

    it('should request email update successfully', async () => {
      const newEmail = 'newemail@example.com';
      mockReq.body = { newEmail, password: PASSWORD };

      mockPrisma.user.findUnique.mockResolvedValueOnce(null);
      mockPrisma.emailVerification.create.mockResolvedValue({} as any);

      await requestEmailUpdate(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: newEmail },
      });
      expect(mockPrisma.emailVerification.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          email: newEmail,
          token: VERIFICATION_TOKEN,
          expiresAt: expect.any(Date),
        },
      });
      expect(mockRandomUUID).toHaveBeenCalledTimes(1);
      expect(mockEmailServiceInstance.sendEmailChangeVerification).toHaveBeenCalledWith(
        mockUser,
        newEmail,
        VERIFICATION_TOKEN
      );
      expect(mockEmailServiceInstance.sendEmailChangeNotice).toHaveBeenCalledWith(mockUser);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Verification email sent',
        expiresAt: expect.any(String),
      });
    });

    it('should not need a password when the account has none', async () => {
      mockReq.user = { ...mockUser, passwordHash: null } as any;
      mockReq.body = { newEmail: 'newemail@example.com' };
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);

      await requestEmailUpdate(mockReq as Request, mockRes as Response);

      expect(mockPrisma.emailVerification.create).toHaveBeenCalledTimes(1);
    });

    it('should throw error when email already in use', async () => {
      const newEmail = 'existing@example.com';
      mockReq.body = { newEmail, password: PASSWORD };

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'other-user' } as any);

      await expect(requestEmailUpdate(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(requestEmailUpdate(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Email already in use');

      expect(mockPrisma.emailVerification.create).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmailUpdate', () => {
    it('should verify email update successfully', async () => {
      const token = 'valid-token';
      const verification = {
        id: 'verification123',
        userId: 'user123',
        email: 'newemail@example.com',
        token,
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
      };

      const updatedUser = {
        ...mockUser,
        email: 'newemail@example.com',
      };

      mockReq.body = { token };
      mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);
      mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

      await verifyEmailUpdate(mockReq as Request, mockRes as Response);

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.emailVerification.findFirst).toHaveBeenCalledWith({
        where: {
          token,
          userId: 'user123',
          isUsed: false,
          expiresAt: { gt: expect.any(Date) },
        },
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: {
          email: 'newemail@example.com',
          emailVerified: true,
          emailVerifiedAt: expect.any(Date),
        },
      });
      expect(mockPrisma.emailVerification.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'verification123',
          userId: 'user123',
          isUsed: false,
          expiresAt: { gt: expect.any(Date) },
        },
        data: { isUsed: true },
      });
      // Every other pending link of the account stops working.
      expect(mockPrisma.emailVerification.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user123', isUsed: false },
      });
    });

    it('should throw error for invalid token', async () => {
      const token = 'invalid-token';
      mockReq.body = { token };

      mockPrisma.emailVerification.findFirst.mockResolvedValue(null);

      await expect(verifyEmailUpdate(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(verifyEmailUpdate(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid or expired verification token');
    });

    it('should not update email when verification token cannot be claimed', async () => {
      const token = 'valid-token';
      const verification = {
        id: 'verification123',
        userId: 'user123',
        email: 'newemail@example.com',
        token,
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
      };

      mockReq.body = { token };
      mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
      mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 0 } as any);

      await expect(verifyEmailUpdate(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid or expired verification token');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockRes.json).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmailUpdateFromLink', () => {
    it('should throw error when token is missing', async () => {
      mockReq.query = {};

      await expect(verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid verification token');
    });

    it('should throw error when verification is not found', async () => {
      mockReq.query = { token: 'invalid-token' };
      mockPrisma.emailVerification.findFirst.mockResolvedValue(null);

      await expect(verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid or expired verification token');
    });

    it('should return HTML response when accessed from a browser', async () => {
      const originalFrontendUrl = process.env.FRONTEND_URL;
      process.env.FRONTEND_URL = 'https://app.example.com';

      const verification = {
        id: 'verification123',
        userId: 'user123',
        email: 'newemail@example.com',
        token: 'valid-token',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
      };

      mockReq.query = { token: 'valid-token' };
      mockReq.accepts = jest.fn().mockReturnValue('html');
      mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'newemail@example.com',
      } as any);
      mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

      try {
        await verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response);

        expect(mockRes.send).toHaveBeenCalledWith(
          expect.stringContaining('https://app.example.com')
        );
      } finally {
        process.env.FRONTEND_URL = originalFrontendUrl;
      }
    });

    it('should return HTML response with default link when frontend URL is not set', async () => {
      const originalFrontendUrl = process.env.FRONTEND_URL;
      process.env.FRONTEND_URL = '';

      const verification = {
        id: 'verification123',
        userId: 'user123',
        email: 'newemail@example.com',
        token: 'valid-token',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
      };

      mockReq.query = { token: 'valid-token' };
      mockReq.accepts = jest.fn().mockReturnValue('html');
      mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'newemail@example.com',
      } as any);
      mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

      try {
        await verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response);

        expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('href="/"'));
      } finally {
        process.env.FRONTEND_URL = originalFrontendUrl;
      }
    });

    it('should return JSON response when accessed from Dart client', async () => {
      const verification = {
        id: 'verification123',
        userId: 'user123',
        email: 'newemail@example.com',
        token: 'valid-token',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
      };

      mockReq.query = { token: 'valid-token' };
      mockReq.accepts = jest.fn().mockReturnValue('json');
      mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'newemail@example.com',
      } as any);
      mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

      await verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        message: 'Email updated successfully',
        email: 'newemail@example.com',
      });
    });
  });

  describe('connectSocialAccount', () => {
    it('should connect Google account successfully', async () => {
      const authData = { provider: 'google', authToken: 'google-token', password: PASSWORD };
      const userData = { googleId: 'google123' };

      mockReq.body = authData;

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(userData),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        googleId: 'google123',
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockGoogleServiceInstance.validateToken).toHaveBeenCalledWith('google-token');
      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          googleId: 'google123',
          NOT: { id: 'user123' },
        },
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { googleId: 'google123' },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'google account connected successfully',
        user: expect.objectContaining({
          googleId: 'connected',
        }),
      });
    });

    it('should connect Apple account successfully', async () => {
      const authData = {
        provider: 'apple',
        authToken: 'apple-token',
        nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz',
        password: PASSWORD,
      };
      const userData = { appleId: 'apple123' };

      mockReq.body = authData;

      const mockAppleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(userData),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        googleId: null,
        appleId: 'apple123',
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockAppleServiceInstance.validateToken).toHaveBeenCalledWith(
        'apple-token',
        undefined,
        'apple-nonce-abcdefghijklmnopqrstuvwxyz'
      );
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'apple account connected successfully',
        user: expect.objectContaining({
          googleId: null,
          appleId: 'connected',
        }),
      });
    });

    it('should throw error for invalid Apple token', async () => {
      const authData = {
        provider: 'apple',
        authToken: 'invalid-apple-token',
        nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz',
        password: PASSWORD,
      };

      mockReq.body = authData;

      const mockAppleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(null),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid Apple token');
    });

    it('should connect Facebook account successfully', async () => {
      const authData = { provider: 'facebook', authToken: 'facebook-token', password: PASSWORD };
      const userData = { facebookId: 'facebook123' };

      mockReq.body = authData;

      const mockFacebookServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(userData),
      };
      mockFacebookAuthService.mockImplementation(() => mockFacebookServiceInstance as any);

      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        facebookId: 'facebook123',
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockFacebookServiceInstance.validateToken).toHaveBeenCalledWith('facebook-token');
    });

    it('should throw error for invalid Facebook token', async () => {
      const authData = { provider: 'facebook', authToken: 'invalid-facebook-token', password: PASSWORD };

      mockReq.body = authData;

      const mockFacebookServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(null),
      };
      mockFacebookAuthService.mockImplementation(() => mockFacebookServiceInstance as any);

      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid Facebook token');
    });

    it('should throw error for invalid provider', async () => {
      const authData = { provider: 'invalid', authToken: 'token', password: PASSWORD };
      mockReq.body = authData;

      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid provider');
    });

    it('should throw error for invalid token', async () => {
      const authData = { provider: 'google', authToken: 'invalid-token', password: PASSWORD };
      mockReq.body = authData;

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(null),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid Google token');
    });

    it('should throw error when social account already connected', async () => {
      const authData = { provider: 'google', authToken: 'google-token', password: PASSWORD };
      const userData = { googleId: 'google123' };

      mockReq.body = authData;

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue(userData),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst.mockResolvedValue({ id: 'other-user' } as any);

      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(connectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('This social account is already connected to another user');
    });

    it('should reject trusted social email already used by another user', async () => {
      mockReq.body = { provider: 'google', authToken: 'google-token', password: PASSWORD };

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          googleId: 'google-new',
          email: 'other@example.com',
          emailVerified: true,
        }),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'other-user', email: 'other@example.com' } as any);

      const promise = connectSocialAccount(mockReq as Request, mockRes as Response);

      await expect(promise).rejects.toThrow(BadRequestError);
      await expect(promise)
        .rejects.toThrow('This social account email is already used by another user');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should not use unverified social email for collision checks', async () => {
      mockReq.body = { provider: 'google', authToken: 'google-token', password: PASSWORD };

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          googleId: 'google-new',
          email: 'test@example.com',
          emailVerified: false,
        }),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        googleId: 'google-new',
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findFirst).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { googleId: 'google-new' },
      });
    });

    it('should verify current email when connecting a matching trusted social email', async () => {
      mockReq.user = { ...mockUser, emailVerified: false } as any;
      mockReq.body = { provider: 'google', authToken: 'google-token', password: PASSWORD };

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          googleId: 'google-new',
          email: 'test@example.com',
          emailVerified: true,
        }),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        googleId: 'google-new',
        emailVerified: true,
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: {
          googleId: 'google-new',
          emailVerified: true,
          emailVerifiedAt: expect.any(Date),
        },
      });
    });

    it('should verify the current matching email when Apple vouches for it', async () => {
      mockReq.user = { ...mockUser, emailVerified: false } as any;
      mockReq.body = {
        provider: 'apple',
        authToken: 'apple-token',
        nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz',
        password: PASSWORD,
      };

      const mockAppleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          appleId: 'apple-new',
          email: 'test@example.com',
          emailVerified: true,
        }),
      };
      mockAppleAuthService.mockImplementation(() => mockAppleServiceInstance as any);

      mockPrisma.user.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        appleId: 'apple-new',
        emailVerified: true,
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: {
          appleId: 'apple-new',
          emailVerified: true,
          emailVerifiedAt: expect.any(Date),
        },
      });
    });

    it('should not verify the current email when Apple does not vouch for it', async () => {
      mockReq.user = { ...mockUser, emailVerified: false } as any;
      mockReq.body = { provider: 'apple', authToken: 'apple-token', nonce: 'apple-nonce-abcdefghijklmnopqrstuvwxyz', password: PASSWORD };
      mockAppleAuthService.mockImplementation(() => ({
        validateToken: async () => ({ appleId: 'apple-new', email: 'test@example.com', emailVerified: false }),
      }) as any);
      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({ ...mockUser, appleId: 'apple-new' } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { appleId: 'apple-new' },
      });
    });

    it('should not verify the current email when the trusted social email differs', async () => {
      mockReq.user = { ...mockUser, emailVerified: false } as any;
      mockReq.body = { provider: 'google', authToken: 'google-token', password: PASSWORD };

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          googleId: 'google-new',
          email: 'other@example.com',
          emailVerified: true,
        }),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      mockPrisma.user.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        googleId: 'google-new',
        emailVerified: false,
      } as any);

      await connectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: 'user123', isDeleted: false, status: 'ACTIVE' }),
        data: { googleId: 'google-new' },
      });
    });

    it('should reject provider tokens without a social ID', async () => {
      mockReq.body = { provider: 'google', authToken: 'google-token', password: PASSWORD };

      const mockGoogleServiceInstance = {
        validateToken: jest.fn().mockResolvedValue({
          email: 'test@example.com',
          emailVerified: true,
        }),
      };
      mockGoogleAuthService.mockImplementation(() => mockGoogleServiceInstance as any);

      const promise = connectSocialAccount(mockReq as Request, mockRes as Response);

      await expect(promise).rejects.toThrow(BadRequestError);
      await expect(promise)
        .rejects.toThrow('Invalid social account data');
      expect(mockPrisma.user.findFirst).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('disconnectSocialAccount', () => {
    beforeEach(() => {
      (mockPrisma.$transaction as jest.Mock).mockImplementation((callback: any) => callback(mockPrisma));
    });

    it('should disconnect Google account successfully', async () => {
      const userWithMultipleAuth = {
        ...mockUser,
        googleId: 'google123',
        passwordHash: 'hashedPassword',
      };

      mockReq.params = { provider: 'google' };
      mockReq.user = userWithMultipleAuth;

      mockPrisma.user.findUnique.mockResolvedValue(userWithMultipleAuth as any);
      mockPrisma.user.update.mockResolvedValue({
        ...userWithMultipleAuth,
        googleId: null,
      } as any);

      await disconnectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { googleId: null },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'google account disconnected successfully',
        user: expect.objectContaining({
          googleId: null,
        }),
      });
    });

    it('should disconnect Apple account successfully', async () => {
      const userWithApple = {
        ...mockUser,
        appleId: 'apple123',
        passwordHash: 'hashedPassword',
      };

      mockReq.params = { provider: 'apple' };
      mockReq.user = userWithApple;

      mockPrisma.user.findUnique.mockResolvedValue(userWithApple as any);
      mockPrisma.user.update.mockResolvedValue({
        ...userWithApple,
        appleId: null,
      } as any);

      await disconnectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { appleId: null },
      });
    });

    it('should disconnect Facebook account successfully', async () => {
      const userWithFacebook = {
        ...mockUser,
        facebookId: 'facebook123',
        passwordHash: 'hashedPassword',
      };

      mockReq.params = { provider: 'facebook' };
      mockReq.user = userWithFacebook;

      mockPrisma.user.findUnique.mockResolvedValue(userWithFacebook as any);
      mockPrisma.user.update.mockResolvedValue({
        ...userWithFacebook,
        facebookId: null,
      } as any);

      await disconnectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { facebookId: null },
      });
    });

    it('should include connected status for remaining providers', async () => {
      const userWithMultipleAuth = {
        ...mockUser,
        googleId: 'google123',
        appleId: 'apple123',
        facebookId: 'facebook123',
        passwordHash: 'hashedPassword',
      };

      mockReq.params = { provider: 'google' };
      mockReq.user = userWithMultipleAuth;

      mockPrisma.user.findUnique.mockResolvedValue(userWithMultipleAuth as any);
      mockPrisma.user.update.mockResolvedValue({
        ...userWithMultipleAuth,
        googleId: null,
      } as any);

      await disconnectSocialAccount(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'google account disconnected successfully',
        user: expect.objectContaining({
          appleId: 'connected',
          facebookId: 'connected',
        }),
      });
    });

    it('should throw error when user not found', async () => {
      mockReq.params = { provider: 'google' };
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toMatchObject({ statusCode: 401 });
      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('This session has ended. Sign in again.');
    });

    it('should throw error when disconnecting only auth method', async () => {
      const userWithOnlyGoogle = {
        ...mockUser,
        googleId: 'google123',
        passwordHash: null,
        phoneNumber: null,
        appleId: null,
        facebookId: null,
      };

      mockReq.params = { provider: 'google' };
      mockReq.user = userWithOnlyGoogle;

      mockPrisma.user.findUnique.mockResolvedValue(userWithOnlyGoogle as any);

      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Cannot disconnect the only authentication method');
    });

    it('should throw error for invalid provider', async () => {
      mockReq.params = { provider: 'invalid' };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser as any);

      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(disconnectSocialAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid provider');
    });
  });

  describe('deleteAccount', () => {
    beforeEach(() => {
      mockReq.body = { password: PASSWORD };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser as any);
      mockPrisma.subscription.findMany.mockResolvedValue([]);
      mockCancelSubscriptionImmediately.mockResolvedValue(undefined);
    });

    it('should erase personal data, sign-in methods and sessions', async () => {
      await deleteAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: expect.objectContaining({
          isDeleted: true,
          deletedAt: expect.any(Date),
          isActive: false,
          status: 'INACTIVE',
          tokenVersion: { increment: 1 },
          email: null,
          phoneNumber: null,
          passwordHash: null,
          googleId: null,
          appleId: null,
          facebookId: null,
          bio: null,
          birthdate: null,
          profilePhotoUrl: null,
          isStaff: false,
          adminRole: null,
          adminMfaSecret: null,
          attribution: Prisma.DbNull,
          analyticsConsent: null,
          marketingConsent: null,
        }),
      });
      expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(3);
      for (const model of ['devicePushToken', 'emailVerification', 'paymentMethod'] as const) {
        expect(mockPrisma[model].deleteMany).toHaveBeenCalledWith({ where: { userId: 'user123' } });
      }
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Account deleted successfully',
        activeStoreSubscriptions: [],
      });
    });

    it('should name each store where the user still has to cancel once', async () => {
      mockPrisma.subscription.findMany.mockImplementation((async ({ where }: any) => (
        where.provider === 'STRIPE' ? [] : [{ provider: 'APPLE' }, { provider: 'APPLE' }, { provider: 'GOOGLE' }]
      )) as any);

      await deleteAccount(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({ activeStoreSubscriptions: ['APPLE', 'GOOGLE'] }));
    });

    it('should delete nothing when Stripe billing cannot be stopped', async () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      mockPrisma.subscription.findMany.mockResolvedValue([{ stripeSubscriptionId: 'sub_1' }] as any);
      mockCancelSubscriptionImmediately.mockRejectedValue(new Error('Stripe is down'));

      await expect(deleteAccount(mockReq as Request, mockRes as Response))
        .rejects.toThrow(ServiceUnavailableError);

      expect(mockCancelSubscriptionImmediately).toHaveBeenCalledWith('sub_1');
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('should delete account without password when user has no password', async () => {
      mockReq.body = {};
      mockPrisma.user.findUnique.mockResolvedValue({ ...mockUser, passwordHash: null } as any);

      await deleteAccount(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledTimes(1);
    });

    it('should throw error when user not found', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      const promise = deleteAccount(mockReq as Request, mockRes as Response);

      await expect(promise).rejects.toThrow(NotFoundError);
      await expect(promise).rejects.toThrow('User not found');
    });

    it.each([
      ['missing', {}, 'PASSWORD_REQUIRED'],
      ['wrong', { password: 'wrongPassword' }, 'INVALID_PASSWORD'],
    ])('should delete nothing when the password is %s', async (_label, body, code) => {
      mockReq.body = body;

      await expect(deleteAccount(mockReq as Request, mockRes as Response))
        .rejects.toMatchObject({ statusCode: 400, publicCode: code });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('getPrivacyPolicy', () => {
    it('should return privacy policy HTML', async () => {
      await getPrivacyPolicy(mockReq as Request, mockRes as Response);

      expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('Privacy Policy'));
      expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('<!DOCTYPE html>'));
    });
  });

  describe('getTermsOfService', () => {
    it('should return terms of service HTML', async () => {
      await getTermsOfService(mockReq as Request, mockRes as Response);

      expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('Terms of Service'));
      expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('<!DOCTYPE html>'));
    });
  });

  describe('submitSupportRequest', () => {
    it('should submit support request successfully', async () => {
      const requestData = {
        title: 'Need Help',
        email: 'support@example.com',
        description: 'I need assistance with my account',
        isBugReport: false,
      };

      const supportRequest = {
        id: 'support123',
        userId: 'user123',
        ...requestData,
      };

      mockReq.body = requestData;
      mockPrisma.supportRequest.create.mockResolvedValue(supportRequest as any);

      await submitSupportRequest(mockReq as Request, mockRes as Response);

      expect(mockPrisma.supportRequest.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          title: 'Need Help',
          email: 'support@example.com',
          description: 'I need assistance with my account',
          isBugReport: false,
          nextNotificationAt: expect.any(Date),
        },
      });
      expect(deliverSupportNotification).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Support request submitted successfully',
        requestId: 'support123',
      });
    });

    it('should use user email when not provided', async () => {
      const requestData = {
        title: 'Need Help',
        description: 'I need assistance with my account',
      };

      mockReq.body = requestData;
      mockPrisma.supportRequest.create.mockResolvedValue({ id: 'support123' } as any);

      await submitSupportRequest(mockReq as Request, mockRes as Response);

      expect(mockPrisma.supportRequest.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          title: 'Need Help',
          email: 'test@example.com',
          description: 'I need assistance with my account',
          isBugReport: false,
          nextNotificationAt: expect.any(Date),
        },
      });
    });

    it('should handle bug report', async () => {
      const requestData = {
        title: 'Bug Report',
        description: 'Found a bug',
        isBugReport: true,
      };

      mockReq.body = requestData;
      mockPrisma.supportRequest.create.mockResolvedValue({ id: 'bug123' } as any);

      await submitSupportRequest(mockReq as Request, mockRes as Response);

      expect(mockPrisma.supportRequest.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          isBugReport: true,
        }),
      });
    });

    it('should fall back to empty email when none provided', async () => {
      const requestData = {
        title: 'Need Help',
        description: 'I need assistance with my account',
      };

      mockReq.body = requestData;
      mockReq.user = { ...mockUser, email: null } as any;
      mockPrisma.supportRequest.create.mockResolvedValue({ id: 'support123' } as any);

      await submitSupportRequest(mockReq as Request, mockRes as Response);

      expect(mockPrisma.supportRequest.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          title: 'Need Help',
          email: '',
          description: 'I need assistance with my account',
          isBugReport: false,
          nextNotificationAt: expect.any(Date),
        },
      });
    });
  });

  describe('getFAQs', () => {
    it('should return active FAQs ordered by sort order', async () => {
      const mockFAQs = [
        {
          id: 'faq1',
          question: 'How to reset password?',
          answer: 'Click forgot password...',
          sortOrder: 1,
          isActive: true,
        },
        {
          id: 'faq2',
          question: 'How to change email?',
          answer: 'Go to settings...',
          sortOrder: 2,
          isActive: true,
        },
      ];

      mockPrisma.fAQ.findMany.mockResolvedValue(mockFAQs as any);

      await getFAQs(mockReq as Request, mockRes as Response);

      expect(mockPrisma.fAQ.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        orderBy: [
          { sortOrder: 'asc' },
          { createdAt: 'desc' },
        ],
      });
      expect(mockRes.json).toHaveBeenCalledWith(mockFAQs);
    });

    it('should return empty array when no FAQs exist', async () => {
      mockPrisma.fAQ.findMany.mockResolvedValue([]);

      await getFAQs(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith([]);
    });
  });
});
