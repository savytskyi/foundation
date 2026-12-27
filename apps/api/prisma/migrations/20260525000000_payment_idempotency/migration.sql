-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('PROCESSING', 'PROCESSED', 'FAILED');

-- CreateTable
CREATE TABLE "ProcessedWebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" "SubscriptionProvider" NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'PROCESSING',
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessedWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_provider_type_stripePaymentIntentId_key" ON "Transaction"("provider", "type", "stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_provider_type_appleTransactionId_key" ON "Transaction"("provider", "type", "appleTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_provider_type_googleOrderId_key" ON "Transaction"("provider", "type", "googleOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "OneTimePurchase_provider_stripePaymentIntentId_key" ON "OneTimePurchase"("provider", "stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "OneTimePurchase_provider_appleTransactionId_key" ON "OneTimePurchase"("provider", "appleTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "OneTimePurchase_provider_googleOrderId_key" ON "OneTimePurchase"("provider", "googleOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessedWebhookEvent_provider_eventId_key" ON "ProcessedWebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE INDEX "ProcessedWebhookEvent_provider_status_idx" ON "ProcessedWebhookEvent"("provider", "status");

-- CreateIndex
CREATE INDEX "ProcessedWebhookEvent_createdAt_idx" ON "ProcessedWebhookEvent"("createdAt");
