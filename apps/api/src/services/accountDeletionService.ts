import { logger } from '../lib/logger';
import { Prisma, type User } from '../lib/prisma';
import prisma from '../lib/database';
import { ServiceUnavailableError } from '../lib/errors';
import { lockAccount, requireCurrentSession } from './currentAccount';
import { scrubFinancialAttribution } from './consentService';
import { StripeService } from './stripeService';
import { FirebaseService } from './firebaseService';
import { entitledSubscriptionWhere } from './subscription/entitlement';

type DeletionResult = {
  activeStoreSubscriptions: Array<'APPLE' | 'GOOGLE'>;
};

/**
 * Billing stops first. If Stripe cannot confirm that, nothing is deleted and the
 * user can try again: after deletion nobody could log in to cancel any more.
 *
 * Kept: subscription, purchase and transaction rows plus the Stripe customer ID
 * (accounting, refunds and disputes). Everything that identifies the person or
 * lets them sign in is erased.
 */
export async function deleteUserAccount(user: User): Promise<DeletionResult> {
  const beforeBilling = await prisma.user.findUnique({ where: { id: user.id } });
  if (beforeBilling?.isDeleted) return { activeStoreSubscriptions: [] };
  await stopStripeBilling(requireCurrentSession(beforeBilling, user.tokenVersion));

  const storeSubscriptions = await prisma.$transaction(async (tx) => {
    const current = await lockAccount(tx, user.id);
    if (current?.isDeleted) return [];
    requireCurrentSession(current, user.tokenVersion);
    const subscriptions = await tx.subscription.findMany({
      where: { userId: user.id, provider: { in: ['APPLE', 'GOOGLE'] }, ...entitledSubscriptionWhere() },
      select: { provider: true },
    });

    await tx.subscription.updateMany({
      where: { userId: user.id, provider: 'STRIPE', status: { not: 'EXPIRED' } },
      data: { status: 'EXPIRED', canceledAt: new Date() },
    });
    await scrubFinancialAttribution(tx, user.id, null);
    await tx.devicePushToken.deleteMany({ where: { userId: user.id } });
    await tx.emailVerification.deleteMany({ where: { userId: user.id } });
    await tx.paymentMethod.deleteMany({ where: { userId: user.id } });
    await tx.supportRequest.updateMany({ where: { userId: user.id }, data: { email: '' } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        isActive: false,
        status: 'INACTIVE',
        tokenVersion: { increment: 1 },
        name: 'Deleted user',
        email: null,
        emailVerified: false,
        emailVerifiedAt: null,
        phoneNumber: null,
        googleId: null,
        appleId: null,
        facebookId: null,
        passwordHash: null,
        bio: null,
        birthdate: null,
        profilePhotoUrl: null,
        attribution: Prisma.DbNull,
        analyticsConsent: null,
        marketingConsent: null,
        consentUpdatedAt: null,
        isStaff: false,
        adminRole: null,
        adminMfaEnabled: false,
        adminMfaSecret: null,
        adminMfaLastStep: null,
      },
    });
    return subscriptions;
  });

  await FirebaseService.deleteAccountProfilePhotos(user.id);

  // A subscription created since the first check is stored, and now marked as ended, but still
  // runs at Stripe. One created from here on is cancelled by StripeSubscriptionSync.store.
  const deleted = await prisma.user.findUnique({ where: { id: user.id } });
  if (deleted) {
    await stopStripeBilling(deleted).catch(() => undefined); // Logged there. The account is gone either way.
  }

  return {
    activeStoreSubscriptions: [...new Set(storeSubscriptions.map((s) => s.provider as 'APPLE' | 'GOOGLE'))],
  };
}

async function stopStripeBilling(user: User): Promise<void> {
  const localSubscriptions = await prisma.subscription.findMany({
    where: { userId: user.id, provider: 'STRIPE', stripeSubscriptionId: { not: null }, status: { not: 'EXPIRED' } },
    select: { stripeSubscriptionId: true },
  });

  if (localSubscriptions.length === 0 && !user.stripeCustomerId) {
    return;
  }

  const stripeService = new StripeService();
  if (!stripeService.isConfigured() && localSubscriptions.length === 0) {
    return; // Stripe was switched off and nothing local is billing.
  }

  try {
    // Stripe's own list also covers a subscription whose local row was never written.
    const remoteIds = user.stripeCustomerId
      ? await stripeService.listBillableSubscriptionIds(user.stripeCustomerId)
      : [];
    const ids = new Set([...localSubscriptions.map((s) => s.stripeSubscriptionId as string), ...remoteIds]);

    for (const id of ids) {
      await stripeService.cancelSubscriptionImmediately(id);
    }
  } catch (error) {
    logger.error('Account deletion stopped: Stripe billing could not be cancelled', {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new ServiceUnavailableError(
      'We could not stop your subscription billing right now, so your account was not deleted. Please try again in a few minutes.',
    );
  }
}
