import { IapSubscriptionService } from './iapSubscriptionService';
import type { User } from '../lib/prisma';
import prisma from '../lib/database';
import { logger } from '../lib/logger';
import { validateAppleTransactionOwnership } from './apple/appleTransactionOwnership';
import { claimNativeOffer, readNativeCheckout } from './nativeCheckout';
import { IapProductService } from './iapProductService';
import { IAPReceiptValidator } from './iapReceiptValidator';
import { isOwnerConflict, type StoreValidationResult } from './subscription/storeSubscriptionState';
import { SubscriptionService } from './subscriptionService';

type AppleItem = {
  transactionId: string;
  originalTransactionId?: string;
  productId?: string;
  appAccountToken?: string;
};

type GoogleItem = {
  purchaseToken: string;
  productId: string;
  packageName: string;
};

/** What a phone reports about its own store purchases. Nothing in it is trusted before the store confirms it. */
export type IapSyncRequest = {
  appleSubscriptions?: AppleItem[];
  googleSubscriptions?: GoogleItem[];
  appleProducts?: AppleItem[];
  googleProducts?: GoogleItem[];
};

export type IapSyncResult = {
  appleTransactionIds: string[];
  googlePurchaseTokens: string[];
  failures: IapSyncFailure[];
};

type IapSyncServices = {
  validator: IAPReceiptValidator;
  iapProductService: IapProductService;
  subscriptionService: SubscriptionService;
};

type IapSyncFailureCode = 'VALIDATION_FAILED' | 'NOT_OWNED' | 'INVALID' | 'PROCESSING_FAILED';

type IapSyncFailure = {
  provider: 'APPLE' | 'GOOGLE';
  kind: 'subscription' | 'product';
  reference: string;
  code: IapSyncFailureCode;
  retryable: boolean;
};

class IapSyncError extends Error {
  constructor(
    readonly code: IapSyncFailureCode,
    readonly retryable: boolean,
    message: string,
  ) {
    super(message);
  }
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed || undefined;
}

/** Runs every item and returns the store references the client may finish. */
async function syncItems<T>(
  items: T[],
  provider: IapSyncFailure['provider'],
  kind: IapSyncFailure['kind'],
  failures: IapSyncFailure[],
  syncItem: (item: T) => Promise<string[]>,
  referenceOf: (item: T) => string,
): Promise<string[]> {
  const processed: string[] = [];

  for (const item of items) {
    try {
      processed.push(...await syncItem(item));
    } catch (error) {
      const failure = toSyncError(error);
      logger.error(`${provider} ${kind} sync failed (${failure.code}): ${failure.message}`);
      failures.push({
        provider,
        kind,
        reference: referenceOf(item),
        code: failure.code,
        retryable: failure.retryable,
      });
    }
  }

  return processed;
}

function toSyncError(error: unknown): IapSyncError {
  if (error instanceof IapSyncError) {
    return error;
  }

  const message = (error as Error).message;
  return isOwnerConflict(error)
    ? new IapSyncError('NOT_OWNED', false, message)
    : new IapSyncError('PROCESSING_FAILED', true, message);
}

/**
 * INVALID lets the client finish the store transaction, so it is used only when
 * the store itself says that the purchase gives nothing (refunded, canceled).
 */
function assertValidated(result: StoreValidationResult): void {
  if (result.status === 'error' || result.paymentPending) {
    throw new IapSyncError('VALIDATION_FAILED', true, result.message ?? 'validation failed');
  }

  if (result.status === 'invalid') {
    throw new IapSyncError('INVALID', false, result.message ?? 'purchase is invalid');
  }
}

function assertOwned(isOwned: boolean, reason: string): void {
  if (!isOwned) {
    throw new IapSyncError('NOT_OWNED', false, reason);
  }
}

async function requirePlan(provider: 'APPLE' | 'GOOGLE', productId: string, acceptedCatalogId?: string) {
  const plan = productId
    ? await prisma.subscriptionPlan.findUnique({
      where: acceptedCatalogId ? { id: acceptedCatalogId }
        : provider === 'APPLE' ? { appleProductId: productId } : { googleProductId: productId },
    })
    : null;
  if (!plan) {
    throw new Error(`No matching plan found for product ID: ${productId}`);
  }
  return plan;
}

function appleTransactionIdOf(item: AppleItem): string {
  return normalizeOptionalString(item.transactionId)
    ?? normalizeOptionalString(item.originalTransactionId)
    ?? '';
}

function toAppleTransactionData(item: AppleItem) {
  return {
    transactionId: appleTransactionIdOf(item),
    originalTransactionId: normalizeOptionalString(item.originalTransactionId),
    productId: normalizeOptionalString(item.productId),
    appAccountToken: normalizeOptionalString(item.appAccountToken),
  };
}

function assertAppleOwnership(
  userId: string,
  verifiedAppAccountToken: string | undefined,
  existingOwnerUserId: string | undefined,
): void {
  assertOwned(!existingOwnerUserId || existingOwnerUserId === userId, 'purchase is already linked to another user');
  const ownership = validateAppleTransactionOwnership({
    authenticatedUserId: userId,
    existingOwnerUserId,
    verifiedAppAccountToken,
  });
  assertOwned(ownership.isAuthorized, ownership.isAuthorized ? '' : ownership.reason);
}

