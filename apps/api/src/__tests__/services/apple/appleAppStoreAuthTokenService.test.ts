import { jest } from '@jest/globals';

jest.mock('jsonwebtoken', () => ({
  __esModule: true,
  default: {
    sign: jest.fn(),
  },
}));

jest.mock('../../../services/apple/appleAppStoreConfig', () => ({
  __esModule: true,
  loadAppleAppStoreConfig: jest.fn(),
}));

import jwt from 'jsonwebtoken';
import { AppleAppStoreAuthTokenService } from '../../../services/apple/appleAppStoreAuthTokenService';
import { loadAppleAppStoreConfig } from '../../../services/apple/appleAppStoreConfig';

const mockJwt = jwt as jest.Mocked<typeof jwt>;
const mockLoadAppleAppStoreConfig = loadAppleAppStoreConfig as jest.MockedFunction<
  typeof loadAppleAppStoreConfig
>;

describe('AppleAppStoreAuthTokenService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a signed App Store auth token from the loaded config', () => {
    mockLoadAppleAppStoreConfig.mockReturnValue({
      issuerId: 'issuer-id',
      keyId: 'key-id',
      bundleId: 'com.example.app',
      privateKey: 'private-key',
      environments: ['production'],
    });
    mockJwt.sign.mockReturnValue('signed-token' as never);

    const service = new AppleAppStoreAuthTokenService();

    expect(service.createToken()).toBe('signed-token');
    expect(mockJwt.sign).toHaveBeenCalledWith(
      {
        bid: 'com.example.app',
      },
      'private-key',
      {
        algorithm: 'ES256',
        audience: 'appstoreconnect-v1',
        expiresIn: '55m',
        issuer: 'issuer-id',
        keyid: 'key-id',
      },
    );
  });
});
