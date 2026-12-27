CREATE TABLE "NativeCheckoutAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "SubscriptionProvider" NOT NULL,
    "kind" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "storeSku" TEXT NOT NULL,
    "storeReference" TEXT,
    "acceptedOffer" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NativeCheckoutAttempt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NativeCheckoutAttempt_kind_check" CHECK ("kind" IN ('PRODUCT', 'SUBSCRIPTION')),
    CONSTRAINT "NativeCheckoutAttempt_provider_check" CHECK ("provider" IN ('APPLE', 'GOOGLE')),
    CONSTRAINT "NativeCheckoutAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "NativeCheckoutAttempt_userId_idx" ON "NativeCheckoutAttempt"("userId");

CREATE TRIGGER native_checkout_accepted_offer BEFORE UPDATE OF "acceptedOffer" ON "NativeCheckoutAttempt"
  FOR EACH ROW EXECUTE FUNCTION keep_accepted_offer();
