import Joi from 'joi';

const text = Joi.string().required();
const nullableText = Joi.string().allow('', null).required();
const date = Joi.string().isoDate().allow(null).required();
const timestamp = Joi.string().isoDate().required();
const amount = Joi.number().integer().required();
const flag = Joi.boolean().required();
const provider = Joi.string().valid('STRIPE', 'APPLE', 'GOOGLE', 'ADMIN').required();
const transactionStatus = Joi.string().valid('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED').required();
const subscriptionStatus = Joi.string().valid('ACTIVE', 'CANCELED', 'EXPIRED', 'PAST_DUE', 'TRIALING').required();
const staffRole = Joi.string().valid('SUPPORT', 'BILLING', 'SUPER_ADMIN').required();
const object = (fields: Record<string, Joi.Schema>) => Joi.object(fields).unknown().required();
const billingObject = (fields: Record<string, Joi.Schema>) => Joi.object(fields).unknown(false).required();
const dated = { createdAt: date.optional(), updatedAt: date.optional() };
const catalog = {
  id: text, name: text, description: nullableText, priceCents: amount, currency: text,
  offerRevision: Joi.number().integer().min(1), appleProductId: nullableText, googleProductId: nullableText,
  ...dated,
};
const plan = billingObject({
  ...catalog, interval: Joi.string().valid('MONTH', 'YEAR').required(), stripePriceId: nullableText,
});
const productFields = {
  ...catalog, isConsumable: flag, value: amount, stripeProductId: nullableText,
  metadata: Joi.object().unknown().allow(null),
};
const product = billingObject({ ...productFields, isOwned: Joi.boolean() });
const adminProduct = billingObject({
  ...productFields, isGrantable: flag, legacyPurchaseEffect: flag, createdAt: timestamp, updatedAt: timestamp,
});
const subscription = billingObject({
  id: text, userId: text.optional(), planId: text.optional(), provider, plan, isEntitled: flag, isManageable: Joi.boolean(),
  status: subscriptionStatus,
  currentPeriodStart: date, currentPeriodEnd: date, canceledAt: date, createdAt: timestamp, updatedAt: timestamp.optional(),
  stripeSubscriptionId: nullableText.optional(), appleOriginalTransactionId: nullableText.optional(),
  googlePurchaseToken: nullableText.optional(),
});
const grant = {
  grantedCredits: amount.allow(null).optional(), grantedPremiumPack: flag.allow(null).optional(),
  grantedFeatureKey: nullableText.optional(),
};
const acceptedOffer = billingObject({
  name: text, description: nullableText, priceCents: amount, currency: text, revision: amount,
  stripeProductId: nullableText, appleProductId: nullableText, googleProductId: nullableText,
  isConsumable: flag, effect: billingObject(grant),
}).allow(null);
const purchase = billingObject({
  id: text, userId: text.optional(), productId: text.optional(), amountCents: amount, currency: text,
  status: transactionStatus, provider, createdAt: date, ...grant,
  amountVerified: Joi.boolean(), awaitingFulfillment: Joi.boolean(), paymentAccessRevoked: Joi.boolean(),
  refundedAmountCents: amount.optional(), reversedCredits: amount.allow(null).optional(),
  stripePaymentIntentId: nullableText.optional(), appleTransactionId: nullableText.optional(), googleOrderId: nullableText.optional(),
  acceptedOffer: acceptedOffer.optional(), product,
});
const user = object({
  id: text, name: text, email: nullableText, phoneNumber: nullableText, emailVerified: flag,
  profilePhotoUrl: nullableText, consent: object({ analytics: flag, marketing: flag }).allow(null),
});
const adminUserDetail = billingObject({
  id: text, name: text, email: nullableText, phoneNumber: nullableText, bio: nullableText, birthdate: date,
  profilePhotoUrl: nullableText, emailVerified: flag, emailVerifiedAt: date, credits: amount,
  status: Joi.string().valid('ACTIVE', 'INACTIVE').required(), isActive: flag, isStaff: flag,
  adminRole: staffRole.allow(null), adminMfaEnabled: flag, attribution: Joi.object().unknown().allow(null).required(),
  createdAt: timestamp, updatedAt: timestamp, lastSeenAt: date,
  subscriptions: Joi.array().items(subscription.optional()).required(),
  oneTimePurchases: Joi.array().items(purchase.keys({ updatedAt: timestamp }).optional()).required(),
  _count: billingObject({ subscriptions: amount.min(0), oneTimePurchases: amount.min(0) }),
});
const session = object({ user, access: text, refresh: Joi.string(), isNewUser: Joi.boolean() });
const adminSession = object({
  accessToken: text,
  user: object({
    id: text, name: text, email: nullableText, isStaff: flag, isActive: flag, emailVerified: flag, adminMfaEnabled: flag,
    adminRole: staffRole,
  }),
});
const optionalPaymentFields = {
  paymentIntentClientSecret: Joi.string().allow(null),
  paymentIntentStatus: Joi.string().allow(null),
};
const storeOutcome = object({
  appleTransactionIds: Joi.array().items(Joi.string()).required(),
  googlePurchaseTokens: Joi.array().items(Joi.string()).required(),
  failures: Joi.array().items(object({
    provider: Joi.string().valid('APPLE', 'GOOGLE').required(),
    kind: Joi.string().valid('subscription', 'product').required(),
    reference: text,
    code: Joi.string().valid('VALIDATION_FAILED', 'NOT_OWNED', 'INVALID', 'PROCESSING_FAILED').required(),
    retryable: flag,
  }).optional()).required(),
});

