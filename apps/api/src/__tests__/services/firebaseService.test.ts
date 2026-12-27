import { jest } from '@jest/globals';
import * as path from 'path';

// Mock firebase-admin
const mockAdmin = {
  app: jest.fn(),
  credential: {
    cert: jest.fn(),
  },
  initializeApp: jest.fn(),
  messaging: jest.fn(),
  storage: jest.fn(),
};

// Mock messaging methods
const mockMessaging = {
  sendEachForMulticast: jest.fn(),
};

// Mock storage methods
const mockFile = {
  save: jest.fn(),
  makePublic: jest.fn(),
  delete: jest.fn(),
};

const mockBucket = {
  file: jest.fn().mockReturnValue(mockFile),
  name: 'test-bucket',
};

const mockStorage = {
  bucket: jest.fn().mockReturnValue(mockBucket),
};

mockAdmin.messaging.mockReturnValue(mockMessaging);
mockAdmin.storage.mockReturnValue(mockStorage);

jest.mock('firebase-admin', () => mockAdmin);

// Mock database
jest.mock('../../lib/database', () => ({
  devicePushToken: {
    updateMany: jest.fn(),
  },
}));

import prisma from '../../lib/database';
import { FirebaseService } from '../../services/firebaseService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;

describe('FirebaseService', () => {
  let firebaseService: FirebaseService;
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();

    // Reset the static initialized flag
    (FirebaseService as any).initialized = false;

    // Mock console methods
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    // Reset environment variables
    delete process.env.FIREBASE_CREDENTIALS_PATH;
    delete process.env.FIREBASE_STORAGE_BUCKET;
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('constructor and initialization', () => {
    it('should skip initialization when already initialized', () => {
      (FirebaseService as any).initialized = true;

      firebaseService = new FirebaseService();

      expect(mockAdmin.app).not.toHaveBeenCalled();
      expect(mockAdmin.initializeApp).not.toHaveBeenCalled();
    });

    it('should initialize Firebase when already initialized', () => {
      // Mock Firebase as already initialized
      mockAdmin.app.mockReturnValue({});

      firebaseService = new FirebaseService();

      expect(mockAdmin.app).toHaveBeenCalled();
      expect(mockAdmin.initializeApp).not.toHaveBeenCalled();
      expect((FirebaseService as any).initialized).toBe(true);
    });

    it('should warn when credentials are missing', () => {
      // Mock Firebase as not initialized
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });

      firebaseService = new FirebaseService();

      expect(mockAdmin.initializeApp).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Firebase credentials not configured. Push notifications and storage won\'t work.');
    });

    it('should warn when only FIREBASE_CREDENTIALS_PATH is missing', () => {
      // Mock Firebase as not initialized
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });

      process.env.FIREBASE_STORAGE_BUCKET = 'test-bucket';

      firebaseService = new FirebaseService();

      expect(mockAdmin.initializeApp).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Firebase credentials not configured. Push notifications and storage won\'t work.');
    });

    it('should not need a storage bucket for push notifications', () => {
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });
      mockAdmin.credential.cert.mockReturnValue({ projectId: 'test' } as any);
      process.env.FIREBASE_CREDENTIALS_PATH = 'src/__tests__/fixtures/service-account.json';

      firebaseService = new FirebaseService();

      expect(mockAdmin.initializeApp).toHaveBeenCalledWith({ credential: expect.any(Object) });
    });

    it.each([
      ['does not exist', 'missing-credentials.json'],
      ['is not JSON', 'src/__tests__/services/firebaseService.test.ts'],
    ])('should stay off instead of failing when the credentials file %s', async (_reason, file) => {
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });
      process.env.FIREBASE_CREDENTIALS_PATH = file;

      firebaseService = new FirebaseService();

      await expect(firebaseService.sendPushNotification({ title: 't', body: 'b' }, ['token']))
        .resolves.toEqual({ success: false, message: 'Firebase not initialized' });
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'FIREBASE_CREDENTIALS_PATH does not lead to a usable service account:',
        expect.stringMatching(/^(ENOENT|SyntaxError)$/), // Never what the file contains.
      );
    });

    it('should initialize Firebase when credentials are configured', () => {
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });

      mockAdmin.credential.cert.mockReturnValue({ projectId: 'test' } as any);
      process.env.FIREBASE_CREDENTIALS_PATH = 'src/__tests__/fixtures/service-account.json';
      process.env.FIREBASE_STORAGE_BUCKET = 'test-bucket';

      firebaseService = new FirebaseService();

      expect(mockAdmin.initializeApp).toHaveBeenCalledWith({
        credential: expect.any(Object),
        storageBucket: 'test-bucket',
      });
      expect(consoleLogSpy).toHaveBeenCalledWith('Firebase initialized successfully');
    });

    it('should initialize Firebase when credentials path is absolute', () => {
      mockAdmin.app.mockImplementation(() => {
        throw new Error('No app found');
      });

      mockAdmin.credential.cert.mockReturnValue({ projectId: 'test' } as any);
      process.env.FIREBASE_CREDENTIALS_PATH = path.resolve(
        process.cwd(),
        'src/__tests__/fixtures/service-account.json'
      );
      process.env.FIREBASE_STORAGE_BUCKET = 'test-bucket';

      firebaseService = new FirebaseService();

      expect(mockAdmin.initializeApp).toHaveBeenCalledWith({
        credential: expect.any(Object),
        storageBucket: 'test-bucket',
      });
    });
  });

  describe('sendPushNotification', () => {
    beforeEach(() => {
      // Setup initialized Firebase
      mockAdmin.app.mockReturnValue({});
      firebaseService = new FirebaseService();
      (FirebaseService as any).initialized = true;
    });

    it('should send push notification successfully', async () => {
      const notification = {
        title: 'Test Title',
        body: 'Test Body',
        data: { key: 'value' },
      };
      const tokens = ['token1', 'token2'];

      const mockResponse = {
        successCount: 2,
        failureCount: 0,
        responses: [
          { success: true },
          { success: true },
        ],
      };

      mockMessaging.sendEachForMulticast.mockResolvedValue(mockResponse);

      const result = await firebaseService.sendPushNotification(notification, tokens);

      expect(result).toEqual({
        success: true,
        successCount: 2,
        failureCount: 0,
      });

      expect(mockMessaging.sendEachForMulticast).toHaveBeenCalledWith({
        notification: {
          title: 'Test Title',
          body: 'Test Body',
        },
        data: { key: 'value' },
        tokens: ['token1', 'token2'],
      });
    });

    it('should handle notification without data', async () => {
      const notification = {
        title: 'Test Title',
        body: 'Test Body',
      };
      const tokens = ['token1'];

      const mockResponse = {
        successCount: 1,
        failureCount: 0,
        responses: [{ success: true }],
      };

      mockMessaging.sendEachForMulticast.mockResolvedValue(mockResponse);

      await firebaseService.sendPushNotification(notification, tokens);

      expect(mockMessaging.sendEachForMulticast).toHaveBeenCalledWith({
        notification: {
          title: 'Test Title',
          body: 'Test Body',
        },
        data: {},
        tokens: ['token1'],
      });
    });

    it('sends call notifications with high-priority background delivery settings', async () => {
      const notification = {
        title: 'Incoming call',
        body: 'Join now',
        data: { type: 'call' },
      };
      const tokens = ['token1'];

      mockMessaging.sendEachForMulticast.mockResolvedValue({
        successCount: 1,
        failureCount: 0,
        responses: [{ success: true }],
      });

      await firebaseService.sendPushNotification(notification, tokens);

      expect(mockMessaging.sendEachForMulticast).toHaveBeenCalledWith({
        data: { type: 'call' },
        tokens: ['token1'],
        android: { priority: 'high' },
        apns: {
          headers: {
            'apns-priority': '5',
            'apns-push-type': 'background',
          },
          payload: {
            aps: {
              contentAvailable: true,
            },
          },
        },
      });
    });

    it('should deactivate only the tokens that Firebase reports as dead', async () => {
      const failure = (code?: string) => ({ success: false, error: code ? { code } : undefined });
      mockMessaging.sendEachForMulticast.mockResolvedValue({
        successCount: 1,
        failureCount: 6,
        responses: [
          { success: true },
          failure('messaging/registration-token-not-registered'),
          failure('messaging/invalid-registration-token'),
          failure('messaging/server-unavailable'),
          failure('messaging/quota-exceeded'),
          failure('messaging/third-party-auth-error'),
          failure(),
        ],
      });
      mockPrisma.devicePushToken.updateMany.mockResolvedValue({ count: 2 });

      const result = await firebaseService.sendPushNotification(
        { title: 'Test Title', body: 'Test Body' },
        ['alive', 'unregistered', 'malformed', 'outage', 'quota', 'credentials', 'unknown'],
      );

      expect(result).toEqual({ success: true, successCount: 1, failureCount: 6 });
      expect(mockPrisma.devicePushToken.updateMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.devicePushToken.updateMany).toHaveBeenCalledWith({
        where: { pushType: 'FCM', token: { in: ['unregistered', 'malformed'] } },
        data: { isActive: false },
      });
    });

    it('should skip deactivation when no invalid tokens are detected', async () => {
      const notification = {
        title: 'Test Title',
        body: 'Test Body',
      };
      const tokens = ['token1'];

      const mockResponse = {
        successCount: 1,
        failureCount: 1,
        responses: [{ success: true }],
      };

      mockMessaging.sendEachForMulticast.mockResolvedValue(mockResponse);

      await firebaseService.sendPushNotification(notification, tokens);

      expect(mockPrisma.devicePushToken.updateMany).not.toHaveBeenCalled();
    });

    it('should return error when Firebase not initialized', async () => {
      (FirebaseService as any).initialized = false;

      const notification = {
        title: 'Test Title',
        body: 'Test Body',
      };
      const tokens = ['token1'];

      const result = await firebaseService.sendPushNotification(notification, tokens);

      expect(result).toEqual({
        success: false,
        message: 'Firebase not initialized',
      });
    });

    it('should return error when no tokens provided', async () => {
      const notification = {
        title: 'Test Title',
        body: 'Test Body',
      };

      const result = await firebaseService.sendPushNotification(notification, []);

      expect(result).toEqual({
        success: false,
        message: 'No tokens provided',
      });
    });

    it('should handle messaging errors', async () => {
      const notification = {
        title: 'Test Title',
        body: 'Test Body',
      };
      const tokens = ['token1'];

      const mockError = new Error('Messaging service error');
      mockMessaging.sendEachForMulticast.mockRejectedValue(mockError);

      const result = await firebaseService.sendPushNotification(notification, tokens);

      expect(result).toEqual({
        success: false,
        message: 'Messaging service error',
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending push notification:', mockError);
    });
  });

  describe('uploadProfilePhoto', () => {
    beforeEach(() => {
      // Setup initialized Firebase
      process.env.FIREBASE_STORAGE_BUCKET = 'test-bucket';
      mockAdmin.app.mockReturnValue({});
      firebaseService = new FirebaseService();
      (FirebaseService as any).initialized = true;
    });

    it('should upload profile photo successfully', async () => {
      const userId = 'user123';
      const imageBuffer = Buffer.from('image-data');

      mockFile.save.mockResolvedValue(undefined);
      mockFile.makePublic.mockResolvedValue(undefined);

      const result = await firebaseService.uploadProfilePhoto(
        userId,
        imageBuffer,
        'image/jpeg',
        'jpg',
      );

      expect(result).toMatch(/^https:\/\/storage\.googleapis\.com\/test-bucket\/profiles\/user123_[\da-f-]{36}\.jpg$/);

      expect(mockBucket.file).toHaveBeenCalledWith(expect.stringMatching(/^profiles\/user123_[\da-f-]{36}\.jpg$/));
      expect(mockFile.save).toHaveBeenCalledWith(
        imageBuffer,
        {
          metadata: {
            contentType: 'image/jpeg',
          },
          public: true,
        }
      );
      expect(mockFile.makePublic).toHaveBeenCalled();
    });

    it('should use provided image content type and extension', async () => {
      const userId = 'user123';
      const imageBuffer = Buffer.from('image-data');

      mockFile.save.mockResolvedValue(undefined);
      mockFile.makePublic.mockResolvedValue(undefined);

      const result = await firebaseService.uploadProfilePhoto(
        userId,
        imageBuffer,
        'image/png',
        'png',
      );

      expect(result).toMatch(/^https:\/\/storage\.googleapis\.com\/test-bucket\/profiles\/user123_[\da-f-]{36}\.png$/);
      expect(mockBucket.file).toHaveBeenCalledWith(expect.stringMatching(/^profiles\/user123_[\da-f-]{36}\.png$/));
      expect(mockFile.save).toHaveBeenCalledWith(
        imageBuffer,
        {
          metadata: {
            contentType: 'image/png',
          },
          public: true,
        }
      );
    });

    it('should throw error when Firebase not initialized', async () => {
      (FirebaseService as any).initialized = false;

      const userId = 'user123';
      const imageBuffer = Buffer.from('image-data');

      await expect(firebaseService.uploadProfilePhoto(userId, imageBuffer, 'image/jpeg', 'jpg'))
        .rejects.toThrow('Firebase not initialized');
    });

    it('should handle upload errors', async () => {
      const userId = 'user123';
      const imageBuffer = Buffer.from('image-data');

      const mockError = new Error('Upload failed');
      mockFile.save.mockRejectedValue(mockError);

      await expect(firebaseService.uploadProfilePhoto(userId, imageBuffer, 'image/jpeg', 'jpg'))
        .rejects.toThrow('Upload failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error uploading profile photo:', mockError);
    });

    it('should handle makePublic errors', async () => {
      const userId = 'user123';
      const imageBuffer = Buffer.from('image-data');

      mockFile.save.mockResolvedValue(undefined);
      const mockError = new Error('Make public failed');
      mockFile.makePublic.mockRejectedValue(mockError);

      await expect(firebaseService.uploadProfilePhoto(userId, imageBuffer, 'image/jpeg', 'jpg'))
        .rejects.toThrow('Make public failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error uploading profile photo:', mockError);
    });
  });
});