async function syncAppleSubscription(
  item: AppleItem,
  user: User,
  { validator, subscriptionService }: IapSyncServices,
): Promise<string[]> {
  const data = toAppleTransactionData(item);
  const result = await validator.validateAppleReceipt(data);
  assertValidated(result);

  const transactionId = result.transactionId ?? data.transactionId;
  const originalTransactionId =
    result.originalTransactionId ?? data.originalTransactionId ?? transactionId;
  const existing = await prisma.subscription.findUnique({
    where: { appleOriginalTransactionId: originalTransactionId },
    select: { userId: true },
  });
  const attempt = await readNativeCheckout('APPLE', result.appAccountToken);
  assertAppleOwnership(user.id, attempt?.userId ?? result.appAccountToken, existing?.userId);

  const sku = result.productId ?? data.productId ?? '';
  const acceptedOffer = await claimNativeOffer(attempt, 'SUBSCRIPTION', result.productId ?? '', originalTransactionId);
  const plan = await requirePlan('APPLE', sku, acceptedOffer?.catalogId);
  if (!result.expiresDate) {
    throw new Error('Apple subscription validation did not provide expiresDate');
  }

  await subscriptionService.createOrUpdateAppleSubscription(
    user,
    plan,
    originalTransactionId,
    result.expiresDate,
    result.startDate,
    transactionId,
    { revokedAt: result.revokedAt, isTrial: result.isTrial, orderEvidence: result.orderEvidence, ...(acceptedOffer && { acceptedOffer }) },
  );
  if (result.revokedAt) throw new IapSyncError('INVALID', false, 'Apple revoked this transaction');
  if (result.status === 'expired') return [];
  return [transactionId];
}

async function syncAppleProduct(
  item: AppleItem,
  user: User,
  { validator, iapProductService }: IapSyncServices,
): Promise<string[]> {
  const data = toAppleTransactionData(item);
  const result = await validator.validateAppleReceiptForOneTimePurchase(data);
  assertValidated(result);

  const transactionId = result.transactionId ?? data.transactionId;
  const existing = await prisma.oneTimePurchase.findFirst({
    where: { provider: 'APPLE', appleTransactionId: transactionId },
    select: { userId: true, status: true },
  });
  const attempt = await readNativeCheckout('APPLE', result.appAccountToken);
  assertAppleOwnership(user.id, attempt?.userId ?? result.appAccountToken, existing?.userId);
  if (existing?.status === 'REFUNDED') {
    throw new IapSyncError('INVALID', false, 'This Apple transaction was refunded');
  }

  const acceptedOffer = await claimNativeOffer(attempt, 'PRODUCT', result.productId ?? '', transactionId);
  await iapProductService.processAppleOneTimePurchase(
    user,
    result.productId ?? data.productId ?? '',
    transactionId,
    result.orderEvidence,
    undefined,
    acceptedOffer,
  );
  return [transactionId];
}

/** The configured app wins over the client's claim. */
function resolveGooglePackageName(item: GoogleItem): string {
  const configured = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  if (configured && item.packageName && item.packageName !== configured) {
    logger.warn(`Google package name mismatch. Using configured value: ${configured}`);
  }

  const packageName = configured || item.packageName;
  if (!packageName) {
    throw new Error('Google package name is missing');
  }
  return packageName;
}

function assertGoogleOwnership(
  userId: string,
  result: StoreValidationResult,
  existingOwnerUserId: string | undefined,
): void {
  const verifiedOwnerId = normalizeOptionalString(result.obfuscatedExternalAccountId)
    ?? normalizeOptionalString(result.obfuscatedExternalProfileId);

  assertOwned(
    !existingOwnerUserId || existingOwnerUserId === userId,
    'purchase is already linked to another user',
  );
  assertOwned(
    (verifiedOwnerId ?? existingOwnerUserId) === userId,
    verifiedOwnerId ? 'verified owner does not match' : 'missing verified owner id',
  );
}

