import { lockAccount } from '../currentAccount';
import { snapshotProductOffer, storeMoney } from '../offers';
import { claimNativeOffer, readNativeCheckout } from '../nativeCheckout';
import { appleSubscriptionOffer } from '../apple/appleTransactionMapper';
import { logger } from '../../lib/logger';
import type { Prisma, Subscription, SubscriptionPlan, User } from "../../lib/prisma";
import prisma from "../../lib/database";
import {
  isAppleAppStoreEnvironmentAllowed,
  resolveAppleAppStoreEnvironments,
} from "../apple/appleAppStoreEnvironment";
import {
  AppleSignedDataVerifier,
  type AppleSignedDataKind,
} from "../apple/appleSignedDataVerifier";
import { IapProductService } from "../iapProductService";
import {
  restoreOneTimePurchase,
  reverseOneTimePurchase,
} from "../purchaseReversal";
import { SubscriptionService } from "../subscriptionService";
import {
  isOwnerConflict,
  lockSubscription,
  recordStoreTransaction,
  setStoreRefundReversed,
} from "../subscription/storeSubscriptionState";
import { firstValidStoreDate } from "../subscription/subscriptionPeriod";
import {
  buildWebhookEventHash,
  WebhookEventIdempotencyService,
} from "../webhookEventIdempotencyService";

type AppleInfo = Record<string, any>;

type AppleNotification = {
  type: string;
  subtype: string | null;
  signedAt: Date;
  transactionInfo: AppleInfo;
  renewalInfo: AppleInfo;
};

type AppleTransaction = {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  userId: string | null;
  checkout: Awaited<ReturnType<typeof readNativeCheckout>>;
  purchaseDate: Date | null;
  expiresDate: Date | null;
  revocationDate: Date | null;
  orderEvidence?: ReturnType<typeof appleSubscriptionOffer>['orderEvidence'];
  revocationPercentage?: number;
};

function appleRefundAmount(amount: number, percentage: number | undefined): number {
  // Apple expresses 100 percent as 100,000. Older full refunds omit the field.
  return percentage === undefined ? amount
    : Number.isSafeInteger(percentage) && percentage >= 0 && percentage <= 100_000
      ? Math.round(amount * percentage / 100_000) : 0;
}

type SubscriptionChange = Prisma.SubscriptionUncheckedUpdateInput;
type Handler = (notification: AppleNotification) => Promise<boolean>;

const AUTO_RENEWABLE = "Auto-Renewable Subscription";

export class AppleWebhookHandler {
  private readonly signedDataVerifier = new AppleSignedDataVerifier();
  private readonly idempotency = new WebhookEventIdempotencyService();

  // Every other type (TEST, PRICE_INCREASE, REFUND_DECLINED, CONSUMPTION_REQUEST,
  // RENEWAL_EXTENSION, types Apple adds later) changes no local state.
  private readonly handlers: Partial<Record<string, Handler>> = {
    SUBSCRIBED: (n) => this.handlePaidPeriod(n),
    DID_RENEW: (n) => this.handlePaidPeriod(n),
    RENEWAL_EXTENDED: (n) => this.handlePaidPeriod(n),
    OFFER_REDEEMED: (n) => this.handlePlanChange(n),
    DID_CHANGE_RENEWAL_PREF: (n) => this.handlePlanChange(n),
    DID_CHANGE_RENEWAL_STATUS: (n) => this.handleRenewalStatus(n),
    DID_FAIL_TO_RENEW: (n) => this.handleFailedRenewal(n),
    EXPIRED: (n) => this.handleExpired(n),
    GRACE_PERIOD_EXPIRED: (n) => this.handleExpired(n),
    ONE_TIME_CHARGE: (n) => this.handleOneTimeCharge(n),
    REFUND: (n) => this.handleRevocation(n),
    REVOKE: (n) => this.handleRevocation(n),
    REFUND_REVERSED: (n) => this.handleRefundReversed(n),
  };

