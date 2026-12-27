export type AdminRole = 'SUPPORT' | 'BILLING' | 'SUPER_ADMIN';

export type AdminSessionUser = {
  id: string;
  name: string;
  email: string | null;
  isStaff: boolean;
  adminRole: AdminRole | null;
  adminMfaEnabled: boolean;
  isActive: boolean;
  emailVerified: boolean;
};

export type SessionResponse = {
  accessToken: string;
  user: AdminSessionUser;
};

export type AdminMfaSetupResponse = {
  secret: string;
  otpauthUrl: string;
};

export type UserListItem = {
  id: string;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  isStaff: boolean;
  adminRole: AdminRole | null;
  adminMfaEnabled: boolean;
  isActive: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  emailVerified: boolean;
  credits: number;
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string | null;
  _count: {
    subscriptions: number;
    oneTimePurchases: number;
  };
};

export type UserListResponse = {
  items: UserListItem[];
  page: number;
  pageSize: number;
  total: number;
};

export type SubscriptionPlan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  interval: 'MONTH' | 'YEAR';
  stripePriceId: string | null;
  appleProductId: string | null;
  googleProductId: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type Product = {
  isGrantable?: boolean;
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  isConsumable: boolean;
  value: number;
  metadata: Record<string, unknown> | null;
  stripeProductId: string | null;
  appleProductId: string | null;
  googleProductId: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type UserSubscription = {
  id: string;
  status: string;
  provider: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  /** Decided by the server. Never derive access from status or dates. */
  isEntitled: boolean;
  createdAt: string;
  updatedAt: string;
  stripeSubscriptionId: string | null;
  appleOriginalTransactionId: string | null;
  googlePurchaseToken: string | null;
  plan: SubscriptionPlan;
};

export type UserPurchase = {
  amountVerified?: boolean;
  acceptedOffer?: { name: string; description?: string | null };
  paymentAccessRevoked?: boolean;
  id: string;
  amountCents: number;
  /** Partial refunds keep the status SUCCEEDED. Missing on backends that do not report it. */
  refundedAmountCents?: number;
  currency: string;
  status: string;
  provider: string;
  createdAt: string;
  updatedAt: string;
  stripePaymentIntentId: string | null;
  appleTransactionId: string | null;
  googleOrderId: string | null;
  product: Product;
};

export type AttributionValue = string | number | boolean | null | AttributionValue[] | {
  [key: string]: AttributionValue;
};

export type AttributionRecord = {
  [key: string]: AttributionValue;
};

export type UserDetail = {
  id: string;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  bio: string | null;
  birthdate: string | null;
  profilePhotoUrl: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  credits: number;
  status: 'ACTIVE' | 'INACTIVE';
  isActive: boolean;
  isStaff: boolean;
  adminRole: AdminRole | null;
  adminMfaEnabled: boolean;
  attribution: AttributionRecord | null;
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string | null;
  subscriptions: UserSubscription[];
  oneTimePurchases: UserPurchase[];
  _count: {
    subscriptions: number;
    oneTimePurchases: number;
  };
};
