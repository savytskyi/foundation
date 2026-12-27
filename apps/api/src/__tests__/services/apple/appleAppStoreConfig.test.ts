import fs from 'fs';
import { loadAppleAppStoreConfig } from '../../../services/apple/appleAppStoreConfig';

jest.mock('fs', () => ({
  __esModule: true,
  default: {
    readFileSync: jest.fn(),
  },
  readFileSync: jest.fn(),
}));

const mockReadFileSync = fs.readFileSync as jest.MockedFunction<typeof fs.readFileSync>;

describe('appleAppStoreConfig', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
    };
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('loads the private key from env and normalizes escaped newlines', () => {
    process.env.APPLE_ISSUER_ID = ' issuer-id ';
    process.env.APPLE_SUBSCRIPTIONS_KEY_ID = ' key-id ';
    process.env.APPLE_APP_BUNDLE_ID = ' com.example.app ';
    process.env.APPLE_SUBSCRIPTIONS_PRIVATE_KEY = '-----BEGIN KEY-----\\nline\\n-----END KEY-----';
    process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT = ' sandbox ';

    expect(loadAppleAppStoreConfig()).toEqual({
      issuerId: 'issuer-id',
      keyId: 'key-id',
      bundleId: 'com.example.app',
      privateKey: '-----BEGIN KEY-----\nline\n-----END KEY-----',
      environments: ['sandbox'],
    });
    expect(mockReadFileSync).not.toHaveBeenCalled();
  });

  it('loads the private key from disk when no env key is set', () => {
    process.env.APPLE_ISSUER_ID = 'issuer-id';
    process.env.APPLE_SUBSCRIPTIONS_KEY_ID = 'key-id';
    process.env.APPLE_APP_BUNDLE_ID = 'com.example.app';
    process.env.APPLE_SUBSCRIPTIONS_KEY_PATH = '/tmp/app-store-key.p8';
    mockReadFileSync.mockReturnValue('file-private-key');

    expect(loadAppleAppStoreConfig()).toEqual({
      issuerId: 'issuer-id',
      keyId: 'key-id',
      bundleId: 'com.example.app',
      privateKey: 'file-private-key',
      environments: ['production', 'sandbox'],
    });
    expect(mockReadFileSync).toHaveBeenCalledWith('/tmp/app-store-key.p8', 'utf8');
  });

  it.each([
    ['APPLE_ISSUER_ID', 'APPLE_ISSUER_ID is missing'],
    ['APPLE_SUBSCRIPTIONS_KEY_ID', 'APPLE_SUBSCRIPTIONS_KEY_ID is missing'],
    ['APPLE_APP_BUNDLE_ID', 'APPLE_APP_BUNDLE_ID is missing'],
  ])('throws when %s is missing', (missingKey, expectedMessage) => {
    process.env.APPLE_ISSUER_ID = 'issuer-id';
    process.env.APPLE_SUBSCRIPTIONS_KEY_ID = 'key-id';
    process.env.APPLE_APP_BUNDLE_ID = 'com.example.app';
    delete process.env[missingKey];

    expect(() => loadAppleAppStoreConfig()).toThrow(expectedMessage);
  });

  it('throws when no private key source is configured', () => {
    process.env.APPLE_ISSUER_ID = 'issuer-id';
    process.env.APPLE_SUBSCRIPTIONS_KEY_ID = 'key-id';
    process.env.APPLE_APP_BUNDLE_ID = 'com.example.app';
    delete process.env.APPLE_SUBSCRIPTIONS_PRIVATE_KEY;
    delete process.env.APPLE_SUBSCRIPTIONS_KEY_PATH;

    expect(() => loadAppleAppStoreConfig()).toThrow(
      'Apple subscriptions private key is not configured',
    );
  });
});
