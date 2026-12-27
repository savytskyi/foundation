-- Only newly observed early refunds can be positively identified as unfulfilled.
ALTER TABLE "OneTimePurchase" ADD COLUMN "awaitingFulfillment" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SupportRequest"
  ADD COLUMN "notificationLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "notificationFailedAt" TIMESTAMP(3);

-- Older workers represented both scheduled delivery and leases in nextNotificationAt.
-- At the attempt limit there is no remaining retry, so retain the deadline for
-- explicit exhaustion after the old lease expires.
UPDATE "SupportRequest"
SET "notificationLeaseUntil" = "nextNotificationAt"
WHERE "notificationSentAt" IS NULL AND "notificationAttempts" >= 8;

UPDATE "SupportRequest"
SET "notificationFailedAt" = "updatedAt"
WHERE "notificationSentAt" IS NULL AND "notificationAttempts" >= 8
  AND "nextNotificationAt" IS NULL;
