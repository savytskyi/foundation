import { AppleTransactionValidator } from '../../../services/apple/appleTransactionValidator';
import { AppleAppStoreApiClient } from '../../../services/apple/appleAppStoreApiClient';

describe('AppleTransactionValidator', () => {
  let validator: AppleTransactionValidator;
  let mockAppStoreApiClient: jest.Mocked<AppleAppStoreApiClient>;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    mockAppStoreApiClient = {
      getTransactionInfo: jest.fn(),
    } as any;
    validator = new AppleTransactionValidator(mockAppStoreApiClient);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('constructs a default App Store API client', async () => {
    const defaultValidator = new AppleTransactionValidator();

    await expect(defaultValidator.validateSubscription({
      transactionId: '   ',
    })).resolves.toEqual({
      status: 'invalid',
      message: 'Transaction ID is missing',
    });
  });

  it('returns invalid when the Apple transaction ID is missing', async () => {
    const result = await validator.validateSubscription({
      transactionId: '   ',
    });

    expect(result).toEqual({
      status: 'invalid',
      message: 'Transaction ID is missing',
    });
    expect(mockAppStoreApiClient.getTransactionInfo).not.toHaveBeenCalled();
  });

  it('maps Apple subscription transactions into valid subscription results', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      purchaseDate: String(Date.now() - 1000),
      expiresDate: String(Date.now() + 100000),
      appAccountToken: 'user_123',
    });

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
    });

    expect(result.status).toBe('valid');
    expect(result.transactionId).toBe('txn_123');
    expect(result.originalTransactionId).toBe('orig_123');
    expect(result.productId).toBe('premium_monthly');
    expect(result.appAccountToken).toBe('user_123');
    expect(result.startDate).toBeInstanceOf(Date);
    expect(result.expiresDate).toBeInstanceOf(Date);
  });

  it('marks Apple subscriptions as expired when expiration is in the past', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      expiresDate: String(Date.now() - 1000),
    });

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
    });

    expect(result.status).toBe('expired');
  });

  it('marks Apple subscriptions as expired when the transaction was revoked', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      expiresDate: String(Date.now() + 100000),
      revocationDate: String(Date.now() - 1000),
    });

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: 'expired',
        message: 'Transaction was revoked',
      }),
    );
  });

  it('does not treat client appAccountToken fallback as verified for subscriptions', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      expiresDate: String(Date.now() + 100000),
    });

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
      appAccountToken: 'user_123',
    });

    expect(result.status).toBe('valid');
    expect(result.appAccountToken).toBeUndefined();
  });

  // Clients finish a store transaction that is 'invalid'; incomplete data must stay retryable.
  it('returns a retryable error when Apple subscription transactions have no expiration date', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
    });

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
    });

    expect(result).toEqual({
      status: 'error',
      message: 'No expiration date found',
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_monthly',
      appAccountToken: undefined,
      startDate: null,
      expiresDate: undefined,
    });
  });

  it('uses client payload fallbacks except appAccountToken for Apple one-time purchase validation', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      purchaseDate: String(Date.now() - 1000),
    });

    const result = await validator.validateOneTimePurchase({
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_pack',
      appAccountToken: 'user_123',
    });

    expect(result).toEqual({
      status: 'valid',
      transactionId: 'txn_123',
      originalTransactionId: 'orig_123',
      productId: 'premium_pack',
      appAccountToken: undefined,
      startDate: expect.any(Date),
    });
  });

  it('returns a retryable error when one-time purchase identifiers cannot be resolved', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({});

    const result = await validator.validateOneTimePurchase({
      transactionId: 'txn_123',
    });

    expect(result).toEqual({
      status: 'error',
      message: 'Missing transaction or product information',
      transactionId: 'txn_123',
      originalTransactionId: 'txn_123',
      productId: undefined,
      appAccountToken: undefined,
      startDate: null,
    });
  });

  it('returns invalid for revoked Apple one-time purchases', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockResolvedValue({
      transactionId: 'txn_123',
      productId: 'premium_pack',
      revocationDate: String(Date.now() - 1000),
    });

    const result = await validator.validateOneTimePurchase({
      transactionId: 'txn_123',
    });

    expect(result).toEqual({
      status: 'invalid',
      message: 'Transaction was revoked',
      transactionId: 'txn_123',
      originalTransactionId: 'txn_123',
      productId: 'premium_pack',
      appAccountToken: undefined,
      startDate: null,
    });
  });

  it('returns error when transaction lookup throws', async () => {
    mockAppStoreApiClient.getTransactionInfo.mockRejectedValue(
      Object.assign(new Error('lookup failed'), {
        config: { headers: { Authorization: 'Bearer secret-token' } },
      }),
    );

    const result = await validator.validateSubscription({
      transactionId: 'txn_123',
    });

    expect(result).toEqual({
      status: 'error',
      message: 'lookup failed',
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Apple transaction validation error:',
      'lookup failed', // Not the error object: an Axios error contains the API token.
    );
  });
});
