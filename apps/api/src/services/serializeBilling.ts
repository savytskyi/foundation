import type { OneTimePurchase, PaymentMethod, Product, Subscription, SubscriptionPlan } from '../lib/prisma';
import type { ProductOffer } from './offers';
import { isEntitledSubscription, isManageableSubscription } from './subscription/entitlement';

export function serializeProduct(product: Product) {
  const {
    id, name, description, priceCents, currency, offerRevision, isConsumable, value, metadata,
    stripeProductId, appleProductId, googleProductId, createdAt, updatedAt,
  } = product;
  return {
    id, name, description, priceCents, currency, offerRevision, isConsumable, value,
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : null,
    stripeProductId, appleProductId, googleProductId, createdAt, updatedAt,
  };
}

export function serializePlan(plan: SubscriptionPlan) {
  const { id, name, description, priceCents, currency, offerRevision, interval, stripePriceId,
    appleProductId, googleProductId, createdAt, updatedAt } = plan;
  return { id, name, description, priceCents, currency, offerRevision, interval, stripePriceId,
    appleProductId, googleProductId, createdAt, updatedAt };
}

export function serializePurchase(purchase: OneTimePurchase, product: Product | null) {
  const {
    id, userId, productId, amountCents, currency, amountVerified, status, provider, createdAt,
    refundedAmountCents, paymentAccessRevoked, awaitingFulfillment, grantedCredits, reversedCredits,
    grantedPremiumPack, grantedFeatureKey, stripePaymentIntentId, appleTransactionId, googleOrderId,
  } = purchase;
  const offer = purchase.acceptedOffer as ProductOffer | null;
  const acceptedOffer = offer ? {
    revision: offer.revision, name: offer.name, description: offer.description,
    priceCents: offer.priceCents, currency: offer.currency, isConsumable: offer.isConsumable,
    stripeProductId: offer.stripeProductId, appleProductId: offer.appleProductId, googleProductId: offer.googleProductId,
    effect: {
      grantedCredits: offer.effect.grantedCredits,
      grantedPremiumPack: offer.effect.grantedPremiumPack,
      grantedFeatureKey: offer.effect.grantedFeatureKey,
    },
  } : null;
  return {
    id, userId, productId, amountCents, currency, amountVerified, status, provider, createdAt,
    refundedAmountCents, paymentAccessRevoked, awaitingFulfillment, grantedCredits, reversedCredits,
    grantedPremiumPack, grantedFeatureKey, stripePaymentIntentId, appleTransactionId, googleOrderId,
    acceptedOffer, product: product && serializeProduct(product),
  };
}

export function serializeSubscription(subscription: Subscription & { plan: SubscriptionPlan }, manageable = false) {
  const {
    id, userId, planId, status, provider, currentPeriodStart, currentPeriodEnd, canceledAt, createdAt, updatedAt,
    stripeSubscriptionId, appleOriginalTransactionId, googlePurchaseToken,
  } = subscription;
  return {
    id, userId, planId, status, provider, currentPeriodStart, currentPeriodEnd, canceledAt, createdAt, updatedAt,
    // These identities are part of the installed Flutter subscription decoder.
    stripeSubscriptionId, appleOriginalTransactionId, googlePurchaseToken,
    plan: serializePlan(subscription.plan),
    isEntitled: isEntitledSubscription(subscription),
    ...(manageable && { isManageable: isManageableSubscription(subscription) }),
  };
}

export function serializePaymentMethod(method: PaymentMethod) {
  const { id, userId, type, provider, stripePaymentMethodId, last4, expMonth, expYear, brand, isDefault, createdAt, updatedAt } = method;
  return { id, userId, type, provider, stripePaymentMethodId, last4, expMonth, expYear, brand, isDefault, createdAt, updatedAt };
}
