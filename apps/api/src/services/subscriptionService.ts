import { isManageableSubscription } from './subscription/entitlement';
import { type PlanOffer, snapshotPlanOffer, storeMoney, validateOfferRevision } from './offers';
import { logger } from '../lib/logger';
import { User, SubscriptionPlan, Subscription, type Prisma } from '../lib/prisma';
import prisma from '../lib/database';
import { ConflictError } from '../lib/errors';
import { STRIPE_REQUEST_REPLAY_MS, StripeService } from './stripeService';
import { resolveSubscriptionPeriodStart } from './subscription/subscriptionPeriod';
import {
  hasStoreRefund,
  isOlderStorePeriod,
  lockSubscription,
  recordStoreTransaction,
  retryOnUniqueConflict,
  SUBSCRIPTION_OWNER_CONFLICT,
} from './subscription/storeSubscriptionState';
import {
  type AppleSubscriptionOptions,
  canceledAtFor,
  endedNow,
  type GoogleSubscriptionOptions,
  latestDate,
} from './subscription/storeSubscription';
import {
  getInvoiceClientSecret,
  getLatestInvoice,
  getPaidInvoiceAmount,
  type StripeSubscriptionLike,
} from './subscription/stripeSubscriptionState';
import {
  DuplicateSubscriptionError,
  recordInvoiceCharge,
  StripeSubscriptionSync,
  type LocalSubscription,
} from './subscription/stripeSubscriptionSync';
import { entitledSubscriptionWhere, isEntitledSubscription } from './subscription/entitlement';
import { accountAttribution } from './consentService';
import { lockAccount } from './currentAccount';
import {
  buildAnalyticsInsertId,
  trackPurchaseCompleted,
} from './userAnalyticsService';
import { isUniqueConstraintError } from './webhookEventIdempotencyService';

type StripeSubscriptionAction = 'created' | 'reactivated' | 'unchanged' | 'plan_changed';

const REQUEST_PROCESSING_STALE_MS = 15 * 60 * 1000;

type StripeSubscriptionRequestRecord = {
  id: string;
  userId: string;
  requestId: string;
  planId: string;
  paymentMethodId: string;
  status: 'PROCESSING' | 'PROCESSED' | 'FAILED';
  stripeSubscriptionId: string | null;
  subscriptionId: string | null;
  errorMessage: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  acceptedOffer?: import('../lib/prisma').Prisma.JsonValue;
};

type ClaimedStripeSubscriptionRequest = {
  request: StripeSubscriptionRequestRecord;
  shouldCreate: boolean;
};

interface StripeSubscriptionCreateContext {
  requestId: string;
  requestRecordId: string;
  requestCreatedAt: Date;
  stripeSubscriptionId?: string | null;
}

type StripeSubscriptionResult = {
  subscription: Subscription;
  paymentIntentClientSecret?: string | null;
  paymentIntentStatus?: string | null;
  subscriptionAction: StripeSubscriptionAction;
  paidInvoiceAmount?: ReturnType<typeof getPaidInvoiceAmount>;
};

function normalizeRequestError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1000);
}

/** The first invoice of a subscription is confirmed by the client with its client secret. */
function getPaymentStep(remote: StripeSubscriptionLike | null): {
  paymentIntentClientSecret: string | null;
  paymentIntentStatus: 'succeeded' | 'processing' | null;
} {
  const invoice = remote && getLatestInvoice(remote);
  const isPaid = invoice?.status === 'paid';
  const clientSecret = isPaid ? null : getInvoiceClientSecret(invoice);
  return {
    paymentIntentClientSecret: clientSecret,
    paymentIntentStatus: isPaid ? 'succeeded' : invoice?.status === 'open' && !clientSecret ? 'processing' : null,
  };
}

export class SubscriptionService {
  private stripeService: StripeService;

  private stripeSync: StripeSubscriptionSync;

  constructor() {
    this.stripeService = new StripeService();
    this.stripeSync = new StripeSubscriptionSync(this.stripeService);
  }

