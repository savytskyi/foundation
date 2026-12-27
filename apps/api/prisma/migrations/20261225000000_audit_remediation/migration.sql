-- Everything below runs in one transaction: a failed check changes nothing.

-- Ordering of provider events, cumulative partial refunds, one charge per Stripe invoice.
ALTER TABLE "Subscription" ADD COLUMN "lastProviderEventAt" TIMESTAMP(3);
ALTER TABLE "OneTimePurchase" ADD COLUMN "refundedAmountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Transaction" ADD COLUMN "stripeInvoiceId" TEXT;
CREATE UNIQUE INDEX "Transaction_provider_type_stripeInvoiceId_key"
ON "Transaction"("provider", "type", "stripeInvoiceId");

-- E-mail addresses become case-insensitive. Two accounts that differ only in
-- letter case need a human decision (which one keeps the address), so stop there.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "User" WHERE "email" IS NOT NULL
        GROUP BY lower(btrim("email")) HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Accounts exist whose e-mail differs only in letter case. Merge or rename them first: SELECT lower(btrim("email")), array_agg("id") FROM "User" WHERE "email" IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1;';
    END IF;
END $$;
UPDATE "User" SET "email" = lower(btrim("email")) WHERE "email" <> lower(btrim("email"));
CREATE UNIQUE INDEX "User_email_lower_key" ON "User"(lower("email"));

-- Phone numbers in E.164: drop spaces, dashes and brackets.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "User" WHERE "phoneNumber" IS NOT NULL AND NOT "isDeleted"
        GROUP BY regexp_replace("phoneNumber", '[\s().-]', '', 'g') HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Accounts exist whose phone number differs only in formatting. Merge or change them first.';
    END IF;
END $$;
UPDATE "User" SET "phoneNumber" = regexp_replace("phoneNumber", '[\s().-]', '', 'g')
WHERE NOT "isDeleted" AND "phoneNumber" ~ '[\s().-]';

-- One default card per user. Keep the newest where several were marked.
UPDATE "PaymentMethod" SET "isDefault" = false
WHERE "isDefault" AND "id" NOT IN (
    SELECT DISTINCT ON ("userId") "id" FROM "PaymentMethod"
    WHERE "isDefault" ORDER BY "userId", "updatedAt" DESC, "id"
);
CREATE UNIQUE INDEX "PaymentMethod_one_default_per_user_key"
ON "PaymentMethod"("userId") WHERE "isDefault";

-- One subscription request at a time per user, whatever the plan: two plans
-- requested in parallel would otherwise both bill.
UPDATE "StripeSubscriptionRequest" SET "status" = 'FAILED', "errorMessage" = 'Superseded during upgrade'
WHERE "status" = 'PROCESSING';
DROP INDEX "StripeSubscriptionRequest_one_processing_user_plan_key";
CREATE UNIQUE INDEX "StripeSubscriptionRequest_one_processing_user_key"
ON "StripeSubscriptionRequest"("userId") WHERE "status" = 'PROCESSING';
