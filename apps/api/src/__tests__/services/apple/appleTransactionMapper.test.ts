import {
  mapAppleOneTimePurchaseValidation,
  mapAppleSubscriptionValidation,
} from '../../../services/apple/appleTransactionMapper';

describe('appleTransactionMapper', () => {
  const fallback = {
    transactionId: 'fallback-tx',
    originalTransactionId: 'fallback-original',
    productId: 'fallback-product',
    receiptData: 'signed-data',
  };

  it('maps subscription fields from transaction info with numeric fallbacks', () => {
    const result = mapAppleSubscriptionValidation(
      {
        transaction_id: 12345,
        original_transaction_id: '   ',
        product_id: 67890,
        app_account_token: ' app-token ',
        purchaseDateMs: '1704067200000',
        expiresDateMs: '4102444800000',
      },
      fallback,
    );

    expect(result).toEqual({
      appAccountToken: 'app-token',
      transactionId: '12345',
      originalTransactionId: 'fallback-original',
      productId: '67890',
      startDate: new Date('2024-01-01T00:00:00.000Z'),
      status: 'valid',
      expiresDate: new Date('2100-01-01T00:00:00.000Z'),
    });
  });

  // Clients finish a store transaction that is 'invalid'; incomplete data must stay retryable.
  it('marks subscriptions revoked and missing expiration dates with explicit messages', () => {
    expect(
      mapAppleSubscriptionValidation(
        {
          revocationDateMs: '1704067200000',
          transactionId: 'tx-1',
          productId: 'product-1',
        },
        fallback,
      ),
    ).toEqual(expect.objectContaining({
      status: 'expired',
      message: 'Transaction was revoked',
      expiresDate: new Date('2024-01-01T00:00:00.000Z'),
    }));

    expect(mapAppleSubscriptionValidation({}, fallback)).toEqual(expect.objectContaining({
      status: 'error',
      message: 'No expiration date found',
    }));
  });

  it('validates one-time purchases and rejects revoked or incomplete transaction data', () => {
    expect(
      mapAppleOneTimePurchaseValidation(
        {
          transactionId: 'tx-1',
          productId: 'product-1',
        },
        fallback,
      ),
    ).toEqual(expect.objectContaining({
      transactionId: 'tx-1',
      productId: 'product-1',
      status: 'valid',
    }));

    expect(
      mapAppleOneTimePurchaseValidation(
        {
          revocation_date_ms: '1704067200000',
        },
        fallback,
      ),
    ).toEqual(expect.objectContaining({
      status: 'invalid',
      message: 'Transaction was revoked',
    }));

    expect(
      mapAppleOneTimePurchaseValidation(
        {},
        {
          receiptData: 'signed-data',
        },
      ),
    ).toEqual(expect.objectContaining({
      status: 'error',
      message: 'Missing transaction or product information',
    }));
  });
});
