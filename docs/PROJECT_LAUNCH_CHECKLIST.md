# Downstream project launch checklist

Record the build or commit, environment, tester and evidence for each applicable check. Record which optional features
the project disables and verify their entry points are unavailable. Complete the checklist before enabling live traffic.

- [ ] **Hosted CI and staging.** Record the candidate commit and hosted checks. Rehearse production startup, TLS,
  scheduled jobs, monitoring, restore and rollback using staging-only credentials. Verify the app builds and the
  enabled and disabled integration configurations that this product ships.
  [Hosted CI](DEPLOYMENT.md#ci)
- [ ] **Billing mode.** For an account-only launch, disable billing in the API, web, admin and the chosen mobile client and check routes,
  navigation and landing links. For a paid deployment, verify the catalog, provider credentials and the behavior of
  a checkout pause while existing customers continue to manage billing and restore purchases.
  [Billing configuration](CONFIGURATION.md#billing-free-installations-and-checkout-pauses)
- [ ] **Provider sandboxes.** Exercise delayed 3-D Secure, asynchronous and zero-value invoices, failed renewal and
  post-grace management, localized charges, refunds and partial disputes in Stripe test mode. On sandbox App Store
  and Play installs, buy, renew, replace a Play subscription, restore, refund or void, and replay callbacks.
  Verify signed Apple notifications and Play Pub/Sub, exact receipt ownership, completion and resulting access.
  Compare the ledger and access to provider records.
  [Provider testing](PROVIDER_TESTING.md)
- [ ] **Play purchase quantities.** Review every mapped one-time SKU and purchase option in Play Console with
  multi-quantity off. Use the project's service account to confirm it can read the purchase options and order
  details. On a signed test-track build, verify the sheet offers one unit and that a supported consumable can be
  bought again as a separate order. Repeat the configuration check after catalog edits.
  [Google Play setup](../apps/api/docs/PAYMENTS.md#google-play)
- [ ] **Signing and distribution.** Register project app IDs and store products, set up release signing and provisioning,
  manage keys outside Git and install through the intended distribution channel. Review the licenses in the finished builds.
  [Flutter iOS](../apps/mobile/docs/IOS.md) · [Flutter Android](../apps/mobile/docs/ANDROID.md) · [React Native](../apps/mobile-react-native/README.md#build-for-distribution) · [Third-party notices](THIRD_PARTY.md#if-you-distribute-an-application)
- [ ] **Physical devices.** Test signed iOS and Android builds on supported OS versions. Exercise startup, sign-in,
  purchase sheets, process death, background restore, account switching and any enabled calls. Check push and
  app links in the foreground, background and with the app closed.
  [Flutter device smoke tests](../apps/mobile/docs/DEVICE_TESTS.md) · [React Native device tests](../apps/mobile-react-native/DEVICE_TESTS.md)
- [ ] **Catalog consistency.** Match project offer IDs, provider mappings, price, currency and interval across landing,
  checkout and the API. Run `LANDING_CATALOG_FILE=/absolute/path/to/catalog.json npm run check:pricing -w apps/landing`
  against the release catalog. Compare actual checkout charges and entitlements to the offers.
  [Catalog and pricing](CUSTOMIZATION.md)
- [ ] **Email and other enabled providers.** Verify sender authentication and real inbox delivery for account,
  support and lead flows. Set an explicit monitored Mailgun support destination and confirm retry and delivery
  monitoring. Exercise enabled SMS, sign-in, chat and calls with project test accounts.
  [Email acceptance](PROVIDER_TESTING.md#e-mail)
- [ ] **Push.** Verify project Firebase/APNs setup, permissions, token registration and refresh, delivery in each app state,
  and account sign-out on physical devices.
  [Push acceptance](PROVIDER_TESTING.md#push-notifications-and-photos)
- [ ] **Production configuration.** Confirm domains, TLS, origins, cookies, CSP, secret storage, provider modes,
  callback URLs, feature flags, privacy text and consent. Budget general and Stripe PostgreSQL pool limits across
  peak replicas and other clients. For billing, schedule and monitor reconciliation.
  [Deployment](DEPLOYMENT.md)
- [ ] **Populated databases.** Rehearse migrations on a restricted backup. Review paid purchases awaiting fulfillment,
  unresolved reversals and missing native amounts against signed receipts, order history and original grant
  evidence. Check ambiguous device ownership, invalid verification flags and previously exported attribution.
  [Historical billing reconciliation](BILLING_INVARIANTS.md#historical-reconciliation) · [Account integrity and attribution](ACCOUNT_OPERATIONAL_INVARIANTS.md#account-integrity-and-attribution)
- [ ] **External analytics erasure.** Verify forwarding and error reporting under enabled, declined and withdrawn
  consent. Assign owners and test provider-side erasure of existing events, profiles and identity aliases. Account
  for exports, in-flight deliveries and backups under the product's retention policy.
  [Analytics acceptance](PROVIDER_TESTING.md#sentry-and-analytics)
