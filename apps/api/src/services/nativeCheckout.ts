import prisma from '../lib/database';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../lib/errors';
import type { NativeCheckoutAttempt, User } from '../lib/prisma';
import { lockAccount, requireCurrentSession } from './currentAccount';
import { IapSubscriptionService } from './iapSubscriptionService';
import { type PlanOffer, type ProductOffer, snapshotPlanOffer, snapshotProductOffer, validateOfferRevision } from './offers';

type StoreProvider = 'APPLE' | 'GOOGLE';
type OfferKind = 'PRODUCT' | 'SUBSCRIPTION';
export type AcceptedNativeProduct = ProductOffer & { catalogId: string };
type AcceptedNativePlan = PlanOffer & { catalogId: string };
type NativeSelection = {
  provider: StoreProvider;
  kind: OfferKind;
  catalogId: string;
  storeSku: string;
  offerRevision: number;
  displayedPrice?: { label: string; currency: string };
};

/** Freezes the displayed terms before the device opens the provider's purchase dialog. */
export async function acceptNativeCheckout(user: User, selection: NativeSelection): Promise<string> {
  const { provider, kind, catalogId, storeSku, offerRevision, displayedPrice } = selection;
  if (provider === 'GOOGLE' && kind === 'PRODUCT') {
    const product = await prisma.product.findUnique({
      where: { id: catalogId }, select: { googleProductId: true, offerRevision: true },
    });
    if (!product) throw new NotFoundError('Product not found');
    validateOfferRevision(product.offerRevision, offerRevision);
    if (storeSku !== product.googleProductId) throw new ConflictError('Review the current offer and confirm again.', 'OFFER_CHANGED');
    // Check Play before opening the billing sheet and before taking database locks.
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME;
    if (!packageName || !await new IapSubscriptionService().isGoogleSingleQuantityProduct(packageName, storeSku)) {
      throw new ServiceUnavailableError('Google Play one-time checkout is unavailable for this product.');
    }
  }
  return prisma.$transaction(async (tx) => {
    requireCurrentSession(await lockAccount(tx, user.id), user.tokenVersion);
    const skuField = provider === 'APPLE' ? 'appleProductId' : 'googleProductId';
    const readOffer = async () => {
      if (kind === 'PRODUCT') {
        await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${catalogId} FOR SHARE`;
        const product = await tx.product.findUnique({ where: { id: catalogId } });
        if (!product) throw new NotFoundError('Product not found');
        return { sku: product[skuField], snapshot: snapshotProductOffer(product) };
      }
      await tx.$queryRaw`SELECT 1 FROM "SubscriptionPlan" WHERE "id" = ${catalogId} FOR SHARE`;
      const plan = await tx.subscriptionPlan.findUnique({ where: { id: catalogId } });
      if (!plan) throw new NotFoundError('Plan not found');
      return { sku: plan[skuField], snapshot: snapshotPlanOffer(plan) };
    };
    const { sku, snapshot } = await readOffer();
    validateOfferRevision(snapshot.revision, offerRevision);
    if (storeSku !== sku) throw new ConflictError('Review the current offer and confirm again.', 'OFFER_CHANGED');
    const attempt = await tx.nativeCheckoutAttempt.create({
      data: { userId: user.id, provider, kind, catalogId, storeSku, acceptedOffer: { ...snapshot, displayedPrice } },
      select: { id: true },
    });
    return attempt.id;
  });
}

/** Look up only a token read from a verified store response, never from a client claim. */
export async function readNativeCheckout(provider: StoreProvider, identity?: string | null) {
  if (!identity || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(identity)) return null;
  return prisma.nativeCheckoutAttempt.findFirst({ where: { id: identity.toLowerCase(), provider } });
}

export function claimNativeOffer(
  attempt: NativeCheckoutAttempt | null, kind: 'PRODUCT', sku: string, receipt: string,
): Promise<AcceptedNativeProduct | undefined>;
export function claimNativeOffer(
  attempt: NativeCheckoutAttempt | null, kind: 'SUBSCRIPTION', sku: string, receipt: string,
): Promise<AcceptedNativePlan | undefined>;
export async function claimNativeOffer(attempt: NativeCheckoutAttempt | null, kind: OfferKind, sku: string, receipt: string) {
  if (!attempt) return;
  if (attempt.kind !== kind || attempt.storeSku !== sku) {
    // Store-managed changes on the same subscription chain have their own provider terms.
    if (kind === 'SUBSCRIPTION' && attempt.kind === kind && attempt.storeReference === receipt) return;
    throw new Error('The store receipt does not match the accepted offer');
  }
  const claimed = await prisma.nativeCheckoutAttempt.updateMany({
    where: { id: attempt.id, OR: [{ storeReference: null }, { storeReference: receipt }] },
    data: { storeReference: receipt },
  });
  if (!claimed.count) throw new Error('The accepted offer is already linked to another receipt');
  return { ...(attempt.acceptedOffer as ProductOffer | PlanOffer), catalogId: attempt.catalogId };
}