async function syncGoogleSubscription(
  item: GoogleItem,
  user: User,
  { validator, subscriptionService }: IapSyncServices,
): Promise<string[]> {
  const { purchaseToken, productId } = item;
  const packageName = resolveGooglePackageName(item);
  const readAt = new Date();
  const result = await validator.validateGoogleReceipt({ purchaseToken, productId, packageName });

  const known = await prisma.subscription.findMany({
    where: {
      googlePurchaseToken: {
        in: [purchaseToken, ...(result.linkedPurchaseToken ? [result.linkedPurchaseToken] : [])],
      },
    },
    select: { userId: true, googlePurchaseToken: true },
  });
  const existing = known.find((row) => row.googlePurchaseToken === purchaseToken) ?? known[0];

  // An unpaid renewal of a subscription we already know is a grace period or
  // account hold. An unpaid new purchase gives nothing yet.
  const isUnpaidRenewal = result.paymentPending === true
    && existing?.googlePurchaseToken === purchaseToken;
  if (!isUnpaidRenewal) {
    assertValidated(result);
  }
  assertGoogleOwnership(user.id, result, existing?.userId);

  const attempt = await readNativeCheckout('GOOGLE', result.obfuscatedExternalProfileId);
  assertOwned(!attempt || attempt.userId === user.id, 'verified checkout belongs to another user');
  const sku = result.productId ?? productId;
  const acceptedOffer = await claimNativeOffer(attempt, 'SUBSCRIPTION', sku, purchaseToken);
  const plan = await requirePlan('GOOGLE', sku, acceptedOffer?.catalogId);
  if (!result.expiresDate) {
    throw new Error('Google subscription validation did not provide expiresDate');
  }

  await subscriptionService.createOrUpdateGoogleSubscription(
    user,
    plan,
    purchaseToken,
    result.orderId ?? '',
    result.expiresDate,
    result.isCancelled ?? false,
    result.linkedPurchaseToken,
    result.startDate,
    { readAt, paymentPending: isUnpaidRenewal, isTrial: result.isTrial, orderEvidence: result.orderEvidence,
      ...(acceptedOffer && { acceptedOffer }) },
  );
  if (!isUnpaidRenewal && result.acknowledgementPending) {
    await new IapSubscriptionService().finalizeGoogleSubscriptionPurchase(packageName, plan.googleProductId ?? productId, purchaseToken);
  }
  if (isUnpaidRenewal) assertValidated(result);
  if (result.status === 'expired') return [];
  return [purchaseToken];
}

async function syncGoogleProduct(
  item: GoogleItem,
  user: User,
  { validator, iapProductService }: IapSyncServices,
): Promise<string[]> {
  const { purchaseToken, productId } = item;
  const packageName = resolveGooglePackageName(item);
  const completed = await prisma.oneTimePurchase.findFirst({
    where: { provider: 'GOOGLE', iapReceiptData: purchaseToken, googleCompletedAt: { not: null } },
    select: { userId: true, product: { select: { googleProductId: true } }, status: true },
  });
  if (completed) {
    assertGoogleOwnership(user.id, { status: 'valid' }, completed.userId);
    if (completed.product.googleProductId === productId && completed.status === 'SUCCEEDED') return [purchaseToken];
  }
  const result = await validator.validateGoogleReceipt({ purchaseToken, productId, packageName });
  assertValidated(result);

  const orderId = normalizeOptionalString(result.orderId);
  const existing = await prisma.oneTimePurchase.findFirst({
    where: {
      provider: 'GOOGLE',
      OR: [{ iapReceiptData: purchaseToken }, ...(orderId ? [{ googleOrderId: orderId }] : [])],
    },
    select: { userId: true, status: true },
  });
  assertGoogleOwnership(user.id, result, existing?.userId);
  if (existing?.status === 'REFUNDED') {
    throw new IapSyncError('INVALID', false, 'This Google purchase was refunded');
  }

  const attempt = await readNativeCheckout('GOOGLE', result.obfuscatedExternalProfileId);
  assertOwned(!attempt || attempt.userId === user.id, 'verified checkout belongs to another user');
  const sku = result.productId ?? productId;
  const acceptedOffer = await claimNativeOffer(attempt, 'PRODUCT', sku, purchaseToken);
  await iapProductService.processGoogleOneTimePurchase(
    user,
    sku,
    purchaseToken,
    orderId ?? '',
    packageName,
    result.orderEvidence,
    ...(acceptedOffer ? [acceptedOffer] as const : [] as const),
  );
  return [purchaseToken];
}

/**
 * Checks every reported purchase with its store and stores what the store says.
 *
 * Each item succeeds or fails alone: one broken purchase must not hold back the
 * others. Purchases missing from the request change nothing, because the
 * client's list is local and can be partial.
 */
export async function syncStorePurchases(user: User, request: IapSyncRequest): Promise<IapSyncResult> {
  const services: IapSyncServices = {
    validator: new IAPReceiptValidator(),
    iapProductService: new IapProductService(),
    subscriptionService: new SubscriptionService(),
  };
  const failures: IapSyncFailure[] = [];
  const purchaseTokenOf = (item: GoogleItem) => item.purchaseToken;

  const appleTransactionIds = [
    ...await syncItems(request.appleSubscriptions ?? [], 'APPLE', 'subscription', failures,
      (item) => syncAppleSubscription(item, user, services), appleTransactionIdOf),
    ...await syncItems(request.appleProducts ?? [], 'APPLE', 'product', failures,
      (item) => syncAppleProduct(item, user, services), appleTransactionIdOf),
  ];
  const googlePurchaseTokens = [
    ...await syncItems(request.googleSubscriptions ?? [], 'GOOGLE', 'subscription', failures,
      (item) => syncGoogleSubscription(item, user, services), purchaseTokenOf),
    ...await syncItems(request.googleProducts ?? [], 'GOOGLE', 'product', failures,
      (item) => syncGoogleProduct(item, user, services), purchaseTokenOf),
  ];

  return {
    appleTransactionIds: [...new Set(appleTransactionIds)],
    googlePurchaseTokens: [...new Set(googlePurchaseTokens)],
    failures,
  };
}