  /** False: refused, or another delivery of it is being processed. Throws when processing fails. */
  async handleNotification(payload: any): Promise<boolean> {
    try {
      const signedPayload = payload.signedPayload;
      if (!signedPayload) {
        logger.error("No signedPayload in Apple notification");
        return false;
      }

      const decoded = await this.signedDataVerifier.verifyAndDecode<AppleInfo>(
        signedPayload,
        "notification",
      );
      if (!decoded) {
        return false;
      }

      const type = this.normalizeString(decoded.notificationType) ?? "UNKNOWN";
      const subtype = this.normalizeString(decoded.subtype);
      const handler = this.handlers[type];
      // RENEWAL_EXTENSION summaries carry `summary` instead of `data`.
      const source = decoded.data ?? decoded.summary;
      if (!source && !handler) {
        logger.warn(`Ignoring Apple notification type: ${type}`);
        return true;
      }

      const notification = await this.readNotification(decoded, type, subtype, source);
      if (!notification) {
        return false;
      }

      logger.info(`Apple notification: type=${type}, subtype=${subtype}`);

      return await this.idempotency.processOnce(
        {
          provider: "APPLE",
          eventId:
            this.normalizeString(decoded.notificationUUID) ??
            buildWebhookEventHash({ signedPayload }),
          eventType: subtype ? `${type}:${subtype}` : type,
        },
        async () => {
          if (!handler) {
            logger.warn(`Ignoring Apple notification type: ${type}`);
            return true;
          }
          return handler(notification);
        },
      );
    } catch (error) {
      logger.error("Error handling Apple notification:", error);
      throw error;
    }
  }

  private normalizeString(value: unknown): string | null {
    return typeof value === "string" ? value.trim() || null : null;
  }

  /** Checks app and environment and decodes the nested JWS. Null means refuse. */
  private async readNotification(
    decoded: AppleInfo,
    type: string,
    subtype: string | null,
    source: AppleInfo | undefined,
  ): Promise<AppleNotification | null> {
    const data = source ?? {};
    if (!this.environmentMatches(data.environment)) {
      return null;
    }

    const [transactionInfo, renewalInfo] = await Promise.all([
      this.decodeNested(data.signedTransactionInfo, "transaction"),
      this.decodeNested(data.signedRenewalInfo, "renewalInfo"),
    ]);
    if (!transactionInfo || !renewalInfo) {
      return null;
    }

    const bundleId = process.env.APPLE_APP_BUNDLE_ID?.trim();
    const hasWrongBundle =
      !bundleId ||
      data.bundleId !== bundleId ||
      (transactionInfo.bundleId !== undefined &&
        transactionInfo.bundleId !== bundleId);
    if (hasWrongBundle) {
      logger.error(`Apple notification bundleId mismatch: ${data.bundleId}`);
      return null;
    }

    const signedAt = firstValidStoreDate(decoded, ["signedDate"]);
    if (!signedAt) {
      logger.error("Apple notification has no signedDate");
      return null;
    }

    return { type, subtype, signedAt, transactionInfo, renewalInfo };
  }

  private environmentMatches(environment: unknown): boolean {
    const allowed = resolveAppleAppStoreEnvironments(
      process.env.APPLE_APP_STORE_SERVER_ENVIRONMENT,
    );
    if (isAppleAppStoreEnvironmentAllowed(environment, allowed)) {
      return true;
    }

    logger.error(`Apple notification environment mismatch: ${environment}`);
    return false;
  }

  /** Empty when Apple did not send the field, null when it cannot be trusted. */
  private async decodeNested(
    value: unknown,
    kind: AppleSignedDataKind,
  ): Promise<AppleInfo | null> {
    if (value === undefined || value === null) {
      return {};
    }

    return this.signedDataVerifier.verifyAndDecode<AppleInfo>(
      String(value),
      kind,
    );
  }

  private async readTransaction({
    type,
    transactionInfo,
  }: AppleNotification): Promise<AppleTransaction | null> {
    const transactionId = this.normalizeString(transactionInfo.transactionId);
    const productId = this.normalizeString(transactionInfo.productId);
    if (!transactionId || !productId) {
      logger.error(`Apple ${type} notification has no usable transaction`);
      return null;
    }

    const appAccountToken = this.normalizeString(transactionInfo.appAccountToken);
    const checkout = await readNativeCheckout('APPLE', appAccountToken);
    return {
      transactionId,
      originalTransactionId:
        this.normalizeString(transactionInfo.originalTransactionId) ??
        transactionId,
      productId,
      userId: checkout?.userId ?? appAccountToken,
      checkout,
      purchaseDate: firstValidStoreDate(transactionInfo, ["purchaseDate"]),
      expiresDate: firstValidStoreDate(transactionInfo, ["expiresDate"]),
      revocationDate: firstValidStoreDate(transactionInfo, ["revocationDate"]),
      ...appleSubscriptionOffer(transactionInfo),
      revocationPercentage: transactionInfo.revocationPercentage,
    };
  }

  private isOneTimePurchase({ transactionInfo }: AppleNotification): boolean {
    return transactionInfo.type
      ? transactionInfo.type !== AUTO_RENEWABLE
      : transactionInfo.expiresDate === undefined;
  }

