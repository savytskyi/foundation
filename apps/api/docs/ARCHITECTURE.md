# Architecture

The Express API is a layered application backed by PostgreSQL. Redis shares counters and used sign-in nonces across API replicas. The local Compose stack runs both services.

```mermaid
flowchart LR
  Web[React web app] & Flutter[Flutter app] & RN[React Native app] & Admin[Admin app] --> API
  Stripe & Apple[App Store] & LiveKit -->|webhooks| API
  Google[Google Play] -->|Pub/Sub| API
  API[Express API] --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> Providers[Stripe, Apple, Google, Firebase, Twilio, Mailgun, LiveKit, PubNub, PostHog, Sentry]
```

## Layers

| Layer | Does | Must not |
|---|---|---|
| `routes` | Path, and the checks in front of a handler | Contain logic |
| `middleware` | Session, admin rights, validation, limits, request ID, error answers | Know business rules |
| `controllers` | Read the request, call services, write the answer | Be imported by services |
| `services` | Business rules, transactions, providers | Send answers, or import controllers and middleware |
| `lib`, `utils`, `config` | Database, log, errors, small helpers | Import any layer above |

`src/__tests__/architecture.test.ts` enforces the third column.

Simple reads and writes use Prisma directly in the controller. A service exists where there is a rule, a transaction
or a provider, not for every table.

## A request

`requestId` → security headers → CORS → limits → request log → body parsing → route → `authenticate` → `validate` →
controller → service → answer. Anything thrown goes to `errorHandler`: an `ApiError` (`lib/errors.ts`) becomes its
status and `{ error, code? }`; everything else becomes a 500 without details, and the cause goes to the log with the
request ID.

`lib/requestContext.ts` keeps the request ID in `AsyncLocalStorage`, so services log it without passing it on.

## Rules that keep the data right

- **Tenant isolation**: the tenant is the user. Every query for own data filters by `req.user.id`; a foreign ID
  answers 404, or 403 for chats and calls of others. Tested for subscriptions, cards and push tokens in
  `src/__tests__/integration/audit-auth.integration.test.ts`, and for chats, calls and purchases in
  `src/__tests__/integration/architecture.integration.test.ts`.
- **Entitlement** has one definition, `services/subscription/entitlement.ts`. Clients read `isEntitled` and never
  work it out.
- **Money is idempotent twice**: `requestId` from the client is claimed in a table before Stripe is called and is
  Stripe's idempotency key; provider events are claimed by ID in `ProcessedWebhookEvent`.
- **Provider events are verified.** Billing handlers validate the provider evidence and deduplicate claims. Use
  `billing:reconcile` for supported Stripe recovery cases. See [Payments](PAYMENTS.md) for provider-specific behavior.
- **Races end in the database**: unique indexes, `FOR UPDATE` on the user or row, or an update guarded by the current
  status (calls).
- **Sessions** are JWTs with `tokenVersion`. Raising it on the user ends all sessions at once. The admin API accepts
  only sessions that passed MFA.

## Decisions

| Decision | Why | Price |
|---|---|---|
| No repositories, interfaces or container | One database and one implementation of everything. Prisma is already the data layer | Unit tests mock modules. Real behaviour is covered by integration tests |
| Integration tests on real PostgreSQL with simulated providers | Races, constraints and transactions cannot be mocked | They need Docker |
| Own 100-line logger | It needs one JSON format, redaction and the request ID | No log levels per module |
| Calls time out by polling the database | No queue to run. Several processes are safe because updates are guarded | A query every 5 seconds per process |
| Webhooks are processed in the request | The provider is the queue: it repeats until it gets a 2xx | Slow processing holds a connection |
| OpenAPI generated from routes and Joi | Request schemas follow route validation | Core responses have explicit schemas. Other responses are documented in prose |
| Generated Prisma client is committed | Types work right after cloning | Large files, hidden from diffs by `.gitattributes` |
| Lists are not paginated, except admin users and chat | Installed mobile apps read them as arrays | Must change before an account can have thousands of rows |

## Where to change what

| Task | Place |
|---|---|
| New endpoint | Put the route and input schema in its feature. Reuse shared validator primitives and middleware. Describe the response in `docs/operations.ts` and `docs/responseSchemas.ts`. |
| Field that clients read | `packages/contracts/client-contract.json` first, then the API and the clients |
| New provider event | `services/webhookHandlers` |
| New table | `prisma/schema.prisma`, `npm run db:migrate` |
| Error with a code | `PublicErrorCode` in `lib/errors.ts` |

### Example: an authenticated support endpoint

1. Define `supportRequestSchema` beside `POST /support` in `src/routes/settings.ts`. Use the shared `emailSchema` and pass the feature-owned schema through `validate` before the controller.
2. Persist the ticket in `submitSupportRequest` and return HTTP 201 with `message` and `requestId`. Define the response schema and operation under `POST /api/settings/support`, then regenerate OpenAPI with `npm run docs:api`.
3. Add the method, request and response keys to `packages/contracts/client-contract.json`. The real API contract integration test sends that entry. Web and Dart contract tests use their production request functions with the shared response fixture.

Keep existing schemas where callers already find them. Share validation primitives when several features need the same rules.

## Known limits

The large files are `iapProductService`, `subscriptionService`, `adminService`, `callService` and `stripeService`
(roughly 750 to 1,100 lines). Each has one subject and is well tested; `adminService` is the first to split, into users and
catalogue, when it grows. The claim of a `requestId` exists twice, for subscriptions and for products.
