-- Only products already present at upgrade may use the former catalog convention.
ALTER TABLE "Product" ADD COLUMN "legacyPurchaseEffect" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Product" ALTER COLUMN "legacyPurchaseEffect" SET DEFAULT false;
ALTER TABLE "OneTimePurchase" ADD COLUMN "grantedFeatureKey" TEXT;
