import type { GoogleOrderEvidence } from '../iapSubscriptionService';
import type { Subscription } from '../../lib/prisma';
import type { PlanOffer } from '../offers';

export type AppleSubscriptionOptions = {
  /** When Apple signed the event that carried this transaction. */
  eventAt?: Date;
  /** Apple took the transaction back; access ends at once. */
  revokedAt?: Date;
  /** Auto-renew state, when the source knows it. */
  willNotRenew?: boolean;
  isTrial?: boolean;
  acceptedOffer?: PlanOffer;
  orderEvidence?: Pick<GoogleOrderEvidence, 'amountCents' | 'currency'>;
};

export type GoogleSubscriptionOptions = {
  /** When the purchase was requested from Google. */
  readAt?: Date;
  /** Grace period or account hold. */
  paymentPending?: boolean;
  isTrial?: boolean;
  acceptedOffer?: PlanOffer;
  orderEvidence?: GoogleOrderEvidence;
};

export function latestDate(first: Date | null, second: Date): Date {
  return first && first > second ? first : second;
}

/** Ends access at the given time without ever extending it. */
export function endedNow(existing: Pick<Subscription, 'currentPeriodEnd'>, endedAt: Date) {
  return {
    status: 'EXPIRED' as const,
    currentPeriodEnd: existing.currentPeriodEnd && existing.currentPeriodEnd < endedAt
      ? existing.currentPeriodEnd
      : endedAt,
  };
}

export function canceledAtFor(
  status: Subscription['status'],
  existing: Date | null,
  now: Date,
): Date | null {
  if (status === 'CANCELED') {
    return existing ?? now;
  }
  return status === 'ACTIVE' ? null : existing;
}