  private willNotRenew({ renewalInfo }: AppleNotification): boolean | undefined {
    return renewalInfo.autoRenewStatus === undefined
      ? undefined
      : renewalInfo.autoRenewStatus === 0;
  }

  /** Acknowledged: a retry would find the same thing. */
  private acknowledgeUnmatched({ type }: AppleNotification, reason: string): true {
    logger.warn(`Apple ${type} notification not applied: ${reason}`);
    return true;
  }

  /**
   * Finds who owns the subscription and which plan was bought, then stores the
   * transaction. Returns null when it belongs to nobody we know.
   */
  private async applyTransaction(
    notification: AppleNotification,
    transaction: AppleTransaction,
    revokedAt?: Date,
  ): Promise<Subscription | null> {
    const existing = await prisma.subscription.findUnique({
      where: { appleOriginalTransactionId: transaction.originalTransactionId },
      include: { plan: true, user: true },
    });
    const user: User | null =
      existing?.user ??
      (transaction.userId
        ? await prisma.user.findUnique({ where: { id: transaction.userId } })
        : null);
    if (!user) {
      return null;
    }

    if (transaction.checkout && transaction.checkout.userId !== user.id) {
      throw new Error('Verified Apple checkout belongs to another user');
    }
    const acceptedOffer = await claimNativeOffer(
      transaction.checkout, 'SUBSCRIPTION', transaction.productId, transaction.originalTransactionId,
    );
    const plan: SubscriptionPlan | null =
      (await prisma.subscriptionPlan.findUnique({
        where: acceptedOffer ? { id: acceptedOffer.catalogId } : { appleProductId: transaction.productId },
      })) ??
      existing?.plan ??
      null;
    if (!plan) {
      throw new Error(`No plan for Apple product ID: ${transaction.productId}`);
    }

    const expiresDate =
      transaction.expiresDate ?? (revokedAt && existing?.currentPeriodEnd);
    if (!expiresDate) {
      throw new Error("Apple subscription transaction has no expiresDate");
    }
    return new SubscriptionService().createOrUpdateAppleSubscription(
      user,
      plan,
      transaction.originalTransactionId,
      expiresDate,
      transaction.purchaseDate,
      transaction.transactionId,
      {
        eventAt: notification.signedAt,
        willNotRenew: this.willNotRenew(notification),
        revokedAt,
        ...appleSubscriptionOffer(notification.transactionInfo),
        ...(acceptedOffer && { acceptedOffer }),
      },
    );
  }

  private async handlePaidPeriod(notification: AppleNotification): Promise<boolean> {
    const transaction = await this.readTransaction(notification);
    if (!transaction) {
      return false;
    }

    const existingOwner = transaction.userId
      ? await prisma.subscription.findUnique({
          where: { appleOriginalTransactionId: transaction.originalTransactionId },
          select: { userId: true },
        })
      : null;
    if (existingOwner && existingOwner.userId !== transaction.userId) {
      return this.acknowledgeUnmatched(
        notification,
        "subscription belongs to another user",
      );
    }

    const subscription = await this.applyTransaction(notification, transaction);
    return subscription
      ? true
      : this.acknowledgeUnmatched(notification, "no matching user");
  }

  /** Upgrades start a new period now. Downgrades arrive later with DID_RENEW. */
  private async handlePlanChange(notification: AppleNotification): Promise<boolean> {
    const takesEffectNow =
      notification.subtype === "UPGRADE" ||
      (notification.type === "OFFER_REDEEMED" &&
        notification.subtype !== "DOWNGRADE");
    return takesEffectNow ? this.handlePaidPeriod(notification) : true;
  }

  /**
   * Changes the status of the current period. Events about an earlier period,
   * or older than the last applied event, are ignored.
   */
  private async changeStatus(
    notification: AppleNotification,
    change: (current: Subscription) => SubscriptionChange,
  ): Promise<boolean> {
    const transaction = await this.readTransaction(notification);
    if (!transaction) {
      return false;
    }

    const where = {
      appleOriginalTransactionId: transaction.originalTransactionId,
    };
    const isKnown = await prisma.subscription.findUnique({
      where,
      select: { id: true },
    });
    if (!isKnown && !(await this.applyTransaction(notification, transaction))) {
      return this.acknowledgeUnmatched(notification, "no matching subscription");
    }

    await prisma.$transaction(async (tx) => {
      const current = await lockSubscription(tx, where);
      if (!current) {
        return;
      }

      const isOutdated =
        (current.lastProviderEventAt &&
          notification.signedAt < current.lastProviderEventAt) ||
        (transaction.purchaseDate &&
          current.currentPeriodStart &&
          transaction.purchaseDate < current.currentPeriodStart);
      if (isOutdated) {
        logger.info(`Ignoring outdated Apple ${notification.type} notification`);
        return;
      }

      await tx.subscription.update({
        where: { id: current.id },
        data: {
          ...change(current),
          lastProviderEventAt: notification.signedAt,
        },
      });
    });
    return true;
  }

