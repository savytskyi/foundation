import type { Prisma, Product } from '../lib/prisma';
import { BadRequestError } from '../lib/errors';

export const PREMIUM_PACK_IDS = ['premium_pack', 'premium_package'];

type EffectProduct = Pick<Product, 'metadata' | 'value' | 'isConsumable' | 'legacyPurchaseEffect'>
  & Partial<Pick<Product, 'id' | 'appleProductId' | 'googleProductId' | 'stripeProductId'>>;

export function resolvePurchaseEffect(product: EffectProduct) {
  const metadata = product.metadata && typeof product.metadata === 'object' && !Array.isArray(product.metadata)
    ? product.metadata
    : {};
  const empty = { grantedCredits: 0, grantedPremiumPack: false, grantedFeatureKey: null as string | null };

  if ('purchaseEffect' in metadata) {
    const effect = metadata.purchaseEffect;
    if (effect && typeof effect === 'object' && !Array.isArray(effect)) {
      if (effect.kind === 'credits' && product.isConsumable && Number.isInteger(product.value) && product.value > 0) {
        return { ...empty, grantedCredits: product.value };
      }
      if (effect.kind === 'premium_pack' && !product.isConsumable) {
        return { ...empty, grantedPremiumPack: true };
      }
      if (effect.kind === 'feature' && !product.isConsumable && typeof effect.key === 'string'
        && /^[a-z][a-z0-9_-]{0,63}$/.test(effect.key)) {
        return { ...empty, grantedFeatureKey: effect.key };
      }
    }
    throw new BadRequestError('Unsupported or incomplete product purchase effect');
  }

  if (product.legacyPurchaseEffect === false) {
    throw new BadRequestError('A purchase effect is required for this product');
  }

  // Existing catalogs keep their historical rules until an explicit effect is set.
  const ids = [product.googleProductId, product.appleProductId, product.stripeProductId, product.id];
  const legacyKind = [metadata.type, ...ids].find((candidate) => typeof candidate === 'string'
    && ['credits', 'premium_package', 'premium_pack', 'feature_unlock'].some((kind) => candidate.toLowerCase().includes(kind)));
  return {
    ...empty,
    grantedCredits: typeof legacyKind === 'string' && legacyKind.toLowerCase().includes('credits') ? product.value : 0,
    grantedPremiumPack: metadata.type === 'premium_pack' || ids.some((id) => id && PREMIUM_PACK_IDS.includes(id)),
  };
}

export function isGrantableProduct(product: EffectProduct): boolean {
  try {
    resolvePurchaseEffect(product);
    return true;
  } catch (error) {
    if (error instanceof BadRequestError) return false;
    throw error;
  }
}

/** A downstream feature is active while at least one fulfilled purchase grants it. */
export async function hasPurchasedFeature(tx: Prisma.TransactionClient, userId: string, key: string): Promise<boolean> {
  const grant = await tx.oneTimePurchase.findFirst({
    where: { userId, status: 'SUCCEEDED', paymentAccessRevoked: false, grantedFeatureKey: key },
    select: { id: true },
  });
  return grant !== null;
}
