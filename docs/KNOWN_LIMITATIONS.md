# Known limitations

## Verification on signed devices

Foundation’s automated tests cover app behavior, API integration and native compilation using local fixtures or simulated providers. Simulator and emulator checks cover development builds. Each downstream project verifies enabled native services on its own signed devices and test accounts. This includes store billing and restoration, live SDK card authentication, photo upload, cold and warm app links, background push and ringing, and two-device call media. See [provider testing](PROVIDER_TESTING.md).

- [ ] Stripe test mode: `npm run stripe:smoke -w apps/api`, 3-D Secure, refund, dispute, and a renewal with a test clock
- [ ] App Store sandbox: purchase, renewal, refund, and a server notification
- [ ] Google Play licence tester: purchase, grace period, voided purchase, Pub/Sub delivery
- [ ] Google, Apple and Facebook sign-in; Turnstile and SMS; e-mail delivery
- [ ] Push notifications, VoIP calls and app links on real devices; signed iOS and Android builds
- [ ] `npm run billing:reconcile -w apps/api` against those accounts
- [ ] The landing page on Vercel: headers, forms and address-based limits
- [ ] Load, backups and monitoring in your environment

## Decisions you have to make

- **Consent.** Landing, customer web and mobile collect optional analytics according to their respective privacy choices.
  The API applies the account's stored choices before storing attribution or sending optional analytics. The landing
  site's choice is independent of the app's account choice.
- **Error reporting.** With a DSN configured, the landing browser initializes Sentry after analytics consent and checks
  that choice again before sending each event. Declining or withdrawing analytics prevents new landing browser reports.
  Customer web and admin browser reporting, API and landing server reporting, and both mobile templates use their operational
  error-reporting configuration independently of analytics consent. These integrations scrub report content and disable
  default personal data collection.
- **Withdrawal and account erasure.** The API removes local attribution according to the stored choices and
  account state. In-flight deliveries can finish. Previously exported events, profiles and aliases need an
  operator-run process at each provider. Exports and backups need their own retention handling.
  [Attribution and provider erasure](ACCOUNT_OPERATIONAL_INVARIANTS.md#account-integrity-and-attribution)
- **Legal texts.** The privacy policy and terms of the landing page are template text and need a lawyer.

## API

- Deleting a user row in the database deletes the payment records with it. The application itself only marks users as deleted.
- Processed webhook events and e-mail verifications are never cleaned up; see
  [Deployment](../apps/api/docs/DEPLOYMENT.md#running-it).
- A copied refresh token works until the user signs out; reuse is not detected. Signing out ends all sessions of the user. Staff can require reauthentication with `ADMIN_SESSION_MAX_AGE_SECONDS`.
- Sign-in answers faster for unknown addresses, and sign-up says when an address is taken.
- Any signed-in user can ask whether another user is in a call. The mobile app needs this.
- Profile photos are public by URL. Bucket retention, caches and failed deletions can extend their lifetime. See [Provider testing](PROVIDER_TESTING.md#push-notifications-and-photos).
- Several lists are not paginated, because installed mobile apps read plain arrays.
- The general `/api` limit counts per process. The limits for sign-in and codes are shared through Redis.
- If the mail provider accepts a support notification just before an API crash, the worker can retry the same Message-ID.
- OpenAPI includes schemas for core sessions, billing, the catalog and staff user detail. Some endpoints describe
  their responses in prose.
- Historical payments missing accepted terms or verified money require evidence or an approved support remedy.
  [Historical reconciliation](BILLING_INVARIANTS.md#historical-reconciliation)

## Web app

- It must be on the same site as the API; see [Sessions](SESSIONS.md). Send the Content-Security-Policy from its README.
- The dashboard requests recent purchases and the store uses catalog ownership. Full purchase history, invoices
  and FAQs still use array responses. Automated browser journeys use Chromium.

## Admin panel

- The audit log is recorded, but cannot be read in the panel.
- If two admins edit the same field, the last one wins, except for credits.
- After a lost answer, retry a plan or product create with the original request ID. A new request ID starts a new create.
- Refunds, cancelling a customer's subscription and deleting users are not available.

## Landing page

- Without Firestore, form limits count per server instance and are weak.

## Mobile templates

- Both templates target iOS and Android phones and tablets. Verify incoming calls with the app backgrounded and terminated on signed devices before enabling calls. See [Flutter services](../apps/mobile/docs/SERVICES.md#chat-and-calls) and [React Native device tests](../apps/mobile-react-native/DEVICE_TESTS.md).
- Flutter pins `flutter_stripe` to 12.4 because the later Android SDK requires Kotlin 2.2. Flutter also includes macOS and web targets with a smaller feature set, plus unverified Linux and Windows projects. See the [Flutter platform matrix](../apps/mobile/README.md#platforms).
- Google Play multi-quantity checkout stays disabled. Partial voids can record verified money for a known order.
  Delivery and reversal of individual units require separate implementation and acceptance.
  [Google Play setup](../apps/api/docs/PAYMENTS.md#google-play)

## Deliberate deferral

Shared signup provisioning remains deferred until a product introduces a common invariant across email, verified
phone and social sign-in. Use database defaults or feature-local provisioning for the needs of an individual feature.
[Account provisioning](CUSTOMIZATION.md#account-provisioning)
