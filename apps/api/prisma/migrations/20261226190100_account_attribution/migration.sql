BEGIN;

-- Keep the purpose allowlists in sync with pickConsentedAttribution in attributionService.ts.
CREATE FUNCTION filter_account_attribution(payload jsonb, analytics boolean, marketing boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_object_agg(key,
    CASE WHEN key ~ '^(l|latestL)anding(Path|Referrer)$'
      THEN to_jsonb(regexp_replace(value #>> '{}', '[?#].*$', '', 's'))
      ELSE value END)
  FROM jsonb_each(CASE WHEN jsonb_typeof(payload) = 'object' THEN payload ELSE '{}'::jsonb END)
  WHERE jsonb_typeof(value) IN ('string', 'number', 'boolean')
    AND (jsonb_typeof(value) <> 'string' OR btrim(value #>> '{}') <> '')
    AND (
      (analytics AND key ~ '^(anonymousId|sessionId|platform|capturedAt|updatedAt|(l|latestL)anding(Path|Referrer)|(utm|latestUtm|initialUtm)(Source|Medium|Campaign|Content|Term))$')
      OR (marketing AND key ~ '^(gclid|fbclid|msclkid|(latest|initial)(Gclid|Fbclid|Msclkid)|appsflyer[A-Za-z0-9_]*)$')
    );
$$;

-- Deploy with old writers drained. These statements retain IDs, amounts, and audit history.
UPDATE "User" SET "attribution" = filter_account_attribution(
  "attribution", NOT "isDeleted" AND "analyticsConsent", NOT "isDeleted" AND "marketingConsent")
WHERE "attribution" IS NOT NULL;

UPDATE "Subscription" AS row SET "attribution" = filter_account_attribution(
  row."attribution", NOT account."isDeleted" AND account."analyticsConsent",
  NOT account."isDeleted" AND account."marketingConsent")
FROM "User" AS account WHERE row."userId" = account."id" AND row."attribution" IS NOT NULL;

UPDATE "Transaction" AS row SET "attribution" = filter_account_attribution(
  row."attribution", NOT account."isDeleted" AND account."analyticsConsent",
  NOT account."isDeleted" AND account."marketingConsent")
FROM "User" AS account WHERE row."userId" = account."id" AND row."attribution" IS NOT NULL;

UPDATE "OneTimePurchase" AS row SET "attribution" = filter_account_attribution(
  row."attribution", NOT account."isDeleted" AND account."analyticsConsent",
  NOT account."isDeleted" AND account."marketingConsent")
FROM "User" AS account WHERE row."userId" = account."id" AND row."attribution" IS NOT NULL;

COMMIT;
