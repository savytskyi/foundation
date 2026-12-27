import type { GoogleOrderEvidence } from './iapSubscriptionService';
import type { Product, SubscriptionPlan } from '../lib/prisma';
import { ConflictError } from '../lib/errors';
import { resolvePurchaseEffect } from './purchaseEffects';

export function validateOfferRevision(current: number, accepted?: number) {
  if (current !== (accepted ?? 1)) {
    throw new ConflictError('This offer changed. Review the current terms and confirm again.', 'OFFER_CHANGED');
  }
}

export function snapshotProductOffer(product: Product) {
  return {
    revision: product.offerRevision,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    currency: product.currency,
    stripeProductId: product.stripeProductId,
    appleProductId: product.appleProductId,
    googleProductId: product.googleProductId,
    isConsumable: product.isConsumable,
    effect: resolvePurchaseEffect(product),
  };
}
export type ProductOffer = ReturnType<typeof snapshotProductOffer>;

export function snapshotPlanOffer(plan: SubscriptionPlan) {
  return {
    revision: plan.offerRevision,
    name: plan.name,
    description: plan.description,
    priceCents: plan.priceCents,
    currency: plan.currency,
    interval: plan.interval,
    stripePriceId: plan.stripePriceId,
    appleProductId: plan.appleProductId,
    googleProductId: plan.googleProductId,
  };
}
export type PlanOffer = ReturnType<typeof snapshotPlanOffer>;

export function storeMoney(evidence: GoogleOrderEvidence | undefined, catalogCurrency: string) {
  const { amountCents, currency } = evidence ?? {};
  if (typeof amountCents === 'number' && Number.isSafeInteger(amountCents) && amountCents >= 0
    && amountCents <= 2_147_483_647 && currency && /^[A-Z]{3}$/.test(currency)) {
    return { amountCents, currency, amountVerified: true };
  }
  return { amountCents: 0, currency: catalogCurrency, amountVerified: false };
}
