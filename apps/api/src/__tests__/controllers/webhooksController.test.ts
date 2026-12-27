import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import { handleStripeWebhook, handleAppleWebhook, handleLiveKitWebhook } from '../../controllers/webhooksController';
import { BadRequestError, ServiceUnavailableError } from '../../lib/errors';

// Mock external services and dependencies
jest.mock('../../services/stripeService');
jest.mock('../../services/webhookHandlers/stripeWebhookHandlers');
jest.mock('../../services/webhookHandlers/appleWebhookHandlers');
jest.mock('../../services/callService');
jest.mock('livekit-server-sdk');

import { StripeService } from '../../services/stripeService';
import { StripeWebhookHandler } from '../../services/webhookHandlers/stripeWebhookHandlers';
import { AppleWebhookHandler } from '../../services/webhookHandlers/appleWebhookHandlers';
import { CallService } from '../../services/callService';
import { WebhookReceiver } from 'livekit-server-sdk';

const mockStripeService = StripeService as jest.MockedClass<typeof StripeService>;
const mockStripeWebhookHandler = StripeWebhookHandler as jest.MockedClass<typeof StripeWebhookHandler>;
const mockAppleWebhookHandler = AppleWebhookHandler as jest.MockedClass<typeof AppleWebhookHandler>;
const mockCallService = CallService as jest.MockedClass<typeof CallService>;
const mockWebhookReceiver = WebhookReceiver as jest.MockedClass<typeof WebhookReceiver>;

