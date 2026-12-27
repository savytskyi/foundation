# Testing optional providers

Use test accounts and credentials. Configure the API in `apps/api/.env`, the web app in `apps/web/.env` and your chosen template in `apps/mobile/.env` (Flutter) or `apps/mobile-react-native/.env` (React Native). Keep local credentials out of Git. Restart the API after configuration changes and check its startup logs. Rebuild the app for changes to native settings.

The mobile cases below apply to either template on iOS and Android. Use the [Flutter services guide](../apps/mobile/docs/SERVICES.md) or the [React Native setup guide](../apps/mobile-react-native/README.md#configure-a-deployment) for platform configuration. For signed builds, use the [launch checklist](PROJECT_LAUNCH_CHECKLIST.md#downstream-project-launch-checklist) and the [React Native device matrix](../apps/mobile-react-native/DEVICE_TESTS.md) where applicable.

## Stripe

- **Account:** [dashboard.stripe.com](https://dashboard.stripe.com), in test mode or a sandbox.
- **Credentials:** `STRIPE_SECRET_KEY` (`sk_test_…`), `STRIPE_WEBHOOK_SECRET` (printed by `stripe listen --forward-to localhost:3000/api/webhooks/stripe`),
  and the publishable key as `VITE_STRIPE_PUBLISHABLE_KEY` (web) and `STRIPE_PUBLISHABLE_KEY` (mobile).

| Do | Expected |
|---|---|
| `npm run stripe:smoke -w apps/api` | Every line says `PASS` |
| Subscribe with `4242 4242 4242 4242` | Active in the app within seconds; `stripe listen` shows only 200 |
| Pay with `4000 0025 0000 3155` | 3-D Secure opens. Closing it grants nothing, finishing it grants once |
| Delay payment confirmation, then deliver paid and failed events in both orders | Checkout remains pending until verified. The paid invoice settles once, with the verified amount. Include a zero-value paid invoice and a localized charge. |
| Pay with `4000 0000 0000 9995` | "Declined", nothing granted |
| `stripe events resend <event ID>` | 200, credits do not change |
| Refund the whole payment in the dashboard | Access or credits are withdrawn |
| Dispute a test payment. Check a partial loss and a refund delivered in both orders. | The ledger reflects the verified loss and refund once. Compare access with the dispute and funded-period policy. |
| Renewal with a [test clock](https://docs.stripe.com/billing/testing/test-clocks), once with a failing card | The period advances after payment. A failed renewal gives access for the configured grace period, then access ends. The customer can still pay or cancel afterward. |
| `npm run billing:reconcile -w apps/api` | Known objects converge. Compare charge and refund amounts, currencies and access with Stripe records. |

**Failed if** a payment is charged twice, access comes without a payment, or a webhook keeps answering 4xx or 5xx.

## App Store purchases

- **Account:** Apple Developer Program, then [App Store Connect](https://appstoreconnect.apple.com) > *Users and Access > Sandbox* for a tester.
- **Credentials:** `APPLE_APP_BUNDLE_ID`, `APPLE_ISSUER_ID`, `APPLE_SUBSCRIPTIONS_KEY_ID` and the key, `APPLE_APP_STORE_APP_ID`, `APPLE_ROOT_CA_PEM`,
  `APPLE_APP_STORE_SERVER_ENVIRONMENT=sandbox`. Leave both `SKIP_VERIFY` settings at `false`. Details in [Payments](../apps/api/docs/PAYMENTS.md#app-store).
- **Also:** products with the IDs of the catalog, the sandbox notification address `https://<API>/api/webhooks/apple`
  (version 2) and a signed build on a real iPhone. Check sandbox and production configuration independently.

| Do | Expected |
|---|---|
| *Request a Test Notification* through Apple's API | 200 |
| Buy a subscription, wait for a renewal (minutes in the sandbox) | Active, then a later end date without opening the app |
| Compare the StoreKit 2 price and offer, buy credits, close the app during confirmation and reopen | The exact transaction and account receive one grant. Verify signed amount and currency where present. |
| Restore on another account | Refused: belongs to another account |
| Exercise refund, partial revocation and refund reversal with signed notifications | The provider event and ledger agree. Compare restored or revoked access with the recorded grant. |

**Failed if** Apple takes the purchase and the app shows nothing after a restart, or notifications answer 400 (wrong certificate, bundle ID or environment).

## Google Play purchases

- **Account:** [Play Console](https://play.google.com/console), an app in *internal testing*, your address under *Setup > License testing*.
- **Credentials:** `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_SERVICE_ACCOUNT_PATH` or `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_PUBSUB_SUBSCRIPTION_ID` (a **pull**
  subscription). Details in [Payments](../apps/api/docs/PAYMENTS.md#google-play).
- **Also:** a signed build, installed from the testing track. Keep multi-quantity off on each mapped one-time SKU
  and purchase option. Confirm the configured service account can read both the catalog and the order.
  [Google Play setup](../apps/api/docs/PAYMENTS.md#google-play)

| Do | Expected |
|---|---|
| *Send test notification* in Play Console | It leaves the subscription, no error in the log |
| Buy with the always-approving test card, wait for renewal and exercise plan replacement | The right consumer account receives access. The API acknowledges the verified subscription and follows the current purchase token. |
| Buy with the slow test card | Pending first, then granted |
| Buy with the declining test card | Nothing granted |
| Buy a consumable twice as separate orders, restart during delivery and switch accounts | The sheet offers one unit. API consumption allows a new purchase. Each token grants once to its owning account. |
| Let a renewal fail | "Payment failed", access until the grace period ends |
| Exercise a void and any applicable historical partial void | A full void withdraws the order's grant. A verified partial void can update money for a known order. Compare exact order, receipt and amount. |

**Failed if** the API logs 401 or 403 from Google (permissions can take a day), or messages stay in Pub/Sub.

## Sign in with Apple

- **Account:** Apple Developer Program. App ID with the capability; for web and Android a *Services ID* with the return URL.
- **Credentials:** API `APPLE_APP_ID` (bundle ID) and `APPLE_CLIENT_ID` (Services ID); web `VITE_APPLE_SERVICE_ID`; mobile `APPLE_SIWA_SERVICE_ID`, `APPLE_SIWA_REDIRECT_URI`.
  Set `APPLE_ANDROID_PACKAGE_NAMES` on the API for Android callback routing. React Native iOS also needs `ENABLE_APPLE_SIGN_IN_IOS=true`. The web and Android return URLs use HTTPS.

| Do | Expected |
|---|---|
| Sign in on an iPhone, on the web and on Android | The same account on all three |
| Choose *Hide My Email* | Works, with a relay address |
| Sign out and in again | The name is kept, although Apple sends it only once |
| Cancel | Back to the sign-in screen, no error |

**Failed if** you see "Token validation failed" (audience), or `invalid_redirect_uri`.

## Google sign-in

- **Account:** [console.cloud.google.com](https://console.cloud.google.com), consent screen in *Testing* with your address as a tester.
- **Credentials:** OAuth clients for web, iOS and Android (one per signing certificate). API `GOOGLE_CLIENT_ID_WEB`, `GOOGLE_CLIENT_ID_IOS`,
  `GOOGLE_CLIENT_ID_ANDROID`; web `VITE_GOOGLE_CLIENT_ID`; mobile `GOOGLE_WEB_CLIENT_ID` and the iOS client ID and URL scheme, see [Flutter services](../apps/mobile/docs/SERVICES.md#google-login) and [React Native setup](../apps/mobile-react-native/README.md#configure-a-deployment).

| Do | Expected |
|---|---|
| Sign in from the customer web app and the chosen template on an iPhone and an Android phone | The same account. Authorize the origin of each browser app on its Web OAuth client. |
| Sign in with an address that already has a password account | The same account, not a second one. If that address was never confirmed, its old password stops working |
| Install from the Play testing track and sign in | Works. If not, the Play signing SHA-1 is missing |

**Failed if** Android ends with `ApiException: 10` (certificate or app ID), or the API answers 401.

## Facebook sign-in

- **Account:** [developers.facebook.com](https://developers.facebook.com), app in development mode, a test user under *App roles*.
- **Credentials:** API `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`; mobile app ID and client token in the Flutter native configuration or the React Native `.env`. Both templates use a per-attempt nonce for iOS Limited Login.

| Do | Expected |
|---|---|
| Sign in on iPhone, including with tracking denied | Limited Login succeeds with a fresh nonce |
| Sign in on Android from debug and from the store | Works; each certificate needs its key hash |
| Sign in with a user who has no e-mail address | An account, or a clear message. No crash |

**Failed if** the API answers 401, or Android reports an invalid key hash.

## Push notifications and photos

- **Account:** [console.firebase.google.com](https://console.firebase.google.com), a test project. An APNs key uploaded for iOS.
- **Credentials:** API `FIREBASE_CREDENTIALS_PATH` (outside the repository) and `FIREBASE_STORAGE_BUCKET`; Flutter uses the `FIREBASE_*` Dart defines and Android `google-services.json`. React Native uses `FIREBASE_IOS_CONFIG` and `FIREBASE_ANDROID_CONFIG` to reference the Firebase provider files.

| Do, on two real phones | Expected |
|---|---|
| Send a chat message while the other app is open, in the background, and closed | A notification in the last two, and a tap opens the chat |
| Sign out, then send again | No notification |
| Refuse the permission | The app works without push |
| Upload and replace a profile photo | The new URL opens in the app and on the web. The old object is gone from the configured bucket. |
| Delete the test account | Its managed photos are gone from the bucket and the account cannot sign in. |

Managed profile photos are **public by URL**. Anyone who has the link can read the image without signing in. Use a
dedicated bucket with fine-grained object ACLs and a public access policy that permits those ACLs. Grant the API
service account permission to create, publish, list and delete objects in that bucket. Keep private user media in a
separate private bucket with authenticated access. The avatar flow accepts external URLs and leaves external objects
untouched. [Object ACLs](https://docs.cloud.google.com/storage/docs/access-control/lists) ·
[Public access prevention](https://docs.cloud.google.com/storage/docs/public-access-prevention)

Replacement commits the new URL before removing the old managed object. Account deletion commits before attempting
storage cleanup, including earlier uploads under that account's prefix. The API logs failed cleanup with the object key
or account prefix. Monitor these logs and remove confirmed orphans, including any from earlier deployments, while
preserving objects referenced by active profiles. Configure storage retention, soft delete and cache policies to match
the service's privacy requirements. Removing the live object does not purge retained versions, cached responses or copies.

**Failed if** the API logs `messaging/third-party-auth-error` (APNs key) or `messaging/mismatched-credential` (other project).

## Calls

- **Account:** [cloud.livekit.io](https://cloud.livekit.io), or a [local server](https://docs.livekit.io/home/self-hosting/local/) for calls in the open app.
- **Credentials:** `CALLS_ENABLED=true`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; webhook to `https://<API>/api/webhooks/livekit`. For iPhones also `APNS_VOIP_*`,
  with `APNS_VOIP_PRODUCTION=false` for builds from Xcode and `true` for TestFlight and the store.

| Do, on two real phones | Expected |
|---|---|
| Call with sound, then with video | Both hear and see each other |
| Do not answer | Ends after 30 s as missed |
| Close one app without hanging up | The call ends for the other |
| Call a closed and locked iPhone, **ten times in a row** | It rings every time |

**Failed if** the locked iPhone stops ringing: Apple blocks apps that receive a VoIP push without reporting a call. See
[Known limitations](KNOWN_LIMITATIONS.md#mobile-templates). Do not offer calls before this passes.

## Chat with PubNub

- **Account:** [admin.pubnub.com](https://admin.pubnub.com), a keyset with **Access Manager** on.
- **Credentials:** `CHAT_PROVIDER=pubnub`, `PUBNUB_PUBLISH_KEY`, `PUBNUB_SUBSCRIBE_KEY`, `PUBNUB_SECRET_KEY`.

| Do | Expected |
|---|---|
| `GET /api/chat/config`, signed in | `"provider":"pubnub"` with a token. `simple` means that the grant was refused |
| Send between two clients | Arrives in about a second |
| Leave the chat open for longer than `CHAT_PUBNUB_TOKEN_TTL_MINUTES` | Messages still arrive |
| Break `PUBNUB_SECRET_KEY` | Chat still works, by asking every 5 s |

**Failed if** a user can subscribe to a room that is not theirs.

## Phone sign-in

- **Account:** [console.twilio.com](https://console.twilio.com) with a *Verify* service, and Turnstile in the [Cloudflare dashboard](https://dash.cloudflare.com). A
  Twilio trial sends only to numbers you confirmed. Turnstile has [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) that always pass or always fail.
- **Credentials:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SERVICE_SID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`; web `VITE_TURNSTILE_SITE_KEY`.

| Do | Expected |
|---|---|
| Sign in with your number | The SMS arrives, the code works once |
| Enter a wrong code, then an old one | "Invalid" and "no longer valid", both 400 |
| Use the Turnstile key that always fails | Refused, no SMS |
| Break `TWILIO_AUTH_TOKEN` | 503 "not available right now". Nobody is signed out |
| Ask for many codes | 429 |

**Failed if** an SMS is sent without a passed Turnstile check. Before you go live, limit countries under *Verify > Geo permissions*: SMS fraud costs money.

## E-mail

- **Account:** [app.mailgun.com](https://app.mailgun.com). The sandbox domain sends only to recipients you authorised.
- **Credentials:** `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_FROM`, `ADMIN_EMAIL`, and `MAILGUN_URL` for the EU region.

| Do | Expected |
|---|---|
| Sign up | A verification mail; the link confirms the address |
| Ask for a password reset | The link works once |
| Send a support request | Arrives at `ADMIN_EMAIL` |
| Break the key, then ask for a verification mail | 503, and you can ask again at once. Nobody is signed out |

**Failed if** mails land in spam (SPF, DKIM), or the links point to `localhost` (`FRONTEND_URL`, `BACKEND_URL`).

## Sentry and analytics

- **Account:** [sentry.io](https://sentry.io) and [posthog.com](https://posthog.com), each with a test project.
- **Credentials:** `SENTRY_DSN` and `POSTHOG_API_KEY` in the API and the mobile app; the web app and landing page have their own in `.env.example`.

| Do | Expected |
|---|---|
| Cause a landing browser error before consent, after granting consent and after withdrawal | Reports arrive only while the browser's analytics consent is active. |
| Cause an error in each configured operational target | API and landing server, web and admin browser, and both mobile templates’ reports arrive independently of analytics consent. Verify scrubbing of email, phone, tokens and URL query values. |
| Use optional analytics or marketing, then withdraw | New events for the withdrawn purpose stop. Verify local account and billing attribution and allow for in-flight deliveries. |
| Erase a test user's previously exported records | Use each provider's erasure process for events, profiles and aliases and verify the outcome. Review exports and backups under the product's retention policy. |

**Failed if** an optional capture ignores its consent gate, operational reports carry fields that should be scrubbed,
or the team lacks a working erasure process for a configured destination.
[Attribution and provider erasure](ACCOUNT_OPERATIONAL_INVARIANTS.md#account-integrity-and-attribution)

## Phones and stores

| Do | Expected |
|---|---|
| Signed Android bundle to *internal testing*, signed iOS build to TestFlight | Accepted, and installs |
| The link checks for [Flutter](../apps/mobile/docs/APP_LINKS.md#4-check) or [React Native](../apps/mobile-react-native/DEVICE_TESTS.md) | `verified` on Android, the app opens on iOS |
| The journeys above on both phones | As above |
| Install a signed update over an existing test install | Still signed in |
