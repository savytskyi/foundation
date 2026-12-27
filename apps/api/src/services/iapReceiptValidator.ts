import { logger } from '../lib/logger';
import {
  AppleTransactionData,
  GoogleReceiptData,
} from '../types';
import { AppleTransactionValidator } from './apple/appleTransactionValidator';
import { IapSubscriptionService } from './iapSubscriptionService';
import { type StoreValidationResult } from './subscription/storeSubscriptionState';

export class IAPReceiptValidator {
  constructor(
    private readonly appleTransactionValidator: AppleTransactionValidator =
      new AppleTransactionValidator(),
    private readonly iapService: IapSubscriptionService = new IapSubscriptionService(),
  ) {}

  async validateAppleReceipt(
    transactionData: AppleTransactionData,
  ): Promise<StoreValidationResult> {
    return this.appleTransactionValidator.validateSubscription(transactionData);
  }

  async validateAppleReceiptForOneTimePurchase(
    transactionData: AppleTransactionData,
  ): Promise<StoreValidationResult> {
    return this.appleTransactionValidator.validateOneTimePurchase(transactionData);
  }

  async validateGoogleReceipt(
    receiptData: GoogleReceiptData,
  ): Promise<StoreValidationResult> {
    try {
      const {purchaseToken, productId, packageName} = receiptData;

      if (!purchaseToken || !productId || !packageName) {
        return {
          status: 'invalid',
          message: 'Missing required fields for Google receipt validation',
        };
      }

      const verifyResult = await this.iapService.verifyGoogleReceipt(
        packageName,
        productId,
        purchaseToken,
      );

      if (verifyResult.error) {
        return {
          // Google has forgotten the purchase for good, so there is nothing to retry.
          status: verifyResult.gone ? 'invalid' : 'error',
          message: verifyResult.message || 'Google verification failed',
        };
      }

      const googleOwnershipFields = {
        obfuscatedExternalAccountId:
          typeof verifyResult.obfuscatedExternalAccountId === 'string'
            ? verifyResult.obfuscatedExternalAccountId
            : undefined,
        obfuscatedExternalProfileId:
          typeof verifyResult.obfuscatedExternalProfileId === 'string'
            ? verifyResult.obfuscatedExternalProfileId
            : undefined,
      };

      if (verifyResult.kind === 'androidpublisher#subscriptionPurchase') {
        const expiryTimeMillis = verifyResult.expiryTimeMillis;
        const startTimeMillis = verifyResult.startTimeMillis;
        const autoRenewing = verifyResult.autoRenewing || false;
        const cancelReason = verifyResult.cancelReason;
        const orderId = verifyResult.orderId || '';
        const linkedPurchaseToken = verifyResult.linkedPurchaseToken;

        if (!expiryTimeMillis) {
          return {
            status: 'error',
            message: 'Missing expiry time in subscription data',
          };
        }

        const expiresDate = new Date(parseInt(expiryTimeMillis, 10));
        const parsedStartMillis = startTimeMillis ? parseInt(startTimeMillis, 10) : NaN;
        const startDate = Number.isFinite(parsedStartMillis)
          ? new Date(parsedStartMillis)
          : undefined;

        if (verifyResult.paymentState === 0) {
          return {
            status: 'invalid',
            message: 'Google subscription payment is pending',
            paymentPending: true,
            expiresDate,
            orderId,
            productId,
            startDate,
            linkedPurchaseToken,
            ...googleOwnershipFields,
          };
        }

        if (expiresDate <= new Date()) {
          return {
            status: 'expired',
            message: 'Subscription has expired',
            expiresDate,
            orderId,
            productId,
            startDate,
            ...googleOwnershipFields,
          };
        }

        return {
          status: 'valid',
          purchaseToken,
          productId,
          expiresDate,
          orderId,
          autoRenewing,
          acknowledgementPending: verifyResult.acknowledgementState === 0,
          isTrial: verifyResult.paymentState === 2,
          orderEvidence: verifyResult.orderEvidence,
          isCancelled: cancelReason !== null && cancelReason !== undefined,
          linkedPurchaseToken,
          startDate,
          ...googleOwnershipFields,
        };
      }

      if (verifyResult.purchaseState === 0) {
        if ((verifyResult.quantity ?? 1) !== 1) {
          // Keep the paid receipt open for support and provider reconciliation.
          return { status: 'error', message: 'Google Play purchase requires single-quantity fulfillment' };
        }
        return {
          status: 'valid',
          purchaseToken,
          productId,
          orderId: verifyResult.orderId || '',
          orderEvidence: verifyResult.orderEvidence,
          ...googleOwnershipFields,
        };
      }

      if (verifyResult.purchaseState !== undefined) {
        return {
          status: 'invalid',
          message: `Invalid purchase state: ${verifyResult.purchaseState}`,
          // 2: the buyer still has to pay. 1: canceled.
          ...(verifyResult.purchaseState === 2 ? { paymentPending: true } : {}),
        };
      }

      return {
        status: 'error',
        message: 'Unrecognized response format from Google API',
      };
    } catch (error) {
      logger.error('Google receipt validation error:', error);
      return {
        status: 'error',
        message: (error as Error).message,
      };
    }
  }
}