  private async claimStripeSubscriptionRequest(
    userId: string,
    plan: SubscriptionPlan,
    paymentMethodId: string,
    requestId: string,
    selection?: { revision?: number },
  ): Promise<ClaimedStripeSubscriptionRequest> {
    const staleCutoff = new Date(Date.now() - REQUEST_PROCESSING_STALE_MS);

    await prisma.stripeSubscriptionRequest.updateMany({
      where: {
        userId,
        status: 'PROCESSING',
        updatedAt: { lt: staleCutoff },
      },
      data: {
        status: 'FAILED',
        errorMessage: 'Subscription creation request timed out',
      },
    });

    const planId = plan.id;
    if (selection) {
      const existing = await prisma.stripeSubscriptionRequest.findUnique({
        where: { userId_requestId: { userId, requestId } },
      });
      if (existing) return this.claimExistingStripeSubscriptionRequest(existing, userId, planId, paymentMethodId);
      validateOfferRevision(plan.offerRevision, selection.revision);
      if (!plan.stripePriceId) throw new ConflictError('This offer is no longer available', 'OFFER_CHANGED');
    }
    try {
      const request = await prisma.stripeSubscriptionRequest.create({
        data: {
          userId,
          requestId,
          planId,
          paymentMethodId,
          acceptedOffer: snapshotPlanOffer(plan),
          status: 'PROCESSING',
        },
      });

      return { request, shouldCreate: true };
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }

    const existingRequest = await prisma.stripeSubscriptionRequest.findUnique({
      where: {
        userId_requestId: {
          userId,
          requestId,
        },
      },
    });

    if (existingRequest) {
      return await this.claimExistingStripeSubscriptionRequest(
        existingRequest,
        userId,
        planId,
        paymentMethodId,
      );
    }

    const processingRequest = await prisma.stripeSubscriptionRequest.findFirst({
      where: {
        userId,
        status: 'PROCESSING',
      },
    });

    if (processingRequest) {
      throw new ConflictError('Subscription creation request is already processing', 'REQUEST_IN_PROGRESS');
    }

    throw new ConflictError('Subscription request could not be loaded', 'REQUEST_IN_PROGRESS');
  }

