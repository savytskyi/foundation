import { GooglePubSubService } from '../../../services/webhookHandlers/googlePubSubService';
import { GoogleWebhookHandler } from '../../../services/webhookHandlers/googleWebhookHandlers';
import { PubSub } from '@google-cloud/pubsub';
import * as path from 'path';

jest.mock('@google-cloud/pubsub');
jest.mock('../../../services/webhookHandlers/googleWebhookHandlers');

const MockedPubSub = PubSub as jest.MockedClass<typeof PubSub>;
const MockedGoogleWebhookHandler = GoogleWebhookHandler as jest.MockedClass<typeof GoogleWebhookHandler>;

describe('GooglePubSubService', () => {
  let googlePubSubService: GooglePubSubService;
  let mockPubSub: jest.Mocked<PubSub>;
  let mockHandler: jest.Mocked<GoogleWebhookHandler>;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    // Set up environment variables
    process.env.GOOGLE_CLOUD_PROJECT_ID = 'test-project';
    process.env.GOOGLE_PUBSUB_SUBSCRIPTION_ID = 'test-subscription';
    process.env.GOOGLE_SERVICE_ACCOUNT_PATH = '/path/to/service-account.json';
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

    mockPubSub = {
      subscription: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    } as any;

    mockHandler = {
      handleNotification: jest.fn(),
    } as any;

    MockedPubSub.mockImplementation(() => mockPubSub);
    MockedGoogleWebhookHandler.mockImplementation(() => mockHandler);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();

    // Clean up environment variables
    delete process.env.GOOGLE_CLOUD_PROJECT_ID;
    delete process.env.GOOGLE_PUBSUB_SUBSCRIPTION_ID;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  });

  describe('constructor and initialization', () => {
    it('should initialize Google Pub/Sub when environment variables are set', () => {
      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'test-project',
        keyFilename: '/path/to/service-account.json',
      });
      expect(consoleLogSpy).toHaveBeenCalledWith('Google Pub/Sub initialized');
    });

    it('should resolve relative service account paths', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'relative/service-account.json';

      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'test-project',
        keyFilename: path.resolve(process.cwd(), 'relative/service-account.json'),
      });
    });

    it('should initialize clients from GOOGLE_SERVICE_ACCOUNT_JSON', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'test@example.com',
        private_key: 'private-key',
      });

      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'test-project',
        credentials: {
          client_email: 'test@example.com',
          private_key: 'private-key',
        },
      });
    });

    it('should initialize clients from camelCase GOOGLE_SERVICE_ACCOUNT_JSON', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        clientEmail: 'camel@example.com',
        privateKey: 'line1\\nline2',
      });

      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'test-project',
        credentials: {
          client_email: 'camel@example.com',
          private_key: 'line1\nline2',
        },
      });
    });

    it('should use project_id from GOOGLE_SERVICE_ACCOUNT_JSON when env project id is missing', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      delete process.env.GOOGLE_CLOUD_PROJECT_ID;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'test@example.com',
        private_key: 'private-key',
        project_id: 'json-project',
      });

      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'json-project',
        credentials: {
          client_email: 'test@example.com',
          private_key: 'private-key',
        },
      });
    });

    it('should skip JSON credentials and fall back to service account path when JSON is invalid', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{bad-json';

      googlePubSubService = new GooglePubSubService();

      expect(MockedPubSub).toHaveBeenCalledWith({
        projectId: 'test-project',
        keyFilename: '/path/to/service-account.json',
      });
    });

    it('should warn and skip initialization when JSON is invalid and no path is available', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{bad-json';

      googlePubSubService = new GooglePubSubService();

      expect(consoleWarnSpy).toHaveBeenCalledWith("Google Pub/Sub not configured. Real-time notifications won't work.");
      expect(MockedPubSub).not.toHaveBeenCalled();
    });

    it('should warn when environment variables are not configured', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      delete process.env.GOOGLE_CLOUD_PROJECT_ID;

      googlePubSubService = new GooglePubSubService();

      expect(consoleWarnSpy).toHaveBeenCalledWith("Google Pub/Sub not configured. Real-time notifications won't work.");
    });

    it('should handle initialization errors', () => {
      MockedPubSub.mockImplementation(() => {
        throw new Error('Initialization error');
      });

      googlePubSubService = new GooglePubSubService();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error initializing Google Pub/Sub:', expect.any(Error));
    });

  });

  describe('startListening', () => {
    beforeEach(() => {
      googlePubSubService = new GooglePubSubService();
    });

    it('should return null when not configured', async () => {
      // Create service without proper configuration
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      const unconfiguredService = new GooglePubSubService();

      const result = await unconfiguredService.startListening();

      expect(result).toBeNull();
      expect(consoleErrorSpy).not.toHaveBeenCalled(); // Optional: index.ts reports it as a warning.
    });

    it('should set up message handlers for streaming', async () => {
      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);

      const result = await googlePubSubService.startListening();

      expect(result).toBe(mockSubscription);
      expect(mockPubSub.subscription).toHaveBeenCalledWith('test-subscription');
      expect(mockSubscription.on).toHaveBeenCalledWith('message', expect.any(Function));
      expect(mockSubscription.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(consoleLogSpy).toHaveBeenCalledWith('Listening for messages on test-subscription');
    });

    it('should handle subscription error events', async () => {
      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);

      await googlePubSubService.startListening();

      const errorHandler = mockSubscription.on.mock.calls.find(call => call[0] === 'error')?.[1];
      expect(errorHandler).toBeDefined();

      const error = new Error('Subscription error');
      errorHandler(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Pub/Sub subscription error:', error);
    });

    it('should handle streaming message processing', async () => {
      const mockMessage = {
        data: Buffer.from(JSON.stringify({
          subscriptionNotification: {
            notificationType: 2,
          },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);
      mockHandler.handleNotification.mockResolvedValue(true);

      await googlePubSubService.startListening();

      // Get the message handler that was registered
      const messageHandler = mockSubscription.on.mock.calls.find(call => call[0] === 'message')?.[1];
      expect(messageHandler).toBeDefined();

      // Simulate message handling
      await messageHandler(mockMessage);

      expect(mockMessage.ack).toHaveBeenCalled();
      expect(mockMessage.nack).not.toHaveBeenCalled();
    });

    it('should nack message when processing returns false', async () => {
      const mockMessage = {
        data: Buffer.from(JSON.stringify({
          subscriptionNotification: {
            notificationType: 2,
          },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);
      mockHandler.handleNotification.mockResolvedValue(false);

      await googlePubSubService.startListening();

      const messageHandler = mockSubscription.on.mock.calls.find(call => call[0] === 'message')?.[1];
      await messageHandler(mockMessage);

      expect(mockMessage.nack).toHaveBeenCalled();
      expect(mockMessage.ack).not.toHaveBeenCalled();
    });

    it('should handle streaming message processing errors', async () => {
      const mockMessage = {
        data: Buffer.from(JSON.stringify({
          subscriptionNotification: {
            notificationType: 2,
          },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);

      // Make the handler throw an error
      mockHandler.handleNotification.mockRejectedValue(new Error('Handler error'));

      await googlePubSubService.startListening();

      // Get the message handler that was registered
      const messageHandler = mockSubscription.on.mock.calls.find(call => call[0] === 'message')?.[1];

      // Simulate message handling with error
      await messageHandler(mockMessage);

      expect(mockMessage.nack).toHaveBeenCalled();
      expect(mockMessage.ack).not.toHaveBeenCalled();
    });

    it('should call callback when provided and processing succeeds', async () => {
      const mockCallback = jest.fn();
      const mockMessage = {
        data: Buffer.from(JSON.stringify({
          subscriptionNotification: {
            notificationType: 2,
          },
        })),
        ack: jest.fn(),
        nack: jest.fn(),
      };

      const mockSubscription = {
        on: jest.fn(),
      };

      mockPubSub.subscription.mockReturnValue(mockSubscription as any);
      mockHandler.handleNotification.mockResolvedValue(true);

      await googlePubSubService.startListening(mockCallback);

      // Get the message handler
      const messageHandler = mockSubscription.on.mock.calls.find(call => call[0] === 'message')?.[1];

      // Simulate message handling
      await messageHandler(mockMessage);

      expect(mockCallback).toHaveBeenCalledWith(mockMessage);
    });
  });

  describe('processMessage', () => {
    beforeEach(() => {
      googlePubSubService = new GooglePubSubService();
    });

    it('should process high-level message with JSON data', async () => {
      const notificationData = {
        subscriptionNotification: {
          notificationType: 2,
        },
      };

      const mockMessage = {
        data: Buffer.from(JSON.stringify(notificationData)),
      };

      mockHandler.handleNotification.mockResolvedValue(true);

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(mockHandler.handleNotification).toHaveBeenCalledWith(notificationData);
    });

    it('should process high-level message with the message ID when present', async () => {
      const notificationData = {
        subscriptionNotification: {
          notificationType: 2,
        },
      };

      const mockMessage = {
        id: 'high-msg-123',
        data: Buffer.from(JSON.stringify(notificationData)),
      };

      mockHandler.handleNotification.mockResolvedValue(true);

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(mockHandler.handleNotification).toHaveBeenCalledWith(notificationData, 'high-msg-123');
    });

    it('should process high-level message with base64 data', async () => {
      const notificationData = {
        subscriptionNotification: {
          notificationType: 2,
        },
      };

      const mockMessage = {
        data: Buffer.from(JSON.stringify(notificationData)).toString('base64'),
      };

      mockHandler.handleNotification.mockResolvedValue(true);

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(mockHandler.handleNotification).toHaveBeenCalledWith(notificationData);
    });

    it('should ignore high-level test payload messages', async () => {
      const mockMessage = {
        data: Buffer.from('"test"'),
      };

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(mockHandler.handleNotification).not.toHaveBeenCalled();
    });

    it('ignores the test notification of the Play Console', async () => {
      const result = await (googlePubSubService as any).processMessage({ data: Buffer.from('{"test":true}') });

      expect(result).toBe(true);
      expect(mockHandler.handleNotification).not.toHaveBeenCalled();
    });

    it('should ignore plain high-level test payload messages', async () => {
      const mockMessage = {
        data: Buffer.from('test'),
      };

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(consoleWarnSpy).toHaveBeenCalledWith('Ignoring Pub/Sub test payload');
      expect(mockHandler.handleNotification).not.toHaveBeenCalled();
    });

    it('should ignore base64 encoded plain high-level test payload messages', async () => {
      const mockMessage = {
        data: Buffer.from('test').toString('base64'),
      };

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(true);
      expect(consoleWarnSpy).toHaveBeenCalledWith('Ignoring Pub/Sub test payload');
      expect(mockHandler.handleNotification).not.toHaveBeenCalled();
    });

    it('should handle invalid data in high-level message', async () => {
      const mockMessage = {
        data: Buffer.from('invalid json'),
      };

      const result = await (googlePubSubService as any).processMessage(mockMessage);

      expect(result).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to parse Pub/Sub message data:', expect.any(Object));
    });
  });

  describe('close', () => {
    beforeEach(() => {
      googlePubSubService = new GooglePubSubService();
    });

    it('closes the client', async () => {
      await googlePubSubService.close();

      expect(mockPubSub.close).toHaveBeenCalledTimes(1);
      expect(consoleLogSpy).toHaveBeenCalledWith('Google Pub/Sub client closed');
    });

    it('does not let a failing client stop the shutdown', async () => {
      mockPubSub.close.mockRejectedValue(new Error('offline') as never);

      await expect(googlePubSubService.close()).resolves.toBeUndefined();
      expect(consoleWarnSpy).toHaveBeenCalledWith('Google Pub/Sub client did not close cleanly:', expect.any(Error));
    });

    it('does nothing when not configured', async () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;

      await new GooglePubSubService().close();

      expect(mockPubSub.close).not.toHaveBeenCalled();
    });
  });
});
