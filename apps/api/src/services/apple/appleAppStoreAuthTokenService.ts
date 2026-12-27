import jwt from 'jsonwebtoken';
import { AppleAppStoreConfig, loadAppleAppStoreConfig } from './appleAppStoreConfig';

export class AppleAppStoreAuthTokenService {
  createToken(config: AppleAppStoreConfig = loadAppleAppStoreConfig()): string {
    return jwt.sign(
      {
        bid: config.bundleId,
      },
      config.privateKey,
      {
        algorithm: 'ES256',
        audience: 'appstoreconnect-v1',
        expiresIn: '55m',
        issuer: config.issuerId,
        keyid: config.keyId,
      },
    );
  }
}
