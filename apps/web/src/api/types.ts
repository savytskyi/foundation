/** What somebody agreed to. `analytics`: visitor IDs and usage. `marketing`: advertising click IDs. */
export type Consent = { analytics: boolean; marketing: boolean };

export type User = {
  id: string;
  email: string | null;
  phoneNumber: string | null;
  name: string;
  profilePhotoUrl: string | null;
  appleId: string | null;
  googleId: string | null;
  facebookId: string | null;
  bio: string | null;
  birthdate: string | null;
  emailVerified: boolean;
  /** Absent on older servers; then only a PASSWORD_REQUIRED error tells. */
  hasPassword?: boolean;
  /** Null when never asked, absent on older servers. */
  consent?: Consent | null;
};

export type SessionResponse = {
  user: User;
  access: string;
  isNewUser?: boolean;
};

export type RefreshResponse = {
  access: string;
};

export type Product = {
  offerRevision?: number;
  isOwned?: boolean;
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  isConsumable: boolean;
  value: number;
  metadata?: Record<string, unknown> | null;
  stripeProductId: string | null;
  appleProductId: string | null;
  googleProductId: string | null;
};

export type Purchase = {
  amountVerified?: boolean;
  paymentAccessRevoked?: boolean;
  awaitingFulfillment?: boolean;
  acceptedOffer?: { name: string; description?: string | null };
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  provider: string;
  createdAt: string;
  product: Product;
};

export type PaymentMethod = {
  id: string;
  userId: string;
  type: 'CARD' | 'BANK_ACCOUNT';
  provider: string;
  stripePaymentMethodId: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  brand: string | null;
  isDefault: boolean;
};

export type BillingInvoice = {
  id: string;
  number: string | null;
  status: string | null;
  currency: string;
  totalCents: number;
  amountPaidCents: number;
  createdAt: string;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
};

export type SubscriptionPlan = {
  offerRevision?: number;
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  interval: 'MONTH' | 'YEAR';
  stripePriceId: string | null;
  appleProductId: string | null;
  googleProductId: string | null;
};

export type Subscription = {
  id: string;
  status: 'ACTIVE' | 'CANCELED' | 'EXPIRED' | 'PAST_DUE' | 'TRIALING';
  provider: 'ADMIN' | 'STRIPE' | 'APPLE' | 'GOOGLE';
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  /** Decided by the server. Never derive access from status or dates. */
  isEntitled: boolean;
  isManageable?: boolean;
  plan: SubscriptionPlan;
};

export type FAQ = {
  id: string;
  question: string;
  answer: string;
  category: string | null;
  sortOrder: number;
  isActive: boolean;
};

export type PurchaseIntentResponse = {
  purchase?: {
    awaitingFulfillment?: boolean;
    paymentAccessRevoked?: boolean;
    amountCents?: number;
    currency?: string;
    acceptedOffer?: {
      name: string;
      stripeProductId: string | null;
      isConsumable: boolean;
      effect: { grantedCredits: number };
    };
    id: string;
    status?: string;
  };
  paymentIntentClientSecret?: string | null;
  paymentIntentStatus?: string | null;
};

export type SubscriptionIntentResponse = {
  subscription: Subscription;
  paymentIntentClientSecret?: string | null;
  paymentIntentStatus?: string | null;
  paidInvoiceAmount?: { amountCents: number; currency: string };
  subscriptionAction?: 'created' | 'reactivated' | 'unchanged' | 'plan_changed';
};
