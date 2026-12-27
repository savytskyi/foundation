ALTER TABLE "Subscription" ADD COLUMN "googleCurrentOrderId" TEXT;
ALTER TABLE "Transaction"
  ADD COLUMN "amountVerified" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "storePeriodEnd" TIMESTAMP(3);

-- Historical store amounts were derived from the local catalog.
UPDATE "Transaction" SET "amountVerified" = false WHERE "provider" IN ('APPLE', 'GOOGLE');
