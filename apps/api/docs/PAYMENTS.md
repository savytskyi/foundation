# Payments

## Rules

- **Access** is decided by `services/subscription/entitlement.ts` and sent as `isEntitled`. Active, trialing,
  canceled and past-due subscriptions give access until `currentPeriodEnd`; expired ones never do.
- **One subscription per user.** Another Stripe plan changes the existing subscription. An active App Store or
  Google Play subscription blocks a Stripe one (409).
- **Refunds and disputes.** A full return withdraws a purchase and its credits, with zero as the balance floor.
  A partial refund alone changes the monetary total. A lost Stripe dispute records its evidenced amount
  and can revoke access independently. An open dispute has no effect on access.
- **Store purchases** belong to the account named in the data the store signed. A purchase made without it, for example
  with an offer code in the App Store, is refused; support can grant it in the admin panel.
- **Deleting an account** cancels Stripe billing first. If that fails nothing is deleted (503). Store
  subscriptions can only be cancelled by the customer; the answer lists them.

A database transaction cannot include a payment at Stripe. So every attempt has a `requestId`, stored before Stripe
is called and passed on as the idempotency key. After a timeout or 5xx the client repeats the same `requestId`: the
customer is not charged twice. What still goes wrong is repaired by webhooks and by `billing:reconcile`.

## Stripe

1. Enable API billing and set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Give the clients publishable keys for the
   same account and mode. Create your production products and prices in Stripe and map them in the admin catalog.
   Admin saves validate active Stripe subscription prices against the local amount, currency and monthly or yearly interval.
   To create or link demo mappings in a test account after migrations, run `npm run db:seed -w apps/api -- --stripe`
   from the monorepo root. API startup leaves the catalog unchanged.
2. Webhook endpoint: `POST /api/webhooks/stripe`, API version `2025-04-30.basil`. Events:

   `customer.subscription.created`, `.updated`, `.deleted`, `.paused`, `.resumed`, `invoice.paid`,
   `invoice.payment_failed`, `payment_intent.succeeded`, `payment_intent.payment_failed`,
   `payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `payment_method.detached`

3. Locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`
4. Set the retry rules in Stripe (Billing > Subscriptions) in line with `STRIPE_PAST_DUE_GRACE_DAYS`.
5. Run `npm run stripe:smoke` with a **test** key after every change of the Stripe library or API version.

## App Store

1. Create an In-App Purchase key. Set `APPLE_ISSUER_ID`, `APPLE_SUBSCRIPTIONS_KEY_ID` and the key,
   `APPLE_APP_BUNDLE_ID`, and `APPLE_APP_STORE_APP_ID` (numeric, required for production).
2. Root certificate: download "Apple Root CA - G3" from <https://www.apple.com/certificateauthority/> and set
   `APPLE_ROOT_CA_PEM` to the output of `openssl x509 -inform der -in AppleRootCA-G3.cer`.
3. Server notifications **version 2** to `POST /api/webhooks/apple`.
4. `APPLE_APP_STORE_SERVER_ENVIRONMENT`: `production` or `sandbox`. App Review buys in the sandbox, so point the
   sandbox notification URL at a separate sandbox deployment.

Data is verified by Apple's own library, including certificate revocation. The server therefore needs outgoing access
to `ocsp.apple.com`; without it notifications are refused and Apple sends them again.

## Google Play

1. Service account with access to the app in Play Console. Verify that it can read the one-time product catalog
   and order details and manage orders. Set
   `GOOGLE_SERVICE_ACCOUNT_JSON` or a path **outside** the repository, and `GOOGLE_PLAY_PACKAGE_NAME`.
2. Real-time developer notifications to a Pub/Sub topic with a **pull** subscription: `GOOGLE_CLOUD_PROJECT_ID`,
   `GOOGLE_PUBSUB_SUBSCRIPTION_ID`.
3. Keep multi-quantity disabled for every mapped one-time product's purchase options, including consumables.
   The API checks the Play catalog before accepting current-client checkout and returns 503 if it cannot verify
   single-quantity options. Receipt sync and purchase notifications refuse to fulfill a paid multi-quantity
   receipt. Reconcile such orders with the provider. The API grants one benefit per order and skips acknowledgment
   and consumption for unsupported quantities. A quantity-based partial void can update verified money for a known order.
   Quantity-specific benefit delivery and reversal are unsupported.
   [Play Billing multi-quantity settings](https://developer.android.com/google/play/billing/integrate#handle-multi-quantity)

## Product IDs

The IDs in the catalogue must equal those in the stores. The defaults are in `src/scripts/seedIAPs.ts`; replace them,
or edit them in the admin panel, before your first sale.


## One-time purchase effects

New paid offerings require an explicit `metadata.purchaseEffect`. Use `{"kind":"credits"}` with a
positive integer `value` on a consumable, or `{"kind":"premium_pack"}` on a non-consumable.
Existing catalog entries keep their historical fulfillment rules until given an explicit effect.

For example, sell report exports as a non-consumable with
`{"purchaseEffect":{"kind":"feature","key":"report_exports"}}`. After authenticating a report
export request, call `hasPurchasedFeature(tx, userId, 'report_exports')` from
`src/services/purchaseEffects.ts`. Pass the same Prisma transaction as the business operation when
the access check must share its database snapshot. Checkout and admin grants record the feature
key for the purchased product. Refund and restoration change access through the purchase's status.
Stripe checkout sends the `offerRevision` from the offer the customer accepted. `OFFER_CHANGED` asks the
client to refresh and obtain acceptance again. Existing requests carry the original terms and effect.
Use a replacement SKU when the intended benefit or native subscription interval changes. See the
[billing invariants and rollout](../../../docs/BILLING_INVARIANTS.md) for compatibility and reconciliation.

## Local subscription authorization

Call `hasEntitledSubscription(userId, planId?)` in `src/services/subscription/entitlement.ts`.
It queries local state, requires an enabled account and positive evidence of an unexpired period,
and denies access for unknown, expired and refunded periods. It uses a provider-recorded grace
deadline for past-due access. It returns the state last learned from a verified purchase, callback,
or reconciliation, up to the stored expiry. If a database read fails, surface the failure or deny the
operation. Keep provider callbacks and scheduled reconciliation running to limit that freshness gap.
Use interactive refresh when a customer needs immediate reconciliation after purchase or restore.
Billing clients request `includeManageable=true` to show payment and cancellation controls when an
outstanding subscription no longer grants access.

## Card defaults and store amounts

Stripe owns its customer default payment method. One per-account transaction lock orders app
mutations of that remote setting and the local projection. If Stripe accepted a change but the
database did not commit, listing cards re-reads Stripe and repairs the projection. The unique
local default index continues to apply. An external Stripe update becomes visible on the next list.

Verified store trials grant access without recording a paid charge or a paid-purchase conversion.
Google order details supply the actual amount when available. Unknown monetary amounts are marked
`amountVerified=false`; legacy store ledger amounts retain their stored values with that flag.
Apple's signed price describes the purchase offer. Use App Store Connect reports for settlement.
