# Web app

Foundation’s customer web app includes sign-in, profile, one-time purchases, subscriptions, invoices and
account settings. React 18, TypeScript and Vite. It uses the same [API](../api/README.md) as the [Flutter](../mobile/README.md) and [React Native](../mobile-react-native/README.md) mobile templates.

## Run it

Node 24. The commands run in this folder.

```bash
npm ci
cp .env.example .env
npm run dev        # http://localhost:5174, expects the API on http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run build` | Type check and production build in `dist/`. Stops if `VITE_API_BASE_URL` is not an absolute URL |
| `npm test`, `npm run coverage` | Tests, and tests with the 100% coverage gate |
| `npm run test:e2e` | Browser tests of the production build, accessibility checks included. The API and Stripe are simulated. Needs `npx playwright install chromium` once |
| `npm run lint`, `npm run typecheck` | ESLint, including the import rules below, and TypeScript, including the tests |

## How it is organised

```
src/
  app/         Routes, page shell, what loads when
  features/    One folder per area: auth, dashboard, store, billing, profile, settings
  session/     The signed-in session, sign-in providers, and useApiData for loading page data
  payments/    Rules shared by store and billing: request IDs, card confirmation, Stripe setup
  components/  Small presentational building blocks
  api/         One function per endpoint, types, and checks of what the server answers
  analytics/   Attribution, PostHog and Firebase
  utils/, config/
e2e/           Browser tests
```

Imports point one way: `app` → `features` → `session`, `payments`, `components` → `api`, `analytics` → `utils`, `config`.
A feature never imports another feature. ESLint enforces this.

**To add a page:** create `src/features/<name>/<Name>Page.tsx`, load its data with `useApiData`, register it in
`src/app/pages.ts` and `src/app/App.tsx`, and add it to `navItems` in `src/app/AppShell.tsx`.

There is no global store and no query library. Server data lives in the page that shows it and is loaded again when the
page opens. If several pages come to share data, or need caching or polling, add TanStack Query and replace `useApiData`.

## Configure it

Every variable is described in `.env.example`. All `VITE_` values end up in the page, so none may be a secret.

- **Brand:** the name is `VITE_APP_NAME`, the icon `public/favicon.svg`. The colours are the variables at the top of
  `src/styles.css`; a few translucent tints of the accent are written out further down.
- **Features:** `VITE_FEATURE_STORE=false` and `VITE_FEATURE_SUBSCRIPTIONS=false` remove those pages, their
  navigation and their requests. With both off, billing disappears too.
- **Sign-in methods:** Google, Apple and phone appear once their keys are set. E-mail is always there.
- **Payments:** use the publishable key of the same Stripe account as the API, a `pk_test_` key in development.
- **Analytics:** PostHog and Firebase Analytics are off until configured, and then until the user agrees; see
  [Privacy](#privacy). `VITE_FEATURE_ATTRIBUTION=true` collects campaign IDs for the API without either of them.
- **Error reporting:** Sentry is off until configured, and does not wait for consent.

## Connect a backend

The app is written for the API in `apps/api`. Set `VITE_API_BASE_URL` here and `FRONTEND_URL` there; the API must
allow the origin of this app. For another backend, `packages/contracts/client-contract.json` lists the write requests this app
sends, and `src/api/` holds every endpoint and type. It needs to:

- return `{ user, access }` from the sign-in endpoints and set the refresh token as an `HttpOnly` cookie, answer 401 for an
  expired access token, and allow CORS with credentials; see [Sessions](../../docs/SESSIONS.md);
- report errors as `{ "error": "text for the user", "code": "OPTIONAL_CODE" }`;
- **check permissions on every request.** The protected routes here only decide what to show.

## Deploy it

Serve `dist/` as a single-page app: every unknown path returns `index.html`, but a missing file under `/assets/` returns 404.
Cache `/assets/` for a year and `index.html` not at all.

The app and the API must be on the same site, such as `app.example.com` and `api.example.com`: the session is an `HttpOnly`
cookie. A script injected into the page cannot read it, but could still act as the user. Send a Content-Security-Policy to make
that hard. This one fits an app with Stripe:

```
default-src 'self'; script-src 'self' https://js.stripe.com; frame-src https://js.stripe.com https://hooks.stripe.com;
connect-src 'self' https://api.example.com https://api.stripe.com; img-src 'self' data: https:;
style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

Add the hosts of what you switch on: Google (`https://accounts.google.com`), Apple (`https://appleid.cdn-apple.com`),
Turnstile (`https://challenges.cloudflare.com`), and your PostHog, Firebase and Sentry hosts. Also send
`Referrer-Policy: strict-origin-when-cross-origin`, because password reset links carry a token in the address.

## Privacy

- **Optional: needs consent.** Visitor and session IDs, campaign and click IDs, PostHog and Firebase Analytics. Before
  somebody agrees, nothing of this is loaded, stored or sent, not even to this API. `src/analytics/consent.ts` holds the
  choice; there are two, *analytics* and *marketing*, and both start as no. If nothing optional is configured, nobody is asked.
- **Operational data.** The session, saved privacy choices and open payments support core workflows. Configured Sentry reporting runs independently of analytics consent. A report
  names the page, the failed request and the browser, but not the user: `src/sentry.ts` removes the rest.
- **Withdrawal** is in the settings and below the sign-in form. It stops the SDKs, deletes their cookies and storage,
  tells the API, and loads the page again. What a provider already received has to be deleted there.
- **The account knows the choice too.** It is settled at every session start (`reconcileConsent`). A withdrawal on another
  device stops the API at once, and this browser at its next visit.
- **On logout** the visitor IDs go. Firebase stays off until the page is loaded again, because Google's script keeps its ID.
- Providers get the user ID, never the name, e-mail address or phone number. They still see the IP address of a request:
  switch on "Discard client IP data" in PostHog and "Prevent storing of IP addresses" in Sentry.
- `e2e/privacy.spec.ts` checks all of this on the network, in the production build.

Raise `CONSENT_VERSION` when you add a purpose or provider, so that everybody is asked again. Whether the texts and the
categories satisfy the law in your country is a legal question that this code cannot answer.

## Rules worth knowing before changing it

- **Access comes from the server.** Show a subscription as active only if `isEntitled` is true, and a purchase as
  done only if the server says `SUCCEEDED`. A confirmation from Stripe in the browser is not proof.
- **Every purchase attempt has one request ID** (`src/payments/purchaseAttempt.ts`). It is stored in the browser and
  reused until the outcome is known, also after a reload. Creating a new one too early can charge a customer twice.
- **Only a 400 or 401 from the token refresh ends a session.** Network errors, 403, 429 and 5xx keep it.
- **Amounts are in the smallest unit of the currency.** Format them with `formatCurrency`; ¥1000 is `1000`.
- **Payments code never trusts a lost answer.** `src/features/store/purchase.ts` and `src/features/billing/subscribe.ts`
  hold the whole flow without any React; change them together with their page tests.
- The tests check this app's requests against [packages/contracts](../../packages/contracts/README.md).

Pricing pages can link to `/signup?plan=<planId>` or `/signup?product=<productId>` (also `/login`). The choice
survives sign-in and is highlighted, but never bought automatically.

Known limits are in [docs/KNOWN_LIMITATIONS.md](../../docs/KNOWN_LIMITATIONS.md).
