import { jest } from '@jest/globals';

// Mock the twilio module
const mockTwilioClient = {
  verify: {
    v2: {
      services: jest.fn().mockReturnValue({
        verifications: {
          create: jest.fn(),
        },
        verificationChecks: {
          create: jest.fn(),
        },
      }),
    },
  },
};

const mockTwilio = jest.fn().mockReturnValue(mockTwilioClient);

jest.mock('twilio', () => mockTwilio);

import { TwilioService } from '../../services/twilioService';

describe('TwilioService', () => {
  let twilioService: TwilioService;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock console methods
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    // Reset environment variables
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_SERVICE_SID;
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('constructor', () => {
    it('should initialize Twilio client with valid credentials', () => {
      process.env.TWILIO_ACCOUNT_SID = 'test_account_sid';
      process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';
      process.env.TWILIO_SERVICE_SID = 'test_service_sid';

      twilioService = new TwilioService();

      expect(mockTwilio).toHaveBeenCalledWith('test_account_sid', 'test_auth_token', { timeout: 10_000 });
      expect(consoleWarnSpy).not.toHaveBeenCalled();
    });

    it('should warn when TWILIO_ACCOUNT_SID is missing', () => {
      process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';
      process.env.TWILIO_SERVICE_SID = 'test_service_sid';

      twilioService = new TwilioService();

      expect(mockTwilio).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Twilio credentials not configured. SMS verification won\'t work.');
    });

    it('should warn when TWILIO_AUTH_TOKEN is missing', () => {
      process.env.TWILIO_ACCOUNT_SID = 'test_account_sid';
      process.env.TWILIO_SERVICE_SID = 'test_service_sid';

      twilioService = new TwilioService();

      expect(mockTwilio).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Twilio credentials not configured. SMS verification won\'t work.');
    });

    it('should warn when TWILIO_SERVICE_SID is missing', () => {
      process.env.TWILIO_ACCOUNT_SID = 'test_account_sid';
      process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';

      twilioService = new TwilioService();

      expect(mockTwilio).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Twilio credentials not configured. SMS verification won\'t work.');
    });

    it('should warn when all credentials are missing', () => {
      twilioService = new TwilioService();

      expect(mockTwilio).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Twilio credentials not configured. SMS verification won\'t work.');
    });
  });

  describe('sendVerificationCode', () => {
    beforeEach(() => {
      process.env.TWILIO_ACCOUNT_SID = 'test_account_sid';
      process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';
      process.env.TWILIO_SERVICE_SID = 'test_service_sid';
      twilioService = new TwilioService();
    });

    it('should send verification code successfully', async () => {
      const mockVerification = {
        status: 'pending',
      };

      mockTwilioClient.verify.v2.services().verifications.create.mockResolvedValue(mockVerification);

      const result = await twilioService.sendVerificationCode('+1234567890');

      expect(result).toEqual({
        success: true,
        message: 'Verification code sent successfully',
        expiresAt: expect.any(String),
      });

      // Verify the expiresAt is approximately 10 minutes from now
      const expiresAt = new Date(result.expiresAt!);
      const now = new Date();
      const diffMinutes = (expiresAt.getTime() - now.getTime()) / (1000 * 60);
      expect(diffMinutes).toBeCloseTo(10, 0);

      expect(mockTwilioClient.verify.v2.services).toHaveBeenCalledWith('test_service_sid');
      expect(mockTwilioClient.verify.v2.services().verifications.create).toHaveBeenCalledWith({
        to: '+1234567890',
        channel: 'sms',
      });
    });

    it('should handle failed verification status', async () => {
      const mockVerification = {
        status: 'failed',
      };

      mockTwilioClient.verify.v2.services().verifications.create.mockResolvedValue(mockVerification);

      const result = await twilioService.sendVerificationCode('+1234567890');

      expect(result).toEqual({
        success: false,
        message: 'Failed to send verification code. Status: failed',
      });
    });

    it('should handle Twilio API errors', async () => {
      const mockError = new Error('Twilio API error');
      mockTwilioClient.verify.v2.services().verifications.create.mockRejectedValue(mockError);

      const result = await twilioService.sendVerificationCode('+1234567890');

      expect(result).toEqual({
        success: false,
        unavailable: true,
        message: 'Failed to send verification code: Twilio API error',
      });
      expect(consoleErrorSpy).toHaveBeenCalledWith('Twilio error:', 'Twilio API error');
    });

    it('should return error when client is not configured', async () => {
      // Create service without credentials
      delete process.env.TWILIO_ACCOUNT_SID;
      twilioService = new TwilioService();

      const result = await twilioService.sendVerificationCode('+1234567890');

      expect(result).toEqual({
        success: false,
        unavailable: true,
        message: 'SMS verification service not configured',
      });
    });
  });

  describe('verifyCode', () => {
    beforeEach(() => {
      process.env.TWILIO_ACCOUNT_SID = 'test_account_sid';
      process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';
      process.env.TWILIO_SERVICE_SID = 'test_service_sid';
      twilioService = new TwilioService();
    });

    it('should verify code successfully', async () => {
      const mockVerificationCheck = {
        status: 'approved',
      };

      mockTwilioClient.verify.v2.services().verificationChecks.create.mockResolvedValue(mockVerificationCheck);

      const result = await twilioService.verifyCode('+1234567890', '123456');

      expect(result).toEqual({
        success: true,
        message: 'Phone number verified successfully',
      });

      expect(mockTwilioClient.verify.v2.services).toHaveBeenCalledWith('test_service_sid');
      expect(mockTwilioClient.verify.v2.services().verificationChecks.create).toHaveBeenCalledWith({
        to: '+1234567890',
        code: '123456',
      });
    });

    it('should handle invalid verification code', async () => {
      const mockVerificationCheck = {
        status: 'denied',
      };

      mockTwilioClient.verify.v2.services().verificationChecks.create.mockResolvedValue(mockVerificationCheck);

      const result = await twilioService.verifyCode('+1234567890', '123456');

      expect(result).toEqual({
        success: false,
        message: 'Verification failed: denied',
      });
    });

    it('should handle expired verification code', async () => {
      const mockVerificationCheck = {
        status: 'expired',
      };

      mockTwilioClient.verify.v2.services().verificationChecks.create.mockResolvedValue(mockVerificationCheck);

      const result = await twilioService.verifyCode('+1234567890', '123456');

      expect(result).toEqual({
        success: false,
        message: 'Verification failed: expired',
      });
    });

    it('should handle Twilio API errors', async () => {
      const mockError = new Error('Invalid verification code');
      mockTwilioClient.verify.v2.services().verificationChecks.create.mockRejectedValue(mockError);

      const result = await twilioService.verifyCode('+1234567890', '123456');

      expect(result).toEqual({
        success: false,
        unavailable: true,
        message: 'Verification failed: Invalid verification code',
      });
      expect(consoleErrorSpy).toHaveBeenCalledWith('Twilio verification error:', 'Invalid verification code');
    });

    it.each([
      ['wrong credentials', 401, true, true],
      ['an outage', 503, true, true],
      ['a phone number it refuses', 400, undefined, undefined],
      ['too many attempts', 429, undefined, undefined],
      ['a missing service, or a code that is no longer valid', 404, true, undefined],
    ])('should tell %s from a mistake of the user', async (_case, status, sending, checking) => {
      const error = Object.assign(new Error('Twilio says no'), { status });
      mockTwilioClient.verify.v2.services().verifications.create.mockRejectedValue(error);
      mockTwilioClient.verify.v2.services().verificationChecks.create.mockRejectedValue(error);

      expect((await twilioService.sendVerificationCode('+1234567890')).unavailable).toBe(sending);
      expect((await twilioService.verifyCode('+1234567890', '123456')).unavailable).toBe(checking);
    });

    it('should return error when client is not configured', async () => {
      // Create service without credentials
      delete process.env.TWILIO_ACCOUNT_SID;
      twilioService = new TwilioService();

      const result = await twilioService.verifyCode('+1234567890', '123456');

      expect(result).toEqual({
        success: false,
        unavailable: true,
        message: 'SMS verification service not configured',
      });
    });
  });
});