import prisma from '../../lib/database';
import type { NativeCheckoutAttempt, User } from '../../lib/prisma';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import { acceptNativeCheckout, claimNativeOffer, readNativeCheckout } from '../../services/nativeCheckout';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    product: { findUnique: jest.fn() },
    nativeCheckoutAttempt: { findFirst: jest.fn(), updateMany: jest.fn() },
  },
}));

const user = { id: 'alice', tokenVersion: 1, isDeleted: false, isActive: true, status: 'ACTIVE' } as User;
const product = {
  id: 'credits', name: 'Credits', priceCents: 500, currency: 'USD', metadata: { purchaseEffect: { kind: 'credits' } },
  isConsumable: true, value: 10, offerRevision: 2, appleProductId: 'apple.credits', googleProductId: 'play.credits',
};
const selection = {
  provider: 'APPLE', kind: 'PRODUCT', catalogId: product.id, storeSku: product.appleProductId, offerRevision: 2,
} as const;
const tx = {
  $queryRaw: jest.fn(),
  user: { findUnique: jest.fn() },
  product: { findUnique: jest.fn() },
  subscriptionPlan: { findUnique: jest.fn() },
  nativeCheckoutAttempt: { create: jest.fn() },
};
const attemptId = 'c1103acd-ca47-41d7-ae28-4a421dea245d';
const attempt = {
  id: attemptId, userId: user.id, kind: 'PRODUCT', catalogId: product.id, storeSku: product.appleProductId,
  storeReference: null, acceptedOffer: { name: 'Original credits', revision: 1 },
} as NativeCheckoutAttempt;

beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((run) => run(tx));
  tx.user.findUnique.mockResolvedValue(user);
  tx.product.findUnique.mockResolvedValue(product);
  tx.nativeCheckoutAttempt.create.mockResolvedValue({ id: attemptId });
});

afterEach(() => jest.restoreAllMocks());

it('accepts and freezes displayed terms before opening Apple checkout', async () => {
  const displayedPrice = { label: '$4.99', currency: 'USD' };
  await expect(acceptNativeCheckout(user, { ...selection, displayedPrice })).resolves.toBe(attemptId);

  expect(tx.nativeCheckoutAttempt.create).toHaveBeenCalledWith({
    data: {
      userId: user.id, provider: 'APPLE', kind: 'PRODUCT', catalogId: product.id, storeSku: product.appleProductId,
      acceptedOffer: expect.objectContaining({ revision: 2, name: 'Credits', effect: expect.objectContaining({ grantedCredits: 10 }), displayedPrice }),
    },
    select: { id: true },
  });
});

it.each([
  ['a stale session', () => tx.user.findUnique.mockResolvedValue({ ...user, tokenVersion: 2 }), {}, 401],
  ['a removed product', () => tx.product.findUnique.mockResolvedValue(null), {}, 404],
  ['a stale revision', () => undefined, { offerRevision: 1 }, 409],
  ['a remapped SKU', () => undefined, { storeSku: 'apple.old' }, 409],
])('records no offer for %s', async (_title, setup, change, statusCode) => {
  setup();
  await expect(acceptNativeCheckout(user, { ...selection, ...change })).rejects.toMatchObject({ statusCode });
  expect(tx.nativeCheckoutAttempt.create).not.toHaveBeenCalled();
});

it('freezes subscription terms and rejects a removed plan', async () => {
  const plan = { name: 'Pro', interval: 'YEAR', offerRevision: 3, appleProductId: 'apple.pro', currency: 'USD' };
  const offer = { provider: 'APPLE', kind: 'SUBSCRIPTION', catalogId: 'pro', storeSku: 'apple.pro', offerRevision: 3 } as const;
  tx.subscriptionPlan.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(plan);
  await expect(acceptNativeCheckout(user, offer)).rejects.toMatchObject({ statusCode: 404 });
  expect(tx.nativeCheckoutAttempt.create).not.toHaveBeenCalled();
  await expect(acceptNativeCheckout(user, offer)).resolves.toBe(attemptId);
  expect(tx.nativeCheckoutAttempt.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ acceptedOffer: expect.objectContaining({ name: 'Pro', interval: 'YEAR', revision: 3 }) }),
  }));
});

