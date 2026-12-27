import type { SubscriptionStatus } from '../../lib/prisma';

/**
 * Everything the app derives from a Stripe subscription lives here, so the API
 * path, the webhooks and the reconciliation job cannot disagree.
 * Shapes follow the pinned API version (2025-04-30.basil).
 */
export type StripeInvoiceLike = {
  id?: string | null;
  status?: string | null;
  amount_due?: number | null;
  amount_paid?: number | null;
  currency?: string | null;
  confirmation_secret?: { client_secret?: string | null } | null;
  payments?: {
    data?: Array<{
      status?: string | null;
      payment?: { payment_intent?: string | { id: string } | null } | null;
    }>;
  } | null;
};

export type StripeSubscriptionLike = {
  id: string;
  status: string;
  cancel_at_period_end?: boolean | null;
  canceled_at?: number | null;
  start_date?: number | null;
  latest_invoice?: unknown;
  items?: {
    data?: Array<{
      price?: string | { id: string } | null;
      current_period_start?: number | null;
      current_period_end?: number | null;
    }>;
  } | null;
};

export type SubscriptionState = {
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  canceledAt: Date | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GRACE_DAYS = 7;

/** How long access continues after a failed renewal while Stripe retries the card. */
export function getPaymentGraceMs(): number {
  const days = Number(process.env.STRIPE_PAST_DUE_GRACE_DAYS?.trim() || DEFAULT_GRACE_DAYS);
  return (Number.isFinite(days) && days >= 0 ? days : DEFAULT_GRACE_DAYS) * DAY_MS;
}

export function getLatestInvoice(subscription: StripeSubscriptionLike): StripeInvoiceLike | null {
  return subscription.latest_invoice && typeof subscription.latest_invoice === 'object'
    ? subscription.latest_invoice as StripeInvoiceLike
    : null;
}

/** Analytics and clients report only a positive paid invoice amount with its provider currency. */
export function getPaidInvoiceAmount(invoice: StripeInvoiceLike | null) {
  const amountCents = invoice?.amount_paid;
  const currency = invoice?.currency?.toUpperCase();
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0
    || !currency || !/^[A-Z]{3}$/.test(currency)) return undefined;
  return { amountCents, currency };
}

export function getStripePriceId(subscription: StripeSubscriptionLike): string | null {
  const price = subscription.items?.data?.[0]?.price;
  return typeof price === 'string' ? price : price?.id ?? null;
}

export function resolveSubscriptionState(
  subscription: StripeSubscriptionLike,
  now: Date = new Date(),
): SubscriptionState {
  const item = subscription.items?.data?.[0];
  const start = new Date((item?.current_period_start ?? subscription.start_date ?? now.getTime() / 1000) * 1000);
  // Without a period from Stripe nothing is known to be paid, so nothing is granted.
  const end = item?.current_period_end ? new Date(item.current_period_end * 1000) : start;
  const canceledAt = subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null;

  switch (subscription.status) {
    case 'active':
    case 'trialing':
      if (subscription.cancel_at_period_end) {
        return { status: 'CANCELED', currentPeriodStart: start, currentPeriodEnd: end, canceledAt: canceledAt ?? now };
      }
      return {
        status: subscription.status === 'active' ? 'ACTIVE' : 'TRIALING',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        canceledAt: null,
      };
    case 'past_due':
      // Stripe has already moved to the new, unpaid period: honour a short grace period of it.
      return {
        status: 'PAST_DUE',
        currentPeriodStart: start,
        currentPeriodEnd: new Date(Math.min(end.getTime(), start.getTime() + getPaymentGraceMs())),
        canceledAt: null,
      };
    case 'canceled':
    case 'incomplete_expired':
      // Final states at Stripe; such a subscription never becomes active again.
      return {
        status: 'EXPIRED',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        canceledAt: canceledAt ?? now,
      };
    default:
      // incomplete, unpaid, paused: exists at Stripe, but this period has not been paid.
      return { status: 'PAST_DUE', currentPeriodStart: start, currentPeriodEnd: start, canceledAt: null };
  }
}

export function getInvoicePaymentIntentId(invoice?: StripeInvoiceLike | null): string | null {
  const payments = invoice?.payments?.data ?? [];
  const payment = payments.find((entry) => entry.status === 'paid') ?? payments[0];
  const paymentIntent = payment?.payment?.payment_intent;
  return typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id ?? null;
}

export function getInvoiceClientSecret(invoice?: StripeInvoiceLike | null): string | null {
  return invoice?.confirmation_secret?.client_secret?.trim() || null;
}
