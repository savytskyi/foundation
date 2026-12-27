import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import {
  getProfile,
  updateProfile,
  updateAttribution,
  uploadProfilePhoto,
  getPushTokens,
  registerPushToken,
  deletePushToken,
  debugPushNotification,
  debugPushNotificationDelayed,
} from '../../controllers/userController';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../../lib/errors';
import { returnUserValues } from '../../utils/serializeUser';

// Mock external services and dependencies
jest.mock('../../lib/database', () => ({
  $executeRaw: jest.fn(),
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
  user: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  devicePushToken: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
}));

jest.mock('../../services/firebaseService');
jest.mock('../../services/userAnalyticsService');

import prisma from '../../lib/database';
import { FirebaseService } from '../../services/firebaseService';
import { syncUserAnalyticsProfile } from '../../services/userAnalyticsService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockFirebaseService = FirebaseService as jest.MockedClass<typeof FirebaseService>;
const mockSyncUserAnalyticsProfile = syncUserAnalyticsProfile as jest.MockedFunction<typeof syncUserAnalyticsProfile>;

describe('User Controller', () => {
  const sessionWhere = { id: 'user123', tokenVersion: 0, isDeleted: false, isActive: true, status: 'ACTIVE' };
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockReq = {
      user: {
        id: 'user123',
        tokenVersion: 0,
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Test User',
        profilePhotoUrl: 'https://example.com/photo.jpg',
        appleId: 'apple123',
        googleId: 'google123',
        facebookId: 'facebook123',
        bio: 'Test bio',
        birthdate: new Date('1990-01-01'),
        emailVerified: true,
      },
      body: {},
      params: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };

    // Mock console methods to prevent output noise during tests
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();
    (mockPrisma.$transaction as jest.Mock).mockImplementation(async (work: any) => work(mockPrisma));
    mockPrisma.user.findUnique.mockImplementation(async () => mockReq.user as any);
    mockPrisma.devicePushToken.deleteMany.mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('returnUserValues', () => {
    it('should return filtered user values', () => {
      const user = {
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Test User',
        profilePhotoUrl: 'https://example.com/photo.jpg',
        appleId: 'apple123',
        googleId: 'google123',
        facebookId: 'facebook123',
        bio: 'Test bio',
        birthdate: new Date('1990-01-01'),
        emailVerified: true,
        passwordHash: 'secret', // Should not be included
        createdAt: new Date(), // Should not be included
      };

      const result = returnUserValues(user);

      expect(result).toEqual({
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Test User',
        profilePhotoUrl: 'https://example.com/photo.jpg',
        appleId: 'apple123',
        googleId: 'google123',
        facebookId: 'facebook123',
        bio: 'Test bio',
        birthdate: new Date('1990-01-01'),
        emailVerified: true,
        hasPassword: true,
        consent: null,
      });
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('createdAt');
    });

    it('should handle undefined/null values', () => {
      const user = {
        id: 'user123',
        email: null,
        phoneNumber: undefined,
        name: 'Test User',
      };

      const result = returnUserValues(user);

      expect(result).toEqual({
        id: 'user123',
        email: null,
        phoneNumber: undefined,
        name: 'Test User',
        profilePhotoUrl: undefined,
        appleId: undefined,
        googleId: undefined,
        facebookId: undefined,
        bio: undefined,
        birthdate: undefined,
        emailVerified: undefined,
        hasPassword: false,
        consent: null,
      });
    });
  });

  describe('getProfile', () => {
    it('should return user profile and update last seen', async () => {
      const updatedUser = mockReq.user;
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await getProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: sessionWhere,
        data: { lastSeenAt: expect.any(Date) },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        id: 'user123',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        name: 'Test User',
        profilePhotoUrl: 'https://example.com/photo.jpg',
        appleId: 'apple123',
        googleId: 'google123',
        facebookId: 'facebook123',
        bio: 'Test bio',
        birthdate: new Date('1990-01-01'),
        emailVerified: true,
        hasPassword: false,
        consent: null,
      });
    });

    it('should handle database update failure', async () => {
      mockPrisma.user.update.mockRejectedValue(new Error('Database error'));

      await expect(getProfile(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: sessionWhere,
        data: { lastSeenAt: expect.any(Date) },
      });
    });
  });

  describe('updateProfile', () => {
    it('should update user profile with name and profilePhotoUrl', async () => {
      const updatedUser = {
        ...mockReq.user,
        name: 'Updated Name',
        profilePhotoUrl: 'https://example.com/new-photo.jpg',
      };

      mockReq.body = {
        name: 'Updated Name',
        profilePhotoUrl: 'https://example.com/new-photo.jpg',
      };

      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { ...sessionWhere, profilePhotoUrl: 'https://example.com/photo.jpg' },
        data: {
          name: 'Updated Name',
          profilePhotoUrl: 'https://example.com/new-photo.jpg',
        },
      });
      expect(mockRes.json).toHaveBeenCalledWith(returnUserValues(updatedUser));
    });

    it('should update only name when profilePhotoUrl is not provided', async () => {
      const updatedUser = {
        ...mockReq.user,
        name: 'Updated Name',
      };

      mockReq.body = { name: 'Updated Name' };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: sessionWhere,
        data: { name: 'Updated Name' },
      });
    });

    it('should update only profilePhotoUrl when name is not provided', async () => {
      const updatedUser = {
        ...mockReq.user,
        profilePhotoUrl: 'https://example.com/new-photo.jpg',
      };

      mockReq.body = { profilePhotoUrl: 'https://example.com/new-photo.jpg' };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { ...sessionWhere, profilePhotoUrl: 'https://example.com/photo.jpg' },
        data: { profilePhotoUrl: 'https://example.com/new-photo.jpg' },
      });
    });

    it('should clear profilePhotoUrl when null is provided', async () => {
      const updatedUser = {
        ...mockReq.user,
        profilePhotoUrl: null,
      };

      mockReq.body = { profilePhotoUrl: null };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { ...sessionWhere, profilePhotoUrl: 'https://example.com/photo.jpg' },
        data: { profilePhotoUrl: null },
      });
    });

    it('should clear profilePhotoUrl when an empty string is provided', async () => {
      const updatedUser = {
        ...mockReq.user,
        profilePhotoUrl: null,
      };

      mockReq.body = { profilePhotoUrl: '' };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { ...sessionWhere, profilePhotoUrl: 'https://example.com/photo.jpg' },
        data: { profilePhotoUrl: null },
      });
    });

    it('should update with empty object when no valid fields provided', async () => {
      const updatedUser = mockReq.user;

      mockReq.body = { invalidField: 'value' };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await updateProfile(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: sessionWhere,
        data: {},
      });
    });
  });

  describe('updateAttribution', () => {
    const stored = { gclid: 'gclid-initial', utmSource: 'google' };

    it('should merge attribution with the existing user attribution and return it', async () => {
      const merged = { ...stored, latestGclid: 'gclid-latest', appsflyerId: 'af-123' };
      mockReq.user = { ...mockReq.user, analyticsConsent: true, marketingConsent: true, attribution: stored } as any;
      mockReq.body = { attribution: { latestGclid: ' gclid-latest ', appsflyerId: ' af-123 ' } };
      mockPrisma.user.update.mockResolvedValue({ id: 'user123', attribution: merged } as any);

      await updateAttribution(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { attribution: merged },
      });
      expect(mockRes.json).toHaveBeenCalledWith({ attribution: merged });
      // Only the ID: no name, address or phone number.
      expect(mockSyncUserAnalyticsProfile).toHaveBeenCalledWith({ id: 'user123', attribution: merged });
    });

    it('stores nothing for a user who was never asked', async () => {
      mockReq.user = { ...mockReq.user, analyticsConsent: null, marketingConsent: null, attribution: null } as any;
      mockReq.body = { attribution: { utmSource: 'google', gclid: 'x' } };

      await updateAttribution(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(mockRes.json).toHaveBeenCalledWith({ attribution: null });
    });

    it('should throw a bad request error when attribution payload is invalid', async () => {
      mockReq.body = {
        attribution: {},
      };

      await expect(
        updateAttribution(mockReq as Request, mockRes as Response),
      ).rejects.toBeInstanceOf(BadRequestError);

      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('uploadProfilePhoto', () => {
    let mockFirebaseServiceInstance: any;

    beforeEach(() => {
      mockFirebaseServiceInstance = {
        uploadProfilePhoto: jest.fn(),
      };
      mockFirebaseService.mockImplementation(() => mockFirebaseServiceInstance);
    });

    it('should upload profile photo with base64 data', async () => {
      const imageBase64 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';
      const publicUrl = 'https://firebase.com/photo.jpg';

      mockReq.body = { imageBase64 };
      mockFirebaseServiceInstance.uploadProfilePhoto.mockResolvedValue(publicUrl);

      const updatedUser = {
        ...mockReq.user,
        profilePhotoUrl: publicUrl,
      };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await uploadProfilePhoto(mockReq as Request, mockRes as Response);

      expect(mockFirebaseServiceInstance.uploadProfilePhoto).toHaveBeenCalledWith(
        'user123',
        expect.any(Buffer),
        'image/jpeg',
        'jpg',
      );
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { ...sessionWhere, profilePhotoUrl: 'https://example.com/photo.jpg' },
        data: { profilePhotoUrl: publicUrl },
      });
      expect(mockFirebaseService.deleteProfilePhoto).toHaveBeenCalledWith('user123', 'https://example.com/photo.jpg');
      expect(mockRes.json).toHaveBeenCalledWith({
        profilePhotoUrl: publicUrl,
      });
    });

    it('should upload profile photo with raw PNG base64 data', async () => {
      const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
      const publicUrl = 'https://firebase.com/photo.png';

      mockReq.body = { imageBase64 };
      mockFirebaseServiceInstance.uploadProfilePhoto.mockResolvedValue(publicUrl);

      const updatedUser = {
        ...mockReq.user,
        profilePhotoUrl: publicUrl,
      };
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);

      await uploadProfilePhoto(mockReq as Request, mockRes as Response);

      expect(mockFirebaseServiceInstance.uploadProfilePhoto).toHaveBeenCalledWith(
        'user123',
        expect.any(Buffer),
        'image/png',
        'png',
      );
      expect(mockRes.json).toHaveBeenCalledWith({
        profilePhotoUrl: publicUrl,
      });
    });

    it('should throw BadRequestError for non-image base64 data', async () => {
      mockReq.body = { imageBase64: Buffer.from('not an image').toString('base64') };

      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Unsupported image type');

      expect(mockFirebaseServiceInstance.uploadProfilePhoto).not.toHaveBeenCalled();
    });

    it('should throw BadRequestError when no image provided', async () => {
      mockReq.body = {};

      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow('No image provided');
    });

    it('answers 503, which clients may retry, when Firebase upload fails', async () => {
      const imageBase64 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';

      mockReq.body = { imageBase64 };
      mockFirebaseServiceInstance.uploadProfilePhoto.mockRejectedValue(new Error('Upload failed'));

      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow(ServiceUnavailableError);
      await expect(uploadProfilePhoto(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Failed to upload profile photo');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error uploading profile photo:', expect.any(Error));
    });
  });

  describe('getPushTokens', () => {
    it('should return user push tokens ordered by creation date', async () => {
      const mockTokens = [
        {
          id: 'token1',
          userId: 'user123',
          token: 'push-token-1',
          deviceType: 'ios',
          createdAt: new Date('2023-01-02'),
        },
        {
          id: 'token2',
          userId: 'user123',
          token: 'push-token-2',
          deviceType: 'android',
          createdAt: new Date('2023-01-01'),
        },
      ];

      mockPrisma.devicePushToken.findMany.mockResolvedValue(mockTokens as any);

      await getPushTokens(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.findMany).toHaveBeenCalledWith({
        where: { userId: 'user123' },
        orderBy: { createdAt: 'desc' },
      });
      expect(mockRes.json).toHaveBeenCalledWith(mockTokens);
    });

    it('should return empty array when no tokens exist', async () => {
      mockPrisma.devicePushToken.findMany.mockResolvedValue([]);

      await getPushTokens(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith([]);
    });
  });

  describe('registerPushToken', () => {
    it('should create new push token when not exists', async () => {
      const tokenData = {
        token: 'new-push-token',
        deviceIdentifier: 'device-123',
        deviceType: 'ios',
        deviceName: 'iPhone 13',
      };

      const createdToken = {
        id: 'token123',
        userId: 'user123',
        ...tokenData,
        isActive: true,
        createdAt: new Date(),
      };

      mockReq.body = tokenData;
      mockPrisma.devicePushToken.updateMany.mockResolvedValue({ count: 0 } as any);
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(null);
      mockPrisma.devicePushToken.create.mockResolvedValue(createdToken as any);

      await registerPushToken(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.updateMany).toHaveBeenCalledWith({
        where: {
          token: 'new-push-token',
          pushType: 'FCM',
          userId: { not: 'user123' },
          isActive: true,
        },
        data: { isActive: false },
      });
      expect(mockPrisma.devicePushToken.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user123',
          token: 'new-push-token',
          pushType: 'FCM',
        },
      });
      expect(mockPrisma.devicePushToken.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          token: 'new-push-token',
          pushType: 'FCM',
          deviceIdentifier: 'device-123',
          deviceType: 'ios',
          deviceName: 'iPhone 13',
        },
      });
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(createdToken);
    });

    it('should update existing push token when it exists', async () => {
      const tokenData = {
        token: 'existing-push-token',
        deviceIdentifier: 'device-456',
        deviceType: 'android',
        deviceName: 'Samsung Galaxy',
      };

      const existingToken = {
        id: 'token456',
        userId: 'user123',
        token: 'existing-push-token',
        deviceIdentifier: 'old-device',
        deviceType: 'ios',
        deviceName: 'Old iPhone',
        isActive: false,
      };

      const updatedToken = {
        ...existingToken,
        deviceIdentifier: 'device-456',
        deviceType: 'android',
        deviceName: 'Samsung Galaxy',
        isActive: true,
      };

      mockReq.body = tokenData;
      mockPrisma.devicePushToken.updateMany.mockResolvedValue({ count: 1 } as any);
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(existingToken as any);
      mockPrisma.devicePushToken.update.mockResolvedValue(updatedToken as any);

      await registerPushToken(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.updateMany).toHaveBeenCalledWith({
        where: {
          token: 'existing-push-token',
          pushType: 'FCM',
          userId: { not: 'user123' },
          isActive: true,
        },
        data: { isActive: false },
      });
      expect(mockPrisma.devicePushToken.update).toHaveBeenCalledWith({
        where: { id: 'token456' },
        data: {
          deviceIdentifier: 'device-456',
          deviceType: 'android',
          deviceName: 'Samsung Galaxy',
          pushType: 'FCM',
          isActive: true,
          pollsCallStatus: false,
        },
      });
      expect(mockRes.json).toHaveBeenCalledWith(updatedToken);
      expect(mockRes.status).not.toHaveBeenCalled(); // Should not call status(201) for updates
    });

    it('updates the token when the app registers it twice at the same time', async () => {
      const stored = { id: 'token1', userId: 'user123', token: 'same', isActive: true };
      mockReq.body = { token: 'same', deviceType: 'IOS' };
      mockPrisma.devicePushToken.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(stored as any);
      mockPrisma.devicePushToken.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
      mockPrisma.devicePushToken.update.mockResolvedValue(stored as any);

      await registerPushToken(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith(stored);
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should deactivate matching tokens for other users', async () => {
      const tokenData = {
        token: 'shared-push-token',
        deviceIdentifier: 'device-789',
        deviceType: 'android',
        deviceName: 'Pixel',
        pushType: 'FCM',
      };

      const createdToken = {
        id: 'token789',
        userId: 'user123',
        ...tokenData,
        isActive: true,
        createdAt: new Date(),
      };

      mockReq.body = tokenData;
      mockPrisma.devicePushToken.updateMany.mockResolvedValue({ count: 2 } as any);
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(null);
      mockPrisma.devicePushToken.create.mockResolvedValue(createdToken as any);

      await registerPushToken(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.updateMany).toHaveBeenCalledWith({
        where: {
          token: 'shared-push-token',
          pushType: 'FCM',
          userId: { not: 'user123' },
          isActive: true,
        },
        data: { isActive: false },
      });
    });
  });

  describe('deletePushToken', () => {
    it('should delete push token successfully', async () => {
      const pushToken = {
        id: 'token123',
        userId: 'user123',
        token: 'push-token',
      };

      mockReq.params = { tokenId: 'token123' };
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(pushToken as any);
      mockPrisma.devicePushToken.deleteMany.mockResolvedValue({ count: 1 });

      await deletePushToken(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.deleteMany).toHaveBeenCalledWith({
        where: { id: 'token123', userId: 'user123', user: sessionWhere },
      });
      expect(mockRes.status).toHaveBeenCalledWith(204);
      expect(mockRes.send).toHaveBeenCalled();
    });

    it('should throw NotFoundError when token not found', async () => {
      mockReq.params = { tokenId: 'nonexistent' };
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(null);

      await expect(deletePushToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
      await expect(deletePushToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Push token not found');

      expect(mockPrisma.devicePushToken.deleteMany).toHaveBeenCalledWith({
        where: { id: expect.any(String), userId: 'user123', user: sessionWhere },
      });
    });

    it('should not delete token belonging to different user', async () => {
      mockReq.params = { tokenId: 'token123' };
      mockPrisma.devicePushToken.findFirst.mockResolvedValue(null); // Not found for this user

      await expect(deletePushToken(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
    });
  });

  describe('debugPushNotification', () => {
    let mockFirebaseServiceInstance: any;

    beforeEach(() => {
      mockFirebaseServiceInstance = {
        sendPushNotification: jest.fn(),
      };
      mockFirebaseService.mockImplementation(() => mockFirebaseServiceInstance);
    });

    it('should send debug push notification successfully', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
        { id: 'token2', userId: 'user123', token: 'device-token-2', isActive: true },
      ];

      const notificationData = {
        title: 'Test Title',
        body: 'Test Body',
        data: { custom: 'data' },
      };

      mockReq.body = notificationData;
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockResolvedValue({
        success: true,
        successCount: 2,
        failureCount: 0,
      });

      await debugPushNotification(mockReq as Request, mockRes as Response);

      expect(mockPrisma.devicePushToken.findMany).toHaveBeenCalledWith({
        where: {
          userId: { in: ['user123'] },
          isActive: true,
          pushType: 'FCM',
          user: { isDeleted: false, isActive: true, status: 'ACTIVE' },
        },
        select: { token: true, deviceType: true, pushType: true, pollsCallStatus: true },
      });
      expect(mockFirebaseServiceInstance.sendPushNotification).toHaveBeenCalledWith(
        {
          title: 'Test Title',
          body: 'Test Body',
          data: { custom: 'data' },
        },
        ['device-token-1', 'device-token-2']
      );
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Debug notification sent successfully',
        results: {
          success: true,
          successCount: 2,
          failureCount: 0,
        },
      });
    });

    it('should use default values when title/body not provided', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
      ];

      mockReq.body = {};
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockResolvedValue({
        success: true,
        successCount: 1,
        failureCount: 0,
      });

      await debugPushNotification(mockReq as Request, mockRes as Response);

      expect(mockFirebaseServiceInstance.sendPushNotification).toHaveBeenCalledWith(
        {
          title: 'Debug Notification',
          body: 'This is a test notification from the backend.',
          data: { type: 'debug', debug: 'true' },
        },
        ['device-token-1']
      );
    });

    it('should throw BadRequestError when no active device tokens found', async () => {
      mockPrisma.devicePushToken.findMany.mockResolvedValue([]);

      await expect(debugPushNotification(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(debugPushNotification(mockReq as Request, mockRes as Response))
        .rejects.toThrow('No active device tokens found for this user');
    });

    it('should throw BadRequestError when notification sending fails', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
      ];

      mockReq.body = { title: 'Test', body: 'Test' };
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockResolvedValue({
        success: false,
        message: 'Firebase error',
      });

      await expect(debugPushNotification(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(debugPushNotification(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Failed to send notification: Firebase error');
    });
  });

  describe('debugPushNotificationDelayed', () => {
    let mockFirebaseServiceInstance: any;
    let originalSetTimeout: typeof setTimeout;

    beforeEach(() => {
      mockFirebaseServiceInstance = {
        sendPushNotification: jest.fn(),
      };
      mockFirebaseService.mockImplementation(() => mockFirebaseServiceInstance);

      // Mock setTimeout to execute immediately
      originalSetTimeout = global.setTimeout;
      global.setTimeout = jest.fn((callback) => {
        callback();
        return 'timeout-id' as any;
      });
    });

    afterEach(() => {
      global.setTimeout = originalSetTimeout;
    });

    it('should schedule delayed push notification successfully', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
      ];

      const notificationData = {
        title: 'Delayed Test',
        body: 'Delayed Body',
        data: { custom: 'data' },
        route: '/custom-route',
      };

      mockReq.body = notificationData;
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockResolvedValue({
        success: true,
        successCount: 1,
        failureCount: 0,
      });

      await debugPushNotificationDelayed(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Debug notification scheduled to be sent in 5 seconds',
        userId: 'user123',
        tokenCount: 1,
      });

      expect(global.setTimeout).toHaveBeenCalledWith(expect.any(Function), 5000);
      expect(mockFirebaseServiceInstance.sendPushNotification).toHaveBeenCalledWith(
        {
          title: 'Delayed Test',
          body: 'Delayed Body',
          data: {
            custom: 'data',
            type: 'debug_delayed',
            debug: 'true',
            route: '/custom-route',
          },
        },
        ['device-token-1']
      );
    });

    it('should use default values for delayed notification', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
      ];

      mockReq.body = {};
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockResolvedValue({
        success: true,
        successCount: 1,
        failureCount: 0,
      });

      await debugPushNotificationDelayed(mockReq as Request, mockRes as Response);

      expect(mockFirebaseServiceInstance.sendPushNotification).toHaveBeenCalledWith(
        {
          title: 'Delayed Debug Notification',
          body: 'This notification was sent after a 5-second delay.',
          data: {
            type: 'debug_delayed',
            debug: 'true',
            route: '/actions',
          },
        },
        ['device-token-1']
      );
    });

    it('should throw BadRequestError when no active device tokens found', async () => {
      mockPrisma.devicePushToken.findMany.mockResolvedValue([]);

      await expect(debugPushNotificationDelayed(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(debugPushNotificationDelayed(mockReq as Request, mockRes as Response))
        .rejects.toThrow('No active device tokens found for this user');
    });

    it('should handle errors in delayed notification gracefully', async () => {
      const deviceTokens = [
        { id: 'token1', userId: 'user123', token: 'device-token-1', isActive: true },
      ];

      mockReq.body = { title: 'Test' };
      mockPrisma.devicePushToken.findMany.mockResolvedValue(deviceTokens as any);
      mockFirebaseServiceInstance.sendPushNotification.mockRejectedValue(new Error('Firebase error'));

      await debugPushNotificationDelayed(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Debug notification scheduled to be sent in 5 seconds',
        userId: 'user123',
        tokenCount: 1,
      });

      await Promise.resolve();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        '📱 Error sending delayed push notification to user user123:',
        expect.any(Error)
      );
    });
  });
});
