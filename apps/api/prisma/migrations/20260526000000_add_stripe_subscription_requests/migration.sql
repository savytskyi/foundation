-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PROCESSING', 'PROCESSED', 'FAILED');

-- CreateTable
CREATE TABLE "StripeSubscriptionRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PROCESSING',
    "stripeSubscriptionId" TEXT,
    "subscriptionId" TEXT,
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StripeSubscriptionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StripeSubscriptionRequest_userId_requestId_key" ON "StripeSubscriptionRequest"("userId", "requestId");

-- CreateIndex
CREATE INDEX "StripeSubscriptionRequest_stripeSubscriptionId_idx" ON "StripeSubscriptionRequest"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "StripeSubscriptionRequest_userId_status_idx" ON "StripeSubscriptionRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "StripeSubscriptionRequest_createdAt_idx" ON "StripeSubscriptionRequest"("createdAt");

-- Fail clearly before adding the active-subscription guard if production data
-- already has duplicates that need manual Stripe/DB cleanup.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "Subscription"
        WHERE "provider" = 'STRIPE'
          AND "status" IN ('ACTIVE', 'TRIALING', 'PAST_DUE')
        GROUP BY "userId", "planId"
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate active Stripe subscriptions exist for the same user and plan';
    END IF;
END $$;

-- Enforce one current Stripe subscription per user/plan for statuses that can
-- bill or require payment. CANCELED is intentionally excluded because old
-- period-end cancellations may remain after access expires.
CREATE UNIQUE INDEX "Subscription_one_active_stripe_user_plan_key"
ON "Subscription"("userId", "planId")
WHERE "provider" = 'STRIPE'
  AND "status" IN ('ACTIVE', 'TRIALING', 'PAST_DUE');

-- Enforce only one in-flight Stripe creation per user/plan, even when clients
-- submit different request IDs concurrently.
CREATE UNIQUE INDEX "StripeSubscriptionRequest_one_processing_user_plan_key"
ON "StripeSubscriptionRequest"("userId", "planId")
WHERE "status" = 'PROCESSING';