const paymentMethod = billingObject({
  id: text, userId: text, provider: text, stripePaymentMethodId: nullableText, isDefault: flag,
  type: Joi.string().valid('CARD', 'BANK_ACCOUNT').required(), ...dated,
  brand: nullableText.optional(), last4: nullableText.optional(), expMonth: amount.allow(null).optional(), expYear: amount.allow(null).optional(),
});

export const responseSchemas: Partial<Record<string, Joi.Schema>> = {
  'GET /api/payments/payment-methods': Joi.array().items(paymentMethod.optional()).required(),
  'GET /api/products': Joi.array().items(product.optional()).required(),
  'GET /api/admin/products': Joi.array().items(adminProduct.optional()).required(),
  'GET /api/admin/users/{userId}': adminUserDetail,
  'PATCH /api/admin/users/{userId}': adminUserDetail,
  'POST /api/payments/add-payment-method': paymentMethod,
  'POST /api/payments/payment-methods/{paymentMethodId}/set-default': paymentMethod,
  'DELETE /api/settings/social/{provider}': object({ message: text, user: object({ id: text, googleId: nullableText.optional() }) }),
  'POST /api/settings/support': object({ message: text, requestId: Joi.string().uuid().required() }),
  'POST /api/admin/auth/login': adminSession,
  'POST /api/admin/auth/refresh': adminSession,
  'POST /api/admin/auth/mfa/verify': adminSession,
  'POST /api/auth/register': session,
  'POST /api/auth/login': session,
  'POST /api/auth/apple': session,
  'POST /api/auth/google': session,
  'POST /api/auth/phone/verify': session,
  'POST /api/auth/refresh': object({ access: text, refresh: Joi.string() }),
  'GET /api/subscriptions/plans': Joi.array().items(plan.optional()).required(),
  'GET /api/subscriptions/user-subscriptions': Joi.array().items(subscription.optional()).required(),
  'GET /api/subscriptions/{subscriptionId}': subscription,
  'POST /api/subscriptions/cancel-subscription': subscription,
  'POST /api/subscriptions/create-stripe-subscription': object({
    subscription, ...optionalPaymentFields,
    paidInvoiceAmount: object({ amountCents: Joi.number().integer().positive().required(), currency: text }).optional(),
    subscriptionAction: Joi.string().valid('created', 'unchanged', 'reactivated', 'plan_changed').required(),
  }),
  'POST /api/subscriptions/accept-iap-offer': object({ attemptId: text }),
  'POST /api/subscriptions/sync-iap-subscriptions': object({
    subscriptions: Joi.array().items(subscription.optional()).required(), iapSync: storeOutcome,
  }),
  'GET /api/users/purchases': Joi.array().items(purchase.optional()).required(),
  'POST /api/products/purchase-with-stripe': object({ purchase, ...optionalPaymentFields }),
  'POST /api/products/finalize-stripe-purchase': object({ purchase, paymentIntentStatus: text }),
};
