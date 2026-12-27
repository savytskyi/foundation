# Configuration

Use each application's `.env.example` to configure the parts you run. The local quick start uses placeholder URLs and
runs without external provider credentials. Use the feature switches below to align client availability with the API.

| Application | Copy | Without `.env` |
|---|---|---|
| `apps/api` | `.env.example` to `.env` | Does not start: needs at least `DATABASE_URL` and the secrets |
| `apps/web`, `apps/admin` | same | Starts, and forwards `/api` to `http://localhost:3000`. A build needs `VITE_API_BASE_URL` |
| `apps/landing` | same | Starts, with placeholder links to the web app |
| `apps/mobile` (Flutter) | same, passed with `--dart-define-from-file=.env` | Debug builds use the local API. A release build does not compile without `API_BASE_URL` |
| `apps/mobile-react-native` (React Native) | same, read by Expo | Development builds use the local API. Production configuration requires an HTTPS `API_BASE_URL` and explicit app identifiers. |

A value in the shell wins over `.env.local`, and that over `.env`. Tests read none of these files, so a developer's
database and keys are never used by them.

Values that start with `VITE_`, values of the landing page marked "build", and all values of the mobile app can be read by
everybody who has the finished app. Secrets belong in the API.

## Settings that must match

| Purpose | API | Clients |
|---|---|---|
| Address of the API | `BACKEND_URL` | `VITE_API_BASE_URL` (web, admin), `API_BASE_URL` (mobile) |
| Address of the web app | `FRONTEND_URL` | `PUBLIC_APP_URL` (landing) |
| Address of the panel | `ADMIN_FRONTEND_URL` | The exact address the panel runs on |
| Stripe | `STRIPE_SECRET_KEY` | `VITE_STRIPE_PUBLISHABLE_KEY`, `STRIPE_PUBLISHABLE_KEY` of the same account and mode |
| Google sign-in | `GOOGLE_CLIENT_ID_WEB` | `VITE_GOOGLE_CLIENT_ID`, `GOOGLE_WEB_CLIENT_ID` |
| Apple sign-in | `APPLE_CLIENT_ID` | `VITE_APPLE_SERVICE_ID`, `APPLE_SIWA_SERVICE_ID` |
| Phone sign-in | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TWILIO_*` | `VITE_TURNSTILE_SITE_KEY` |
| Plans and products | Catalogue, from the seed or the admin panel | `planId` and `productId` in `apps/landing/src/content/pricing.json` |

## Optional features

| Feature | API | Clients |
|---|---|---|
| Billing and store | Set `API_BILLING_ENABLED=false` for installations without a paid catalog or existing billing obligations. | Set `VITE_FEATURE_BILLING=false` in both web and admin builds and `FEATURE_BILLING=false` in the chosen mobile client. Web can also enable the store and subscriptions independently when billing is enabled. |
| Sample Actions | | Set `FEATURE_SAMPLE_ACTIONS=false` in either mobile build to hide the sample Actions navigation. Debug builds can still open `/actions` for test push and the UI gallery. |
| Google Play notifications | Set `API_GOOGLE_PUBSUB_ENABLED=false` to disable the pull listener independently. Enable it and configure the subscription for Google Play billing. | Verify delivery to the API during Play sandbox acceptance. |
| Chat | Set `API_CHAT_ENABLED=false` to omit the API feature. The default local chat polls the API. | Set `FEATURE_CHAT=false` in mobile builds that omit it. |
| Calls | Set `API_CALLS_ENABLED=false` to omit API routes and worker. To offer calls, enable the API feature and set `CALLS_ENABLED=true` with the required provider configuration. | Set `FEATURE_CALLS=false` in mobile builds that omit it. |
| Phone sign-in | Configure Twilio Verify and Turnstile for the projects that offer it. | Set `FEATURE_PHONE_LOGIN=false` on mobile and omit the web Turnstile site key when disabled. |

The `API_*_ENABLED` switches default to `true` for compatibility. Restart the API and rebuild affected clients after changing
the configuration. Check that enabled flows work and disabled entry points are hidden or unavailable as intended.

### Billing-free installations and checkout pauses

A billing-free installation can omit payment credentials and catalog setup. Billing routes, admin grants and
billing navigation are disabled. Flutter skips purchase initialization and background receipt refresh.
Use matching client and API switches, and adjust landing copy to match the available offers.

To pause new Stripe checkout in a paid installation, leave billing enabled and set `API_CHECKOUT_ENABLED=false`.
Existing checkout request IDs can be retried, and payment callbacks, store receipt sync, explicit
reconciliation, cancellations, invoices and card management stay available. Pause new native sales in the
store catalogs while keeping their notifications and restore paths active. Coordinate any checkout UI
changes with the pause so customers see the current availability.

Run the billing-free smoke test against the isolated test database with the production client bundles.

```sh
ECO_BILLING_FREE=1 npm run test:apps -w tests/integration -- tests/billing-free.spec.ts
ECO_BILLING_FREE=1 npm run test:journeys:mobile
```

## Payments

Billing features default to enabled. A sale requires a mapped catalog offer and a configured provider.
For an account-only launch, use the billing-free settings above. Start with test mode. The full rules are in
[apps/api/docs/PAYMENTS.md](../apps/api/docs/PAYMENTS.md).

**Stripe, locally**

1. Create a Stripe account and copy the *test* keys: `STRIPE_SECRET_KEY` in `apps/api/.env`, and the publishable key as
   `VITE_STRIPE_PUBLISHABLE_KEY` in `apps/web/.env`.
2. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run
   `stripe listen --forward-to localhost:3000/api/webhooks/stripe`. Put the `whsec_…` value it prints in
   `STRIPE_WEBHOOK_SECRET`, and restart the API.
3. Run `npm run stripe:smoke -w apps/api`. It checks the integration against test mode.

**App Store and Google Play** need developer accounts, signing and physical devices for provider acceptance.
For Play, keep multi-quantity off on each one-time product and give the API access to read its purchase options.
[Flutter payments](../apps/mobile/docs/PAYMENTS.md) · [React Native provider configuration](../apps/mobile-react-native/README.md#configure-a-deployment)

Use the [API sandbox](../apps/api/README.md#sandbox) for simulated Stripe, SMS and email. It prints accounts to sign in with from either mobile template.

## Other providers

| Feature | Where to read |
|---|---|
| E-mail (Mailgun), social and phone sign-in, push, chat, calls | Sections of `apps/api/.env.example` |
| The same in the mobile apps | [Flutter services](../apps/mobile/docs/SERVICES.md) and [React Native integrations](../apps/mobile-react-native/README.md#configure-a-deployment) |
| How to test each provider with a test account | [PROVIDER_TESTING.md](PROVIDER_TESTING.md) |
| Forms, analytics and consent on the landing page | [apps/landing/SETUP.md](../apps/landing/SETUP.md) |

## Optional accounts and costs

The quick start needs none of these accounts. Costs and free tiers change; check each provider's current terms before
turning one on. These are configuration requirements, not price estimates.

| Integration | What you must arrange before enabling it |
|---|---|
| Stripe cards | A Stripe account, test keys, a webhook signing secret, and matching client publishable keys. Live payments can incur processing fees. |
| Apple App Store and Google Play billing | Developer accounts, registered app IDs and products, signing or service credentials, and store testing. Store account and transaction charges may apply. |
| Mailgun email and landing forms | A Mailgun account and verified sending domain; set `MAILGUN_FROM` on each sender. Delivery may be billed. The landing form may instead use Firebase Firestore for storage. |
| Twilio phone sign-in and Cloudflare Turnstile | A Twilio Verify account and service plus Turnstile site and secret keys. SMS/verification usage may be billed. |
| Google, Apple and Facebook sign-in | OAuth applications and IDs that match the API, web, mobile and native app IDs. Apple capabilities may require a developer account. |
| Firebase push, storage, analytics and landing leads | A Firebase project; add only the client IDs or server credentials for features you use. Usage or storage charges may apply. |
| PubNub chat and LiveKit calls | A provider account, keys and endpoints on the API and clients. Real-time traffic or call usage may be billed. The default local chat polls the API; calls start disabled. |
| PostHog, Sentry, Mixpanel and AppsFlyer | Separate accounts or projects and public client IDs; Sentry source map upload also needs a build token. Volume-based charges may apply. |
| Google Tag, Meta Pixel and LinkedIn tracking | A configured advertising or analytics account and ID. The landing page loads these only after marketing consent. Advertising spend is separate. |

For a complete dry run without credentials, start the [API sandbox](../apps/api/README.md#sandbox); it simulates email,
SMS and payment providers and uses a separate test database.
