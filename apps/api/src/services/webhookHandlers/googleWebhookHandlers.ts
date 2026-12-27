import { logger } from '../../lib/logger';
import type { Prisma, Subscription, SubscriptionPlan, Transaction } from '../../lib/prisma';
import prisma from '../../lib/database';
import { IapSubscriptionService, type GoogleOrderEvidence } from '../iapSubscriptionService';
import { IapProductService } from '../iapProductService';
import { reverseOneTimePurchase } from '../purchaseReversal';
import { claimNativeOffer, readNativeCheckout } from '../nativeCheckout';
import { SubscriptionService } from '../subscriptionService';
import {
  isOwnerConflict,
  lockSubscription,
  recordStoreTransaction,
} from '../subscription/storeSubscriptionState';
import { endedNow } from '../subscription/storeSubscription';
import { parseStoreDateValue } from '../subscription/subscriptionPeriod';
import {
  buildWebhookEventHash,
  WebhookEventIdempotencyService,
} from '../webhookEventIdempotencyService';

// Subscription notifications that can change access or the paid period. The
// notification only says that something changed: the state is read from Google.
const STATE_CHANGE_TYPES = new Set([
  1, // RECOVERED
  2, // RENEWED
  3, // CANCELED
  4, // PURCHASED
  5, // ON_HOLD
  6, // IN_GRACE_PERIOD
  7, // RESTARTED
  9, // DEFERRED
  10, // PAUSED
  13, // EXPIRED
]);
const SUBSCRIPTION_IN_GRACE_PERIOD = 6;
const SUBSCRIPTION_REVOKED = 12;

const VOIDED_SUBSCRIPTION = 1; // productType
const QUANTITY_BASED_PARTIAL_REFUND = 2;
const PRODUCT_PURCHASED_STATE = 0;
const PAYMENT_PENDING_STATE = 0;

export class GoogleWebhookHandler {
  private readonly idempotency = new WebhookEventIdempotencyService();

  async handleNotification(notificationData: any, eventId?: string): Promise<boolean> {
    try {
      if (notificationData?.testNotification) {
        logger.info('Ignoring Google Play test notification');
        return true;
      }

      return await this.idempotency.processOnce(
        {
          provider: 'GOOGLE',
          eventId: eventId || this.buildNotificationEventId(notificationData),
          eventType: this.getNotificationEventType(notificationData),
        },
        () => this.processNotification(notificationData),
      );
    } catch (error) {
      logger.error('Error handling Google Play notification:', error);
      return false;
    }
  }

  private getNotificationEventType(notificationData: any): string {
    const voidedPurchaseNotification = notificationData?.voidedPurchaseNotification;
    if (voidedPurchaseNotification) {
      return [
        'voided_purchase',
        voidedPurchaseNotification.productType ?? 'UNKNOWN',
        voidedPurchaseNotification.refundType ?? 'UNKNOWN',
      ].join(':');
    }

    const subscriptionNotification = notificationData?.subscriptionNotification;
    if (subscriptionNotification) {
      return `subscription:${subscriptionNotification.notificationType ?? 'UNKNOWN'}`;
    }

    const oneTimeProductNotification = notificationData?.oneTimeProductNotification;
    if (oneTimeProductNotification) {
      return `one_time:${oneTimeProductNotification.notificationType ?? 'UNKNOWN'}`;
    }

    return 'UNKNOWN';
  }

  private buildNotificationEventId(notificationData: any): string {
    const voidedPurchaseNotification = notificationData?.voidedPurchaseNotification;
    const subscriptionNotification = notificationData?.subscriptionNotification;
    const oneTimeProductNotification = notificationData?.oneTimeProductNotification;
    const notification = voidedPurchaseNotification || subscriptionNotification || oneTimeProductNotification || {};

    return buildWebhookEventHash({
      packageName: notificationData?.packageName || notification.packageName || null,
      eventTimeMillis: notificationData?.eventTimeMillis || null,
      eventType: this.getNotificationEventType(notificationData),
      purchaseToken: notification.purchaseToken || null,
      orderId: notification.orderId || null,
      productId:
        notification.subscriptionId ||
        notification.sku ||
        notification.productId ||
        null,
    });
  }

