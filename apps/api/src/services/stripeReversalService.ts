import { lockAccount } from './currentAccount';
import { logger } from '../lib/logger';
import type { Subscription, Transaction } from '../lib/prisma';
import prisma, { stripeDatabase } from '../lib/database';
import { reverseOneTimePurchase } from './purchaseReversal';
import { StripeService } from './stripeService';

type Reversal = {
  paymentIntentId: string;
  /** Copied by Stripe from the payment intent; also matches an early refund. */
  purchaseId?: string | null;
  /** Refund events carry a cumulative total. A lost dispute carries its own amount. */
  amountCents: number | null;
  disputeId?: string;
  currency?: string;
};

function reversalTotals(
  current: Pick<Transaction, 'amountCents' | 'currency' | 'stripeRefundedAmountCents' | 'stripeDisputeLosses'>,
  reversal: Reversal,
  previousTotal: number,
) {
  const validCurrency = !reversal.currency || reversal.currency.toUpperCase() === current.currency;
  const amount = reversal.amountCents;
  const evidenced = validCurrency && amount !== null && Number.isSafeInteger(amount) && amount >= 0;
  let refunded = current.stripeRefundedAmountCents;
  const losses = { ...(current.stripeDisputeLosses as Record<string, number> | null) };
  if (reversal.disputeId) {
    if (evidenced) losses[reversal.disputeId] = Math.max(losses[reversal.disputeId] ?? 0, amount);
  } else if (evidenced) {
    refunded = Math.max(refunded ?? 0, amount);
  }

  return {
    stripeRefundedAmountCents: refunded,
    stripeDisputeLosses: losses,
    returned: Math.min(current.amountCents, Math.max(
      previousTotal, (refunded ?? 0) + Object.values(losses).reduce((sum, loss) => sum + loss, 0),
    )),
  };
}

function recordedReturn(charge: Transaction, ledgerAmount = 0): number {
  // Legacy charges can be marked fully reversed even when their aggregate row is missing or stale.
  return charge.status === 'REFUNDED' ? charge.amountCents : ledgerAmount;
}

/** A full return or a lost dispute can revoke access. Money is recorded independently. */
export class StripeReversalService {
  constructor(private readonly stripe: StripeService = new StripeService()) {}

  async apply(reversal: Reversal): Promise<void> {
    if (await this.reversePurchase(reversal) || await this.reverseSubscriptionCharge(reversal)) {
      return;
    }
    logger.warn('Refund or dispute does not match a local payment', {
      paymentIntentId: reversal.paymentIntentId,
    });
  }

  private async reversePurchase(reversal: Reversal): Promise<boolean> {
    const { paymentIntentId, purchaseId, disputeId } = reversal;
    const purchase = await prisma.oneTimePurchase.findFirst({
      where: {
        provider: 'STRIPE',
        OR: [{ stripePaymentIntentId: paymentIntentId }, ...(purchaseId ? [{ id: purchaseId }] : [])],
      },
      select: { id: true, userId: true },
    });
    if (!purchase) return false;

    await prisma.$transaction(async (tx) => {
      await lockAccount(tx, purchase.userId);
      await tx.$queryRaw`SELECT 1 FROM "OneTimePurchase" WHERE "id" = ${purchase.id} FOR UPDATE`;
      const current = await tx.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
      const { returned, ...amounts } = reversalTotals(current, reversal, current.refundedAmountCents);
      const full = returned >= current.amountCents;
      const revoke = full || Boolean(disputeId);

      if (revoke && !current.paymentAccessRevoked) {
        await reverseOneTimePurchase(tx, current.id, { refundedAmountCents: returned });
      }
      await tx.oneTimePurchase.update({
        where: { id: current.id },
        data: {
          ...amounts,
          refundedAmountCents: returned,
          paymentAccessRevoked: current.paymentAccessRevoked || revoke,
          status: full ? 'REFUNDED' : current.status,
        },
      });
    });
    return true;
  }

  private async endsCurrentPeriod(subscription: Subscription, charge: Transaction): Promise<boolean> {
    if (!subscription.stripeSubscriptionId || !charge.stripeInvoiceId) return false;
    const remote = await this.stripe.findSubscription(subscription.stripeSubscriptionId);
    if (!remote || ['canceled', 'incomplete_expired'].includes(remote.status)) return true;

    const currentInvoiceId = await this.stripe.findCurrentPaidInvoiceId(remote);
    return currentInvoiceId === charge.stripeInvoiceId;
  }

