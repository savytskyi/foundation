import type { GoogleOrderEvidence } from '../iapSubscriptionService';
import type { Prisma, Subscription, SubscriptionPlan } from '../../lib/prisma';
import { type IAPReceiptValidationResult } from '../../types';
import { isUniqueConstraintError } from '../webhookEventIdempotencyService';

type StoreProvider = 'APPLE' | 'GOOGLE';

export type StoreValidationResult = IAPReceiptValidationResult & {
  /** The store took the purchase back (refund or lost Family Sharing). */
  revokedAt?: Date;
  /** Google has not collected the money yet (new purchase, grace period or account hold). */
  paymentPending?: boolean;
  acknowledgementPending?: boolean;
  isTrial?: boolean;
  orderEvidence?: GoogleOrderEvidence;
};

export const SUBSCRIPTION_OWNER_CONFLICT = 'Subscription belongs to another user';

export function isOwnerConflict(error: unknown): boolean {
  return error instanceof Error
    && (error.message.includes(SUBSCRIPTION_OWNER_CONFLICT)
      || error.message.includes('already linked to another user'));
}

/** Locks the row until the transaction ends, so concurrent store events apply one after another. */
export async function lockSubscription(
  tx: Prisma.TransactionClient,
  where: Prisma.SubscriptionWhereInput,
): Promise<(Subscription & { plan: SubscriptionPlan }) | null> {
  const found = await tx.subscription.findFirst({ where, select: { id: true } });
  if (!found) {
    return null;
  }

  await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.subscription.findUnique({ where: { id: found.id }, include: { plan: true } });
}

/** Runs the transaction again when a concurrent request created the same row first. */
export async function retryOnUniqueConflict<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }
    return run();
  }
}

/** Whether applying this store period would replace a newer one with an older one. */
export function isOlderStorePeriod(
  existing: Pick<Subscription, 'status' | 'planId' | 'currentPeriodStart' | 'currentPeriodEnd'>,
  incoming: { planId: string; start: Date | null; end: Date },
): boolean {
  const startDelta = incoming.start && existing.currentPeriodStart
    ? incoming.start.getTime() - existing.currentPeriodStart.getTime()
    : 0;
  if (startDelta < 0) {
    return true;
  }

  if (!existing.currentPeriodEnd || incoming.end >= existing.currentPeriodEnd) {
    return false;
  }

  // A shorter end is only real for a later purchase: an upgrade to a shorter
  // plan, or a new period after a grace period or an ended subscription.
  const mayShorten = existing.planId !== incoming.planId
    || existing.status === 'PAST_DUE'
    || existing.status === 'EXPIRED';
  return !(startDelta > 0 && mayShorten);
}

type StoreTransaction = {
  provider: StoreProvider;
  type: 'CHARGE' | 'REFUND';
  /** Apple transaction ID or Google order ID. */
  reference: string;
  userId: string;
  subscriptionId: string;
  amountCents: number;
  amountVerified?: boolean;
  storePeriodEnd?: Date;
  currency: string;
  attribution?: Prisma.InputJsonValue;
};

function referenceField(provider: StoreProvider, reference: string) {
  return provider === 'APPLE'
    ? { appleTransactionId: reference }
    : { googleOrderId: reference };
}

/** Records a charge or refund once per store reference. Returns whether it is new. */
export async function recordStoreTransaction(
  tx: Prisma.TransactionClient,
  { reference, ...data }: StoreTransaction,
): Promise<boolean> {
  const created = await tx.transaction.createMany({
    data: [{ ...data, status: 'SUCCEEDED', ...referenceField(data.provider, reference) }],
    skipDuplicates: true,
  });
  if (created.count === 1) return true;
  if (data.type !== 'CHARGE' || data.amountVerified !== true) return false;

  // A verified amount can arrive on a retry after the order details were unavailable.
  const enriched = await tx.transaction.updateMany({
    where: { provider: data.provider, type: 'CHARGE', amountVerified: false, ...referenceField(data.provider, reference) },
    data: { amountCents: data.amountCents, currency: data.currency, amountVerified: true, storePeriodEnd: data.storePeriodEnd },
  });
  return enriched.count === 1;
}

export async function hasStoreRefund(
  tx: Prisma.TransactionClient,
  provider: StoreProvider,
  reference: string | undefined,
): Promise<boolean> {
  if (!reference) {
    return false;
  }

  const refund = await tx.transaction.findFirst({
    where: { provider, type: 'REFUND', status: 'SUCCEEDED', ...referenceField(provider, reference) },
    select: { id: true },
  });
  return refund !== null;
}

/** A refund the store took back no longer counts; a repeated refund counts again. */
export async function setStoreRefundReversed(
  tx: Prisma.TransactionClient,
  provider: StoreProvider,
  reference: string,
  reversed: boolean,
): Promise<void> {
  await tx.transaction.updateMany({
    where: { provider, type: 'REFUND', ...referenceField(provider, reference) },
    data: { status: reversed ? 'FAILED' : 'SUCCEEDED' },
  });
}
