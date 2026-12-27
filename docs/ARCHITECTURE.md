# Architecture

Six applications that are deployed separately, and one folder with the contract between them.

```text
apps/api          Express API. Owns product data, authorization, billing and entitlements
apps/web          Customers: sign-up, purchases, subscriptions, settings
apps/admin        Staff: users, grants, catalogue
apps/landing      Marketing site and lead capture. Sends buyers to web checkout
apps/mobile               Flutter mobile template for iOS and Android
apps/mobile-react-native  React Native and Expo mobile template for iOS and Android
packages/contracts   What the API promises its clients, as JSON
tests/integration    Journeys through all applications
```

Inside each application: [API](../apps/api/docs/ARCHITECTURE.md), [web](../apps/web/README.md#how-it-is-organised),
[admin](../apps/admin/README.md#customization), [landing page](../apps/landing/README.md#where-things-are),
[Flutter](../apps/mobile/README.md#code), and [React Native](../apps/mobile-react-native/README.md#customize-and-extend).

## Rules between the applications

- **The API decides.** Clients show what it says: access is `isEntitled`, a purchase is done when its status is `SUCCEEDED`.
  Hiding a button in a client is never the protection.
- **Applications do not import each other.** They share the contract, and only their tests read it, so a deployed application
  contains nothing from another folder.
- **One UUID per purchase attempt**, kept until the outcome is known. A lost answer can be retried without paying twice.
- **Landing page to web app** is a link: `/signup?plan=<planId>` or `?product=<productId>`. The id is a wish of the visitor;
  the API decides price and access.
- **Customers and staff have separate sign-ins.** The admin API accepts only sessions that passed MFA. The panel and the
  web app keep their session in an `HttpOnly`, `SameSite=Strict` cookie, so they need the same site as the API; the mobile clients
  keep tokens in secure storage. See [Sessions](SESSIONS.md).

## Why the repository looks like this

| Decision | Reason and price |
|---|---|
| npm workspaces, no build orchestrator | The applications do not depend on each other's build output, so there is no order to compute. Price: no build cache |
| Dependencies are installed per application, not hoisted | The applications use different major versions of TypeScript, ESLint and Vite. Each sees only what it declares. Price: more disk space |
| No `packages/shared` | The overlap is two catalogue types and a few formatting lines, with intended differences. A shared package would tie the releases of web and admin together to save about 40 lines |
| Contract as JSON with checks, no generated client | Flutter needs no JavaScript. The clients already have small, tested request functions |
| Independent mobile builds | Flutter uses its own tools in `apps/mobile`. React Native is an npm workspace with separate native identifiers. Both use the same API. |
| The API's tests supply the fake providers of the journeys | One simulation of Stripe and the stores, not two. Price: `tests/integration` reads files from `apps/api/src/__tests__` |

## Mobile clients

```mermaid
flowchart LR
  Flutter --> API[Foundation API]
  RN[Expo and React Native] --> API
  Web --> API
  API --> DB[(PostgreSQL)]
  API --> LiveKit
  Flutter --> LiveKit
  RN --> LiveKit
  API --> Providers[Optional identity, billing, and push services]
```

Both mobile clients use the same authentication, catalog, messaging, and call contracts. Choose one client for each product and configure its own bundle identifier and Android application ID. Apple sign-in callback routing and Google Play receipt verification have separate package settings.

The API owns the ringing deadline and atomically claims expired invitations. React Native checks the authenticated call status while CallKit is ringing and reports terminal transitions to CallKit. Once connected, LiveKit supplies media and the shared call API remains authoritative for call state. The Flutter iOS template receives terminal VoIP notifications for its native ringing UI.

## Extending an application

Use the support submission endpoint as a small reference. Its Joi schema lives next to the route in
`apps/api/src/routes/settings.ts`. The route attaches the existing authentication and validation middleware.
The controller accepts the request and hands notification delivery to the support service. The middleware
also makes the request schema available to the OpenAPI builder. Document the operation in
`apps/api/src/docs/operations.ts` and add a route or workflow regression test.

Compose and test the API through `createApp` from `apps/api/src/app.ts`. The process entry point in
`index.ts` owns environment validation, the listener, background workers and shutdown. An ordinary
extension to an existing feature registers its route with that feature's router.

For a product feature, add persistence and a migration in `apps/api` if needed. Keep authorization and business rules in
the API. Add the user-facing workflow to the relevant client and any staff workflow to admin. Update the shared contract
when a public API shape changes, then run `npm run test:contracts` and the affected suites. Add a cross-app journey when
the new behavior spans application boundaries.

In Flutter, create screen-only state at the route and keep shared data scoped to the signed-in account.
The native purchase stream has a single owner in `IAPService`. Screens consume immutable catalog query
results, and checkout queries the selected product ID again.

In React Native, keep account queries scoped to the current session generation. Screens use shared API operations and keep SDK and lifecycle code in the native adapters and Expo modules. See the [mobile parity checklist](../apps/mobile-react-native/PARITY.md) when changing a shared mobile flow.