  /** Reapply recorded reversals without attributing them to a new provider refund. */
  async reconcileRefundedCharge(charge: Transaction): Promise<void> {
    if (charge.provider !== 'STRIPE' || charge.type !== 'CHARGE' || charge.status !== 'REFUNDED'
      || !charge.stripePaymentIntentId) return;
    await this.reverseSubscriptionCharge({ paymentIntentId: charge.stripePaymentIntentId, amountCents: null });
  }

  private async reverseSubscriptionCharge(reversal: Reversal): Promise<boolean> {
    const { paymentIntentId, disputeId } = reversal;
    let charge = await prisma.transaction.findFirst({
      where: { provider: 'STRIPE', type: 'CHARGE', stripePaymentIntentId: paymentIntentId },
    });

    if (!charge) {
      const stripeInvoiceId = await this.stripe.findInvoiceIdForPaymentIntent(paymentIntentId);
      if (!stripeInvoiceId) {
        return false;
      }
      charge = await prisma.transaction.findFirst({
        where: { provider: 'STRIPE', type: 'CHARGE', stripeInvoiceId },
      });
      if (!charge) {
        // Ours, but the payment event is not processed yet. Stripe will deliver this again.
        throw new Error(`Invoice ${stripeInvoiceId} was refunded before its payment was recorded`);
      }
    }

    const chargeId = charge.id;
    const refundKey = {
      provider: 'STRIPE' as const,
      type: 'REFUND' as const,
      stripePaymentIntentId: paymentIntentId,
    };
    const prior = await prisma.transaction.findUnique({ where: { provider_type_stripePaymentIntentId: refundKey } });
    const baseline = reversalTotals(charge, reversal, recordedReturn(charge, prior?.amountCents));
    const observed = (disputeId || charge.status === 'REFUNDED'
      || (charge.amountCents > 0 && baseline.returned >= charge.amountCents)) && charge.subscriptionId
      ? await prisma.subscription.findUnique({ where: { id: charge.subscriptionId } }) : null;
    const endsPeriod = observed && observed.status !== 'EXPIRED' && await this.endsCurrentPeriod(observed, charge);

    await stripeDatabase.$transaction(async (tx) => {
      // The subscription precedes its ledger rows, including during account cleanup.
      if (charge.subscriptionId) {
        await tx.$queryRaw`SELECT 1 FROM "Subscription" WHERE "id" = ${charge.subscriptionId} FOR NO KEY UPDATE`;
      }
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Transaction" WHERE "id" = ${chargeId} FOR UPDATE`;
      if (locked.length === 0) return;
      const current = await tx.transaction.findUniqueOrThrow({ where: { id: chargeId } });
      const previous = await tx.transaction.findUnique({
        where: { provider_type_stripePaymentIntentId: refundKey },
      });
      const { returned, ...amounts } = reversalTotals(current, reversal, recordedReturn(current, previous?.amountCents));
      const isFull = current.status === 'REFUNDED' || (current.amountCents > 0 && returned >= current.amountCents);
      const shouldRevoke = isFull || Boolean(disputeId);
      const subscription = shouldRevoke && current.subscriptionId
        ? await tx.subscription.findUnique({ where: { id: current.subscriptionId } })
        : null;

      if (subscription && subscription.status !== 'EXPIRED') {
        if (!observed || current.stripeInvoiceId !== charge.stripeInvoiceId || subscription.id !== observed.id
          || subscription.stripeSubscriptionId !== observed.stripeSubscriptionId
          || subscription.currentPeriodEnd?.getTime() !== observed.currentPeriodEnd?.getTime()
          || subscription.lastProviderEventAt?.getTime() !== observed.lastProviderEventAt?.getTime()) {
          throw new Error('Stripe subscription changed while verifying the reversal');
        }
        if (endsPeriod) {
          // A provider failure rolls back the ledger and leaves the event retryable.
          await this.stripe.cancelSubscriptionImmediately(subscription.stripeSubscriptionId!);
          await tx.subscription.update({
            where: { id: subscription.id },
            data: { status: 'EXPIRED', canceledAt: subscription.canceledAt ?? new Date() },
          });
        }
      }
      if (returned > (previous?.amountCents ?? 0)) {
        await tx.transaction.upsert({
          where: { provider_type_stripePaymentIntentId: refundKey },
          create: {
            ...refundKey,
            userId: current.userId,
            subscriptionId: current.subscriptionId,
            amountCents: returned,
            currency: current.currency,
            status: 'SUCCEEDED',
          },
          update: { amountCents: returned },
        });
      }
      await tx.transaction.update({
        where: { id: chargeId },
        data: {
          ...amounts,
          paymentAccessRevoked: current.paymentAccessRevoked || shouldRevoke,
          ...(isFull ? { status: 'REFUNDED', stripePaymentIntentId: paymentIntentId } : {}),
        },
      });
    }, { timeout: 30_000 });
    return true;
  }
}
