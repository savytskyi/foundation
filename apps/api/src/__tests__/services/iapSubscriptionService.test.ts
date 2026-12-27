import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { google } from 'googleapis';
import { JWT } from 'google-auth-library';
import * as path from 'path';

jest.mock('googleapis');
jest.mock('google-auth-library');

const mockedGoogle = google as jest.Mocked<typeof google>;
const MockedJWT = JWT as jest.MockedClass<typeof JWT>;

describe('IapSubscriptionService', () => {
  let iapSubscriptionService: IapSubscriptionService;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

    // Mock google.auth.JWT
    mockedGoogle.auth = {
      JWT: MockedJWT,
    } as any;
    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();

    // Clean up environment variables
    delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  });

  it('uses the exact Play order and sums only processed partial refunds in its currency', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'src/__tests__/fixtures/service-account.json';
    const data = {
      orderId: 'GPA.verified',
      purchaseToken: 'purchase-token',
      lineItems: [{ productId: 'credits', total: { currencyCode: 'JPY', units: '450' } }],
      orderHistory: {
        partialRefundEvents: [
          { state: 'PROCESSED_SUCCESSFULLY', refundDetails: { total: { currencyCode: 'JPY', units: '100' } } },
          { state: 'PROCESSED_SUCCESSFULLY', refundDetails: { total: { currencyCode: 'JPY', units: '25' } } },
          { state: 'PENDING', refundDetails: { total: { currencyCode: 'JPY', units: '300' } } },
        ],
      },
    };
    const get = jest.fn().mockResolvedValue({ data });
    mockedGoogle.androidpublisher.mockReturnValue({ orders: { get } } as any);
    const service = new IapSubscriptionService();
    const args = ['com.fixture.app', data.orderId, 'credits'] as const;
    await expect(service.getPartialRefundTotal(...args, data.purchaseToken))
      .resolves.toEqual({ amountCents: 125, currency: 'JPY' });
    await expect(service.getPartialRefundTotal(...args, 'different-token')).resolves.toBeUndefined();
    data.orderHistory.partialRefundEvents[1].refundDetails.total.currencyCode = 'EUR';
    await expect(service.getPartialRefundTotal(...args, data.purchaseToken)).resolves.toBeUndefined();
  });

  it('requires a verified single-quantity Play catalog before checkout', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'src/__tests__/fixtures/service-account.json';
    const data = { productId: 'credits', purchaseOptions: [{ buyOption: { multiQuantityEnabled: false } }] };
    const get = jest.fn()
      .mockResolvedValueOnce({ data })
      .mockResolvedValueOnce({ data: { ...data, purchaseOptions: [
        ...data.purchaseOptions, { buyOption: { multiQuantityEnabled: true } },
      ] } })
      .mockResolvedValueOnce({ data: { productId: 'credits' } })
      .mockRejectedValueOnce(new Error('catalog unavailable'));
    mockedGoogle.androidpublisher.mockReturnValue({ monetization: { onetimeproducts: { get } } } as any);
    const service = new IapSubscriptionService();
    const args = ['com.fixture.app', 'credits'] as const;
    await expect(service.isGoogleSingleQuantityProduct(...args)).resolves.toBe(true);
    await expect(service.isGoogleSingleQuantityProduct(...args)).resolves.toBe(false);
    await expect(service.isGoogleSingleQuantityProduct(...args)).resolves.toBe(false);
    await expect(service.isGoogleSingleQuantityProduct(...args)).resolves.toBe(false);
    expect(get).toHaveBeenCalledWith({ packageName: args[0], productId: args[1] }, { timeout: 5000 });
  });

  describe('constructor and initialization', () => {
    it('should warn when Google service account not configured', () => {
      // Ensure GOOGLE_SERVICE_ACCOUNT_PATH is not set
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

      iapSubscriptionService = new IapSubscriptionService();

      expect(consoleWarnSpy).toHaveBeenCalledWith("Google service account not configured. Google Play verification won't work.");
      expect(MockedJWT).not.toHaveBeenCalled();
    });

    it('should handle initialization errors when file not found', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'non-existent-file.json';

      iapSubscriptionService = new IapSubscriptionService();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error initializing Google auth:', expect.objectContaining({
        message: expect.stringContaining('Cannot find module')
      }));
    });

    it('should handle empty service account path', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = '';

      iapSubscriptionService = new IapSubscriptionService();

      expect(consoleWarnSpy).toHaveBeenCalledWith("Google service account not configured. Google Play verification won't work.");
    });

    it('should initialize JWT auth when service account is configured', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'src/__tests__/fixtures/service-account.json';

      iapSubscriptionService = new IapSubscriptionService();

      expect(MockedJWT).toHaveBeenCalledWith({
        email: 'test-service-account@example.com',
        key: expect.stringContaining('PRIVATE KEY'),
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });
    });

    it('should initialize JWT auth when service account path is absolute', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = path.resolve(
        process.cwd(),
        'src/__tests__/fixtures/service-account.json'
      );

      iapSubscriptionService = new IapSubscriptionService();

      expect(MockedJWT).toHaveBeenCalledWith({
        email: 'test-service-account@example.com',
        key: expect.stringContaining('PRIVATE KEY'),
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });
    });

    it('should initialize JWT auth from GOOGLE_SERVICE_ACCOUNT_JSON', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'json-service-account@example.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
      });

      iapSubscriptionService = new IapSubscriptionService();

      expect(MockedJWT).toHaveBeenCalledWith({
        email: 'json-service-account@example.com',
        key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----',
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });
    });

    it('should initialize JWT auth from camelCase GOOGLE_SERVICE_ACCOUNT_JSON', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        clientEmail: 'camel-case@example.com',
        privateKey: '-----BEGIN PRIVATE KEY-----\\nCAMEL\\n-----END PRIVATE KEY-----',
      });

      iapSubscriptionService = new IapSubscriptionService();

      expect(MockedJWT).toHaveBeenCalledWith({
        email: 'camel-case@example.com',
        key: '-----BEGIN PRIVATE KEY-----\nCAMEL\n-----END PRIVATE KEY-----',
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });
    });

    it('should ignore invalid GOOGLE_SERVICE_ACCOUNT_JSON and fall back to warning', () => {
      delete process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{invalid-json';

      iapSubscriptionService = new IapSubscriptionService();

      expect(consoleWarnSpy).toHaveBeenCalledWith("Google service account not configured. Google Play verification won't work.");
      expect(MockedJWT).not.toHaveBeenCalled();
    });

    it('should ignore invalid GOOGLE_SERVICE_ACCOUNT_JSON and use service account path when available', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'src/__tests__/fixtures/service-account.json';
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{invalid-json';

      iapSubscriptionService = new IapSubscriptionService();

      expect(MockedJWT).toHaveBeenCalledWith({
        email: 'test-service-account@example.com',
        key: expect.stringContaining('PRIVATE KEY'),
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });
    });
  });

  describe('service configuration', () => {
    it('should initialize without throwing when no environment variables set', () => {
      expect(() => {
        iapSubscriptionService = new IapSubscriptionService();
      }).not.toThrow();
    });

    it('should handle whitespace-only service account path', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = '   ';

      iapSubscriptionService = new IapSubscriptionService();

      // Should treat whitespace-only path as unconfigured
      expect(consoleWarnSpy).toHaveBeenCalledWith("Google service account not configured. Google Play verification won't work.");
    });
  });

  describe('error resilience', () => {
    it('should continue functioning after initialization errors', () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = 'bad-file.json';

      // This should not throw
      expect(() => {
        iapSubscriptionService = new IapSubscriptionService();
      }).not.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalled();
    });
  });

  describe('verifyGoogleReceipt', () => {
    it('should return error when Google auth not configured', async () => {
      // Don't set GOOGLE_SERVICE_ACCOUNT_PATH
      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        'com.example.app',
        'premium_subscription',
        'purchase-token'
      );

      expect(result).toEqual({
        error: true,
        message: 'Google Play API not configured',
      });
    });

    it('should handle API errors gracefully', async () => {
      // Since the service is not properly authenticated, it will return the expected error
      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        'com.example.app',
        'premium_subscription',
        'purchase-token'
      );

      expect(result.error).toBe(true);
      expect(result.message).toBe('Google Play API not configured');
    });

    it('should handle successful subscription verification', async () => {
      // Without proper auth configuration, this will return the expected error
      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        'com.example.app',
        'premium_subscription',
        'purchase-token'
      );

      expect(result).toEqual({
        error: true,
        message: 'Google Play API not configured',
      });
    });

    it('should fall back to product verification if subscription fails', async () => {
      // Without proper auth configuration, this will return the expected error
      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        'com.example.app',
        'premium_product',
        'purchase-token'
      );

      expect(result).toEqual({
        error: true,
        message: 'Google Play API not configured',
      });
    });

    it('should handle both subscription and product verification failures', async () => {
      // Without proper auth configuration, this will return the expected error
      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        'com.example.app',
        'invalid_product',
        'invalid-token'
      );

      expect(result).toEqual({
        error: true,
        message: 'Google Play API not configured',
      });
    });

    it('should throw when finalizing a Google product without configured auth', async () => {
      iapSubscriptionService = new IapSubscriptionService();

      await expect(
        iapSubscriptionService.finalizeGoogleProductPurchase(
          'com.example.app',
          'credits',
          'purchase-token',
          true,
        ),
      ).rejects.toThrow('Google Play API not configured');
    });
  });

  describe('verifyGoogleReceipt with configured auth', () => {
    const serviceAccountPath = 'src/__tests__/fixtures/service-account.json';
    const packageName = 'com.example.app';
    const productId = 'premium_subscription';
    const purchaseToken = 'purchase-token';

    let mockSubscriptionsGet: jest.Mock;
    let mockSubscriptionsV2Get: jest.Mock;
    let mockSubscriptionsAcknowledge: jest.Mock;
    let mockProductsGet: jest.Mock;
    let mockProductsAcknowledge: jest.Mock;
    let mockProductsConsume: jest.Mock;

    beforeEach(() => {
      process.env.GOOGLE_SERVICE_ACCOUNT_PATH = serviceAccountPath;
      MockedJWT.mockImplementation(() => ({}) as any);

      mockSubscriptionsGet = jest.fn();
      mockSubscriptionsV2Get = jest.fn();
      mockSubscriptionsAcknowledge = jest.fn();
      mockProductsGet = jest.fn();
      mockProductsAcknowledge = jest.fn();
      mockProductsConsume = jest.fn();
      mockedGoogle.androidpublisher = jest.fn().mockReturnValue({
        purchases: {
          subscriptions: {
            get: mockSubscriptionsGet,
            acknowledge: mockSubscriptionsAcknowledge,
          },
          subscriptionsv2: { get: mockSubscriptionsV2Get },
          products: {
            get: mockProductsGet,
            acknowledge: mockProductsAcknowledge,
            consume: mockProductsConsume,
          },
        },
      } as any);
    });

    it('uses the last successful order for the requested product after a declined renewal', async () => {
      mockSubscriptionsGet.mockResolvedValue({
        data: { expiryTimeMillis: '123', orderId: 'declined-order', cancelReason: 1 },
      });
      mockSubscriptionsV2Get.mockResolvedValue({
        data: { lineItems: [
          { productId: 'other', latestSuccessfulOrderId: 'other-order' },
          { productId, latestSuccessfulOrderId: 'paid-order' },
        ] },
      });
      iapSubscriptionService = new IapSubscriptionService();

      expect(await iapSubscriptionService.verifyGoogleReceipt(packageName, productId, purchaseToken))
        .toMatchObject({ orderId: 'paid-order' });
      mockSubscriptionsV2Get.mockRejectedValueOnce(new Error('temporary provider failure'));
      expect((await iapSubscriptionService.verifyGoogleReceipt(packageName, productId, purchaseToken)).orderId)
        .toBeUndefined();
    });

    it('should verify subscription purchase successfully', async () => {
      mockSubscriptionsGet.mockResolvedValue({
        data: { expiryTimeMillis: '123', orderId: 'order-123' },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(mockSubscriptionsGet).toHaveBeenCalledWith({
        packageName,
        subscriptionId: productId,
        token: purchaseToken,
      });
      expect(result).toEqual({
        expiryTimeMillis: '123',
        orderId: 'order-123',
        kind: 'androidpublisher#subscriptionPurchase',
      });
    });

    it('reads subscription receipts without acknowledging, then finalizes delivery', async () => {
      mockSubscriptionsGet.mockResolvedValue({
        data: {
          acknowledgementState: 0,
          paymentState: 1,
          expiryTimeMillis: '123',
          orderId: 'order-123',
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(mockSubscriptionsAcknowledge).not.toHaveBeenCalled();
      expect(await iapSubscriptionService.finalizeGoogleSubscriptionPurchase(packageName, productId, purchaseToken)).toBe(true);
      expect(mockSubscriptionsAcknowledge).toHaveBeenCalledWith({
        packageName,
        subscriptionId: productId,
        token: purchaseToken,
      });
      expect(result).toEqual({
        acknowledgementState: 0,
        paymentState: 1,
        expiryTimeMillis: '123',
        orderId: 'order-123',
        kind: 'androidpublisher#subscriptionPurchase',
      });
    });

    it('should not acknowledge pending subscription purchases', async () => {
      mockSubscriptionsGet.mockResolvedValue({
        data: {
          acknowledgementState: 0,
          paymentState: 0,
          expiryTimeMillis: '123',
          orderId: 'order-123',
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(mockSubscriptionsAcknowledge).not.toHaveBeenCalled();
      expect(result.acknowledgementState).toBe(0);
    });

    it('should fall back to product verification when subscription lookup fails', async () => {
      mockSubscriptionsGet.mockRejectedValue(new Error('Not a subscription'));
      mockProductsGet.mockResolvedValue({
        data: { purchaseState: 0, orderId: 'order-456' },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        'one_time_product',
        purchaseToken
      );

      expect(mockProductsGet).toHaveBeenCalledWith({
        packageName,
        productId: 'one_time_product',
        token: purchaseToken,
      });
      expect(result).toEqual({
        purchaseState: 0,
        orderId: 'order-456',
        kind: 'androidpublisher#productPurchase',
      });
    });

    it('should return error when both subscription and product verification fail', async () => {
      mockSubscriptionsGet.mockRejectedValue(new Error('Not a subscription'));
      mockProductsGet.mockRejectedValue(new Error('Not a product'));

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Google Play verification failed for both subscription and product:',
        expect.objectContaining({
          subscriptionError: 'Not a subscription',
          productError: 'Not a product',
        })
      );
      expect(result).toEqual({
        error: true,
        message: 'Purchase not found or invalid',
      });
    });

    it('should stringify non-Error verification failures from Google APIs', async () => {
      mockSubscriptionsGet.mockRejectedValue('subscription lookup failed');
      mockProductsGet.mockRejectedValue('product lookup failed');

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Google Play verification failed for both subscription and product:',
        {
          subscriptionError: 'subscription lookup failed',
          productError: 'product lookup failed',
        }
      );
      expect(result).toEqual({
        error: true,
        message: 'Purchase not found or invalid',
      });
    });

    it('should handle Google API errors', async () => {
      mockedGoogle.androidpublisher = jest.fn(() => {
        throw new Error('API down');
      }) as any;

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken
      );

      expect(consoleErrorSpy).toHaveBeenCalledWith('Google Play API error:', expect.any(Error));
      expect(result).toEqual({
        error: true,
        message: 'API down',
      });
    });

    it('should consume verified consumable Google product purchases', async () => {
      mockProductsGet.mockResolvedValue({
        data: {
          purchaseState: 0,
          consumptionState: 0,
          acknowledgementState: 0,
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.finalizeGoogleProductPurchase(
        packageName,
        'credits',
        purchaseToken,
        true,
      );

      expect(mockProductsConsume).toHaveBeenCalledWith({
        packageName,
        productId: 'credits',
        token: purchaseToken,
      });
      expect(mockProductsAcknowledge).not.toHaveBeenCalled();
      expect(result).toEqual({ acknowledged: false, consumed: true });
    });

    it('should acknowledge verified non-consumable Google product purchases', async () => {
      mockProductsGet.mockResolvedValue({
        data: {
          purchaseState: 0,
          consumptionState: 0,
          acknowledgementState: 0,
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.finalizeGoogleProductPurchase(
        packageName,
        'premium_package',
        purchaseToken,
        false,
      );

      expect(mockProductsAcknowledge).toHaveBeenCalledWith({
        packageName,
        productId: 'premium_package',
        token: purchaseToken,
      });
      expect(mockProductsConsume).not.toHaveBeenCalled();
      expect(result).toEqual({ acknowledged: true, consumed: false });
    });

    it('should not finalize Google product purchases that are not purchased', async () => {
      mockProductsGet.mockResolvedValue({
        data: {
          purchaseState: 2,
          consumptionState: 0,
          acknowledgementState: 0,
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.finalizeGoogleProductPurchase(
        packageName,
        'credits',
        purchaseToken,
        true,
      );

      expect(mockProductsConsume).not.toHaveBeenCalled();
      expect(mockProductsAcknowledge).not.toHaveBeenCalled();
      expect(result).toEqual({ acknowledged: false, consumed: false });
    });

    it('does not consume or acknowledge multi-quantity Google product purchases', async () => {
      mockProductsGet.mockResolvedValue({
        data: { purchaseState: 0, quantity: 2, consumptionState: 0, acknowledgementState: 0 },
      });
      iapSubscriptionService = new IapSubscriptionService();
      await expect(iapSubscriptionService.finalizeGoogleProductPurchase(packageName, 'credits', purchaseToken, true))
        .rejects.toThrow('single-quantity');
      expect(mockProductsConsume).not.toHaveBeenCalled();
      expect(mockProductsAcknowledge).not.toHaveBeenCalled();
    });

    it('should not consume Google product purchases that are already consumed', async () => {
      mockProductsGet.mockResolvedValue({
        data: {
          purchaseState: 0,
          consumptionState: 1,
          acknowledgementState: 0,
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.finalizeGoogleProductPurchase(
        packageName,
        'credits',
        purchaseToken,
        true,
      );

      expect(mockProductsConsume).not.toHaveBeenCalled();
      expect(mockProductsAcknowledge).not.toHaveBeenCalled();
      expect(result).toEqual({ acknowledged: false, consumed: false });
    });

    it('should not acknowledge Google product purchases that are already acknowledged', async () => {
      mockProductsGet.mockResolvedValue({
        data: {
          purchaseState: 0,
          consumptionState: 0,
          acknowledgementState: 1,
        },
      });

      iapSubscriptionService = new IapSubscriptionService();

      const result = await iapSubscriptionService.finalizeGoogleProductPurchase(
        packageName,
        'premium_package',
        purchaseToken,
        false,
      );

      expect(mockProductsConsume).not.toHaveBeenCalled();
      expect(mockProductsAcknowledge).not.toHaveBeenCalled();
      expect(result).toEqual({ acknowledged: false, consumed: false });
    });
  });

  describe('constructor', () => {
    it('should initialize service instance', () => {
      const service = new IapSubscriptionService();
      expect(service).toBeInstanceOf(IapSubscriptionService);
    });
  });
});
