import { jest } from '@jest/globals';
import { EmailService } from '../../services/emailService';
import { User } from '../../lib/prisma';

// Mock dependencies
jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomUUID: jest.fn(),
}));
jest.mock('mailgun.js');
jest.mock('form-data', () => jest.fn());
jest.mock('../../services/tokenService');
jest.mock('../../lib/database', () => ({
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  user: { findUnique: jest.fn() },
  emailVerification: {
    create: jest.fn(),
    deleteMany: jest.fn(),
  },
}));

import crypto from 'crypto';
import Mailgun from 'mailgun.js';
import { TokenService } from '../../services/tokenService';
import prisma from '../../lib/database';

const mockMailgun = Mailgun as jest.MockedClass<typeof Mailgun>;
const mockTokenService = TokenService as jest.Mocked<typeof TokenService>;
const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockRandomUUID = crypto.randomUUID as jest.MockedFunction<typeof crypto.randomUUID>;
const VERIFICATION_TOKEN = '11111111-1111-4111-8111-111111111111';

describe('EmailService', () => {
  let emailService: EmailService;
  let mockMailgunInstance: any;
  let mockMailgunClient: any;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  const mockUser: User = {
    id: 'user123',
    email: 'test@example.com',
    name: 'Test User',
    stripeCustomerId: null,
    phoneNumber: null,
    passwordHash: null,
    profilePhotoUrl: null,
    appleId: null,
    googleId: null,
    facebookId: null,
    bio: null,
    birthdate: null,
    emailVerified: false,
    emailVerifiedAt: null,
    isActive: true,
    lastSeenAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    // Mock Mailgun client methods
    mockMailgunInstance = {
      messages: {
        create: jest.fn(),
      },
      validate: {
        get: jest.fn(),
      },
    };

    mockMailgunClient = {
      client: jest.fn().mockReturnValue(mockMailgunInstance),
    };

    mockMailgun.mockImplementation(() => mockMailgunClient);

    // Mock console methods
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();

    // Set up environment variables
    process.env.MAILGUN_USERNAME = 'api';
    process.env.MAILGUN_API_KEY = 'test-api-key';
    process.env.MAILGUN_DOMAIN = 'test.example.com';
    process.env.MAILGUN_FROM = 'noreply@test.example.com';
    delete process.env.APP_NAME;
    delete process.env.MAILGUN_URL;
    process.env.FRONTEND_URL = 'https://app.example.com';
    process.env.BACKEND_URL = 'https://api.example.com';
    mockPrisma.$transaction.mockImplementation(async (run: any) => run(mockPrisma));
    mockPrisma.user.findUnique.mockResolvedValue(mockUser);
    mockPrisma.emailVerification.deleteMany.mockResolvedValue({ count: 0 });
    process.env.ADMIN_EMAIL = 'admin@example.com';
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();

    delete process.env.MAILGUN_USERNAME;
    delete process.env.MAILGUN_API_KEY;
    delete process.env.MAILGUN_DOMAIN;
    delete process.env.MAILGUN_FROM;
    delete process.env.APP_NAME;
    delete process.env.MAILGUN_URL;
    delete process.env.FRONTEND_URL;
    delete process.env.BACKEND_URL;
    delete process.env.ADMIN_EMAIL;
    delete process.env.API_BASE_URL;
  });

  describe('constructor', () => {
    it('should initialize Mailgun with credentials', () => {
      emailService = new EmailService();

      expect(mockMailgun).toHaveBeenCalled();
      expect(mockMailgunClient.client).toHaveBeenCalledWith({
        username: 'api',
        key: 'test-api-key',
        url: 'https://api.mailgun.net',
        timeout: 10_000,
      });
    });

    it('defaults to the Mailgun API username', () => {
      delete process.env.MAILGUN_USERNAME;

      emailService = new EmailService();

      expect(mockMailgunClient.client).toHaveBeenCalledWith({
        username: 'api',
        key: 'test-api-key',
        url: 'https://api.mailgun.net',
        timeout: 10_000,
      });
    });

    it('should warn when credentials are missing', () => {
      delete process.env.MAILGUN_API_KEY;

      emailService = new EmailService();

      expect(consoleWarnSpy).toHaveBeenCalledWith('Mailgun credentials not configured. Email sending won\'t work.');
    });

    it('should warn when domain is missing', () => {
      delete process.env.MAILGUN_DOMAIN;

      emailService = new EmailService();

      expect(consoleWarnSpy).toHaveBeenCalledWith('Mailgun credentials not configured. Email sending won\'t work.');
    });

    it('should use custom Mailgun URL when provided', () => {
      process.env.MAILGUN_URL = 'https://api.eu.mailgun.net';

      emailService = new EmailService();

      expect(mockMailgunClient.client).toHaveBeenCalledWith({
        username: 'api',
        key: 'test-api-key',
        url: 'https://api.eu.mailgun.net',
        timeout: 10_000,
      });
    });
  });

  describe('sendEmail', () => {
    beforeEach(() => {
      emailService = new EmailService();
    });

    it('should send email successfully', async () => {
      const emailOptions = {
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      };

      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_123' });

      // Access private method for testing
      await (emailService as any).sendEmail(emailOptions);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com', {
        from: 'noreply@test.example.com',
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      });
      expect(consoleLogSpy).toHaveBeenCalledWith('Email sent successfully: msg_123');
    });

    it('should use default from address when MAILGUN_FROM is missing', async () => {
      delete process.env.MAILGUN_FROM;

      const emailOptions = {
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      };

      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_default_from' });

      await (emailService as any).sendEmail(emailOptions);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com', {
        from: 'noreply@test.example.com',
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      });
    });

    it('should include reply-to when provided', async () => {
      const emailOptions = {
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
        replyTo: 'reply@example.com',
      };

      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_456' });

      await (emailService as any).sendEmail(emailOptions);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com', {
        from: 'noreply@test.example.com',
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
        'h:Reply-To': 'reply@example.com',
      });
    });

    it('should say so instead of pretending when Mailgun is not configured', async () => {
      delete process.env.MAILGUN_API_KEY;
      emailService = new EmailService();

      const emailOptions = {
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      };

      await expect((emailService as any).sendEmail(emailOptions))
        .rejects.toMatchObject({ name: 'NotConfiguredError', statusCode: 503 });
      expect(mockMailgunInstance.messages.create).not.toHaveBeenCalled();
    });

    it('should handle Mailgun API errors', async () => {
      const emailOptions = {
        to: 'recipient@example.com',
        subject: 'Test Subject',
        html: '<p>Test HTML</p>',
        text: 'Test text',
      };

      const apiError = Object.assign(new Error('Mailgun API error'), { status: 401 });
      mockMailgunInstance.messages.create.mockRejectedValue(apiError);

      await expect((emailService as any).sendEmail(emailOptions))
        .rejects.toMatchObject({ statusCode: 503, message: expect.not.stringContaining('Mailgun') });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending email:', apiError);
    });
  });

  describe('sendPasswordResetEmail', () => {
    beforeEach(() => {
      emailService = new EmailService();
      mockTokenService.generatePasswordResetToken.mockReturnValue('reset-token-123');
      mockTokenService.encodeUserId.mockReturnValue('encoded-user-id');
      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_reset' });
    });

    it('should send password reset email successfully', async () => {
      await emailService.sendPasswordResetEmail(mockUser);

      expect(mockTokenService.generatePasswordResetToken).toHaveBeenCalledWith(mockUser);
      expect(mockTokenService.encodeUserId).toHaveBeenCalledWith('user123');
      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          to: 'test@example.com',
          subject: 'Password Reset Request',
          html: expect.stringContaining('https://app.example.com/auth/reset-password/encoded-user-id/reset-token-123'),
          text: expect.stringContaining('https://app.example.com/auth/reset-password/encoded-user-id/reset-token-123'),
        })
      );
      // Addresses are personal data and stay out of the logs.
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('user123'));
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain('test@example.com');
    });

    it('escapes user-controlled values in password reset HTML', async () => {
      const unsafeUser = {
        ...mockUser,
        name: '&<>"\'',
      };

      await emailService.sendPasswordResetEmail(unsafeUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('&amp;&lt;&gt;&quot;&#39;'),
          text: expect.stringContaining('&<>"\''),
        })
      );
    });

    it('should fall back to BACKEND_URL when FRONTEND_URL is missing', async () => {
      delete process.env.FRONTEND_URL;
      process.env.BACKEND_URL = 'https://backend.example.com/';

      await emailService.sendPasswordResetEmail(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining(
            'https://backend.example.com/auth/reset-password/encoded-user-id/reset-token-123',
          ),
          text: expect.stringContaining(
            'https://backend.example.com/auth/reset-password/encoded-user-id/reset-token-123',
          ),
        })
      );
    });

    it('should fall back to API_BASE_URL when FRONTEND_URL and BACKEND_URL are missing', async () => {
      delete process.env.FRONTEND_URL;
      delete process.env.BACKEND_URL;
      process.env.API_BASE_URL = 'https://api-base.example.com/';

      await emailService.sendPasswordResetEmail(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining(
            'https://api-base.example.com/auth/reset-password/encoded-user-id/reset-token-123',
          ),
          text: expect.stringContaining(
            'https://api-base.example.com/auth/reset-password/encoded-user-id/reset-token-123',
          ),
        })
      );
    });

    it('should throw when no base URL is configured', async () => {
      delete process.env.FRONTEND_URL;
      delete process.env.BACKEND_URL;
      delete process.env.API_BASE_URL;

      await expect(emailService.sendPasswordResetEmail(mockUser))
        .rejects.toThrow('Password reset base URL not configured');
    });

    it('should throw error when user has no email', async () => {
      const userWithoutEmail = { ...mockUser, email: null };

      await expect(emailService.sendPasswordResetEmail(userWithoutEmail))
        .rejects.toThrow('User has no email address');

      expect(mockTokenService.generatePasswordResetToken).not.toHaveBeenCalled();
    });

    it('should handle email sending errors', async () => {
      mockMailgunInstance.messages.create.mockRejectedValue(new Error('Send failed'));

      await expect(emailService.sendPasswordResetEmail(mockUser))
        .rejects.toThrow('The e-mail could not be sent');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending password reset email:', expect.any(Error));
    });
  });

  describe('sendWelcomeEmail', () => {
    beforeEach(() => {
      emailService = new EmailService();
      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_welcome' });
    });

    it('should send welcome email successfully', async () => {
      await emailService.sendWelcomeEmail(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          to: 'test@example.com',
          subject: 'Welcome to Our App!',
          html: expect.stringContaining('Welcome to Our App!'),
          text: expect.stringContaining('Welcome to Our App!'),
        })
      );
      // Addresses are personal data and stay out of the logs.
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('user123'));
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain('test@example.com');
    });

    it('uses the configured product name without injecting markup', async () => {
      process.env.APP_NAME = 'New <Product>';
      await emailService.sendWelcomeEmail(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          subject: 'Welcome to New <Product>!',
          html: expect.stringContaining('Welcome to New &lt;Product&gt;!'),
          text: expect.stringContaining('Welcome to New <Product>!'),
        })
      );
    });

    it('should skip sending when user has no email', async () => {
      const userWithoutEmail = { ...mockUser, email: null };

      await emailService.sendWelcomeEmail(userWithoutEmail);

      expect(mockMailgunInstance.messages.create).not.toHaveBeenCalled();
    });

    it('should not throw error when email sending fails', async () => {
      mockMailgunInstance.messages.create.mockRejectedValue(new Error('Send failed'));

      await expect(emailService.sendWelcomeEmail(mockUser)).resolves.not.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending welcome email:', expect.any(Error));
    });
  });

  describe('sendEmailSignupVerification', () => {
    beforeEach(() => {
      emailService = new EmailService();
      mockRandomUUID.mockReturnValue(VERIFICATION_TOKEN);
      mockPrisma.emailVerification.create.mockResolvedValue({} as any);
      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_verify' });
    });

    it('should send verification email successfully', async () => {
      await emailService.sendEmailSignupVerification(mockUser);

      expect(mockRandomUUID).toHaveBeenCalledTimes(1);
      expect(mockPrisma.emailVerification.create).toHaveBeenCalledWith({
        data: {
          userId: 'user123',
          email: 'test@example.com',
          token: VERIFICATION_TOKEN,
          expiresAt: expect.any(Date),
        },
      });
      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          to: 'test@example.com',
          subject: 'Verify Your Email Address',
          html: expect.stringContaining(`https://api.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
          text: expect.stringContaining(`https://api.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
        })
      );
      // Addresses are personal data and stay out of the logs.
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('user123'));
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain('test@example.com');
    });

    it('uses the configured product name in verification email', async () => {
      process.env.APP_NAME = 'New <Product>';
      await emailService.sendEmailSignupVerification(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('Welcome to New &lt;Product&gt;!'),
          text: expect.stringContaining('Welcome to New <Product>!'),
        })
      );
    });

    it('should fall back to FRONTEND_URL when BACKEND_URL is missing', async () => {
      delete process.env.BACKEND_URL;

      await emailService.sendEmailSignupVerification(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining(`https://app.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
          text: expect.stringContaining(`https://app.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
        })
      );
    });

    it('should use API_BASE_URL when BACKEND_URL and FRONTEND_URL are missing', async () => {
      delete process.env.BACKEND_URL;
      delete process.env.FRONTEND_URL;
      process.env.API_BASE_URL = 'https://api-base.example.com/';

      await emailService.sendEmailSignupVerification(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining(`https://api-base.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
          text: expect.stringContaining(`https://api-base.example.com/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
        })
      );
    });

    it('should allow empty base URL when no base URL is configured', async () => {
      delete process.env.BACKEND_URL;
      delete process.env.FRONTEND_URL;
      delete process.env.API_BASE_URL;

      await emailService.sendEmailSignupVerification(mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining(`/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
          text: expect.stringContaining(`/api/auth/verify-email?token=${VERIFICATION_TOKEN}`),
        })
      );
    });

    it('should throw error when user has no email', async () => {
      const userWithoutEmail = { ...mockUser, email: null };

      await expect(emailService.sendEmailSignupVerification(userWithoutEmail))
        .rejects.toThrow('User has no email address');

      expect(mockPrisma.emailVerification.create).not.toHaveBeenCalled();
    });

    it('should let the user ask again at once when the e-mail was not sent', async () => {
      mockPrisma.emailVerification.create.mockResolvedValue({} as any);
      mockPrisma.emailVerification.deleteMany.mockResolvedValue({ count: 1 });
      mockMailgunInstance.messages.create.mockRejectedValue(new Error('Send failed'));

      await expect(emailService.sendEmailSignupVerification(mockUser)).rejects.toMatchObject({ statusCode: 503 });

      expect(mockPrisma.emailVerification.deleteMany).toHaveBeenCalledWith({ where: { token: VERIFICATION_TOKEN } });
    });

    it('should handle database errors', async () => {
      mockPrisma.emailVerification.create.mockRejectedValue(new Error('Database error'));
      mockPrisma.emailVerification.deleteMany.mockRejectedValue(new Error('Database error'));

      await expect(emailService.sendEmailSignupVerification(mockUser))
        .rejects.toThrow('Database error');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending verification email:', expect.any(Error));
    });
  });

  describe('sendEmailChangeVerification', () => {
    beforeEach(() => {
      emailService = new EmailService();
      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_change' });
    });

    it('should send email change verification successfully', async () => {
      await emailService.sendEmailChangeVerification(mockUser, 'newemail@example.com', 'change-token');

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          to: 'newemail@example.com',
          subject: 'Verify Your New Email Address',
          html: expect.stringContaining('https://api.example.com/api/settings/email/verify-update?token=change-token'),
          text: expect.stringContaining('https://api.example.com/api/settings/email/verify-update?token=change-token'),
        })
      );
      // Addresses are personal data and stay out of the logs.
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('user123'));
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain('newemail@example.com');
    });

    it('should handle email sending errors', async () => {
      mockMailgunInstance.messages.create.mockRejectedValue(new Error('Send failed'));

      await expect(emailService.sendEmailChangeVerification(mockUser, 'newemail@example.com', 'token'))
        .rejects.toThrow('The e-mail could not be sent');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending email verification:', expect.any(Error));
    });
  });

  describe('sendSupportRequestEmail', () => {
    beforeEach(() => {
      emailService = new EmailService();
      mockMailgunInstance.messages.create.mockResolvedValue({ id: 'msg_support' });
    });

    const mockSupportRequest = {
      id: 'support123',
      title: 'Test Issue',
      description: 'This is a test\nsupport request',
      email: 'user@example.com',
      isBugReport: false,
    };

    it('should send support request email successfully', async () => {
      await emailService.sendSupportRequestEmail(mockSupportRequest, mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          to: 'admin@example.com',
          'h:Reply-To': 'user@example.com',
          subject: 'Support Request: Test Issue',
          html: expect.stringContaining('Test User'),
          text: expect.stringContaining('Test User'),
        })
      );
      expect(consoleLogSpy).toHaveBeenCalledWith('Support Request email sent to admin');
    });

    it('escapes support request fields in HTML while preserving plain text', async () => {
      const unsafeSupportRequest = {
        ...mockSupportRequest,
        title: '<script>alert("x")</script>',
        description: 'Line <one>\nLine & two',
        email: 'reply+unsafe@example.com',
      };
      const unsafeUser = {
        ...mockUser,
        name: 'Admin <User>',
        email: null,
        phoneNumber: '+15551234567',
      };

      await emailService.sendSupportRequestEmail(unsafeSupportRequest, unsafeUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('Admin &lt;User&gt; (+15551234567)'),
          text: expect.stringContaining('Admin <User> (+15551234567)'),
        })
      );
      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('Line &lt;one&gt;<br>Line &amp; two'),
          text: expect.stringContaining('Line <one>\nLine & two'),
        })
      );
      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'),
          subject: 'Support Request: <script>alert("x")</script>',
        })
      );
    });

    it('does not send support content without a configured destination', async () => {
      delete process.env.ADMIN_EMAIL;
      await expect(emailService.sendSupportRequestEmail(mockSupportRequest, mockUser))
        .rejects.toMatchObject({ statusCode: 503 });
      expect(mockMailgunInstance.messages.create).not.toHaveBeenCalled();
    });

    it('should send bug report email with correct subject', async () => {
      const bugReport = { ...mockSupportRequest, isBugReport: true };

      await emailService.sendSupportRequestEmail(bugReport, mockUser);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          subject: 'Bug Report: Test Issue',
        })
      );
      expect(consoleLogSpy).toHaveBeenCalledWith('Bug Report email sent to admin');
    });

    it('should handle users without email gracefully', async () => {
      const userWithoutEmail = { ...mockUser, email: null };

      await emailService.sendSupportRequestEmail(mockSupportRequest, userWithoutEmail);

      expect(mockMailgunInstance.messages.create).toHaveBeenCalledWith('test.example.com',
        expect.objectContaining({
          html: expect.stringContaining('Test User (No contact info)'),
        })
      );
    });

    it('surfaces delivery failures', async () => {
      mockMailgunInstance.messages.create.mockRejectedValue(new Error('Send failed'));

      await expect(emailService.sendSupportRequestEmail(mockSupportRequest, mockUser))
        .rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error sending email:', expect.any(Error));
    });
  });

});