describe('Webhooks Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let mockReceiverInstance: any;
  let mockCallServiceInstance: any;

  beforeEach(() => {
    mockReq = {
      headers: {},
      body: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    // Mock console methods to prevent output noise during tests
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();

    // Set up environment variables
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test123';
    process.env.LIVEKIT_API_KEY = 'livekit-key';
    process.env.LIVEKIT_API_SECRET = 'livekit-secret';

    mockReceiverInstance = {
      receive: jest.fn(),
    };
    mockWebhookReceiver.mockImplementation(() => mockReceiverInstance);

    mockCallServiceInstance = {
      handleLiveKitWebhook: jest.fn(),
    };
    mockCallService.mockImplementation(() => mockCallServiceInstance);
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
  });

  describe('handleStripeWebhook', () => {
    let mockStripeServiceInstance: any;
    let mockStripeHandlerInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        constructWebhookEvent: jest.fn(),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);

      mockStripeHandlerInstance = {
        handleEvent: jest.fn(),
      };
      mockStripeWebhookHandler.mockImplementation(() => mockStripeHandlerInstance);
    });

    it('should handle Stripe webhook successfully', async () => {
      const mockEvent = {
        id: 'evt_123',
        type: 'customer.subscription.created',
        data: { object: { id: 'sub_123' } },
      };

      mockReq.headers = { 'stripe-signature': 'stripe_signature' };
      mockReq.body = 'webhook_payload';

      mockStripeServiceInstance.constructWebhookEvent.mockResolvedValue(mockEvent);
      mockStripeHandlerInstance.handleEvent.mockResolvedValue(true);

      await handleStripeWebhook(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.constructWebhookEvent).toHaveBeenCalledWith(
        'webhook_payload',
        'stripe_signature',
        'whsec_test123'
      );
      expect(mockStripeHandlerInstance.handleEvent).toHaveBeenCalledWith(mockEvent);
      expect(consoleLogSpy).toHaveBeenCalledWith('Received Stripe webhook: customer.subscription.created');
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({ received: true });
    });

    it('asks Stripe to retry (503) when a genuine event cannot be processed', async () => {
      const mockEvent = {
        id: 'evt_123',
        type: 'payment_intent.succeeded',
        data: { object: { id: 'pi_123' } },
      };

      mockReq.headers = { 'stripe-signature': 'stripe_signature' };
      mockReq.body = 'webhook_payload';

      mockStripeServiceInstance.constructWebhookEvent.mockResolvedValue(mockEvent);
      mockStripeHandlerInstance.handleEvent.mockResolvedValue(false);

      const attempt = handleStripeWebhook(mockReq as Request, mockRes as Response);

      await expect(attempt).rejects.toThrow(ServiceUnavailableError);
      await expect(attempt).rejects.toThrow('Webhook handling failed');
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should throw error when webhook secret not configured', async () => {
      delete process.env.STRIPE_WEBHOOK_SECRET;
      mockReq.headers = { 'stripe-signature': 'stripe_signature' };

      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Stripe webhook secret not configured');
    });

    it('should throw error when Stripe signature is missing', async () => {
      mockReq.headers = {};

      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Missing Stripe signature');
    });

    it('should handle signature validation errors', async () => {
      mockReq.headers = { 'stripe-signature': 'invalid_signature' };
      mockReq.body = 'webhook_payload';

      const signatureError = new Error('No signatures found matching the expected signature for payload');
      mockStripeServiceInstance.constructWebhookEvent.mockRejectedValue(signatureError);

      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid Stripe signature');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Stripe webhook error:', signatureError);
    });

    it('should handle general webhook processing errors', async () => {
      mockReq.headers = { 'stripe-signature': 'stripe_signature' };
      mockReq.body = 'webhook_payload';

      const processingError = new Error('Webhook processing failed');
      mockStripeServiceInstance.constructWebhookEvent.mockRejectedValue(processingError);

      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleStripeWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Stripe webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Stripe webhook error:', processingError);
    });

    it('should handle different webhook event types', async () => {
      const testCases = [
        'invoice.payment_succeeded',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'payment_method.attached',
        'setup_intent.succeeded',
      ];

      for (const eventType of testCases) {
        const mockEvent = {
          id: `evt_${Math.random()}`,
          type: eventType,
          data: { object: { id: `obj_${Math.random()}` } },
        };

        mockReq.headers = { 'stripe-signature': 'stripe_signature' };
        mockReq.body = 'webhook_payload';

        mockStripeServiceInstance.constructWebhookEvent.mockResolvedValue(mockEvent);
        mockStripeHandlerInstance.handleEvent.mockResolvedValue(true);

        await handleStripeWebhook(mockReq as Request, mockRes as Response);

        expect(consoleLogSpy).toHaveBeenCalledWith(`Received Stripe webhook: ${eventType}`);
        expect(mockRes.status).toHaveBeenCalledWith(200);

        jest.clearAllMocks();
      }
    });
  });

  describe('handleAppleWebhook', () => {
    let mockAppleHandlerInstance: any;

    beforeEach(() => {
      mockAppleHandlerInstance = {
        handleNotification: jest.fn(),
      };
      mockAppleWebhookHandler.mockImplementation(() => mockAppleHandlerInstance);
    });

    it('should handle Apple webhook successfully', async () => {
      const mockPayload = {
        signedPayload: 'signed_payload_data',
        notificationType: 'SUBSCRIBED',
      };

      mockReq.body = mockPayload;
      mockAppleHandlerInstance.handleNotification.mockResolvedValue(true);

      await handleAppleWebhook(mockReq as Request, mockRes as Response);

      expect(mockAppleHandlerInstance.handleNotification).toHaveBeenCalledWith(mockPayload);
      expect(consoleLogSpy).toHaveBeenCalledWith('Received Apple App Store notification');
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({ received: true });
    });

    it('refuses (400) a notification that the handler does not accept', async () => {
      const mockPayload = {
        signedPayload: 'signed_payload_data',
        notificationType: 'EXPIRED',
      };

      mockReq.body = mockPayload;
      mockAppleHandlerInstance.handleNotification.mockResolvedValue(false);

      const attempt = handleAppleWebhook(mockReq as Request, mockRes as Response);

      await expect(attempt).rejects.toThrow(BadRequestError);
      await expect(attempt).rejects.toThrow('Apple webhook handling failed');
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should throw error when signedPayload is missing', async () => {
      mockReq.body = { notificationType: 'SUBSCRIBED' };

      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Apple webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple webhook error:', expect.any(Error));
    });

    it('should throw error when body is empty', async () => {
      mockReq.body = {};

      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Apple webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple webhook error:', expect.any(Error));
    });

    it('should handle Apple webhook processing errors', async () => {
      const mockPayload = {
        signedPayload: 'signed_payload_data',
        notificationType: 'SUBSCRIBED',
      };

      mockReq.body = mockPayload;

      const processingError = new Error('Apple notification processing failed');
      mockAppleHandlerInstance.handleNotification.mockRejectedValue(processingError);

      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(ServiceUnavailableError);
      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Apple webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple webhook error:', processingError);
    });

    it('should handle different Apple notification types', async () => {
      const testCases = [
        'INITIAL_BUY',
        'CANCEL',
        'RENEWAL',
        'INTERACTIVE_RENEWAL',
        'DID_CHANGE_RENEWAL_PREF',
        'DID_CHANGE_RENEWAL_STATUS',
        'OFFER_REDEEMED',
        'REVOKE',
        'PRICE_INCREASE',
        'REFUND',
        'CONSUMPTION_REQUEST',
      ];

      for (const notificationType of testCases) {
        const mockPayload = {
          signedPayload: 'signed_payload_data',
          notificationType,
        };

        mockReq.body = mockPayload;
        mockAppleHandlerInstance.handleNotification.mockResolvedValue(true);

        await handleAppleWebhook(mockReq as Request, mockRes as Response);

        expect(mockAppleHandlerInstance.handleNotification).toHaveBeenCalledWith(mockPayload);
        expect(consoleLogSpy).toHaveBeenCalledWith('Received Apple App Store notification');
        expect(mockRes.status).toHaveBeenCalledWith(200);

        jest.clearAllMocks();
      }
    });

    it('should handle malformed Apple webhook payload', async () => {
      mockReq.body = 'malformed_payload';

      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Apple webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple webhook error:', expect.any(Error));
    });

    it('should handle null Apple webhook payload', async () => {
      mockReq.body = null;

      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(handleAppleWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Apple webhook processing failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith('Apple webhook error:', expect.any(Error));
    });
  });

  describe('handleLiveKitWebhook', () => {
    it('should throw error when LiveKit is not configured', async () => {
      delete process.env.LIVEKIT_API_KEY;
      delete process.env.LIVEKIT_API_SECRET;

      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        BadRequestError
      );
      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        'LiveKit not configured'
      );
    });

    it('should throw error when LiveKit authorization header is missing', async () => {
      mockReq.headers = {};

      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        BadRequestError
      );
      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        'Missing LiveKit authorization'
      );
    });

    it('should handle LiveKit webhook successfully', async () => {
      mockReq.headers = { authorization: 'Bearer test' };
      mockReq.body = Buffer.from('{"event":"participant_joined"}');

      const event = { event: 'participant_joined', room: { name: 'call-1' } };
      mockReceiverInstance.receive.mockReturnValue(event);

      await handleLiveKitWebhook(mockReq as Request, mockRes as Response);

      expect(mockWebhookReceiver).toHaveBeenCalledWith('livekit-key', 'livekit-secret');
      expect(mockReceiverInstance.receive).toHaveBeenCalledWith(
        '{"event":"participant_joined"}',
        'Bearer test'
      );
      expect(mockCallServiceInstance.handleLiveKitWebhook).toHaveBeenCalledWith(event);
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({ received: true });
    });

    it('should stringify non-buffer payloads before verifying', async () => {
      mockReq.headers = { authorization: 'Bearer test' };
      mockReq.body = { event: 'participant_left' };

      const event = { event: 'participant_left', room: { name: 'call-2' } };
      mockReceiverInstance.receive.mockReturnValue(event);

      await handleLiveKitWebhook(mockReq as Request, mockRes as Response);

      expect(mockReceiverInstance.receive).toHaveBeenCalledWith(
        JSON.stringify({ event: 'participant_left' }),
        'Bearer test'
      );
      expect(mockCallServiceInstance.handleLiveKitWebhook).toHaveBeenCalledWith(event);
      expect(mockRes.status).toHaveBeenCalledWith(200);
    });

    it('should default to an empty object when payload is missing', async () => {
      mockReq.headers = { authorization: 'Bearer test' };
      mockReq.body = undefined;

      const event = { event: 'room_started', room: { name: 'call-3' } };
      mockReceiverInstance.receive.mockReturnValue(event);

      await handleLiveKitWebhook(mockReq as Request, mockRes as Response);

      expect(mockReceiverInstance.receive).toHaveBeenCalledWith('{}', 'Bearer test');
      expect(mockCallServiceInstance.handleLiveKitWebhook).toHaveBeenCalledWith(event);
    });

    it('should throw error when LiveKit receiver fails', async () => {
      mockReq.headers = { authorization: 'Bearer test' };
      mockReq.body = Buffer.from('{}');

      const receiverError = new Error('invalid signature');
      mockReceiverInstance.receive.mockImplementation(() => {
        throw receiverError;
      });

      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        BadRequestError
      );
      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response)).rejects.toThrow(
        'LiveKit webhook processing failed'
      );

      expect(consoleErrorSpy).toHaveBeenCalledWith('LiveKit webhook error:', receiverError);
    });

    it('asks LiveKit to retry (503) when a genuine event cannot be processed', async () => {
      const processingError = new Error('database down');
      mockReq.headers = { authorization: 'Bearer test' };
      mockReq.body = Buffer.from('{}');
      mockReceiverInstance.receive.mockReturnValue({ event: 'room_finished', room: { name: 'call-1' } });
      mockCallServiceInstance.handleLiveKitWebhook.mockRejectedValue(processingError);

      await expect(handleLiveKitWebhook(mockReq as Request, mockRes as Response))
        .rejects.toThrow(ServiceUnavailableError);
      expect(consoleErrorSpy).toHaveBeenCalledWith('LiveKit webhook error:', processingError);
    });
  });
});
