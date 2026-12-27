import { lockAccount } from './currentAccount';
import type { OneTimePurchase, Prisma, Product } from '../lib/prisma';
import { logger } from '../lib/logger';

/**
 * Marks a fulfilled one-time purchase as refunded and takes back its credits.
 *
 * Idempotent and safe under concurrency: only the caller that moves the row
 * from SUCCEEDED to REFUNDED touches the balance, and the balance changes in
 * one statement. Credits that were already spent are not clawed back below zero.
 */
export async function reverseOneTimePurchase(
  tx: Prisma.TransactionClient,
  purchaseId: string,
  opts: { refundedAmountCents?: number } = {},
): Promise<{ reversed: boolean }> {
  const owner = await tx.oneTimePurchase.findUnique({ where: { id: purchaseId }, select: { userId: true } });
  const account = owner && await lockAccount(tx, owner.userId);
  const claimed = await tx.oneTimePurchase.updateMany({
    where: { id: purchaseId, status: 'SUCCEEDED' },
    data: { status: 'REFUNDED' },
  });
  if (claimed.count === 0) {
    return { reversed: false };
  }

  const purchase = await tx.oneTimePurchase.findUniqueOrThrow({
    where: { id: purchaseId },
  });
  let reversedCredits = purchase.grantedCredits === null ? null : 0;
  if (purchase.grantedCredits === null) {
    logger.warn('Refunded historical purchase has no credit grant snapshot', { purchaseId });
  } else if (purchase.grantedCredits > 0 && account && !account.isDeleted) {
    reversedCredits = Math.min(purchase.grantedCredits, Math.max(account.credits, 0));
    await tx.user.update({
      where: { id: purchase.userId },
      data: { credits: { decrement: reversedCredits } },
    });
  }
  await tx.oneTimePurchase.update({
    where: { id: purchaseId },
    data: {
      refundedAmountCents: Math.max(
        purchase.refundedAmountCents,
        opts.refundedAmountCents ?? (purchase.amountVerified ? purchase.amountCents : 0),
      ),
      reversedCredits,
    },
  });

  return { reversed: true };
}

/**
 * Undoes a reversal after the store cancelled the refund (Apple REFUND_REVERSED).
 * Only credits removed by that reversal are returned.
 */
export async function restoreOneTimePurchase(
  tx: Prisma.TransactionClient,
  purchaseId: string,
  fulfill?: (tx: Prisma.TransactionClient, purchase: OneTimePurchase, product: Product) => Promise<void>,
): Promise<{ restored: boolean }> {
  const owner = await tx.oneTimePurchase.findUnique({ where: { id: purchaseId }, select: { userId: true } });
  const account = owner && await lockAccount(tx, owner.userId);
  const claimed = await tx.oneTimePurchase.updateMany({
    where: { id: purchaseId, status: 'REFUNDED' },
    data: { status: 'SUCCEEDED', refundedAmountCents: 0 },
  });
  if (claimed.count === 0) {
    return { restored: false };
  }

  const purchase = await tx.oneTimePurchase.findUniqueOrThrow({
    where: { id: purchaseId },
  });
  if (purchase.awaitingFulfillment) {
    if (!fulfill) throw new Error('Unfulfilled purchase requires its original purchase effect');
    const product = await tx.product.findUniqueOrThrow({ where: { id: purchase.productId } });
    await fulfill(tx, purchase, product);
  } else if (account && !account.isDeleted && purchase.reversedCredits && purchase.reversedCredits > 0) {
    await tx.user.update({
      where: { id: purchase.userId },
      data: { credits: { increment: purchase.reversedCredits } },
    });
  }

  return { restored: true };
}