  /** Acknowledged: a retry would find the same thing. */
  private acknowledgeUnmatched(reason: string): true {
    logger.warn(`Google Play notification not applied: ${reason}`);
    return true;
  }

  private async processNotification(notificationData: any): Promise<boolean> {
    if (notificationData.voidedPurchaseNotification) {
      return this.handleVoidedPurchase(
        notificationData.voidedPurchaseNotification,
        this.normalizeString(notificationData.packageName),
      );
    }

    if (notificationData.oneTimeProductNotification) {
      return this.handleOneTimeProduct(
        notificationData,
        notificationData.oneTimeProductNotification,
      );
    }

    const notification = notificationData.subscriptionNotification;
    if (!notification) {
      return this.acknowledgeUnmatched('unknown kind of notification');
    }

    const purchaseToken = this.normalizeString(notification.purchaseToken);
    if (!purchaseToken) {
      return this.acknowledgeUnmatched('subscription notification has no purchase token');
    }

    const notificationType = Number(notification.notificationType);
    if (notificationType === SUBSCRIPTION_REVOKED) {
      return this.handleSubscriptionRevoked(purchaseToken);
    }

    if (!STATE_CHANGE_TYPES.has(notificationType)) {
      return this.acknowledgeUnmatched(
        `subscription notification type ${notification.notificationType} changes no local state`,
      );
    }

    return this.refreshSubscription(
      notificationData.packageName,
      purchaseToken,
      notificationType,
      this.normalizeString(notification.subscriptionId),
    );
  }

