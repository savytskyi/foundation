import { logger } from '../../lib/logger';
import { AppleTransactionData } from '../../types';
import { type StoreValidationResult } from '../subscription/storeSubscriptionState';
import { AppleAppStoreApiClient } from './appleAppStoreApiClient';
import {
  mapAppleOneTimePurchaseValidation,
  mapAppleSubscriptionValidation,
} from './appleTransactionMapper';
import { errorMessage as describeError } from '../../utils/errorMessage';

export class AppleTransactionValidator {
  constructor(
    private readonly appStoreApiClient: AppleAppStoreApiClient =
      new AppleAppStoreApiClient(),
  ) {}

  async validateSubscription(
    transactionData: AppleTransactionData,
  ): Promise<StoreValidationResult> {
    return this.validateTransaction(
      transactionData,
      mapAppleSubscriptionValidation,
      'Apple transaction validation error:',
    );
  }

  async validateOneTimePurchase(
    transactionData: AppleTransactionData,
  ): Promise<StoreValidationResult> {
    return this.validateTransaction(
      transactionData,
      mapAppleOneTimePurchaseValidation,
      'Apple one-time transaction validation error:',
    );
  }

  private async validateTransaction(
    transactionData: AppleTransactionData,
    mapper: (
      transactionInfo: Record<string, unknown>,
      fallback: AppleTransactionData,
    ) => StoreValidationResult,
    errorMessage: string,
  ): Promise<StoreValidationResult> {
    const transactionId = transactionData.transactionId?.trim();
    if (!transactionId) {
      return {
        status: 'invalid',
        message: 'Transaction ID is missing',
      };
    }

    try {
      const transactionInfo = await this.appStoreApiClient.getTransactionInfo(transactionId);
      return mapper(transactionInfo, transactionData);
    } catch (error) {
      logger.error(errorMessage, describeError(error));
      return {
        status: 'error',
        message: (error as Error).message,
      };
    }
  }
}