  private async handleRenewalStatus(notification: AppleNotification): Promise<boolean> {
    const willNotRenew = this.willNotRenew(notification);
    return this.changeStatus(notification, (current) => {
      if (willNotRenew && current.status === "ACTIVE") {
        return { status: "CANCELED", canceledAt: notification.signedAt };
      }
      if (willNotRenew === false && current.status === "CANCELED") {
        return { status: "ACTIVE", canceledAt: null };
      }
      return {};
    });
  }

  private async handleFailedRenewal(notification: AppleNotification): Promise<boolean> {
    if (notification.subtype !== "GRACE_PERIOD") {
      return this.handleExpired(notification);
    }

    const graceEnd = firstValidStoreDate(notification.renewalInfo, [
      "gracePeriodExpiresDate",
    ]);
    return this.changeStatus(notification, (current) => ({
      status: "PAST_DUE",
      currentPeriodEnd: graceEnd ?? current.currentPeriodEnd,
    }));
  }

  private async handleExpired(notification: AppleNotification): Promise<boolean> {
    return this.changeStatus(notification, () => ({ status: "EXPIRED" }));
  }

  private async handleOneTimeCharge(notification: AppleNotification): Promise<boolean> {
    const transaction = await this.readTransaction(notification);
    if (!transaction) {
      return false;
    }

    const user = transaction.userId
      ? await prisma.user.findUnique({ where: { id: transaction.userId } })
      : null;
    if (!user || transaction.revocationDate) {
      return this.acknowledgeUnmatched(notification, "no matching user");
    }

    try {
      const acceptedOffer = await claimNativeOffer(transaction.checkout, 'PRODUCT', transaction.productId, transaction.transactionId);
      await new IapProductService().processAppleOneTimePurchase(
        user,
        transaction.productId,
        transaction.transactionId,
        transaction.orderEvidence,
        undefined,
        acceptedOffer,
      );
    } catch (error) {
      if (!isOwnerConflict(error)) {
        throw error;
      }
      return this.acknowledgeUnmatched(
        notification,
        "purchase belongs to another user",
      );
    }
    return true;
  }

  /** REFUND, and REVOKE for access that came through Family Sharing. */
  private async handleRevocation(notification: AppleNotification): Promise<boolean> {
    const transaction = await this.readTransaction(notification);
    if (!transaction) {
      return false;
    }

    // A refund of some seats keeps the transaction valid and has no date.
    if (notification.subtype === "SEATS" && !transaction.revocationDate) {
      return true;
    }

    if (this.isOneTimePurchase(notification)) {
      return this.reverseOneTime(notification, transaction);
    }

    const revokedAt = transaction.revocationDate ?? notification.signedAt;
    const subscription = await this.applyTransaction(
      notification,
      transaction,
      revokedAt,
    );
    if (!subscription) {
      return this.acknowledgeUnmatched(notification, "no matching subscription");
    }

    if (notification.type === "REFUND") {
      await this.recordRefund(subscription, transaction);
    }
    return true;
  }

