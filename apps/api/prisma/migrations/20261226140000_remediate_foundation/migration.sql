BEGIN;
-- Keep historical effects unknown and historical notification state untouched.
ALTER TABLE "OneTimePurchase" ADD COLUMN "grantedCredits" INTEGER, ADD COLUMN "reversedCredits" INTEGER,
    ADD COLUMN "grantedPremiumPack" BOOLEAN;
ALTER TABLE "SupportRequest" ADD COLUMN "notificationAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "nextNotificationAt" TIMESTAMP(3), ADD COLUMN "notificationSentAt" TIMESTAMP(3);
CREATE INDEX "SupportRequest_nextNotificationAt_idx" ON "SupportRequest"("nextNotificationAt");

-- Hold writes between preflight checks and index creation.
LOCK TABLE "Product", "SubscriptionPlan" IN SHARE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "SubscriptionPlan" WHERE "stripePriceId" IS NOT NULL GROUP BY "stripePriceId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate SubscriptionPlan.stripePriceId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM "SubscriptionPlan" WHERE "appleProductId" IS NOT NULL GROUP BY "appleProductId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate SubscriptionPlan.appleProductId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM "SubscriptionPlan" WHERE "googleProductId" IS NOT NULL GROUP BY "googleProductId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate SubscriptionPlan.googleProductId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM "Product" WHERE "stripeProductId" IS NOT NULL GROUP BY "stripeProductId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate Product.stripeProductId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM "Product" WHERE "appleProductId" IS NOT NULL GROUP BY "appleProductId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate Product.appleProductId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM "Product" WHERE "googleProductId" IS NOT NULL GROUP BY "googleProductId" HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate Product.googleProductId mappings. Resolve these explicitly before retrying the migration.';
    END IF;
END $$;

CREATE UNIQUE INDEX "SubscriptionPlan_stripePriceId_key" ON "SubscriptionPlan"("stripePriceId");
CREATE UNIQUE INDEX "SubscriptionPlan_appleProductId_key" ON "SubscriptionPlan"("appleProductId");
CREATE UNIQUE INDEX "SubscriptionPlan_googleProductId_key" ON "SubscriptionPlan"("googleProductId");
CREATE UNIQUE INDEX "Product_stripeProductId_key" ON "Product"("stripeProductId");
CREATE UNIQUE INDEX "Product_appleProductId_key" ON "Product"("appleProductId");
CREATE UNIQUE INDEX "Product_googleProductId_key" ON "Product"("googleProductId");

COMMIT;
