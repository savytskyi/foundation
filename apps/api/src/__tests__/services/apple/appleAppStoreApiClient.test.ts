import axios from 'axios';
import { AppleAppStoreApiClient } from '../../../services/apple/appleAppStoreApiClient';
import { AppleAppStoreAuthTokenService } from '../../../services/apple/appleAppStoreAuthTokenService';
import { AppleSignedDataVerifier } from '../../../services/apple/appleSignedDataVerifier';

jest.mock('axios');

const mockedAxios = axios as jest.Mocked<typeof axios>;
const originalNodeEnv = process.env.NODE_ENV;

describe('AppleAppStoreApiClient', () => {
  let client: AppleAppStoreApiClient;
  let mockAuthTokenService: jest.Mocked<AppleAppStoreAuthTokenService>;
  let mockSignedDataVerifier: jest.Mocked<AppleSignedDataVerifier>;

  beforeEach(() => {
    mockedAxios.get.mockReset();
    process.env.APPLE_ISSUER_ID = 'issuer-123';
    process.env.APPLE_SUBSCRIPTIONS_KEY_ID = 'key-123';
    process.env.APPLE_APP_BUNDLE_ID = 'com.example.app';
    process.env.APPLE_SUBSCRIPTIONS_PRIVATE_KEY = 'mock-private-key';
    delete process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT;

    mockAuthTokenService = {
      createToken: jest.fn().mockReturnValue('signed-token'),
    } as any;
    mockSignedDataVerifier = {
      verifyAndDecode: jest.fn(),
    } as any;

    client = new AppleAppStoreApiClient(
      mockAuthTokenService,
      mockSignedDataVerifier,
    );
  });

  afterEach(() => {
    delete process.env.APPLE_ISSUER_ID;
    delete process.env.APPLE_SUBSCRIPTIONS_KEY_ID;
    delete process.env.APPLE_APP_BUNDLE_ID;
    delete process.env.APPLE_SUBSCRIPTIONS_PRIVATE_KEY;
    delete process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT;
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('fetches and verifies Apple transaction info', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        signedTransactionInfo: 'signed-transaction',
      },
    } as any);
    mockSignedDataVerifier.verifyAndDecode.mockResolvedValue({
      bundleId: 'com.example.app',
      environment: 'Production',
      transactionId: 'txn_123',
    });

    const result = await client.getTransactionInfo('txn_123');

    expect(result).toEqual({
      bundleId: 'com.example.app',
      environment: 'Production',
      transactionId: 'txn_123',
    });
    expect(mockSignedDataVerifier.verifyAndDecode).toHaveBeenCalledWith('signed-transaction', 'transaction');
    expect(mockAuthTokenService.createToken).toHaveBeenCalled();
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://api.storekit.itunes.apple.com/inApps/v1/transactions/txn_123',
      {
        headers: {
          Authorization: 'Bearer signed-token',
        },
        timeout: 30000,
      },
    );
  });

  it('falls back to sandbox when production lookup fails', async () => {
    mockedAxios.get
      .mockRejectedValueOnce(new Error('production failed'))
      .mockResolvedValueOnce({
        data: {
          signedTransactionInfo: 'signed-transaction',
        },
      } as any);
    mockSignedDataVerifier.verifyAndDecode.mockResolvedValue({
      bundleId: 'com.example.app',
      environment: 'Sandbox',
      transactionId: 'txn_123',
    });

    const result = await client.getTransactionInfo('txn_123');

    expect(result).toEqual({
      bundleId: 'com.example.app',
      environment: 'Sandbox',
      transactionId: 'txn_123',
    });
    expect(mockedAxios.get).toHaveBeenNthCalledWith(
      2,
      'https://api.storekit-sandbox.itunes.apple.com/inApps/v1/transactions/txn_123',
      {
        headers: {
          Authorization: 'Bearer signed-token',
        },
        timeout: 30000,
      },
    );
  });

  it('throws when Apple transaction info is missing signed payload data', async () => {
    mockedAxios.get.mockResolvedValue({ data: {} } as any);

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'Apple transaction lookup missing signedTransactionInfo',
    );
  });

  it('rejects blank Apple transaction IDs before requesting an API token', async () => {
    await expect(client.getTransactionInfo('   ')).rejects.toThrow(
      'Apple transaction ID is missing',
    );

    expect(mockAuthTokenService.createToken).not.toHaveBeenCalled();
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('throws when Apple transaction JWT verification returns no payload', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        signedTransactionInfo: 'signed-transaction',
      },
    } as any);
    mockSignedDataVerifier.verifyAndDecode.mockResolvedValue(null as any);

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'Unable to verify Apple transaction JWT',
    );
  });

  it('normalizes non-Error Apple lookup failures after all environments fail', async () => {
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT = 'production';
    process.env.NODE_ENV = 'production';
    mockedAxios.get.mockRejectedValue('network failed');

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'Failed to fetch Apple transaction info',
    );
  });

  it('throws when the verified bundleId does not match the configured bundleId', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        signedTransactionInfo: 'signed-transaction',
      },
    } as any);
    mockSignedDataVerifier.verifyAndDecode.mockResolvedValue({
      bundleId: 'com.other.app',
      transactionId: 'txn_123',
    });

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'Apple transaction bundleId mismatch: com.other.app',
    );
  });

  it('throws when the verified transaction environment does not match the API environment', async () => {
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT = 'production';
    process.env.NODE_ENV = 'production';
    mockedAxios.get.mockResolvedValue({
      data: {
        signedTransactionInfo: 'signed-transaction',
      },
    } as any);
    mockSignedDataVerifier.verifyAndDecode.mockResolvedValue({
      bundleId: 'com.example.app',
      environment: 'sandbox',
      transactionId: 'txn_123',
    });

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'Apple transaction environment mismatch: sandbox',
    );
  });

  it('throws when required Apple API configuration is missing', async () => {
    delete process.env.APPLE_ISSUER_ID;

    await expect(client.getTransactionInfo('txn_123')).rejects.toThrow(
      'APPLE_ISSUER_ID is missing',
    );
  });

  it('constructs default collaborators', () => {
    const defaultClient = new AppleAppStoreApiClient();

    expect(defaultClient).toBeInstanceOf(AppleAppStoreApiClient);
  });
});
