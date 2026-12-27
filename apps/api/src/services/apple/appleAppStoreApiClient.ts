import axios from 'axios';
import {
  AppleAppStoreConfig,
  AppleAppStoreEnvironment,
  loadAppleAppStoreConfig,
} from './appleAppStoreConfig';
import { normalizeAppleAppStoreEnvironment } from './appleAppStoreEnvironment';
import { AppleAppStoreAuthTokenService } from './appleAppStoreAuthTokenService';
import { AppleSignedDataVerifier } from './appleSignedDataVerifier';

const APPLE_APP_STORE_BASE_URLS: Record<AppleAppStoreEnvironment, string> = {
  production: 'https://api.storekit.itunes.apple.com',
  sandbox: 'https://api.storekit-sandbox.itunes.apple.com',
};

type SignedTransactionResponse = {
  signedTransactionInfo?: string;
};

export type AppleSubscriptionState = {
  /** 1 active, 2 expired, 3 billing retry, 4 grace period, 5 revoked. */
  status: number;
  transaction: Record<string, unknown>;
  renewal: Record<string, unknown>;
};

export class AppleAppStoreApiClient {
  constructor(
    private readonly authTokenService: AppleAppStoreAuthTokenService =
      new AppleAppStoreAuthTokenService(),
    private readonly signedDataVerifier: AppleSignedDataVerifier =
      new AppleSignedDataVerifier(),
  ) {}

  async getTransactionInfo(transactionId: string): Promise<Record<string, unknown>> {
    const normalizedTransactionId = transactionId.trim();
    if (!normalizedTransactionId) {
      throw new Error('Apple transaction ID is missing');
    }

    const config = loadAppleAppStoreConfig();
    const token = this.authTokenService.createToken(config);

    let lastError = new Error('Failed to fetch Apple transaction info');

    for (const environment of config.environments) {
      try {
        return await this.fetchTransactionInfo(
          normalizedTransactionId,
          environment,
          config,
          token,
        );
      } catch (error) {
        lastError = error instanceof Error
          ? error
          : new Error('Failed to fetch Apple transaction info');
      }
    }

    throw lastError;
  }

  /** The newest transaction and renewal state of a subscription, or null when Apple does not know it. */
  async getSubscriptionState(originalTransactionId: string): Promise<AppleSubscriptionState | null> {
    const config = loadAppleAppStoreConfig();
    const token = this.authTokenService.createToken(config);

    for (const environment of config.environments) {
      const response = await axios.get(
        `${APPLE_APP_STORE_BASE_URLS[environment]}/inApps/v1/subscriptions/${encodeURIComponent(originalTransactionId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 30000,
          validateStatus: (status) => status === 200 || status === 404,
        },
      );
      const latest = response.data?.data
        ?.flatMap((group: any) => group.lastTransactions ?? [])
        .find((entry: any) => entry.originalTransactionId === originalTransactionId);
      if (response.status === 404 || !latest) {
        continue;
      }

      const [transaction, renewal] = await Promise.all([
        this.signedDataVerifier.verifyAndDecode<Record<string, unknown>>(latest.signedTransactionInfo, 'transaction'),
        this.signedDataVerifier.verifyAndDecode<Record<string, unknown>>(latest.signedRenewalInfo, 'renewalInfo'),
      ]);
      if (!transaction || !renewal || transaction.bundleId !== config.bundleId) {
        throw new Error('Unable to verify the Apple subscription state');
      }
      return { status: latest.status, transaction, renewal };
    }

    return null;
  }

  private async fetchTransactionInfo(
    transactionId: string,
    environment: AppleAppStoreEnvironment,
    config: AppleAppStoreConfig,
    token: string,
  ): Promise<Record<string, unknown>> {
    const response = await axios.get<SignedTransactionResponse>(
      `${APPLE_APP_STORE_BASE_URLS[environment]}/inApps/v1/transactions/${encodeURIComponent(
        transactionId,
      )}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        timeout: 30000,
      },
    );

    const signedTransactionInfo = response.data?.signedTransactionInfo;
    if (!signedTransactionInfo || typeof signedTransactionInfo !== 'string') {
      throw new Error('Apple transaction lookup missing signedTransactionInfo');
    }

    const transactionInfo = await this.signedDataVerifier.verifyAndDecode<Record<string, unknown>>(
      signedTransactionInfo,
      'transaction',
    );
    if (!transactionInfo) {
      throw new Error('Unable to verify Apple transaction JWT');
    }

    if (transactionInfo.bundleId !== config.bundleId) {
      throw new Error(`Apple transaction bundleId mismatch: ${transactionInfo.bundleId}`);
    }

    const transactionEnvironment = normalizeAppleAppStoreEnvironment(
      transactionInfo.environment,
    );
    if (transactionEnvironment !== environment) {
      throw new Error(
        `Apple transaction environment mismatch: ${transactionEnvironment}`,
      );
    }

    return transactionInfo;
  }
}
