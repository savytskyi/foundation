import { AppleTransactionData } from '../../types';
import { type StoreValidationResult } from '../subscription/storeSubscriptionState';
import { firstValidStoreDate } from '../subscription/subscriptionPeriod';

type AppleTransactionInfo = Record<string, unknown>;

type AppleValidationFields = Pick<
  StoreValidationResult,
  'appAccountToken' | 'originalTransactionId' | 'productId' | 'startDate' | 'transactionId'
>;

/** Signed display price and trial mode. App Store Connect is the settlement authority. */
export function appleSubscriptionOffer({ offerDiscountType, price, currency }: AppleTransactionInfo): Pick<StoreValidationResult, 'isTrial' | 'orderEvidence'> {
  const trial = offerDiscountType === 'FREE_TRIAL' ? { isTrial: true } : {};
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0
    || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return trial;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency })
    .resolvedOptions().maximumFractionDigits ?? 2;
  const amountCents = Math.round(price / 1000 * 10 ** digits);
  return { ...trial, ...(amountCents <= 2_147_483_647 && { orderEvidence: { amountCents, currency } }) };
}

function parseRevocationDate(transactionInfo: AppleTransactionInfo): Date | null {
  return firstValidStoreDate(transactionInfo, [
    'revocationDate',
    'revocationDateMs',
    'revocation_date_ms',
    'revocation_date',
  ]);
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return undefined;
}

function firstNonEmptyString(
  source: AppleTransactionInfo,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = normalizeString(source[key]);
    if (value) {
      return value;
    }
  }

  return undefined;
}

function mapBaseValidationFields(
  transactionInfo: AppleTransactionInfo,
  fallback: AppleTransactionData,
): AppleValidationFields {
  const transactionId =
    firstNonEmptyString(transactionInfo, ['transactionId', 'transaction_id']) ||
    normalizeString(fallback.transactionId);
  const originalTransactionId =
    firstNonEmptyString(transactionInfo, [
      'originalTransactionId',
      'original_transaction_id',
    ]) ||
    normalizeString(fallback.originalTransactionId) ||
    transactionId;
  const productId =
    firstNonEmptyString(transactionInfo, ['productId', 'product_id']) ||
    normalizeString(fallback.productId);
  const appAccountToken = firstNonEmptyString(transactionInfo, [
    'appAccountToken',
    'app_account_token',
  ]);
  const startDate = firstValidStoreDate(transactionInfo, [
    'purchaseDate',
    'purchaseDateMs',
    'purchase_date_ms',
    'purchase_date',
    'originalPurchaseDate',
    'originalPurchaseDateMs',
    'original_purchase_date_ms',
    'original_purchase_date',
  ]);

  return {
    appAccountToken,
    originalTransactionId,
    productId,
    startDate,
    transactionId,
  };
}

export function mapAppleSubscriptionValidation(
  transactionInfo: AppleTransactionInfo,
  fallback: AppleTransactionData,
): StoreValidationResult {
  const baseFields = { ...mapBaseValidationFields(transactionInfo, fallback), ...appleSubscriptionOffer(transactionInfo) };

  // The upgrade has its own transaction; this one still carries its old end date.
  if (transactionInfo.isUpgraded === true) {
    return {
      ...baseFields,
      status: 'invalid',
      message: 'Transaction was replaced by an upgrade',
    };
  }

  const revocationDate = parseRevocationDate(transactionInfo);
  if (revocationDate) {
    return {
      ...baseFields,
      status: 'expired',
      message: 'Transaction was revoked',
      expiresDate: revocationDate,
      revokedAt: revocationDate,
    };
  }

  const expiresDate = firstValidStoreDate(transactionInfo, [
    'expiresDate',
    'expiresDateMs',
    'expires_date_ms',
    'expires_date',
    'expirationDate',
    'expirationDateMs',
  ]);

  if (!expiresDate) {
    return {
      ...baseFields,
      status: 'error',
      message: 'No expiration date found',
    };
  }

  return {
    ...baseFields,
    status: expiresDate.getTime() <= Date.now() ? 'expired' : 'valid',
    expiresDate,
  };
}

export function mapAppleOneTimePurchaseValidation(
  transactionInfo: AppleTransactionInfo,
  fallback: AppleTransactionData,
): StoreValidationResult {
  const baseFields = { ...mapBaseValidationFields(transactionInfo, fallback), ...appleSubscriptionOffer(transactionInfo) };
  const revocationDate = parseRevocationDate(transactionInfo);

  if (revocationDate) {
    return {
      ...baseFields,
      status: 'invalid',
      message: 'Transaction was revoked',
    };
  }

  if (!baseFields.transactionId || !baseFields.productId) {
    return {
      ...baseFields,
      status: 'error',
      message: 'Missing transaction or product information',
    };
  }

  return {
    ...baseFields,
    status: 'valid',
  };
}
