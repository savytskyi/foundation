import { IAPReceiptValidator } from '../../services/iapReceiptValidator';
import { AppleTransactionValidator } from '../../services/apple/appleTransactionValidator';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { AppleTransactionData, GoogleReceiptData } from '../../types';

jest.mock('../../services/apple/appleTransactionValidator');
jest.mock('../../services/iapSubscriptionService');

const MockedAppleTransactionValidator =
  AppleTransactionValidator as jest.MockedClass<typeof AppleTransactionValidator>;
const MockedIapSubscriptionService =
  IapSubscriptionService as jest.MockedClass<typeof IapSubscriptionService>;

describe('IAPReceiptValidator', () => {
  let validator: IAPReceiptValidator;
  let mockAppleTransactionValidator: jest.Mocked<AppleTransactionValidator>;
  let mockIapService: jest.Mocked<IapSubscriptionService>;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

    mockAppleTransactionValidator = {
      validateSubscription: jest.fn(),
      validateOneTimePurchase: jest.fn(),
    } as any;

    mockIapService = {
      verifyGoogleReceipt: jest.fn(),
    } as any;

    MockedAppleTransactionValidator.mockImplementation(
      () => mockAppleTransactionValidator,
    );
    MockedIapSubscriptionService.mockImplementation(() => mockIapService);

    validator = new IAPReceiptValidator();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe('Apple validation', () => {
    const transactionData: AppleTransactionData = {
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      appAccountToken: 'user_123',
    };

    it('delegates subscription validation to AppleTransactionValidator', async () => {
      mockAppleTransactionValidator.validateSubscription.mockResolvedValue({
        status: 'valid',
        transactionId: 'txn_123',
      });

      const result = await validator.validateAppleReceipt(transactionData);

      expect(result).toEqual({
        status: 'valid',
        transactionId: 'txn_123',
      });
      expect(
        mockAppleTransactionValidator.validateSubscription,
      ).toHaveBeenCalledWith(transactionData);
    });

    it('delegates one-time validation to AppleTransactionValidator', async () => {
      mockAppleTransactionValidator.validateOneTimePurchase.mockResolvedValue({
        status: 'valid',
        transactionId: 'txn_123',
      });

      const result = await validator.validateAppleReceiptForOneTimePurchase(
        transactionData,
      );

      expect(result).toEqual({
        status: 'valid',
        transactionId: 'txn_123',
      });
      expect(
        mockAppleTransactionValidator.validateOneTimePurchase,
      ).toHaveBeenCalledWith(transactionData);
    });
  });

  describe('validateGoogleReceipt', () => {
    const mockReceiptData: GoogleReceiptData = {
      purchaseToken: 'google-purchase-token',
      productId: 'premium_subscription',
      packageName: 'com.example.app',
    };

    it('validates Google subscription receipts', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        expiryTimeMillis: String(Date.now() + 100000),
        startTimeMillis: String(Date.now() - 100000),
        autoRenewing: true,
        orderId: 'GPA.1234-5678-9012',
        obfuscatedExternalAccountId: 'user-123',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result.status).toBe('valid');
      expect(result.orderId).toBe('GPA.1234-5678-9012');
      expect(result.purchaseToken).toBe('google-purchase-token');
      expect(result.productId).toBe('premium_subscription');
      expect(result.autoRenewing).toBe(true);
      expect(result.startDate).toBeInstanceOf(Date);
      expect(result.obfuscatedExternalAccountId).toBe('user-123');
    });

    it('returns invalid when required Google fields are missing', async () => {
      const result = await validator.validateGoogleReceipt({
        purchaseToken: 'token',
        productId: '',
        packageName: '',
      });

      expect(result).toEqual({
        status: 'invalid',
        message: 'Missing required fields for Google receipt validation',
      });
    });

    it('returns error when Google verification returns an error payload', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        error: true,
        message: 'Invalid purchase token',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'error',
        message: 'Invalid purchase token',
      });
    });

    it('uses a generic Google verification message when the error payload omits one', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        error: true,
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'error',
        message: 'Google verification failed',
      });
    });

    it('marks subscriptions as expired when expiry time is in the past', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        expiryTimeMillis: String(Date.now() - 100000),
        startTimeMillis: String(Date.now() - 200000),
        orderId: 'GPA.1234-5678-9012',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result.status).toBe('expired');
      expect(result.message).toBe('Subscription has expired');
      expect(result.expiresDate).toBeInstanceOf(Date);
    });

    // Clients finish a store transaction that is 'invalid'; unreadable data must stay retryable.
    it('returns a retryable error when Google subscription data is missing expiry time', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        orderId: 'GPA.1234-5678-9012',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'error',
        message: 'Missing expiry time in subscription data',
      });
    });

    it('flags pending Google subscription payments, with the period a known subscription needs', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        expiryTimeMillis: '4102444800000',
        paymentState: 0,
        orderId: 'GPA.1234-5678-9012',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'invalid',
        message: 'Google subscription payment is pending',
        paymentPending: true,
        expiresDate: new Date('2100-01-01T00:00:00.000Z'),
        orderId: 'GPA.1234-5678-9012',
        productId: 'premium_subscription',
      });
    });

    it('uses an empty Google order ID when subscription verification omits one', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        expiryTimeMillis: String(Date.now() + 100000),
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual(expect.objectContaining({
        status: 'valid',
        orderId: '',
        productId: 'premium_subscription',
      }));
    });

    it('marks valid subscriptions as canceled when cancelReason is present', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        kind: 'androidpublisher#subscriptionPurchase',
        expiryTimeMillis: String(Date.now() + 100000),
        cancelReason: 1,
        orderId: 'GPA.1234-5678-9012',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result.status).toBe('valid');
      expect(result.isCancelled).toBe(true);
    });

    it('validates Google one-time purchases', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        purchaseState: 0,
        orderId: 'GPA.1234-5678-9012',
        obfuscatedExternalProfileId: 'user-123',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'valid',
        purchaseToken: 'google-purchase-token',
        productId: 'premium_subscription',
        orderId: 'GPA.1234-5678-9012',
        obfuscatedExternalAccountId: undefined,
        obfuscatedExternalProfileId: 'user-123',
      });
    });

    it('uses an empty Google order ID when one-time verification omits one', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        purchaseState: 0,
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'valid',
        purchaseToken: 'google-purchase-token',
        productId: 'premium_subscription',
        orderId: '',
        obfuscatedExternalAccountId: undefined,
        obfuscatedExternalProfileId: undefined,
      });
    });

    it('returns invalid for unknown Google purchase states', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        purchaseState: 1,
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'invalid',
        message: 'Invalid purchase state: 1',
      });
    });

    it('flags a one-time purchase that the buyer still has to pay as pending', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({ purchaseState: 2 });

      expect(await validator.validateGoogleReceipt(mockReceiptData)).toEqual({
        status: 'invalid',
        message: 'Invalid purchase state: 2',
        paymentPending: true,
      });
    });

    it('returns a retryable error for unrecognized Google responses', async () => {
      mockIapService.verifyGoogleReceipt.mockResolvedValue({
        someUnknownField: 'value',
      });

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'error',
        message: 'Unrecognized response format from Google API',
      });
    });

    it('returns error when Google verification throws', async () => {
      mockIapService.verifyGoogleReceipt.mockRejectedValue(
        new Error('Google service error'),
      );

      const result = await validator.validateGoogleReceipt(mockReceiptData);

      expect(result).toEqual({
        status: 'error',
        message: 'Google service error',
      });
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Google receipt validation error:',
        expect.any(Error),
      );
    });
  });

  it('constructs default collaborators', () => {
    const newValidator = new IAPReceiptValidator();

    expect(newValidator).toBeInstanceOf(IAPReceiptValidator);
    expect(MockedAppleTransactionValidator).toHaveBeenCalled();
    expect(MockedIapSubscriptionService).toHaveBeenCalled();
  });
});
