import prisma from '../../../lib/database';
import type { Subscription } from '../../../lib/prisma';
import { AppleAppStoreApiClient } from '../../../services/apple/appleAppStoreApiClient';
import { IAPReceiptValidator } from '../../../services/iapReceiptValidator';
import { refreshStoreSubscription } from '../../../services/subscription/storeReconciliation';
import { SubscriptionService } from '../../../services/subscriptionService';

jest.mock('../../../lib/database', () => ({
  __esModule: true,
  default: {
    user: { findUniqueOrThrow: jest.fn() },
    subscriptionPlan: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn() },
  },
}));

const apple = { provider: 'APPLE', userId: 'alice', appleOriginalTransactionId: 'original-apple' } as Subscription;
const google = { provider: 'GOOGLE', userId: 'alice', planId: 'pro', googlePurchaseToken: 'play-token' } as Subscription;
const user = { id: 'alice' };
const plan = { id: 'pro', appleProductId: 'apple.pro', googleProductId: 'play.pro' };
const start = new Date('2026-01-01');
const end = new Date('2099-01-01');

function appleState(status: number, transaction = {}, autoRenewStatus = 0) {
  return {
    status,
    transaction: { transactionId: 'apple-renewal', productId: 'apple.pro', purchaseDate: start.getTime(), expiresDate: end.getTime(), ...transaction },
    renewal: { autoRenewStatus },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(process, 'env', { ...process.env, GOOGLE_PLAY_PACKAGE_NAME: 'com.test' });
  (prisma.user.findUniqueOrThrow as jest.Mock).mockResolvedValue(user);
  (prisma.subscriptionPlan.findUnique as jest.Mock).mockResolvedValue(plan);
  (prisma.subscriptionPlan.findUniqueOrThrow as jest.Mock).mockResolvedValue(plan);
});

afterEach(() => jest.restoreAllMocks());

it.each([null, appleState(4)])('leaves stored Apple entitlement untouched for missing or grace-period state', async (state) => {
  const lookup = jest.spyOn(AppleAppStoreApiClient.prototype, 'getSubscriptionState').mockResolvedValue(state);
  await refreshStoreSubscription(apple);
  expect(lookup).toHaveBeenCalledWith(apple.appleOriginalTransactionId);
  expect(prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
});

it.each([[null, appleState(1)], [plan, appleState(1, { expiresDate: undefined })]])(
  'refuses to project an Apple renewal without a catalog match and expiry',
  async (catalog, state) => {
    (prisma.subscriptionPlan.findUnique as jest.Mock).mockResolvedValueOnce(catalog);
    jest.spyOn(AppleAppStoreApiClient.prototype, 'getSubscriptionState').mockResolvedValue(state);
    await expect(refreshStoreSubscription(apple)).rejects.toThrow('unknown product or no end date');
  },
);

it.each([0, 1])('applies signed Apple terms with auto-renew status %s', async (status) => {
  const revokedAt = new Date('2026-03-01');
  jest.spyOn(AppleAppStoreApiClient.prototype, 'getSubscriptionState').mockResolvedValue(
    appleState(5, { revocationDate: revokedAt.getTime(), price: 4990, currency: 'USD' }, status),
  );
  const apply = jest.spyOn(SubscriptionService.prototype, 'createOrUpdateAppleSubscription').mockImplementation(async () => undefined as never);
  await refreshStoreSubscription(apple);
  expect(apply).toHaveBeenCalledWith(
    user, plan, 'original-apple', revokedAt, start, 'apple-renewal',
    { revokedAt, willNotRenew: status === 0, orderEvidence: { amountCents: 499, currency: 'USD' }, isTrial: undefined },
  );
});

it.each([['', 'play.pro'], ['com.test', null]])('requires a Play package and product mapping', async (packageName, productId) => {
  process.env.GOOGLE_PLAY_PACKAGE_NAME = packageName!;
  (prisma.subscriptionPlan.findUniqueOrThrow as jest.Mock).mockResolvedValueOnce({ ...plan, googleProductId: productId });
  const lookup = jest.spyOn(IAPReceiptValidator.prototype, 'validateGoogleReceipt');
  await expect(refreshStoreSubscription(google)).rejects.toThrow('product ID of the plan is missing');
  expect(lookup).not.toHaveBeenCalled();
});

it.each([
  [{ status: 'error', message: 'Provider unavailable', expiresDate: end }, 'Provider unavailable'],
  [{ status: 'valid' }, 'Google returned no end date'],
] as const)('leaves Play entitlement untouched when verification fails', async (result, message) => {
  jest.spyOn(IAPReceiptValidator.prototype, 'validateGoogleReceipt').mockResolvedValue(result);
  await expect(refreshStoreSubscription(google)).rejects.toThrow(message);
});

it.each([[undefined, undefined], ['order-1', true]] as const)('applies a verified Play renewal and its cancellation state', async (orderId, isCancelled) => {
  const orderEvidence = { amountCents: 500, currency: 'USD' };
  const verify = jest.spyOn(IAPReceiptValidator.prototype, 'validateGoogleReceipt').mockResolvedValue({
    status: 'valid', orderId, isCancelled, expiresDate: end, startDate: start, isTrial: true, paymentPending: true, orderEvidence,
  });
  const apply = jest.spyOn(SubscriptionService.prototype, 'createOrUpdateGoogleSubscription').mockImplementation(async () => undefined as never);
  await refreshStoreSubscription(google);
  expect(verify).toHaveBeenCalledWith({ purchaseToken: 'play-token', productId: 'play.pro', packageName: 'com.test' });
  expect(apply).toHaveBeenCalledWith(
    user, plan, 'play-token', orderId ?? '', end, isCancelled ?? false, undefined, start,
    { readAt: expect.any(Date), paymentPending: true, isTrial: true, orderEvidence },
  );
});
