import prisma from '../../lib/database';
import { type SubscriptionStatus } from '../../lib/prisma';

/**
 * The single rule for "does this subscription give access right now?".
 *
 * - ACTIVE / TRIALING: yes, until the end of the period.
 * - CANCELED: will not renew, but the paid period is honoured.
 * - PAST_DUE: only during the grace period. Whoever writes PAST_DUE must store
 *   the end of the grace period in currentPeriodEnd, so an unpaid first invoice
 *   (no grace at all) never gives access.
 * - EXPIRED (including refunded, revoked and disputed): never.
 */
export const ENTITLED_STATUSES: SubscriptionStatus[] = ['ACTIVE', 'TRIALING', 'CANCELED', 'PAST_DUE'];

type EntitlementFields = {
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
};

export function isEntitledSubscription(
  subscription: EntitlementFields,
  now: Date = new Date(),
): boolean {
  return ENTITLED_STATUSES.includes(subscription.status)
    && subscription.currentPeriodEnd !== null
    && subscription.currentPeriodEnd > now;
}

export function isManageableSubscription(subscription: {
  status: SubscriptionStatus;
  provider: string;
}): boolean {
  return subscription.provider !== 'ADMIN'
    && ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(subscription.status);
}

export function withEntitlement<T extends EntitlementFields>(subscription: T): T & { isEntitled: boolean } {
  return { ...subscription, isEntitled: isEntitledSubscription(subscription) };
}

/** The same rule as a Prisma filter. */
export function entitledSubscriptionWhere(now: Date = new Date()) {
  return {
    status: { in: [...ENTITLED_STATUSES] },
    currentPeriodEnd: { gt: now },
  };
}


/** Local business authorization. An unknown or expired period does not grant access. */
export async function hasEntitledSubscription(userId: string, planId?: string): Promise<boolean> {
  const subscription = await prisma.subscription.findFirst({
    where: { userId, planId, user: { isActive: true, isDeleted: false }, ...entitledSubscriptionWhere() },
    select: { id: true },
  });
  return subscription !== null;
}