  private normalizeString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed || undefined;
  }

  /** Reads the subscription from Google and stores what Google says now. */
  private async refreshSubscription(
    notificationPackageName: unknown,
    purchaseToken: string,
    notificationType: number,
    notifiedProductId?: string,
  ): Promise<boolean> {
    const packageName = this.normalizeString(notificationPackageName);
    if (!packageName) {
      return this.acknowledgeUnmatched('subscription notification has no package name');
    }

    const existing = await prisma.subscription.findUnique({
      where: { googlePurchaseToken: purchaseToken },
      include: { plan: true, user: true },
    });

    const iapService = new IapSubscriptionService();
    const readAt = new Date();
    // Google deprecated subscriptionId in the notification and can leave it out.
    const productId = notifiedProductId
      ?? await iapService.getGoogleSubscriptionProductId(packageName, purchaseToken);
    const purchase = await iapService.verifyGoogleReceipt(
      packageName,
      productId,
      purchaseToken,
    );

    if (purchase.gone) {
      return this.acknowledgeUnmatched('Google no longer knows the purchase');
    }
    if (purchase.error) {
      throw new Error(`Google Play verification failed: ${purchase.message}`);
    }
    if (purchase.kind !== 'androidpublisher#subscriptionPurchase') {
      return this.acknowledgeUnmatched('purchase is not a subscription');
    }

    const expiresDate = parseStoreDateValue(purchase.expiryTimeMillis);
    if (!expiresDate) {
      throw new Error('Google Play verification has no expiry time');
    }

    const paymentPending = purchase.paymentState === PAYMENT_PENDING_STATE;
    // An unpaid new purchase, or an old token that an upgrade already replaced.
    const givesNoAccess = expiresDate <= readAt
      || (paymentPending && notificationType !== SUBSCRIPTION_IN_GRACE_PERIOD);
    if (!existing && givesNoAccess) {
      return this.acknowledgeUnmatched('purchase is unknown and gives no access');
    }

    const user = existing?.user ?? await this.findPurchaseOwner(purchase);
    if (!user) {
      return this.acknowledgeUnmatched('subscription has no matching user');
    }

    const checkout = await readNativeCheckout('GOOGLE', purchase.obfuscatedExternalProfileId);
    if (checkout && checkout.userId !== user.id) return this.acknowledgeUnmatched('checkout belongs to another user');
    const acceptedOffer = await claimNativeOffer(checkout, 'SUBSCRIPTION', productId, purchaseToken);
    const plan = await prisma.subscriptionPlan.findUnique({
      where: acceptedOffer ? { id: acceptedOffer.catalogId } : { googleProductId: productId },
    }) ?? existing?.plan;
    if (!plan) {
      throw new Error(`No plan for Google product ID: ${productId}`);
    }

    try {
      await new SubscriptionService().createOrUpdateGoogleSubscription(
        user,
        plan,
        purchaseToken,
        purchase.orderId ?? '',
        expiresDate,
        purchase.cancelReason !== null && purchase.cancelReason !== undefined,
        purchase.linkedPurchaseToken,
        parseStoreDateValue(purchase.startTimeMillis),
        { readAt, paymentPending, isTrial: purchase.paymentState === 2, orderEvidence: purchase.orderEvidence,
          ...(acceptedOffer && { acceptedOffer }) },
      );
      if (!givesNoAccess && purchase.acknowledgementState === 0) {
        await iapService.finalizeGoogleSubscriptionPurchase(packageName, productId, purchaseToken);
      }
    } catch (error) {
      if (!isOwnerConflict(error)) {
        throw error;
      }
      return this.acknowledgeUnmatched('subscription belongs to another user');
    }

    return true;
  }

  private async findPurchaseOwner(purchase: any) {
    const userId = purchase.obfuscatedExternalAccountId
      || purchase.obfuscatedExternalProfileId;
    if (userId) {
      return prisma.user.findUnique({ where: { id: userId } });
    }
    if (!purchase.linkedPurchaseToken) {
      return null;
    }

    const replaced = await prisma.subscription.findUnique({
      where: { googlePurchaseToken: purchase.linkedPurchaseToken },
      include: { user: true },
    });
    return replaced?.user ?? null;
  }

  private async handleSubscriptionRevoked(purchaseToken: string): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, { googlePurchaseToken: purchaseToken });
      if (!subscription) {
        return this.acknowledgeUnmatched('revoked subscription is unknown');
      }

      await this.endSubscription(tx, subscription);
      return true;
    });
  }

  private async endSubscription(
    tx: Prisma.TransactionClient,
    subscription: Subscription,
    refundedOrderId?: string,
  ): Promise<void> {
    const now = new Date();
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        ...endedNow(subscription, now),
        canceledAt: subscription.canceledAt ?? now,
        lastProviderEventAt: now,
        ...(refundedOrderId ? { googleCurrentOrderId: refundedOrderId } : {}),
      },
    });
  }

  /**
   * What Google knows about the subscription behind a voided order. Our own rows
   * cannot decide this alone: renewals can be missing in them.
   */
  private async readVoidedSubscription(packageName: string | undefined, purchaseToken: string): Promise<any> {
    if (!packageName) {
      throw new Error('Voided purchase notification has no package name');
    }

    const iapService = new IapSubscriptionService();
    const stored = await prisma.subscription.findUnique({
      where: { googlePurchaseToken: purchaseToken },
      include: { plan: true },
    });
    const productId = stored?.plan.googleProductId
      ?? await iapService.getGoogleSubscriptionProductId(packageName, purchaseToken);
    const purchase = await iapService.verifyGoogleReceipt(packageName, productId, purchaseToken);
    if (purchase.error && !purchase.gone) {
      throw new Error(`Google Play verification failed: ${purchase.message}`);
    }
    return { ...purchase, verifiedProductId: productId };
  }

  private async handleVoidedPurchase(notification: any, packageName: string | undefined): Promise<boolean> {
    const purchaseToken = this.normalizeString(notification.purchaseToken);
    const orderId = this.normalizeString(notification.orderId);

    if (Number(notification.refundType) === QUANTITY_BASED_PARTIAL_REFUND) {
      if (!packageName || !purchaseToken || !orderId || Number(notification.productType) === VOIDED_SUBSCRIPTION) {
        return this.acknowledgeUnmatched('partial quantity refund is missing one-time order identifiers');
      }
      return this.recordPartialProductRefund(packageName, purchaseToken, orderId);
    }

    const charge = orderId
      ? await prisma.transaction.findFirst({
        where: { provider: 'GOOGLE', type: 'CHARGE', googleOrderId: orderId },
      })
      : null;
    const knownSubscription = charge?.subscriptionId
      ? await prisma.subscription.findUnique({ where: { id: charge.subscriptionId } })
      : null;
    const token = purchaseToken ?? knownSubscription?.googlePurchaseToken;
    const isSubscriptionRefund = Number(notification.productType) === VOIDED_SUBSCRIPTION;
    if (isSubscriptionRefund && orderId && !token) {
      throw new Error('Google Play refund arrived before its subscription order was recorded');
    }
    const readAt = new Date();
    const google = token && (isSubscriptionRefund || knownSubscription)
      ? await this.readVoidedSubscription(packageName, token)
      : null;
    const providerOrder = this.normalizeString(google?.orderId);
    const orderEvidence = (providerOrder === orderId ? google?.orderEvidence : undefined)
      ?? (packageName && orderId && google?.verifiedProductId && (!charge?.amountVerified || !charge.storePeriodEnd)
        ? await new IapSubscriptionService().getOrderEvidence(packageName, orderId, google.verifiedProductId)
        : undefined);

    return prisma.$transaction(async (tx) => {
      const subscription =
        (purchaseToken
          ? await lockSubscription(tx, { googlePurchaseToken: purchaseToken })
          : null)
        ?? (charge?.subscriptionId
          ? await lockSubscription(tx, { id: charge.subscriptionId })
          : null);

      if (subscription) {
        const currentPeriodEnd = parseStoreDateValue(google?.expiryTimeMillis);
        const newerLocalRead = subscription.lastProviderEventAt && subscription.lastProviderEventAt > readAt;
        const hasCurrentPeriod = currentPeriodEnd && currentPeriodEnd.getTime() === subscription.currentPeriodEnd?.getTime();
        const currentOrder = newerLocalRead || (!providerOrder && hasCurrentPeriod)
          ? subscription.googleCurrentOrderId
          : providerOrder;
        const tokenWasReplaced = token && subscription.googlePurchaseToken !== token;
        const refundedPeriodEnd = orderEvidence?.periodEnd ?? charge?.storePeriodEnd;
        const refundedEarlierPeriod = refundedPeriodEnd && currentPeriodEnd && refundedPeriodEnd < currentPeriodEnd;
        const alreadyEnded = subscription.currentPeriodEnd && subscription.currentPeriodEnd <= readAt;
        if (!orderId || (!currentOrder && !tokenWasReplaced && !refundedEarlierPeriod && !alreadyEnded)) {
          throw new Error('Google Play refund has insufficient order or billing period evidence');
        }
        const revokesCurrentPeriod = !tokenWasReplaced && currentOrder === orderId;
        await this.refundSubscriptionOrder(tx, subscription, orderId, charge, orderEvidence, revokesCurrentPeriod);
        return true;
      }

      const filters = [
        ...(purchaseToken ? [{ iapReceiptData: purchaseToken }] : []),
        ...(orderId ? [{ googleOrderId: orderId }] : []),
      ];
      const purchase = filters.length > 0
        ? await tx.oneTimePurchase.findFirst({
          where: { provider: 'GOOGLE', OR: filters },
          select: { id: true },
        })
        : null;
      if (!purchase) {
        const expiresAt = parseStoreDateValue(google?.expiryTimeMillis);
        if (google && !google.gone && expiresAt && expiresAt > new Date() && await this.findPurchaseOwner(google)) {
          // The purchase itself is still on its way and would be granted. Google delivers this again.
          throw new Error('Google Play refund arrived before its purchase');
        }
        return this.acknowledgeUnmatched('voided purchase is unknown');
      }

      await reverseOneTimePurchase(tx, purchase.id);
      return true;
    });
  }

  private async recordPartialProductRefund(packageName: string, purchaseToken: string, orderId: string): Promise<boolean> {
    const purchase = await prisma.oneTimePurchase.findUnique({
      where: { provider_iapReceiptData: { provider: 'GOOGLE', iapReceiptData: purchaseToken } },
      include: { product: { select: { googleProductId: true } } },
    });
    if (!purchase) throw new Error('Google partial refund arrived before its purchase');
    const sku = purchase.product.googleProductId;
    if (purchase.googleOrderId !== orderId || !sku) {
      return this.acknowledgeUnmatched('partial refund does not match the stored order');
    }
    if (purchase.status === 'REFUNDED') return true;
    const refund = await new IapSubscriptionService().getPartialRefundTotal(packageName, orderId, sku, purchaseToken);
    if (!refund || (purchase.amountVerified && refund.currency !== purchase.currency)) {
      throw new Error('Google partial refund amount is not yet verified');
    }
    // Unknown charge amounts use a placeholder currency. Keep that amount
    // unknown and use the currency established by this exact order.
    await prisma.oneTimePurchase.updateMany({
      where: {
        id: purchase.id, status: 'SUCCEEDED', refundedAmountCents: { lt: refund.amountCents },
        OR: [{ amountVerified: false }, { currency: refund.currency }],
      },
      data: { refundedAmountCents: refund.amountCents, currency: refund.currency },
    });
    return true;
  }

  private async refundSubscriptionOrder(
    tx: Prisma.TransactionClient,
    subscription: Subscription & { plan: SubscriptionPlan },
    orderId: string,
    charge: Transaction | null,
    evidence: GoogleOrderEvidence | undefined,
    revokesCurrentPeriod: boolean,
  ): Promise<void> {
    const amount = charge?.amountVerified ? charge.amountCents : evidence?.amountCents;
    const currency = charge?.amountVerified ? charge.currency : evidence?.currency ?? charge?.currency;
    await recordStoreTransaction(tx, {
      provider: 'GOOGLE',
      type: 'REFUND',
      reference: orderId,
      userId: subscription.userId,
      subscriptionId: subscription.id,
      amountCents: amount ? -amount : 0,
      amountVerified: amount !== undefined,
      currency: currency ?? subscription.plan.currency,
      storePeriodEnd: evidence?.periodEnd ?? charge?.storePeriodEnd ?? undefined,
    });

    if (revokesCurrentPeriod) await this.endSubscription(tx, subscription, orderId);
  }

  private async handleOneTimeProduct(data: any, notification: any): Promise<boolean> {
    const purchaseToken = this.normalizeString(notification.purchaseToken);
    const productId = this.normalizeString(notification.sku);
    const packageName = this.normalizeString(data.packageName);
    if (!purchaseToken || !productId || !packageName) {
      return this.acknowledgeUnmatched('one-time product notification is incomplete');
    }

    const purchase = await new IapSubscriptionService().verifyGoogleReceipt(
      packageName,
      productId,
      purchaseToken,
    );
    if (purchase.gone) {
      return this.acknowledgeUnmatched('Google no longer knows the purchase');
    }
    if (purchase.error) {
      throw new Error(`Google Play verification failed: ${purchase.message}`);
    }
    if (
      purchase.kind !== 'androidpublisher#productPurchase'
      || purchase.purchaseState !== PRODUCT_PURCHASED_STATE
    ) {
      return this.acknowledgeUnmatched('one-time product is not paid');
    }
    if ((purchase.quantity ?? 1) !== 1) {
      return this.acknowledgeUnmatched('paid one-time product has unsupported quantity and needs reconciliation');
    }

    const user = await this.findPurchaseOwner(purchase);
    if (!user) {
      return this.acknowledgeUnmatched('one-time product has no matching user');
    }

    try {
      const checkout = await readNativeCheckout('GOOGLE', purchase.obfuscatedExternalProfileId);
      if (checkout && checkout.userId !== user.id) return this.acknowledgeUnmatched('checkout belongs to another user');
      const acceptedOffer = await claimNativeOffer(checkout, 'PRODUCT', productId, purchaseToken);
      await new IapProductService().processGoogleOneTimePurchase(
        user,
        productId,
        purchaseToken,
        purchase.orderId || '',
        packageName,
        purchase.orderEvidence,
        ...(acceptedOffer ? [acceptedOffer] as const : [] as const),
      );
    } catch (error) {
      if (!isOwnerConflict(error)) {
        throw error;
      }
      return this.acknowledgeUnmatched('one-time product belongs to another user');
    }
    return true;
  }
}
