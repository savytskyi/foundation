ALTER TABLE "Product" ADD COLUMN "offerRevision" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SubscriptionPlan" ADD COLUMN "offerRevision" INTEGER NOT NULL DEFAULT 1;

-- An installed client could hold any earlier version of an existing offer.
UPDATE "Product" SET "offerRevision" = 2;
UPDATE "SubscriptionPlan" SET "offerRevision" = 2;

CREATE FUNCTION bump_offer_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['createdAt', 'updatedAt', 'offerRevision'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['createdAt', 'updatedAt', 'offerRevision']) THEN
    NEW."offerRevision" := OLD."offerRevision" + 1;
  ELSE
    NEW."offerRevision" := OLD."offerRevision";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER product_offer_revision BEFORE UPDATE ON "Product"
  FOR EACH ROW EXECUTE FUNCTION bump_offer_revision();
CREATE TRIGGER plan_offer_revision BEFORE UPDATE ON "SubscriptionPlan"
  FOR EACH ROW EXECUTE FUNCTION bump_offer_revision();

ALTER TABLE "StripeOneTimePurchaseRequest" ADD COLUMN "acceptedOffer" JSONB;
ALTER TABLE "StripeSubscriptionRequest" ADD COLUMN "acceptedOffer" JSONB;
ALTER TABLE "Subscription" ADD COLUMN "acceptedOffer" JSONB;
ALTER TABLE "ProcessedWebhookEvent" ADD COLUMN "claimToken" TEXT;

ALTER TABLE "OneTimePurchase"
  ADD COLUMN "googleCompletedAt" TIMESTAMP(3),
  ADD COLUMN "lastStoreReversalAt" TIMESTAMP(3),
  ADD COLUMN "acceptedOffer" JSONB,
  ADD COLUMN "amountVerified" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "stripeRefundedAmountCents" INTEGER,
  ADD COLUMN "stripeDisputeLosses" JSONB,
  ADD COLUMN "paymentAccessRevoked" BOOLEAN NOT NULL DEFAULT false;

UPDATE "OneTimePurchase" SET "amountVerified" = false WHERE "provider" IN ('APPLE', 'GOOGLE');

ALTER TABLE "Transaction"
  ADD COLUMN "stripeRefundedAmountCents" INTEGER,
  ADD COLUMN "stripeDisputeLosses" JSONB,
  ADD COLUMN "paymentAccessRevoked" BOOLEAN NOT NULL DEFAULT false;

CREATE FUNCTION keep_accepted_offer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."acceptedOffer" IS NOT NULL AND NEW."acceptedOffer" IS DISTINCT FROM OLD."acceptedOffer" THEN
    RAISE EXCEPTION 'Cannot modify accepted offer for %', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER purchase_accepted_offer BEFORE UPDATE OF "acceptedOffer" ON "OneTimePurchase"
  FOR EACH ROW EXECUTE FUNCTION keep_accepted_offer();
CREATE TRIGGER purchase_request_accepted_offer BEFORE UPDATE OF "acceptedOffer" ON "StripeOneTimePurchaseRequest"
  FOR EACH ROW EXECUTE FUNCTION keep_accepted_offer();
CREATE TRIGGER subscription_request_accepted_offer BEFORE UPDATE OF "acceptedOffer" ON "StripeSubscriptionRequest"
  FOR EACH ROW EXECUTE FUNCTION keep_accepted_offer();
