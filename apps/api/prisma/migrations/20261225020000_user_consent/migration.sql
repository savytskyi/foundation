-- Null means that the user was never asked, which counts as no consent.
ALTER TABLE "User" ADD COLUMN "analyticsConsent" BOOLEAN;
ALTER TABLE "User" ADD COLUMN "marketingConsent" BOOLEAN;
ALTER TABLE "User" ADD COLUMN "consentUpdatedAt" TIMESTAMP(3);
