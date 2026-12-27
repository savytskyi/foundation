import { z } from "zod";

const id = z.string().min(1);
const nullableText = z.string().nullish();
const integer = z
  .union([z.number(), z.string().regex(/^-?\d+$/)])
  .transform(Number)
  .pipe(z.number().int());
const time = z.iso.datetime({ offset: true });
export const consent = z.object({
  analytics: z.boolean(),
  marketing: z.boolean(),
});
export type Consent = z.infer<typeof consent>;
export const user = z.object({
  id,
  name: z.string(),
  email: nullableText,
  phoneNumber: nullableText,
  profilePhotoUrl: nullableText,
  bio: nullableText,
  birthdate: nullableText,
  emailVerified: z.boolean().default(false),
  emailVerifiedAt: nullableText,
  googleId: nullableText,
  appleId: nullableText,
  facebookId: nullableText,
  hasPassword: z.boolean().nullish(),
  consent: consent.nullish(),
});
export const tokens = z.object({ access: id, refresh: id });
export const session = tokens.extend({ user });
export type Session = z.infer<typeof session>;
export type User = z.infer<typeof user>;

export const faq = z.object({ id, question: z.string(), answer: z.string() });
export const faqs = z.union([
  z.array(faq),
  z.object({ faqs: z.array(faq) }).transform((value) => value.faqs),
]);
export const person = z.object({
  id,
  name: z.string(),
  profilePhotoUrl: nullableText,
});
export const message = z.object({
  id,
  senderId: id,
  content: z.string(),
  timestamp: time,
  isRead: z.boolean().default(false),
});
export type Message = z.infer<typeof message>;
export const room = z.object({
  id,
  participants: z.array(person),
  unreadCount: integer.optional(),
});
export const chatConfig = z.object({
  provider: z.string(),
  pollIntervalMs: integer,
  pubnub: z
    .object({ subscribeKey: id, authKey: id, uuid: id, origin: nullableText })
    .nullish(),
});
export type ChatConfig = z.infer<typeof chatConfig>;

export const callConfig = z.object({
  enabled: z.boolean(),
  provider: nullableText,
  pollIntervalMs: integer,
  supportsAudio: z.boolean().default(false),
  supportsVideo: z.boolean().default(false),
  livekit: z.object({ url: z.string() }).nullish(),
});
export const call = z.object({
  id,
  roomName: z.string(),
  status: z.string(),
  isVideo: z.boolean(),
  createdById: id,
  ringExpiresAt: integer.optional(),
  caller: person.nullish(),
  participants: z.array(
    z.object({ id, userId: id, status: z.string(), user: person.nullish() }),
  ),
  token: nullableText,
  livekitUrl: nullableText,
});
export type Call = z.infer<typeof call>;

const catalogItem = z.object({
  id,
  name: z.string(),
  description: nullableText,
  priceCents: integer,
  currency: z.string(),
  offerRevision: integer.nullish(),
  stripeProductId: nullableText,
  appleProductId: nullableText,
  googleProductId: nullableText,
});
export const plan = catalogItem.extend({
  interval: z.string(),
  intervalCount: integer.optional(),
  interval_count: integer.optional(),
  stripePriceId: nullableText,
});
export const product = catalogItem.extend({
  isConsumable: z.boolean(),
  value: integer.default(0),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  isOwned: z.boolean().default(false),
});
export type Plan = z.infer<typeof plan>;
export type Product = z.infer<typeof product>;
export const payment = z
  .object({
    id,
    brand: nullableText,
    last4: nullableText,
    expiryMonth: integer.nullish(),
    expiryYear: integer.nullish(),
    expMonth: integer.nullish(),
    expYear: integer.nullish(),
    stripePaymentMethodId: nullableText,
    isDefault: z.boolean().default(false),
    type: z.string().default("card"),
  })
  .transform(({ expiryMonth, expiryYear, expMonth, expYear, ...value }) => ({
    ...value,
    expiryMonth: expiryMonth ?? expMonth,
    expiryYear: expiryYear ?? expYear,
  }));
export type Payment = z.infer<typeof payment>;
export const subscription = z.object({
  id,
  planId: id,
  status: z.string(),
  provider: z.string(),
  planName: nullableText,
  isEntitled: z.boolean().default(false),
  isManageable: z.boolean().nullish(),
  currentPeriodEnd: nullableText,
  canceledAt: nullableText,
  plan: plan.nullish(),
  paymentMethod: payment.nullish(),
  stripeSubscriptionId: nullableText,
  paymentIntentClientSecret: nullableText,
  paymentIntentStatus: nullableText,
});
export const stripePurchase = z.object({
  purchase: z.object({
    id,
    status: z.string(),
    amountCents: integer.optional(),
    currency: nullableText,
    awaitingFulfillment: z.boolean().optional(),
    paymentAccessRevoked: z.boolean().optional(),
  }),
  paymentIntentClientSecret: nullableText,
  paymentIntentStatus: nullableText,
});
export const iapSync = z.object({
  subscriptions: z.array(subscription),
  iapSync: z.object({
    appleTransactionIds: z.array(id).default([]),
    googlePurchaseTokens: z.array(id).default([]),
    failures: z
      .array(
        z.object({
          provider: z.string(),
          reference: z.string(),
          code: z.string(),
          retryable: z.boolean(),
        }),
      )
      .default([]),
  }),
});
export const pushRecord = z.object({
  id,
  token: z.string(),
  pushType: z.string().default("FCM"),
});