  private async claimExistingStripeSubscriptionRequest(
    existingRequest: StripeSubscriptionRequestRecord,
    userId: string,
    planId: string,
    paymentMethodId: string,
  ): Promise<ClaimedStripeSubscriptionRequest> {
    if (existingRequest.userId !== userId) {
      throw new ConflictError('Subscription request could not be loaded', 'REQUEST_IN_PROGRESS');
    }

    if (
      existingRequest.planId !== planId
      || existingRequest.paymentMethodId !== paymentMethodId
    ) {
      throw new ConflictError('Request ID was already used for different subscription parameters', 'REQUEST_ENDED');
    }

    if (existingRequest.status === 'PROCESSED') {
      return { request: existingRequest, shouldCreate: false };
    }

    if (existingRequest.status === 'PROCESSING') {
      throw new ConflictError('Subscription creation request is already processing', 'REQUEST_IN_PROGRESS');
    }

    let updateResult;
    try {
      updateResult = await prisma.stripeSubscriptionRequest.updateMany({
        where: {
          id: existingRequest.id,
          status: existingRequest.status,
        },
        data: {
          status: 'PROCESSING',
          errorMessage: null,
          processedAt: null,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError('Subscription creation request is already processing', 'REQUEST_IN_PROGRESS');
      }

      throw error;
    }

    if (updateResult.count !== 1) {
      throw new ConflictError('Subscription creation request is already processing', 'REQUEST_IN_PROGRESS');
    }

    return {
      request: {
        ...existingRequest,
        status: 'PROCESSING',
        errorMessage: null,
        processedAt: null,
      },
      shouldCreate: true,
    };
  }

  private async buildResultFromProcessedStripeRequest(
    request: StripeSubscriptionRequestRecord,
  ): Promise<StripeSubscriptionResult> {
    const subscription = request.subscriptionId
      ? await prisma.subscription.findUnique({ where: { id: request.subscriptionId } })
      : request.stripeSubscriptionId
        ? await prisma.subscription.findFirst({
          where: { stripeSubscriptionId: request.stripeSubscriptionId },
        })
        : null;

    if (!subscription) {
      throw new ConflictError('Subscription creation request is still being finalized', 'REQUEST_IN_PROGRESS');
    }

    if (!subscription.stripeSubscriptionId) {
      return { subscription, subscriptionAction: 'unchanged' };
    }

    const { local, remote } = await this.stripeSync.refresh(subscription);
    return { subscription: local, ...getPaymentStep(remote), subscriptionAction: 'unchanged' };
  }

  private async markStripeSubscriptionRequestProcessed(
    requestRecordId: string,
    result: StripeSubscriptionResult,
  ): Promise<void> {
    await prisma.stripeSubscriptionRequest.update({
      where: { id: requestRecordId },
      data: {
        status: 'PROCESSED',
        stripeSubscriptionId: result.subscription.stripeSubscriptionId,
        subscriptionId: result.subscription.id,
        errorMessage: null,
        processedAt: new Date(),
      },
    });
  }

  private async markStripeSubscriptionRequestHasStripeId(
    requestRecordId: string,
    stripeSubscriptionId: string,
  ): Promise<void> {
    await prisma.stripeSubscriptionRequest.update({
      where: { id: requestRecordId },
      data: { stripeSubscriptionId },
    });
  }

  private async markStripeSubscriptionRequestFailed(
    requestRecordId: string,
    error: unknown,
  ): Promise<void> {
    await prisma.stripeSubscriptionRequest.update({
      where: { id: requestRecordId },
      data: {
        status: 'FAILED',
        errorMessage: normalizeRequestError(error),
      },
    });
  }

  /**
   * Decides what a "subscribe" request means for somebody who already has a
   * subscription. Everything is refreshed from Stripe first, and nothing new is
   * created until that succeeded: an outdated local row must never lead to a
   * second subscription, or to a paid one that cannot be stored.
   */
  private async continueExistingSubscription(
    user: User,
    plan: SubscriptionPlan,
    paymentMethodId: string,
    requestRecordId?: string,
  ): Promise<StripeSubscriptionResult | null> {
    const rows = await prisma.subscription.findMany({
      where: {
        userId: user.id,
        provider: 'STRIPE',
        stripeSubscriptionId: { not: null },
        status: { not: 'EXPIRED' },
      },
      orderBy: { createdAt: 'desc' },
    });
    const refreshed = await Promise.all(rows.map((row) => this.stripeSync.refresh(row)));
    const live = refreshed.filter(({ local, remote }) => remote && local.status !== 'EXPIRED');

    const samePlan = live.find(({ local }) => local.planId === plan.id);
    if (samePlan) {
      return await this.continueSamePlan(user, samePlan, paymentMethodId);
    }

    for (const { local, remote } of live) {
      if (remote.status === 'incomplete') {
        // Started but never paid, so there is nothing to change or prorate.
        await this.stripeService.cancelSubscriptionImmediately(remote.id);
        await this.stripeSync.syncById(remote.id);
        continue;
      }

      if (local.status === 'PAST_DUE') {
        throw new ConflictError(
          `The last payment for ${local.plan.name} failed. Pay it or cancel that subscription before switching plans.`,
        );
      }

      const customerId = await this.stripeService.getOrCreateCustomer(user);
      await this.stripeService.changeSubscriptionPrice(remote.id, plan.stripePriceId!, paymentMethodId, {
        userId: user.id,
        customerId,
        idempotencyKey: requestRecordId && `stripe_plan_change:${requestRecordId}`,
        metadata: { userId: user.id, planId: plan.id, ...(requestRecordId && { requestRecordId }) },
      });
      const changed = await this.stripeSync.syncById(remote.id);

      return {
        subscription: changed.local!,
        paymentIntentClientSecret: null,
        paymentIntentStatus: 'succeeded',
        subscriptionAction: 'plan_changed',
      };
    }

    const storeSubscription = await prisma.subscription.findFirst({
      where: { userId: user.id, provider: { in: ['APPLE', 'GOOGLE'] }, ...entitledSubscriptionWhere() },
    });
    if (storeSubscription) {
      const store = storeSubscription.provider === 'APPLE' ? 'the App Store' : 'Google Play';
      throw new ConflictError(
        `You already have a subscription through ${store}. Change or cancel it there first, so you are not billed twice.`,
      );
    }

    return null;
  }

  private async continueSamePlan(
    user: User,
    { local, remote }: { local: LocalSubscription; remote: any },
    paymentMethodId: string,
  ): Promise<StripeSubscriptionResult> {
    if (local.status === 'CANCELED') {
      await this.stripeService.setDefaultPaymentMethod(user, paymentMethodId);
      await this.stripeService.reactivateSubscription(remote.id, paymentMethodId);
      const reactivated = await this.stripeSync.syncById(remote.id);
      return { subscription: reactivated.local!, subscriptionAction: 'reactivated' };
    }

    if (local.status === 'PAST_DUE') {
      // Stripe's own retries must charge the new card too, not only the client's confirmation.
      await this.stripeService.setSubscriptionPaymentMethod(user, remote.id, paymentMethodId);
    }

    // An open invoice comes back with its client secret, so the client can pay it.
    return { subscription: local, ...getPaymentStep(remote), subscriptionAction: 'unchanged' };
  }

  async createStripeSubscription(
    user: User,
    plan: SubscriptionPlan,
    paymentMethodId: string,
    requestId?: string,
    selection?: { revision?: number },
  ): Promise<StripeSubscriptionResult> {
    if (!selection && !plan.stripePriceId) {
      throw new Error('Stripe price ID not configured for this plan');
    }

    if (!requestId) {
      return await this.createStripeSubscriptionCore(user, plan, paymentMethodId);
    }

    const claimedRequest = await this.claimStripeSubscriptionRequest(
      user.id,
      plan,
      paymentMethodId,
      requestId,
      selection,
    );

    if (!claimedRequest.shouldCreate) {
      return await this.buildResultFromProcessedStripeRequest(claimedRequest.request);
    }

    const offer = claimedRequest.request.acceptedOffer as PlanOffer | null;
    try {
      if (offer === null && !claimedRequest.request.stripeSubscriptionId) {
        throw new ConflictError('Original subscription terms require reconciliation', 'REQUEST_IN_PROGRESS');
      }
      const result = await this.createStripeSubscriptionCore(
        user,
        offer ? { ...plan, ...offer } : plan,
        paymentMethodId,
        {
          requestId,
          requestRecordId: claimedRequest.request.id,
          requestCreatedAt: claimedRequest.request.createdAt,
          stripeSubscriptionId: claimedRequest.request.stripeSubscriptionId,
        },
      );

      await this.markStripeSubscriptionRequestProcessed(
        claimedRequest.request.id,
        result,
      );

      return result;
    } catch (error) {
      await this.markStripeSubscriptionRequestFailed(
        claimedRequest.request.id,
        error,
      ).catch((updateError) => {
        logger.error('Failed to mark Stripe subscription request as failed:', updateError);
      });

      throw error;
    }
  }

  private async createStripeSubscriptionCore(
    user: User,
    plan: SubscriptionPlan,
    paymentMethodId: string,
    createContext?: StripeSubscriptionCreateContext,
  ): Promise<StripeSubscriptionResult> {
    if (!plan.stripePriceId) {
      throw new Error('Stripe price ID not configured for this plan');
    }

    const existing = await this.continueExistingSubscription(
      user,
      plan,
      paymentMethodId,
      createContext?.requestRecordId,
    );
    if (existing) {
      return existing;
    }

    const remote = await this.createOrResumeRemoteSubscription(user, plan, paymentMethodId, createContext);

    // From here on the subscription exists at Stripe. If storing it fails, a
    // retry with the same request ID, the webhook, or the reconciliation job
    // picks it up again by the IDs saved above and in its metadata.
    let subscription: Subscription | null;
    try {
      subscription = await this.stripeSync.store(remote);
    } catch (error) {
      if (error instanceof DuplicateSubscriptionError) {
        await this.stripeService.cancelSubscriptionImmediately(remote.id);
        throw new ConflictError('You already have an active subscription to this plan');
      }
      throw error;
    }
    if (!subscription) {
      throw new Error('The new subscription could not be matched to this account');
    }

    const invoice = getLatestInvoice(remote);
    const payment = getPaymentStep(remote);
    if (invoice) {
      await recordInvoiceCharge(
        subscription,
        invoice,
        payment.paymentIntentStatus === 'succeeded' ? 'SUCCEEDED' : 'PENDING',
      );
    }

    const paidInvoiceAmount = payment.paymentIntentStatus === 'succeeded' ? getPaidInvoiceAmount(invoice) : undefined;
    if (paidInvoiceAmount) {
      await trackPurchaseCompleted({
        user: {
          id: user.id,
          attribution: user.attribution,
        },
        attribution: subscription.attribution ?? user.attribution,
        insertId: buildAnalyticsInsertId('purchase', 'subscription', 'stripe', invoice?.id ?? subscription.id),
        purchaseKind: 'subscription',
        provider: 'stripe',
        productId: plan.id,
        providerProductId: plan.stripePriceId,
        productName: plan.name,
        priceCents: paidInvoiceAmount.amountCents,
        currency: paidInvoiceAmount.currency,
        duration: plan.interval.toLowerCase(),
        planId: plan.id,
        subscriptionId: subscription.id,
      });
    }

    return { subscription, ...payment, paidInvoiceAmount, subscriptionAction: 'created' };
  }

  private async createOrResumeRemoteSubscription(
    user: User,
    plan: SubscriptionPlan,
    paymentMethodId: string,
    createContext?: StripeSubscriptionCreateContext,
  ) {
    if (createContext?.stripeSubscriptionId) {
      const previous = await this.stripeService.retrieveSubscription(createContext.stripeSubscriptionId);
      if (previous.status === 'canceled' || previous.status === 'incomplete_expired') {
        throw new ConflictError('This subscription request has ended. Please start a new one.', 'REQUEST_ENDED');
      }
      return previous;
    }

    if (createContext && Date.now() - createContext.requestCreatedAt.getTime() >= STRIPE_REQUEST_REPLAY_MS) {
      throw new ConflictError('This subscription payment needs reconciliation before it can continue.', 'REQUEST_IN_PROGRESS');
    }
    const customerId = await this.stripeService.getOrCreateCustomer(user, `stripe_customer:${user.id}`);
    const remote = await this.stripeService.createSubscription(customerId, plan.stripePriceId!, paymentMethodId, {
      userId: user.id,
      tokenVersion: user.tokenVersion,
      ...(createContext && { idempotencyKey: `stripe_subscription_request:${createContext.requestRecordId}` }),
      metadata: {
        userId: user.id,
        planId: plan.id,
        ...(createContext && {
          requestId: createContext.requestId,
          requestRecordId: createContext.requestRecordId,
        }),
      },
    });

    if (createContext) {
      await this.markStripeSubscriptionRequestHasStripeId(createContext.requestRecordId, remote.id);
    }
    return remote;
  }

  /** What the user has access to, with Stripe rows brought up to date first. */
  async listEntitledSubscriptions(userId: string): Promise<LocalSubscription[]> {
    return (await this.listBillingSubscriptions(userId)).filter((row) => isEntitledSubscription(row));
  }

  async listBillingSubscriptions(userId: string): Promise<LocalSubscription[]> {
    // Lapsed Stripe rows are included: a renewal whose webhook was missed shows up here.
    const rows = await prisma.subscription.findMany({
      where: {
        userId,
        OR: [
          entitledSubscriptionWhere(),
          { provider: 'STRIPE', status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
          { provider: { in: ['APPLE', 'GOOGLE'] }, status: 'PAST_DUE' },
        ],
      },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    return (await this.refreshStripeSubscriptions(rows)).filter((row) =>
      isEntitledSubscription(row) || isManageableSubscription(row));
  }

  async refreshStripeSubscriptions<T extends Subscription & { plan: SubscriptionPlan }>(
    subscriptions: T[],
  ): Promise<T[]> {
    return await Promise.all(
      subscriptions.map(async (subscription) => {
        if (subscription.provider !== 'STRIPE' || !subscription.stripeSubscriptionId) {
          return subscription;
        }

        try {
          return { ...subscription, ...(await this.stripeSync.refresh(subscription)).local };
        } catch (error) {
          logger.warn('Failed to refresh Stripe subscription state', {
            subscriptionId: subscription.id,
            stripeSubscriptionId: subscription.stripeSubscriptionId,
            error: error instanceof Error ? error.message : String(error),
          });
          return subscription;
        }
      }),
    );
  }

  async cancelSubscription(subscription: Subscription): Promise<Subscription> {
    if (subscription.provider !== 'STRIPE' || !subscription.stripeSubscriptionId) {
      return await prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: 'CANCELED', canceledAt: new Date() },
      });
    }

    const { remote } = await this.stripeSync.refresh(subscription);
    if (remote && ['active', 'trialing'].includes(remote.status)) {
      // Paid until the end of the period, so it stays usable until then.
      await this.stripeService.cancelSubscription(subscription.stripeSubscriptionId);
    } else if (remote) {
      // Nothing has been paid for: stop the retries now instead of charging later.
      await this.stripeService.cancelSubscriptionImmediately(subscription.stripeSubscriptionId);
    }
    return (await this.stripeSync.refresh(subscription)).local;
  }

  /**
   * Applies one Apple transaction to the local subscription. Safe to call with
   * old or repeated transactions: the newest store state wins.
   */
  async createOrUpdateAppleSubscription(
    user: User,
    plan: SubscriptionPlan,
    originalTransactionId: string,
    expiresDate: Date,
    currentPeriodStart?: Date | null,
    transactionId?: string,
    options: AppleSubscriptionOptions = {},
  ): Promise<Subscription> {
    const { eventAt, revokedAt, willNotRenew, isTrial, orderEvidence, acceptedOffer } = options;
    const recordCharge = !isTrial && orderEvidence?.amountCents !== 0;
    const now = new Date();
    const periodEnd = revokedAt && revokedAt < expiresDate ? revokedAt : expiresDate;
    const isOver = Boolean(revokedAt) || expiresDate <= now;
    const period = {
      planId: plan.id,
      currentPeriodStart: resolveSubscriptionPeriodStart({
        periodEnd: expiresDate,
        plan: acceptedOffer ?? plan,
        storePeriodStart: currentPeriodStart,
      }),
      currentPeriodEnd: periodEnd,
    };
    const newStatus = isOver ? 'EXPIRED' : isTrial ? 'TRIALING' : willNotRenew ? 'CANCELED' : 'ACTIVE';

    const { subscription, isNewCharge } = await retryOnUniqueConflict(() =>
      prisma.$transaction(async (tx) => {
        const attributionForCharge = accountAttribution(await lockAccount(tx, user.id));
        const existing = await lockSubscription(tx, {
          appleOriginalTransactionId: originalTransactionId,
        });

        if (!existing) {
          const created = await tx.subscription.create({
            data: {
              userId: user.id,
              ...period,
              status: newStatus,
              provider: 'APPLE',
              acceptedOffer,
              appleOriginalTransactionId: originalTransactionId,
              canceledAt: newStatus === 'CANCELED' ? now : null,
              lastProviderEventAt: eventAt ?? revokedAt,
              attribution: attributionForCharge,
            },
          });
          return {
            subscription: created,
            isNewCharge: recordCharge && await this.recordStoreCharge(tx, 'APPLE', user, plan, created.id, transactionId, orderEvidence ?? {}, attributionForCharge),
          };
        }

        if (existing.userId !== user.id) {
          throw new Error(
            `${SUBSCRIPTION_OWNER_CONFLICT} (appleOriginalTransactionId=${originalTransactionId})`,
          );
        }

        const isNew = recordCharge && await this.recordStoreCharge(tx, 'APPLE', user, plan, existing.id, transactionId, orderEvidence ?? {}, attributionForCharge);
        const unchanged = { subscription: existing, isNewCharge: isNew };
        const attribution = existing.attribution
          ? {}
          : { attribution: attributionForCharge };

        if (revokedAt) {
          const endedPeriodIsPast = currentPeriodStart && existing.currentPeriodStart
            && currentPeriodStart < existing.currentPeriodStart;
          if (endedPeriodIsPast) {
            return unchanged;
          }

          return {
            subscription: await tx.subscription.update({
              where: { id: existing.id },
              data: {
                ...endedNow(existing, revokedAt),
                lastProviderEventAt: latestDate(existing.lastProviderEventAt, eventAt ?? revokedAt),
              },
            }),
            isNewCharge: isNew,
          };
        }

        const isLateEvent = Boolean(
          eventAt && existing.lastProviderEventAt && eventAt < existing.lastProviderEventAt,
        );
        if (
          (isLateEvent && existing.status === 'EXPIRED')
          || await hasStoreRefund(tx, 'APPLE', transactionId)
          || isOlderStorePeriod(existing, {
            planId: plan.id,
            start: currentPeriodStart ?? null,
            end: expiresDate,
          })
        ) {
          return unchanged;
        }

        // A plain purchase lookup does not say whether the subscription renews,
        // so within the same period it must not undo a known cancellation.
        const isSamePeriod = existing.currentPeriodEnd?.getTime() === expiresDate.getTime();
        const keepsStatus = isLateEvent || (
          !isOver
          && !isTrial
          && willNotRenew === undefined
          && isSamePeriod
          && existing.status !== 'EXPIRED'
        );
        const status = keepsStatus ? existing.status : newStatus;

        return {
          subscription: await tx.subscription.update({
            where: { id: existing.id },
            data: {
              ...period,
              status,
              ...(acceptedOffer && (!existing.acceptedOffer || existing.planId !== plan.id) && { acceptedOffer }),
              canceledAt: canceledAtFor(status, existing.canceledAt, now),
              ...(eventAt && !isLateEvent ? { lastProviderEventAt: eventAt } : {}),
              ...attribution,
            },
          }),
          isNewCharge: isNew,
        };
      }));

    if (isNewCharge && !isOver && orderEvidence?.amountCents && orderEvidence.currency) {
      await trackPurchaseCompleted({
        user: {
          id: user.id,
          attribution: user.attribution,
        },
        attribution: subscription.attribution ?? user.attribution,
        insertId: buildAnalyticsInsertId(
          'purchase',
          'subscription',
          'apple_iap',
          transactionId || undefined,
          transactionId ? undefined : originalTransactionId,
          transactionId ? undefined : expiresDate.toISOString(),
        ),
        purchaseKind: 'subscription',
        provider: 'apple_iap',
        productId: plan.id,
        providerProductId: plan.appleProductId,
        productName: plan.name,
        priceCents: orderEvidence.amountCents,
        currency: orderEvidence.currency,
        duration: plan.interval.toLowerCase(),
        planId: plan.id,
        subscriptionId: subscription.id,
      });
    }

    return subscription;
  }

  /**
   * Applies a purchase that was just read from Google. The read is the current
   * truth, so it may shorten the period; only a newer read wins over it.
   */
  async createOrUpdateGoogleSubscription(
    user: User,
    plan: SubscriptionPlan,
    purchaseToken: string,
    orderId: string,
    expiresDate: Date,
    isCancelled: boolean = false,
    linkedPurchaseToken?: string,
    currentPeriodStart?: Date | null,
    options: GoogleSubscriptionOptions = {},
  ): Promise<Subscription> {
    const { readAt, paymentPending = false, isTrial = false, orderEvidence, acceptedOffer } = options;
    const recordCharge = !paymentPending && !isTrial && orderEvidence?.amountCents !== 0;
    const normalizedOrderId = orderId?.trim() || undefined;
    const now = new Date();
    const isExpired = expiresDate <= now;
    // During grace and account hold Google moves expiresDate itself, so access
    // follows the date while the status says that the payment is missing.
    const newStatus = paymentPending
      ? 'PAST_DUE'
      : isExpired ? 'EXPIRED' : isTrial ? 'TRIALING' : isCancelled ? 'CANCELED' : 'ACTIVE';
    const period = {
      planId: plan.id,
      currentPeriodStart: resolveSubscriptionPeriodStart({
        periodEnd: expiresDate,
        plan: acceptedOffer ?? plan,
        storePeriodStart: currentPeriodStart,
      }),
      currentPeriodEnd: expiresDate,
    };

    const { subscription, isNewCharge } = await retryOnUniqueConflict(() =>
      prisma.$transaction(async (tx) => {
        const attributionForCharge = accountAttribution(await lockAccount(tx, user.id));
        const existing =
          await lockSubscription(tx, { googlePurchaseToken: purchaseToken })
          ?? (linkedPurchaseToken
            ? await lockSubscription(tx, { googlePurchaseToken: linkedPurchaseToken })
            : null);

        if (!existing) {
          const isRefunded = await hasStoreRefund(tx, 'GOOGLE', normalizedOrderId);

          const created = await tx.subscription.create({
            data: {
              userId: user.id,
              ...period,
              status: isRefunded ? 'EXPIRED' : newStatus,
              ...(isRefunded ? endedNow(period, now) : {}),
              provider: 'GOOGLE',
              acceptedOffer,
              googlePurchaseToken: purchaseToken,
              googleCurrentOrderId: normalizedOrderId ?? null,
              canceledAt: isCancelled ? now : null,
              lastProviderEventAt: readAt,
              attribution: attributionForCharge,
            },
          });
          return {
            subscription: created,
            isNewCharge: recordCharge && await this.recordStoreCharge(
              tx, 'GOOGLE', user, plan, created.id, normalizedOrderId, orderEvidence ?? {}, attributionForCharge,
            ),
          };
        }

        if (existing.userId !== user.id) {
          // The device was used with another app account before; the old
          // subscription stays with the account that bought it.
          throw new Error(SUBSCRIPTION_OWNER_CONFLICT);
        }

        const isNew = recordCharge && await this.recordStoreCharge(
          tx, 'GOOGLE', user, plan, existing.id, normalizedOrderId, orderEvidence ?? {}, attributionForCharge,
        );
        if (readAt && existing.lastProviderEventAt && readAt < existing.lastProviderEventAt) {
          return { subscription: existing, isNewCharge: isNew };
        }

        // Google can refund an order without ending the subscription. Access for
        // that order stays revoked until a new order is paid.
        // An unpaid renewal or incomplete provider read cannot supersede the
        // paid order already associated with this entitlement.
        const currentOrderId = (paymentPending ? undefined : normalizedOrderId)
          ?? existing.googleCurrentOrderId;
        const isRefunded = await hasStoreRefund(tx, 'GOOGLE', currentOrderId ?? undefined);
        const updated = await tx.subscription.update({
          where: { id: existing.id },
          data: {
            ...period,
            status: newStatus,
            canceledAt: isCancelled ? existing.canceledAt ?? now : null,
            googlePurchaseToken: purchaseToken,
            ...(acceptedOffer && (!existing.acceptedOffer || existing.googlePurchaseToken !== purchaseToken) && { acceptedOffer }),
            googleCurrentOrderId: currentOrderId,
            ...(isRefunded ? endedNow(existing, now) : {}),
            ...(readAt ? { lastProviderEventAt: readAt } : {}),
            ...(existing.attribution
              ? {}
              : { attribution: attributionForCharge }),
          },
        });
        return { subscription: updated, isNewCharge: isNew };
      }));

    if (isNewCharge && !isExpired && orderEvidence?.amountCents && orderEvidence.currency) {
      await trackPurchaseCompleted({
        user: {
          id: user.id,
          attribution: user.attribution,
        },
        attribution: subscription.attribution ?? user.attribution,
        insertId: buildAnalyticsInsertId(
          'purchase',
          'subscription',
          'google_iap',
          normalizedOrderId || purchaseToken,
          normalizedOrderId ? undefined : expiresDate.toISOString(),
        ),
        purchaseKind: 'subscription',
        provider: 'google_iap',
        productId: plan.id,
        providerProductId: plan.googleProductId,
        productName: plan.name,
        priceCents: orderEvidence.amountCents,
        currency: orderEvidence.currency,
        duration: plan.interval.toLowerCase(),
        planId: plan.id,
        subscriptionId: subscription.id,
      });
    }

    return subscription;
  }

  /** One charge per store reference. Without a reference it cannot be deduplicated, so it is skipped. */
  private async recordStoreCharge(
    tx: Prisma.TransactionClient,
    provider: 'APPLE' | 'GOOGLE',
    user: User,
    plan: SubscriptionPlan,
    subscriptionId: string,
    reference: string | undefined,
    evidence: NonNullable<GoogleSubscriptionOptions['orderEvidence']>,
    attributionForCharge: Prisma.InputJsonValue | undefined,
  ): Promise<boolean> {
    if (!reference) {
      logger.warn(`${provider} charge without a store reference was not recorded`);
      return false;
    }

    return recordStoreTransaction(tx, {
      provider,
      type: 'CHARGE',
      reference,
      userId: user.id,
      subscriptionId,
      ...storeMoney(evidence, plan.currency),
      storePeriodEnd: evidence?.periodEnd,
      attribution: attributionForCharge,
    });
  }
}
