-- CreateTable
CREATE TABLE "StripeOneTimePurchaseRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "productName" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PROCESSING',
    "stripePaymentIntentId" TEXT,
    "purchaseId" TEXT,
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StripeOneTimePurchaseRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StripeOneTimePurchaseRequest_userId_requestId_key" ON "StripeOneTimePurchaseRequest"("userId", "requestId");

-- CreateIndex
CREATE INDEX "StripeOneTimePurchaseRequest_stripePaymentIntentId_idx" ON "StripeOneTimePurchaseRequest"("stripePaymentIntentId");

-- CreateIndex
CREATE INDEX "StripeOneTimePurchaseRequest_purchaseId_idx" ON "StripeOneTimePurchaseRequest"("purchaseId");

-- CreateIndex
CREATE INDEX "StripeOneTimePurchaseRequest_userId_status_idx" ON "StripeOneTimePurchaseRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "StripeOneTimePurchaseRequest_createdAt_idx" ON "StripeOneTimePurchaseRequest"("createdAt");
