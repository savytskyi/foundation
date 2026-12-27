BEGIN;

-- A duplicated token has no trustworthy owner. Disable all claimants until a fresh registration.
LOCK TABLE "DevicePushToken" IN SHARE ROW EXCLUSIVE MODE;
UPDATE "DevicePushToken" AS device
SET "isActive" = false
FROM (
  SELECT "token", "pushType"
  FROM "DevicePushToken"
  WHERE "isActive"
  GROUP BY "token", "pushType"
  HAVING COUNT(*) > 1
) AS ambiguous
WHERE device."token" = ambiguous."token" AND device."pushType" = ambiguous."pushType" AND device."isActive";

CREATE UNIQUE INDEX "DevicePushToken_active_token_pushType_key"
ON "DevicePushToken" ("token", "pushType") WHERE "isActive";

UPDATE "User"
SET "emailVerified" = false, "emailVerifiedAt" = NULL, "tokenVersion" = "tokenVersion" + 1
WHERE NULLIF(btrim("email"), '') IS NULL AND ("emailVerified" OR "emailVerifiedAt" IS NOT NULL);

ALTER TABLE "User" ADD CONSTRAINT "User_email_required_for_verification"
CHECK (NULLIF(btrim("email"), '') IS NOT NULL OR (NOT "emailVerified" AND "emailVerifiedAt" IS NULL));

COMMIT;