describe('Google one-time checkout', () => {
  const offer = { ...selection, provider: 'GOOGLE', storeSku: product.googleProductId } as const;

  it.each([
    [null, 404], [{ ...product, googleProductId: 'play.changed' }, 409], [{ ...product, offerRevision: 3 }, 409],
  ])('refuses obsolete catalog terms before asking Play or locking the account', async (entry, statusCode) => {
    (prisma.product.findUnique as jest.Mock).mockResolvedValue(entry);
    const play = jest.spyOn(IapSubscriptionService.prototype, 'isGoogleSingleQuantityProduct');
    await expect(acceptNativeCheckout(user, offer)).rejects.toMatchObject({ statusCode });
    expect(play).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([[undefined, false], ['com.test', false], ['com.test', true]])(
    'checks provider support before taking database locks (package %s, supported %s)',
    async (packageName, supported) => {
      const env = { ...process.env };
      if (packageName) env.GOOGLE_PLAY_PACKAGE_NAME = packageName;
      else delete env.GOOGLE_PLAY_PACKAGE_NAME;
      jest.replaceProperty(process, 'env', env);
      (prisma.product.findUnique as jest.Mock).mockResolvedValue(product);
      const play = jest.spyOn(IapSubscriptionService.prototype, 'isGoogleSingleQuantityProduct').mockResolvedValue(supported);

      if (supported) {
        await expect(acceptNativeCheckout(user, offer)).resolves.toBe(attemptId);
        expect(play.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
      } else {
        await expect(acceptNativeCheckout(user, offer)).rejects.toMatchObject({ statusCode: 503 });
        expect(prisma.$transaction).not.toHaveBeenCalled();
      }
      if (packageName) expect(play).toHaveBeenCalledWith(packageName, 'play.credits');
      else expect(play).not.toHaveBeenCalled();
    },
  );
});

it('looks up only normalized store identities scoped to the verified provider', async () => {
  (prisma.nativeCheckoutAttempt.findFirst as jest.Mock).mockResolvedValue(attempt);
  await expect(readNativeCheckout('APPLE', null)).resolves.toBeNull();
  await expect(readNativeCheckout('APPLE', 'bad-id')).resolves.toBeNull();
  expect(prisma.nativeCheckoutAttempt.findFirst).not.toHaveBeenCalled();

  await expect(readNativeCheckout('APPLE', attemptId.toUpperCase())).resolves.toBe(attempt);
  expect(prisma.nativeCheckoutAttempt.findFirst).toHaveBeenCalledWith({ where: { id: attemptId, provider: 'APPLE' } });
});

it('allows replay of the same receipt and rejects reuse for a different receipt', async () => {
  (prisma.nativeCheckoutAttempt.updateMany as jest.Mock).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  await expect(claimNativeOffer(attempt, 'PRODUCT', product.appleProductId, 'receipt-1')).resolves.toEqual({
    ...attempt.acceptedOffer as object, catalogId: product.id,
  });
  expect(prisma.nativeCheckoutAttempt.updateMany).toHaveBeenCalledWith({
    where: { id: attemptId, OR: [{ storeReference: null }, { storeReference: 'receipt-1' }] },
    data: { storeReference: 'receipt-1' },
  });
  await expect(claimNativeOffer(attempt, 'PRODUCT', product.appleProductId, 'receipt-2')).rejects.toThrow('already linked');
});

it('treats a store-managed subscription change on the same chain as a new offer', async () => {
  const original = { ...attempt, kind: 'SUBSCRIPTION' as const, storeReference: 'chain-1' };
  await expect(claimNativeOffer(null, 'PRODUCT', product.appleProductId, 'receipt')).resolves.toBeUndefined();
  await expect(claimNativeOffer(original, 'SUBSCRIPTION', 'different-sku', 'chain-1')).resolves.toBeUndefined();
  await expect(claimNativeOffer(original, 'SUBSCRIPTION', 'different-sku', 'chain-2')).rejects.toThrow('does not match');
  await expect(claimNativeOffer(attempt, 'SUBSCRIPTION', 'different-sku', 'chain-1')).rejects.toThrow('does not match');
  await expect(claimNativeOffer(original, 'PRODUCT', product.appleProductId, 'chain-1')).rejects.toThrow('does not match');
  expect(prisma.nativeCheckoutAttempt.updateMany).not.toHaveBeenCalled();
});
