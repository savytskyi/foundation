import { supportRequestSchema } from '../../routes/settings';
import { jest } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import {
  validate,
  validateParams,
  authSchemas,
  userSchemas,
  subscriptionSchemas,
  productSchemas,
  paymentSchemas,
  settingsSchemas,
} from '../../middleware/validation';
import { BadRequestError } from '../../lib/errors';

describe('Validation Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {
      body: {},
    };
    mockRes = {};
    mockNext = jest.fn();

    jest.clearAllMocks();
  });

  describe('validate function', () => {
    const testSchema = Joi.object({
      name: Joi.string().required(),
      age: Joi.number().min(0).required(),
    });

    it('should pass validation with valid data', () => {
      mockReq.body = { name: 'John', age: 25 };
      const middleware = validate(testSchema);

      middleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });

    it('should replace request body with the validated value', () => {
      mockReq.body = { name: ' John ', age: 25 };
      const middleware = validate(Joi.object({
        name: Joi.string().trim().required(),
        age: Joi.number().required(),
      }));

      middleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.body).toEqual({ name: 'John', age: 25 });
    });

    it('validates an empty object when the request body is missing', () => {
      delete mockReq.body;
      const middleware = validate(Joi.object({
        name: Joi.string().default('Anonymous'),
      }));

      middleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.body).toEqual({ name: 'Anonymous' });
      expect(mockNext).toHaveBeenCalled();
    });

    it('should validate and normalize route params', () => {
      mockReq.params = { paymentMethodId: ' pm_123 ' };
      const middleware = validateParams(Joi.object({
        paymentMethodId: Joi.string().trim().required(),
      }));

      middleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.params).toEqual({ paymentMethodId: 'pm_123' });
    });

    it('should throw BadRequestError with single validation error', () => {
      mockReq.body = { age: 25 }; // Missing name
      const middleware = validate(testSchema);

      expect(() => {
        middleware(mockReq as Request, mockRes as Response, mockNext);
      }).toThrow(BadRequestError);
    });

    it('should combine multiple validation errors', () => {
      mockReq.body = {}; // Missing both fields
      const middleware = validate(testSchema);

      expect(() => {
        middleware(mockReq as Request, mockRes as Response, mockNext);
      }).toThrow(BadRequestError);
    });

    it('should throw error with correct message format', () => {
      mockReq.body = { name: '', age: -1 };
      const middleware = validate(testSchema);

      try {
        middleware(mockReq as Request, mockRes as Response, mockNext);
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestError);
        expect(error.message).toContain('"name" is not allowed to be empty');
        expect(error.message).toContain('"age" must be greater than or equal to 0');
      }
    });
  });

  describe('authSchemas', () => {
    describe('register schema', () => {
      it('should validate email registration', () => {
        const validData = {
          email: 'test@example.com',
          name: 'John Doe',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject phone registration through register', () => {
        const invalidData = {
          phoneNumber: '+1234567890',
          name: 'John Doe',
          password: 'password123',
          attribution: { utmSource: 'google' },
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject registration with both email and phone', () => {
        const invalidData = {
          email: 'test@example.com',
          phoneNumber: '+1234567890',
          name: 'John Doe',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject registration without email', () => {
        const invalidData = {
          name: 'John Doe',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject registration without password', () => {
        const invalidData = {
          email: 'test@example.com',
          name: 'John Doe',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject invalid email format', () => {
        const invalidData = {
          email: 'invalid-email',
          name: 'John Doe',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject short phone number', () => {
        const invalidData = {
          phoneNumber: '123',
          name: 'John Doe',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject short password', () => {
        const invalidData = {
          email: 'test@example.com',
          name: 'John Doe',
          password: '123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject empty name', () => {
        const invalidData = {
          email: 'test@example.com',
          name: '',
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject too long name', () => {
        const invalidData = {
          email: 'test@example.com',
          name: 'a'.repeat(151),
          password: 'password123',
        };
        const { error } = authSchemas.register.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('login schema', () => {
      it('should validate correct login data', () => {
        const validData = {
          email: 'test@example.com',
          password: 'password123',
          attribution: { latestGclid: 'gclid-123' },
        };
        const { error } = authSchemas.login.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject login without email', () => {
        const invalidData = {
          password: 'password123',
        };
        const { error } = authSchemas.login.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject login without password', () => {
        const invalidData = {
          email: 'test@example.com',
        };
        const { error } = authSchemas.login.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('phoneLoginRequest schema', () => {
      it('should validate phone login request', () => {
        const validData = { phoneNumber: '+1234567890' };
        const { error } = authSchemas.phoneLoginRequest.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject without phone number', () => {
        const { error } = authSchemas.phoneLoginRequest.validate({});
        expect(error).toBeDefined();
      });
    });

    describe('phoneLoginVerify schema', () => {
      it('should validate phone verification', () => {
        const validData = {
          phoneNumber: '+1234567890',
          verificationCode: '123456',
          name: 'John Doe',
          attribution: { utmCampaign: 'spring-launch' },
        };
        const { error } = authSchemas.phoneLoginVerify.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject empty phone verification name', () => {
        const invalidData = {
          phoneNumber: '+1234567890',
          verificationCode: '123456',
          name: '   ',
        };
        const { error } = authSchemas.phoneLoginVerify.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject without verification code', () => {
        const invalidData = { phoneNumber: '+1234567890' };
        const { error } = authSchemas.phoneLoginVerify.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('phoneUpdateVerify schema', () => {
      it('should validate phone update verification', () => {
        const validData = {
          phoneNumber: '+1234567890',
          verificationCode: '123456',
        };
        const { error } = authSchemas.phoneUpdateVerify.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject phone update verification with name', () => {
        const invalidData = {
          phoneNumber: '+1234567890',
          verificationCode: '123456',
          name: 'John Doe',
        };
        const { error } = authSchemas.phoneUpdateVerify.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('socialAuth schema', () => {
      it('should validate social auth with auth token only', () => {
        const validData = { authToken: 'token123' };
        const { error } = authSchemas.socialAuth.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate social auth with name', () => {
        const validData = {
          authToken: 'token123',
          name: 'John Doe',
          attribution: { gclid: 'gclid-123' },
        };
        const { error } = authSchemas.socialAuth.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate social auth with Apple nonce', () => {
        const validData = {
          authToken: 'token123',
          nonce: 'abcdefghijklmnopqrstuvwxyz123456',
        };
        const { error } = authSchemas.socialAuth.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject without auth token', () => {
        const invalidData = { name: 'John Doe' };
        const { error } = authSchemas.socialAuth.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('password reset schemas', () => {
      it('should validate password reset request', () => {
        const validData = { email: 'test@example.com' };
        const { error } = authSchemas.passwordResetRequest.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate password reset confirm', () => {
        const validData = {
          password: 'newpassword123',
        };
        const { error } = authSchemas.passwordResetConfirm.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject short password in reset', () => {
        const invalidData = {
          password: '123',
        };
        const { error } = authSchemas.passwordResetConfirm.validate(invalidData);
        expect(error).toBeDefined();
      });
    });
  });

  describe('userSchemas', () => {
    describe('updateProfile schema', () => {
      it('should validate profile update', () => {
        const validData = {
          name: 'John Doe',
          profilePhotoUrl: 'https://example.com/photo.jpg',
        };
        const { error } = userSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate partial profile update', () => {
        const validData = { name: 'John Doe' };
        const { error } = userSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow clearing profilePhotoUrl', () => {
        const validData = { profilePhotoUrl: null };
        const { error } = userSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow clearing profilePhotoUrl with an empty string', () => {
        const validData = { profilePhotoUrl: '' };
        const { error } = userSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject invalid URI', () => {
        const invalidData = { profilePhotoUrl: 'not-a-url' };
        const { error } = userSchemas.updateProfile.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('pushToken schema', () => {
      it('should validate push token data', () => {
        const validData = {
          token: 'push-token-123',
          deviceIdentifier: 'device-123',
          deviceType: 'IOS',
          deviceName: 'iPhone 12',
        };
        const { error } = userSchemas.pushToken.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate required fields only', () => {
        const validData = {
          token: 'push-token-123',
          deviceType: 'ANDROID',
        };
        const { error } = userSchemas.pushToken.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate APNS VoIP push type', () => {
        const validData = {
          token: 'voip-token-123',
          deviceType: 'IOS',
          pushType: 'APNS_VOIP',
        };
        const { error } = userSchemas.pushToken.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject invalid device type', () => {
        const invalidData = {
          token: 'push-token-123',
          deviceType: 'INVALID',
        };
        const { error } = userSchemas.pushToken.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject invalid push type', () => {
        const invalidData = {
          token: 'push-token-123',
          deviceType: 'IOS',
          pushType: 'BAD_TYPE',
        };
        const { error } = userSchemas.pushToken.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject without token', () => {
        const invalidData = { deviceType: 'IOS' };
        const { error } = userSchemas.pushToken.validate(invalidData);
        expect(error).toBeDefined();
      });
    });
  });

  describe('subscriptionSchemas', () => {
    describe('createStripeSubscription schema', () => {
      it('should validate Stripe subscription creation', () => {
        const validData = {
          planId: 'sub.monthly',
          paymentMethodId: 'pm_test_123',
          requestId: 'subscription-request-123',
        };
        const { error } = subscriptionSchemas.createStripeSubscription.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject empty planId', () => {
        const invalidData = {
          planId: '   ',
          paymentMethodId: 'pm_test_123',
          requestId: 'subscription-request-123',
        };
        const { error } = subscriptionSchemas.createStripeSubscription.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject without requestId', () => {
        const invalidData = {
          planId: 'sub.monthly',
          paymentMethodId: 'pm_test_123',
        };
        const { error } = subscriptionSchemas.createStripeSubscription.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject non-Stripe payment method IDs', () => {
        const invalidData = {
          planId: 'sub.monthly',
          paymentMethodId: 'card_123',
          requestId: 'subscription-request-123',
        };
        const { error } = subscriptionSchemas.createStripeSubscription.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('syncIAP schema', () => {
      it('should validate IAP sync with all platforms', () => {
        const validData = {
          appleSubscriptions: [{
            transactionId: 'apple-txn-current-123',
            originalTransactionId: 'apple-txn-123',
            productId: 'monthly_premium',
            appAccountToken: 'user-123',
          }],
          googleSubscriptions: [{
            purchaseToken: 'google-token-123',
            productId: 'monthly_premium',
            packageName: 'com.example.app',
          }],
          appleProducts: [{
            transactionId: 'apple-product-txn-123',
            originalTransactionId: 'apple-product-123',
            productId: 'premium_pack',
          }],
          googleProducts: [{
            purchaseToken: 'google-product-token',
            productId: 'premium_pack',
            packageName: 'com.example.app',
          }],
          isFullSync: true,
        };
        const { error } = subscriptionSchemas.syncIAP.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate empty IAP sync', () => {
        const validData = {
          appleSubscriptions: [],
          googleSubscriptions: [],
          appleProducts: [],
          googleProducts: [],
        };
        const { error, value } = subscriptionSchemas.syncIAP.validate(validData);
        expect(error).toBeUndefined();
        expect(value.isFullSync).toBe(false);
      });

      it('should allow Apple subscription without originalTransactionId', () => {
        const validData = {
          appleSubscriptions: [{ transactionId: 'txn_123' }],
        };
        const { error } = subscriptionSchemas.syncIAP.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow empty Apple originalTransactionId for restored payloads', () => {
        const validData = {
          appleSubscriptions: [{ transactionId: 'txn_123', originalTransactionId: '' }],
          appleProducts: [{ transactionId: 'txn_456', originalTransactionId: '' }],
        };

        const { error } = subscriptionSchemas.syncIAP.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject Apple subscription without transactionId', () => {
        const invalidData = {
          appleSubscriptions: [{ productId: 'monthly_premium' }],
        };

        const { error } = subscriptionSchemas.syncIAP.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject Google subscription without required fields', () => {
        const invalidData = {
          googleSubscriptions: [{ purchaseToken: 'token' }], // Missing productId and packageName
        };
        const { error } = subscriptionSchemas.syncIAP.validate(invalidData);
        expect(error).toBeDefined();
      });
    });
  });

  describe('productSchemas', () => {
    describe('purchaseWithStripe schema', () => {
      it('should validate Stripe product purchases', () => {
        const validData = {
          productId: 'credits',
          stripeProductId: 'credits',
          paymentMethodId: 'pm_test_123',
          requestId: 'purchase-request-123',
          attribution: { latestGclid: 'gclid-123' },
        };

        const { error } = productSchemas.purchaseWithStripe.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow using the default payment method', () => {
        const validData = {
          productId: 'premium_package',
          stripeProductId: 'premium_package',
          requestId: 'purchase-request-123',
        };

        const { error } = productSchemas.purchaseWithStripe.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject blank product IDs', () => {
        const invalidData = {
          productId: '   ',
          stripeProductId: 'credits',
          paymentMethodId: 'pm_test_123',
          requestId: 'purchase-request-123',
        };

        const { error } = productSchemas.purchaseWithStripe.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject non-Stripe payment method IDs', () => {
        const invalidData = {
          productId: 'credits',
          stripeProductId: 'credits',
          paymentMethodId: 'card_123',
          requestId: 'purchase-request-123',
        };

        const { error } = productSchemas.purchaseWithStripe.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject missing request IDs', () => {
        const invalidData = {
          productId: 'credits',
          stripeProductId: 'credits',
          paymentMethodId: 'pm_test_123',
        };

        const { error } = productSchemas.purchaseWithStripe.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject unknown purchase fields', () => {
        const invalidData = {
          productId: 'credits',
          stripeProductId: 'credits',
          paymentMethodId: 'pm_test_123',
          requestId: 'purchase-request-123',
          extra: true,
        };

        const { error } = productSchemas.purchaseWithStripe.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('finalizeStripePurchase schema', () => {
      it('should validate and trim purchase IDs', () => {
        const { error, value } = productSchemas.finalizeStripePurchase.validate({
          purchaseId: ' purchase123 ',
        });

        expect(error).toBeUndefined();
        expect(value.purchaseId).toBe('purchase123');
      });

      it('should reject blank purchase IDs', () => {
        const { error } = productSchemas.finalizeStripePurchase.validate({
          purchaseId: '   ',
        });

        expect(error).toBeDefined();
      });
    });
  });

  describe('paymentSchemas', () => {
    describe('addPaymentMethod schema', () => {
      it('should validate adding a payment method', () => {
        const validData = {
          paymentMethodId: 'pm_test_123',
          makeDefault: true,
        };

        const { error } = paymentSchemas.addPaymentMethod.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow the legacy isDefault flag', () => {
        const validData = {
          paymentMethodId: 'pm_test_123',
          isDefault: true,
        };

        const { error } = paymentSchemas.addPaymentMethod.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject missing payment method IDs', () => {
        const { error } = paymentSchemas.addPaymentMethod.validate({ makeDefault: true });
        expect(error).toBeDefined();
      });

      it('should reject string boolean flags', () => {
        const invalidData = {
          paymentMethodId: 'pm_test_123',
          makeDefault: 'true',
        };

        const { error } = paymentSchemas.addPaymentMethod.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject unknown payment method fields', () => {
        const invalidData = {
          paymentMethodId: 'pm_test_123',
          makeDefault: false,
          extra: true,
        };

        const { error } = paymentSchemas.addPaymentMethod.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('paymentMethodParams schema', () => {
      it('should validate payment method route params', () => {
        const { error } = paymentSchemas.paymentMethodParams.validate({
          paymentMethodId: '550e8400-e29b-41d4-a716-446655440000',
        });

        expect(error).toBeUndefined();
      });

      it('should reject blank payment method route params', () => {
        const { error } = paymentSchemas.paymentMethodParams.validate({
          paymentMethodId: '   ',
        });

        expect(error).toBeDefined();
      });
    });

    describe('emptyBody schema', () => {
      it('should validate empty bodies', () => {
        const { error } = paymentSchemas.emptyBody.validate({});
        expect(error).toBeUndefined();
      });

      it('should reject unexpected body fields', () => {
        const { error } = paymentSchemas.emptyBody.validate({ unexpected: true });
        expect(error).toBeDefined();
      });
    });
  });

  describe('settingsSchemas', () => {
    describe('updateProfile schema', () => {
      it('should validate settings profile update', () => {
        const validData = {
          name: 'John Doe',
          bio: 'Software developer',
          birthdate: new Date('1990-01-01'),
        };
        const { error } = settingsSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow empty bio', () => {
        const validData = { bio: '' };
        const { error } = settingsSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow null bio', () => {
        const validData = { bio: null };
        const { error } = settingsSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow clearing birthdate', () => {
        const validData = { birthdate: null };
        const { error } = settingsSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should allow clearing birthdate with an empty string', () => {
        const validData = { birthdate: '' };
        const { error } = settingsSchemas.updateProfile.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject future birthdate', () => {
        const invalidData = {
          birthdate: new Date(Date.now() + 86400000), // Tomorrow
        };
        const { error } = settingsSchemas.updateProfile.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject too long bio', () => {
        const invalidData = { bio: 'a'.repeat(501) };
        const { error } = settingsSchemas.updateProfile.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('email update schemas', () => {
      it('should validate email update request', () => {
        const validData = { newEmail: 'new@example.com' };
        const { error } = settingsSchemas.requestEmailUpdate.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate email update verification', () => {
        const validData = { token: '550e8400-e29b-41d4-a716-446655440000' };
        const { error } = settingsSchemas.verifyEmailUpdate.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject invalid email format', () => {
        const invalidData = { newEmail: 'invalid-email' };
        const { error } = settingsSchemas.requestEmailUpdate.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject invalid UUID token', () => {
        const invalidData = { token: 'not-a-uuid' };
        const { error } = settingsSchemas.verifyEmailUpdate.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('connectSocial schema', () => {
      it('should validate social connection', () => {
        const validData = {
          provider: 'google',
          authToken: 'social-auth-token',
        };
        const { error } = settingsSchemas.connectSocial.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject invalid provider', () => {
        const invalidData = {
          provider: 'twitter',
          authToken: 'social-auth-token',
        };
        const { error } = settingsSchemas.connectSocial.validate(invalidData);
        expect(error).toBeDefined();
      });
    });

    describe('supportRequest schema', () => {
      it('validates trimmed content and treats blank optional email as absent', () => {
        expect(supportRequestSchema.validate({
          title: '  X  ', description: ' 0123456789 ', email: '  ',
        })).toEqual({ value: { title: 'X', description: '0123456789' } });
        expect(supportRequestSchema.validate({
          title: '  ', description: ' 0123456789 ',
        }).error).toBeDefined();
        expect(supportRequestSchema.validate({
          title: 'X', description: ' 123456789 ',
        }).error).toBeDefined();
      });

      it('should validate support request', () => {
        const validData = {
          title: 'Bug Report',
          email: 'user@example.com',
          description: 'This is a detailed description of the issue I am experiencing.',
          isBugReport: true,
        };
        const { error } = supportRequestSchema.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should validate support request without optional fields', () => {
        const validData = {
          title: 'Feature Request',
          description: 'This is a detailed description of the feature I would like.',
        };
        const { error } = supportRequestSchema.validate(validData);
        expect(error).toBeUndefined();
      });

      it('should reject short description', () => {
        const invalidData = {
          title: 'Issue',
          description: 'Too short',
        };
        const { error } = supportRequestSchema.validate(invalidData);
        expect(error).toBeDefined();
      });

      it('should reject too long title', () => {
        const invalidData = {
          title: 'a'.repeat(201),
          description: 'Valid description that is long enough.',
        };
        const { error } = supportRequestSchema.validate(invalidData);
        expect(error).toBeDefined();
      });
    });
  });
});
