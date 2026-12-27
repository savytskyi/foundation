import { z } from "zod";
import * as model from "./models";

type Method = "GET" | "POST" | "PUT" | "DELETE";
type Auth = "required" | "optional" | "public" | "sign-in";
export type Operation<T> = {
  method: Method;
  path: string;
  schema: z.ZodType<T>;
  auth: Auth;
};

function endpoint<T>(
  method: Method,
  path: string,
  schema: z.ZodType<T>,
  auth: Auth = "required",
): Operation<T> {
  return { method, path: "/api" + path, schema, auth };
}

const ack = z.unknown();
const bool = z.boolean();
const str = z.string();

export const api = {
  login: endpoint("POST", "/auth/login", model.session, "sign-in"),
  register: endpoint("POST", "/auth/register", model.session, "sign-in"),
  refresh: endpoint("POST", "/auth/refresh", model.tokens, "public"),
  logout: endpoint("POST", "/auth/logout", ack),
  me: endpoint("GET", "/users/me", model.user),
  forgotPassword: endpoint("POST", "/auth/password-reset", ack, "public"),
  resetPassword: endpoint(
    "POST",
    "/auth/password-reset/confirm/:uid/:token",
    ack,
    "public",
  ),
  phoneRequest: endpoint("POST", "/auth/phone/request", ack, "public"),
  phoneVerify: endpoint("POST", "/auth/phone/verify", model.session, "sign-in"),
  google: endpoint("POST", "/auth/google", model.session, "sign-in"),
  apple: endpoint("POST", "/auth/apple", model.session, "sign-in"),
  facebook: endpoint("POST", "/auth/facebook", model.session, "sign-in"),
  verifyEmail: endpoint(
    "GET",
    "/auth/verify-email",
    z.object({ success: bool, user: model.user.nullish() }),
    "optional",
  ),
  resendEmail: endpoint("POST", "/auth/resend-verification", ack),
  requestEmailUpdate: endpoint("POST", "/settings/email/request-update", ack),
  updateProfile: endpoint("PUT", "/settings/profile", ack),
  uploadPhoto: endpoint("POST", "/users/profile/photo", ack),
  deleteAccount: endpoint(
    "DELETE",
    "/settings/account",
    z.object({
      activeStoreSubscriptions: z
        .array(z.enum(["APPLE", "GOOGLE"]))
        .default([]),
    }),
  ),
  faqs: endpoint("GET", "/settings/faqs", model.faqs),
  support: endpoint("POST", "/settings/support", ack),
  updateConsent: endpoint(
    "PUT",
    "/users/consent",
    z.object({ consent: model.consent }),
  ),
  attribution: endpoint("POST", "/users/attribution", ack),
  registerPush: endpoint("POST", "/users/push-tokens", model.pushRecord),
  pushTokens: endpoint("GET", "/users/push-tokens", z.array(model.pushRecord)),
  removePush: endpoint("DELETE", "/users/push-tokens/:id", ack),
  debugPush: endpoint(
    "POST",
    "/users/debug-push-delayed",
    z.object({ message: str.optional() }).nullish(),
  ),
  chatConfig: endpoint("GET", "/chat/config", model.chatConfig),
  defaultRoom: endpoint("GET", "/chat/rooms/default", model.room),
  messages: endpoint("GET", "/chat/rooms/:id/messages", z.array(model.message)),
  sendMessage: endpoint("POST", "/chat/rooms/:id/messages", model.message),
  readMessages: endpoint("POST", "/chat/rooms/:id/read", ack),
  callConfig: endpoint("GET", "/calls/config", model.callConfig),
  callBusy: endpoint("GET", "/calls/busy-status", z.object({ busy: bool })),
  createCall: endpoint("POST", "/calls", model.call),
  incomingCalls: endpoint("GET", "/calls/incoming", z.array(model.call)),
  callStatus: endpoint("GET", "/calls/:id", model.call),
  acceptCall: endpoint("POST", "/calls/:id/accept", model.call),
  declineCall: endpoint("POST", "/calls/:id/decline", model.call),
  missCall: endpoint("POST", "/calls/:id/miss", model.call),
  endCall: endpoint("POST", "/calls/:id/end", model.call),
  plans: endpoint("GET", "/subscriptions/plans", z.array(model.plan)),
  subscriptions: endpoint(
    "GET",
    "/subscriptions/user-subscriptions",
    z.array(model.subscription),
  ),
  subscription: endpoint("GET", "/subscriptions/:id", model.subscription),
  subscribeStripe: endpoint(
    "POST",
    "/subscriptions/create-stripe-subscription",
    z.object({
      subscription: model.subscription,
      subscriptionAction: str.optional(),
      paymentIntentClientSecret: str.nullish(),
      paymentIntentStatus: str.nullish(),
      paidInvoiceAmount: z
        .object({ amountCents: z.number().int(), currency: str })
        .nullish(),
    }),
  ),
  cancelSubscription: endpoint(
    "POST",
    "/subscriptions/cancel-subscription",
    model.subscription,
  ),
  acceptOffer: endpoint(
    "POST",
    "/subscriptions/accept-iap-offer",
    z.object({ attemptId: str.min(1) }),
  ),
  syncPurchases: endpoint(
    "POST",
    "/subscriptions/sync-iap-subscriptions",
    model.iapSync,
  ),
  products: endpoint("GET", "/products", z.array(model.product)),
  credits: endpoint("GET", "/users/credits", z.object({ credits: z.number() })),
  premium: endpoint(
    "GET",
    "/users/premium-pack",
    z.object({ hasPremiumPack: bool }),
  ),
  purchaseStripe: endpoint(
    "POST",
    "/products/purchase-with-stripe",
    model.stripePurchase,
  ),
  finalizeStripe: endpoint(
    "POST",
    "/products/finalize-stripe-purchase",
    model.stripePurchase,
  ),
  paymentMethods: endpoint(
    "GET",
    "/payments/payment-methods",
    z.array(model.payment),
  ),
  setupIntent: endpoint(
    "POST",
    "/payments/create-setup-intent",
    z.object({ clientSecret: str.min(1) }),
  ),
  addPayment: endpoint("POST", "/payments/add-payment-method", model.payment),
  defaultPayment: endpoint(
    "POST",
    "/payments/payment-methods/:id/set-default",
    ack,
  ),
  removePayment: endpoint("DELETE", "/payments/payment-methods/:id", ack),
  appleAvailability: endpoint(
    "GET",
    "/auth/apple",
    z.object({ native: bool, web: bool }),
    "public",
  ),
};

export const documents = {
  turnstile: "/api/auth/turnstile",
  privacy: "/api/settings/privacy-policy",
  terms: "/api/settings/terms-of-service",
};
