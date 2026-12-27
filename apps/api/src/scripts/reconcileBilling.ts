import prisma from '../lib/database';
import { IapProductService } from '../services/iapProductService';
import { StripeReversalService } from '../services/stripeReversalService';
import { StripeService } from '../services/stripeService';
import { refreshStoreSubscription } from '../services/subscription/storeReconciliation';
import { getLatestInvoice } from '../services/subscription/stripeSubscriptionState';
import { recordInvoiceCharge, StripeSubscriptionSync } from '../services/subscription/stripeSubscriptionSync';

const DEFAULT_DAYS = 7;

type Result = { checked: number; failed: number };

/**
 * Brings the local database in line with Stripe, Apple and Google. Covers what webhooks cannot:
 * events lost while the endpoint was down for longer than the provider retries, and
 * payments that succeeded while the database was unavailable.
 *
 * Only reads from the providers (except that it cancels subscriptions of deleted
 * accounts and enforces the full-current-period refund policy), is safe to run at any time, and can be scheduled, e.g. nightly.
 */
export async function reconcileBilling(days = DEFAULT_DAYS): Promise<Result> {
  const result: Result = { checked: 0, failed: 0 };
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const attempt = async (id: string, action: () => Promise<unknown>) => {
    result.checked += 1;
    try {
      await action();
    } catch (error) {
      result.failed += 1;
      console.error(`Could not reconcile ${id}:`, error instanceof Error ? error.message : error);
    }
  };

  // A lost renewal lets a paid subscription run out here, so look at recently ended ones too.
  const storeProviders = [
    ...(process.env.APPLE_ISSUER_ID ? ['APPLE' as const] : []),
    ...(process.env.GOOGLE_PLAY_PACKAGE_NAME ? ['GOOGLE' as const] : []),
  ];
  const storeSubscriptions = await prisma.subscription.findMany({
    where: {
      provider: { in: storeProviders },
      user: { isDeleted: false },
      OR: [{ status: { not: 'EXPIRED' } }, { currentPeriodEnd: { gt: since } }],
    },
  });
  for (const subscription of storeSubscriptions) {
    await attempt(subscription.id, () => refreshStoreSubscription(subscription));
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    return result;
  }
  const stripe = new StripeService();
  const sync = new StripeSubscriptionSync(stripe);
  const products = new IapProductService();

  const reversals = new StripeReversalService(stripe);
  const refunded = await prisma.transaction.findMany({
    where: { provider: 'STRIPE', type: 'CHARGE', status: 'REFUNDED', stripePaymentIntentId: { not: null } },
  });
  for (const charge of refunded) {
    await attempt(charge.id, () => reversals.reconcileRefundedCharge(charge));
  }

  // Known subscriptions, whatever their age: a renewal or an end may have been missed.
  const known = await prisma.subscription.findMany({
    where: { provider: 'STRIPE', stripeSubscriptionId: { not: null }, status: { not: 'EXPIRED' } },
  });
  for (const subscription of known) {
    await attempt(subscription.stripeSubscriptionId!, async () => {
      const { local, remote } = await sync.refresh(subscription);
      const invoice = remote && getLatestInvoice(remote);
      if (invoice?.status === 'paid') await recordInvoiceCharge(local, invoice, 'SUCCEEDED');
    });
  }

  // Recent subscriptions this app created but never stored.
  const knownIds = new Set(known.map((subscription) => subscription.stripeSubscriptionId));
  for await (const remote of stripe.listSubscriptionsSince(since)) {
    const isOpen = !['canceled', 'incomplete', 'incomplete_expired'].includes(remote.status);
    if (remote.metadata?.userId && isOpen && !knownIds.has(remote.id)) {
      await attempt(remote.id, async () => {
        const { local, remote: current } = await sync.syncById(remote.id);
        const invoice = getLatestInvoice(current);
        if (local && invoice?.status === 'paid') await recordInvoiceCharge(local, invoice, 'SUCCEEDED');
      });
    }
  }

  // Recent one-time payments that succeeded at Stripe. Fulfilling twice is not possible.
  for await (const paymentIntent of stripe.listPaymentIntentsSince(since)) {
    if (paymentIntent.metadata?.purchaseKind === 'one_time' && paymentIntent.status === 'succeeded') {
      await attempt(paymentIntent.id, () =>
        products.fulfillStripePurchase(paymentIntent.id, paymentIntent.metadata.purchaseId));
    }
  }

  return result;
}

async function main(): Promise<void> {
  const days = Number(process.argv[2] ?? DEFAULT_DAYS);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error('Usage: npm run billing:reconcile -- [days, default 7]');
  }
  const { checked, failed } = await reconcileBilling(days);
  console.log(`Reconciled ${checked} billing objects, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
