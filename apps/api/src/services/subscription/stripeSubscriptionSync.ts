import type { PlanOffer } from '../offers';
import { logger } from '../../lib/logger';
import type { Subscription, SubscriptionPlan, User } from '../../lib/prisma';
import prisma from '../../lib/database';
import { accountAttribution } from '../consentService';
import { lockAccount } from '../currentAccount';
import { StripeService } from '../stripeService';
import { isUniqueConstraintError } from '../webhookEventIdempotencyService';
import {
  getInvoicePaymentIntentId,
  getStripePriceId,
  resolveSubscriptionState,
  type StripeInvoiceLike,
  type StripeSubscriptionLike,
} from './stripeSubscriptionState';

export type LocalSubscription = Subscription & { plan: SubscriptionPlan };

type RemoteSubscription = StripeSubscriptionLike & {
  customer?: unknown;
  metadata?: Record<string, string | undefined> | null;
};

/** The user already has another live Stripe subscription for the same plan. */
export class DuplicateSubscriptionError extends Error {
  constructor(readonly stripeSubscriptionId: string) {
    super(`Stripe subscription ${stripeSubscriptionId} duplicates an active one`);
    this.name = 'DuplicateSubscriptionError';
  }
}

/**
 * Stripe is the authority for its subscriptions; the local row is a copy.
 * Webhooks only say "something changed": the current object is fetched again,
 * so late and repeated events cannot write old state.
 */
export class StripeSubscriptionSync {
  constructor(private readonly stripe: StripeService = new StripeService()) {}

  /** Fetches the subscription and stores its current state. */
  async syncById(stripeSubscriptionId: string): Promise<{ local: LocalSubscription | null; remote: any }> {
    const fetchedAt = new Date();
    const remote = await this.stripe.retrieveSubscription(stripeSubscriptionId);
    return { local: await this.store(remote, fetchedAt), remote };
  }

  /** Refreshes a known row. A subscription Stripe no longer knows is over. */
  async refresh<T extends Subscription>(subscription: T): Promise<{ local: LocalSubscription; remote: any | null }> {
    try {
      const { local, remote } = await this.syncById(subscription.stripeSubscriptionId!);
      return { local: local!, remote };
    } catch (error) {
      if (!this.stripe.isMissingResource(error)) {
        throw error;
      }
      const local = await prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: 'EXPIRED' },
        include: { plan: true },
      });
      return { local, remote: null };
    }
  }

  /** Returns null when the subscription belongs to nobody we know, or to a deleted account. */
  async store(remote: RemoteSubscription, fetchedAt: Date = new Date()): Promise<LocalSubscription | null> {
    const updated = await this.updateExisting(remote, fetchedAt);
    if (updated) {
      await this.stopForDeletedOwner(updated, remote);
      return updated;
    }

    const request = await prisma.stripeSubscriptionRequest.findFirst({
      where: remote.metadata?.requestRecordId
        ? { id: remote.metadata.requestRecordId }
        : { stripeSubscriptionId: remote.id },
    });
    const user = await this.findOwner(remote, request?.userId);
    const plan = request?.acceptedOffer
      ? await prisma.subscriptionPlan.findUnique({ where: { id: request.planId } })
      : await this.findPlan(remote, request?.planId);

    if (!user || !plan) {
      logger.warn('Stripe subscription has no matching user or plan', {
        stripeSubscriptionId: remote.id,
        userFound: Boolean(user),
        planFound: Boolean(plan),
      });
      return null;
    }

    if (user.isDeleted) {
      // Created while the account was being deleted: make sure it never bills.
      await this.stripe.cancelSubscriptionImmediately(remote.id);
      return null;
    }

    const state = resolveSubscriptionState(remote);
    const create = async () => {
      const row = await prisma.$transaction(async (tx) => {
        const current = await lockAccount(tx, user.id);
        if (!current || current.isDeleted) return null;
        return tx.subscription.create({
          data: {
            ...state,
            userId: user.id,
            planId: plan.id,
            provider: 'STRIPE',
            stripeSubscriptionId: remote.id,
            acceptedOffer: request?.acceptedOffer ?? undefined,
            lastProviderEventAt: fetchedAt,
            attribution: accountAttribution(current),
          },
          include: { plan: true },
        });
      });
      if (!row) await this.stripe.cancelSubscriptionImmediately(remote.id);
      return row;
    };

    try {
      return await create();
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }

    // Either somebody else stored this subscription first...
    const stored = await this.updateExisting(remote, fetchedAt);
    if (stored) {
      return stored;
    }

    // ...or an outdated row for the same plan is in the way (a missed webhook).
    const blocking = await prisma.subscription.findMany({
      where: {
        userId: user.id,
        planId: plan.id,
        provider: 'STRIPE',
        status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
        stripeSubscriptionId: { not: null },
      },
    });
    for (const row of blocking) {
      await this.refresh(row);
    }

    try {
      return await create();
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new DuplicateSubscriptionError(remote.id);
      }
      throw error;
    }
  }

  /** Deleting an account ends its subscriptions here, but Stripe may have failed to follow. */
  private async stopForDeletedOwner(local: Subscription, remote: RemoteSubscription): Promise<void> {
    if (local.status !== 'EXPIRED' || ['canceled', 'incomplete_expired'].includes(remote.status)) {
      return;
    }

    const owner = await prisma.user.findUnique({ where: { id: local.userId }, select: { isDeleted: true } });
    if (owner?.isDeleted) {
      await this.stripe.cancelSubscriptionImmediately(remote.id);
    }
  }

  private async updateExisting(remote: RemoteSubscription, fetchedAt: Date): Promise<LocalSubscription | null> {
    const existing = await prisma.subscription.findUnique({ where: { stripeSubscriptionId: remote.id } });
    if (!existing) {
      return null;
    }

    const currentPrice = getStripePriceId(remote);
    const previousOffer = existing.acceptedOffer as PlanOffer | null;
    const request = remote.metadata?.requestRecordId && currentPrice !== previousOffer?.stripePriceId
      ? await prisma.stripeSubscriptionRequest.findUnique({ where: { id: remote.metadata.requestRecordId } })
      : null;
    const offer = request?.acceptedOffer as PlanOffer | null;
    const matchesAccepted = offer && offer.stripePriceId === currentPrice && request?.userId === existing.userId;
    const plan = currentPrice === previousOffer?.stripePriceId || matchesAccepted
      ? null : await this.findPlanByPrice(remote);
    const state = resolveSubscriptionState(remote);
    await prisma.subscription.updateMany({
      where: {
        id: existing.id,
        // Final: ended, refunded or disputed subscriptions never come back.
        status: { not: 'EXPIRED' },
        // A slower, older read must not overwrite a newer one.
        OR: [{ lastProviderEventAt: null }, { lastProviderEventAt: { lte: fetchedAt } }],
      },
      data: {
        ...state,
        canceledAt: state.canceledAt && (existing.canceledAt ?? state.canceledAt),
        planId: matchesAccepted ? request!.planId : plan?.id ?? existing.planId,
        ...(matchesAccepted && { acceptedOffer: request!.acceptedOffer! }),
        lastProviderEventAt: fetchedAt,
      },
    });

    return prisma.subscription.findUnique({ where: { id: existing.id }, include: { plan: true } });
  }

  private async findOwner(remote: RemoteSubscription, requestUserId?: string): Promise<User | null> {
    const userId = remote.metadata?.userId ?? requestUserId;
    if (userId) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (user) return user;
    }

    const customerId = typeof remote.customer === 'string'
      ? remote.customer
      : (remote.customer as { id?: string } | null | undefined)?.id;
    return customerId ? prisma.user.findUnique({ where: { stripeCustomerId: customerId } }) : null;
  }

  private async findPlanByPrice(remote: RemoteSubscription): Promise<SubscriptionPlan | null> {
    const stripePriceId = getStripePriceId(remote);
    return stripePriceId ? prisma.subscriptionPlan.findUnique({ where: { stripePriceId } }) : null;
  }

  private async findPlan(remote: RemoteSubscription, requestPlanId?: string): Promise<SubscriptionPlan | null> {
    // The price is what is billed. The recorded plan only helps when a price was replaced later.
    const planId = remote.metadata?.planId ?? requestPlanId;
    return await this.findPlanByPrice(remote)
      ?? (planId ? await prisma.subscriptionPlan.findUnique({ where: { id: planId } }) : null);
  }
}

