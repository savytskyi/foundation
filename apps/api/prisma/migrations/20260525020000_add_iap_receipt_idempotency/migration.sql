-- CreateIndex
CREATE UNIQUE INDEX "OneTimePurchase_provider_iapReceiptData_key" ON "OneTimePurchase"("provider", "iapReceiptData");
