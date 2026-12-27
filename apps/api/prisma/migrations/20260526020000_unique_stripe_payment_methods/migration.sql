-- Collapse any existing duplicate Stripe payment method rows before enforcing uniqueness.
-- Keep the default row when present, otherwise the oldest row, and preserve same-user transaction links.
WITH ranked_payment_methods AS (
    SELECT
        "id",
        "userId",
        FIRST_VALUE("id") OVER (
            PARTITION BY "stripePaymentMethodId"
            ORDER BY "isDefault" DESC, "createdAt" ASC, "id" ASC
        ) AS "keepId",
        FIRST_VALUE("userId") OVER (
            PARTITION BY "stripePaymentMethodId"
            ORDER BY "isDefault" DESC, "createdAt" ASC, "id" ASC
        ) AS "keepUserId"
    FROM "PaymentMethod"
    WHERE "stripePaymentMethodId" IS NOT NULL
), duplicate_payment_methods AS (
    SELECT "id", "keepId", "keepUserId"
    FROM ranked_payment_methods
    WHERE "id" <> "keepId"
)
UPDATE "Transaction" AS txn
SET "paymentMethodId" = duplicate_payment_methods."keepId"
FROM duplicate_payment_methods
WHERE txn."paymentMethodId" = duplicate_payment_methods."id"
  AND txn."userId" = duplicate_payment_methods."keepUserId";

WITH ranked_payment_methods AS (
    SELECT
        "id",
        FIRST_VALUE("id") OVER (
            PARTITION BY "stripePaymentMethodId"
            ORDER BY "isDefault" DESC, "createdAt" ASC, "id" ASC
        ) AS "keepId"
    FROM "PaymentMethod"
    WHERE "stripePaymentMethodId" IS NOT NULL
), duplicate_payment_methods AS (
    SELECT "id"
    FROM ranked_payment_methods
    WHERE "id" <> "keepId"
)
DELETE FROM "PaymentMethod" AS payment_method
USING duplicate_payment_methods
WHERE payment_method."id" = duplicate_payment_methods."id";

-- PostgreSQL allows multiple NULL values in a unique index, which keeps non-Stripe rows valid.
CREATE UNIQUE INDEX "PaymentMethod_stripePaymentMethodId_key" ON "PaymentMethod"("stripePaymentMethodId");
