import type { Subscription } from '../../lib/prisma';
import prisma from '../../lib/database';
import { AppleAppStoreApiClient } from '../apple/appleAppStoreApiClient';
import { mapAppleSubscriptionValidation } from '../apple/appleTransactionMapper';
import { IAPReceiptValidator } from '../iapReceiptValidator';
import { SubscriptionService } from '../subscriptionService';

const APPLE_GRACE_PERIOD = 4;

/**
 * Asks the store for the current state of a subscription and applies it.
 * For renewals, cancellations and refunds whose notification never arrived.
 */
export async function refreshStoreSubscription(subscription: Subscription): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: subscription.userId } });
  if (subscription.provider === 'APPLE') {
    await refreshAppleSubscription(subscription, user);
  } else {
    await refreshGoogleSubscription(subscription, user);
  }
}

type Owner = Parameters<SubscriptionService['createOrUpdateAppleSubscription']>[0];

async function refreshAppleSubscription(subscription: Subscription, user: Owner): Promise<void> {
  const originalTransactionId = subscription.appleOriginalTransactionId!;
  const state = await new AppleAppStoreApiClient().getSubscriptionState(originalTransactionId);
  // The notification that started the grace period also stored its end date.
  if (!state || state.status === APPLE_GRACE_PERIOD) {
    return;
  }

  const result = mapAppleSubscriptionValidation(state.transaction, { transactionId: originalTransactionId } as any);
  const plan = await prisma.subscriptionPlan.findUnique({ where: { appleProductId: result.productId } });
  if (!plan || !result.expiresDate) {
    throw new Error(`Apple returned an unknown product or no end date (${result.productId})`);
  }

  await new SubscriptionService().createOrUpdateAppleSubscription(
    user, plan, originalTransactionId, result.expiresDate, result.startDate, result.transactionId,
    { revokedAt: result.revokedAt, willNotRenew: state.renewal.autoRenewStatus === 0, isTrial: result.isTrial, orderEvidence: result.orderEvidence },
  );
}

async function refreshGoogleSubscription(subscription: Subscription, user: Owner): Promise<void> {
  const purchaseToken = subscription.googlePurchaseToken!;
  const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: subscription.planId } });
  const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  if (!plan.googleProductId || !packageName) {
    throw new Error('GOOGLE_PLAY_PACKAGE_NAME or the Google product ID of the plan is missing');
  }

  const readAt = new Date();
  const result = await new IAPReceiptValidator().validateGoogleReceipt({
    purchaseToken, productId: plan.googleProductId, packageName,
  });
  if (result.status === 'error' || !result.expiresDate) {
    throw new Error(result.message || 'Google returned no end date');
  }

  await new SubscriptionService().createOrUpdateGoogleSubscription(
    user, plan, purchaseToken, result.orderId ?? '', result.expiresDate, result.isCancelled ?? false,
    undefined, result.startDate, { readAt, paymentPending: result.paymentPending, isTrial: result.isTrial, orderEvidence: result.orderEvidence },
  );
}