  private async recordRefund(
    subscription: Subscription,
    { transactionId, orderEvidence, revocationPercentage }: AppleTransaction,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const charge = await tx.transaction.findFirst({
        where: {
          provider: "APPLE",
          type: "CHARGE",
          appleTransactionId: transactionId,
        },
      });
      const plan = await tx.subscriptionPlan.findUniqueOrThrow({
        where: { id: subscription.planId },
      });
      const money = charge?.amountVerified ? charge : storeMoney(orderEvidence, plan.currency);
      const isNew = await recordStoreTransaction(tx, {
        provider: "APPLE",
        type: "REFUND",
        reference: transactionId,
        userId: subscription.userId,
        subscriptionId: subscription.id,
        amountCents: -appleRefundAmount(money.amountCents, revocationPercentage),
        amountVerified: money.amountVerified,
        currency: money.currency,
      });
      if (!isNew) {
        await setStoreRefundReversed(tx, "APPLE", transactionId, false);
      }
    });
  }

  private findOneTimePurchase(
    tx: Prisma.TransactionClient,
    { transactionId, originalTransactionId }: AppleTransaction,
  ) {
    return tx.oneTimePurchase.findFirst({
      where: {
        provider: "APPLE",
        appleTransactionId: { in: [transactionId, originalTransactionId] },
      },
      select: { id: true, userId: true },
    });
  }

  private async reverseOneTime(
    notification: AppleNotification,
    transaction: AppleTransaction,
  ): Promise<boolean> {
    const acceptedOffer = await claimNativeOffer(transaction.checkout, 'PRODUCT', transaction.productId, transaction.transactionId);
    const [user, product] = await Promise.all([
      transaction.userId
        ? prisma.user.findUnique({ where: { id: transaction.userId } })
        : null,
      prisma.product.findUnique({
        where: acceptedOffer ? { id: acceptedOffer.catalogId } : { appleProductId: transaction.productId },
      }),
    ]);

    return prisma.$transaction(async (tx) => {
      const purchase = await this.findOneTimePurchase(tx, transaction);
      if (purchase) {
        await lockAccount(tx, purchase.userId);
        const updated = await tx.oneTimePurchase.updateMany({
          where: { id: purchase.id, OR: [{ lastStoreReversalAt: null }, { lastStoreReversalAt: { lt: notification.signedAt } }] },
          data: { lastStoreReversalAt: notification.signedAt },
        });
        if (updated.count) {
          const paid = await tx.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
          const money = paid.amountVerified ? paid : storeMoney(transaction.orderEvidence, paid.currency);
          if (!paid.amountVerified && money.amountVerified) {
            await tx.oneTimePurchase.update({
              where: { id: paid.id },
              data: { amountCents: money.amountCents, currency: money.currency, amountVerified: true },
            });
          }
          await reverseOneTimePurchase(tx, purchase.id, {
            refundedAmountCents: notification.type === "REFUND"
              ? appleRefundAmount(money.amountCents, transaction.revocationPercentage) : 0,
          });
        }
        return true;
      }

      if (!user || !product) {
        return this.acknowledgeUnmatched(notification, "no matching purchase");
      }

      // The refund came before the purchase. Store it as already refunded, so a
      // late charge event cannot grant it.
      const created = await tx.oneTimePurchase.createMany({
        data: [
          {
            userId: user.id,
            productId: product.id,
            ...storeMoney(transaction.orderEvidence, acceptedOffer?.currency ?? product.currency),
            refundedAmountCents: notification.type === "REFUND"
              ? appleRefundAmount(transaction.orderEvidence?.amountCents ?? 0, transaction.revocationPercentage) : 0,
            acceptedOffer: acceptedOffer ?? snapshotProductOffer(product),
            status: "REFUNDED",
            awaitingFulfillment: true,
            lastStoreReversalAt: notification.signedAt,
            provider: "APPLE",
            appleTransactionId: transaction.transactionId,
          },
        ],
        skipDuplicates: true,
      });
      // Zero: the purchase was stored a moment ago. Apple retries, and we reverse it.
      return created.count === 1;
    });
  }

  private async handleRefundReversed(notification: AppleNotification): Promise<boolean> {
    const transaction = await this.readTransaction(notification);
    if (!transaction) {
      return false;
    }

    if (this.isOneTimePurchase(notification)) {
      const products = new IapProductService();
      const existing = await this.findOneTimePurchase(prisma, transaction);
      if (!existing && transaction.userId) {
        const user = await prisma.user.findUnique({ where: { id: transaction.userId } });
        if (user) {
          const acceptedOffer = await claimNativeOffer(transaction.checkout, 'PRODUCT', transaction.productId, transaction.transactionId);
          await products.processAppleOneTimePurchase(
            user, transaction.productId, transaction.transactionId, transaction.orderEvidence, notification.signedAt,
            ...(acceptedOffer ? [acceptedOffer] as const : [] as const),
          );
        }
      }
      const purchase = await prisma.$transaction(async (tx) => {
        const found = await this.findOneTimePurchase(tx, transaction);
        if (!found) return null;
        const owner = await lockAccount(tx, found.userId);
        const updated = await tx.oneTimePurchase.updateMany({
          where: { id: found.id, OR: [{ lastStoreReversalAt: null }, { lastStoreReversalAt: { lte: notification.signedAt } }] },
          data: { lastStoreReversalAt: notification.signedAt },
        });
        if (updated.count) {
          await restoreOneTimePurchase(tx, found.id, async (client, purchase, product) => {
            await products.fulfillPurchase(client, purchase, product, owner?.isDeleted);
          });
        }
        return found;
      });
      return purchase
        ? true
        : this.acknowledgeUnmatched(notification, "no matching purchase");
    }

    await setStoreRefundReversed(prisma, "APPLE", transaction.transactionId, true);
    return this.handlePaidPeriod(notification);
  }
}