/** One CHARGE row per invoice, however many events and API calls report it. */
export async function recordInvoiceCharge(
  subscription: Subscription,
  invoice: StripeInvoiceLike,
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED',
): Promise<void> {
  if (!invoice.id) return;
  const amount = status === 'SUCCEEDED' ? invoice.amount_paid : invoice.amount_due;
  const hasAmount = typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0 && amount <= 2_147_483_647;
  const amountCents = hasAmount ? amount : 0;

  const stripePaymentIntentId = getInvoicePaymentIntentId(invoice);
  const sameCharge = {
    provider: 'STRIPE' as const,
    type: 'CHARGE' as const,
    OR: [
      { stripeInvoiceId: invoice.id },
      ...(stripePaymentIntentId ? [{ stripePaymentIntentId }] : []),
    ],
  };
  const invoicedCurrency = invoice.currency?.toUpperCase();
  const amountVerified = status === 'SUCCEEDED' && hasAmount && Boolean(invoicedCurrency && /^[A-Z]{3}$/.test(invoicedCurrency));
  const currency = invoicedCurrency ?? 'USD';
  const data = {
    status,
    amountCents,
    currency,
    amountVerified,
    stripeInvoiceId: invoice.id,
    ...(stripePaymentIntentId ? { stripePaymentIntentId } : {}),
  };
  // Only a higher-priority observation promotes a row. Stripe can retry a failed
  // invoice, but an open snapshot cannot undo a failure, payment or reversal.
  const promotable = { PENDING: [], FAILED: ['PENDING'], SUCCEEDED: ['PENDING', 'FAILED'] } as const;
  const update = () => prisma.transaction.updateMany({
    where: {
      AND: [sameCharge, {
        OR: [
          { status: { in: [...promotable[status]] } },
          ...(amountVerified ? [{ status: 'SUCCEEDED' as const, amountVerified: false }] : []),
        ],
      }],
    },
    data,
  });

  if ((await update()).count > 0 || (status !== 'SUCCEEDED' && amountCents === 0)) return;
  // Even a zero or unknown paid amount needs a terminal row to defeat a concurrent open snapshot.

  try {
    await prisma.$transaction(async (tx) => {
      const owner = await lockAccount(tx, subscription.userId);
      const current = await tx.subscription.findUnique({
        where: { id: subscription.id }, select: { attribution: true },
      });
      await tx.transaction.create({
        data: {
          ...data,
          userId: subscription.userId,
          subscriptionId: subscription.id,
          type: 'CHARGE',
          provider: 'STRIPE',
          attribution: accountAttribution(owner, current?.attribution),
        },
      });
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }
    await update();
  }
}
