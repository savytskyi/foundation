# Integration tests

Business journeys across the API, web, admin, landing site and both mobile templates. The integration workspace runs the real API with PostgreSQL, the three production web builds in Chromium and the Flutter template’s Dart journeys. The React Native workspace runs its HTTP journeys against the real API sandbox and runs mounted component tests, including billing with the integration fixture. See the [Flutter checks](../../apps/mobile/README.md#test-and-build) and [React Native checks](../../apps/mobile-react-native/README.md#test-and-build).

Simulated, because they need accounts, money or devices: Stripe, App Store, Google Play, Google and Apple sign-in, SMS,
Turnstile, e-mail, and the phone's store and payment sheet. Use [provider testing](../../docs/PROVIDER_TESTING.md) to verify the configured services.

## Run it

Use Node 24 and Docker. Install Flutter 3.41.6 for Dart journeys and OpenSSL for the production HTTPS harness. In the root folder:

```bash
npm ci
npm run db:generate -w apps/api
(cd apps/mobile && flutter pub get --enforce-lockfile)
(cd tests/integration && npx playwright install chromium)
npm run test:db                 # test database on port 5433
npm run test:contracts          # contracts and independence
npm run test:journeys           # browser journeys
npm run test:journeys:mobile    # Flutter Dart journeys
npm run test:production         # compiled API with NODE_ENV=production, Redis, HTTPS on subdomains
```

For React Native, start the sandbox and follow the [HTTP journey commands](../../apps/mobile-react-native/README.md#test-and-build). With FVM: `FLUTTER="fvm flutter" npm run test:journeys:mobile`. The commands below run in this folder.

| Command | What it checks |
|---|---|
| `check:contracts` | Contract entries, API error codes and enums, web/admin/Flutter route references and Flutter app links. React Native checks the contract and links in its own suite. |
| `check:independence` | No private address or key in tracked files. `ECO_PRIVATE_NAMES='name1\|name2'` also checks names (case-insensitive extended regular expression). Invalid expressions fail the check. Diagnostics show file and line only |
| `test:apps` | Browser journeys, see below |
| `test:mobile` | `apps/mobile/test/ecosystem_test.dart` |
| `test:production` | Unsafe settings are refused; admin cookie between subdomains; CORS; limits in Redis; clean shutdown; logs |

| File | Journeys |
|---|---|
| `tests/landing.spec.ts` | Pricing page → sign-up → paid plan or product; consent and campaign attribution |
| `tests/account.spec.ts` | Register, verify, reset, phone, Google, Apple, e-mail change, deletion |
| `tests/admin.spec.ts` | MFA, roles, credits, grants, disabling, demotion, catalogue |
| `tests/billing.spec.ts` | Subscribe, 3-D Secure, switch, cancel, resume, failed renewal, refund, dispute, end |
| `tests/stores.spec.ts` | App Store and Google Play: sync, ownership, refund, revocation, expiry, outage |
| `tests/resilience.spec.ts` | Lost answers, duplicates, parallel requests, provider and network outages |

## How it works

`backend/server.ts` starts the API inside `apps/api` and reuses its test helpers. A second port, the control port,
is the outside world: `control('stripe/refund', { userId })` does what a refund in Stripe's dashboard would do, including the
signed webhook. Behaviour depends on the card name (`pm_declined`, `pm_3ds`, `pm_slow`), so tests run in parallel.

Any API answer of 404 or 500 during a browser journey fails the test, whatever the page made of it.

While writing tests, start the servers once and keep them: `npm run backend`, `node scripts/serve-app.mjs web` (also
`admin`, `landing`), then `ECO_REUSE=1 npx playwright test`. Ports: `lib/config.js`.
