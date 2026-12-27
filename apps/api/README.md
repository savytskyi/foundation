# API

API for the web app, Flutter and React Native mobile templates, and admin panel: accounts, subscriptions and one-time purchases
(Stripe, App Store, Google Play), chat, calls and an admin panel API.
Express 5, TypeScript, Prisma, PostgreSQL. Node 24.

## Start

```bash
npm ci                   # in apps/api
cp .env.example .env
npm run services:up      # PostgreSQL and Redis in Docker
npm run db:generate
npm run db:deploy        # creates the tables
npm run db:seed          # products, plans, FAQs; safe to repeat
npm run dev              # http://localhost:3000/health
```

No private service is needed. An integration without configuration is switched off.

### First admin

```bash
ADMIN_BOOTSTRAP_EMAIL=you@example.com ADMIN_BOOTSTRAP_PASSWORD='a long password' npm run admin:create
```

Works once, never promotes an existing account and prints no password. Then sign in to the admin app and set up
an authenticator app; nothing else is possible before that. In production run
`node dist/scripts/createAdmin.js`.

## Commands

| Command | Purpose |
|---|---|
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm test` | Unit tests, no services needed |
| `npm run test:db` | Starts the test database (port 5433, in memory) |
| `npm run test:integration` | Real app and PostgreSQL, simulated providers |
| `npm run sandbox` | API with throw-away data for trying a client, see below |
| `npm run docs:api` | Updates `packages/contracts/openapi.json` after a change to routes or validation |
| `npm run billing:reconcile -- 7` | Repairs what missed webhooks left behind. Schedule it nightly |
| `npm run stripe:smoke` | Checks the integration against Stripe **test mode** |

### Tests

Tests never open `.env` or `.env.local`; only the tracked `.env.test`. Before anything is migrated, dropped or emptied,
the address must be local, without parameters, and name a database `unit_tests` or `integration_test_*`
(`src/config/testDatabase.ts`). The integration tests and the sandbox also look at the server first and stop, without
changing anything, if it holds any other database. Use the one from `npm run test:db`, or set
`TEST_DATABASE_SERVER_URL` in the shell to another empty local server.

Elsewhere, a value in the shell wins over `.env.local`, and that over `.env`. `SKIP_ENV_FILES=true` ignores both files.

### Sandbox

```bash
npm run db:generate && npm run test:db && npm run sandbox      # PORT=3100 to use another port
```

Prints sign-in data for a customer and two admins. Stripe, SMS and e-mail are simulated and every start begins
from the same data. It accepts requests from `FRONTEND_URL` (`http://localhost:5174`) and `ADMIN_FRONTEND_URL`
(`http://localhost:5173`); set them when a client runs elsewhere. Card forms from Stripe.js do not work with it; use the saved card.

## Documentation

- [docs/PAYMENTS.md](docs/PAYMENTS.md): Stripe, App Store, Google Play, entitlement and refund rules
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production settings, database migrations, reconciliation and credential rotation
- [packages/contracts](../../packages/contracts/README.md): the requests and answers that every client is tested against,
  and `openapi.json` with every endpoint. Open it in any OpenAPI viewer
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, request path, data rules, and why it is built this way
- [docs/BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md): backups, restoring, and what to do afterwards
- [Known limitations](../../docs/KNOWN_LIMITATIONS.md) of all applications
- [.env.example](.env.example): every setting

## Structure

```text
src/
  routes/        paths, and which checks run before each handler
  middleware/    sessions, admin rights, validation, limits, request IDs, error answers
  controllers/   HTTP in, HTTP out
  services/      business rules and providers; subscription/entitlement.ts decides who has access
    webhookHandlers/   Stripe, App Store and Google Play events
  lib/           database, Redis, log, errors, request context
  config/        settings and the startup check
  docs/          source of packages/contracts/openapi.json
  scripts/       commands from the table above
```

Dependencies point downwards: routes → controllers → services → lib. See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Demo catalog and account-only API

Run `npm run db:seed` explicitly after migrations to insert the example offers and FAQs. Repeating the
command preserves existing rows. To link missing demo mappings in a test Stripe account, configure that
account and run `npm run db:seed -w apps/api -- --stripe`. Ordinary API startup only checks database
connectivity and starts enabled services. Existing installations may keep their current catalog.

Set `API_BILLING_ENABLED=false`, `API_CHAT_ENABLED=false`, and `API_CALLS_ENABLED=false` for an
account-only API. Set `API_GOOGLE_PUBSUB_ENABLED=false` to disable the Google listener independently.
Keep the corresponding client features disabled as well. The flags default to enabled for compatibility.

### Refund and support recovery

After confirming the database and Stripe account, run `npm run billing:reconcile -w apps/api`.
It rechecks Stripe charges already marked refunded against the provider's paid period. It repairs cumulative
ledger values for full refunds and cancels subscriptions whose current paid invoice was fully refunded.
The command also performs its usual subscription and purchase reconciliation. Start with a test account.

Support tickets are accepted with a persistent reference ID. The worker claims a delivery for one minute
and makes at most eight attempts with exponential backoff. A restart can pick up an expired claim while
attempts remain. If the final claim expires without a recorded outcome, the worker sets
`SupportRequest.notificationFailedAt` and logs the ticket ID for operator review. Graceful shutdown
waits for the claimed work within the API shutdown deadline.

A recorded send means the email provider accepted the request. It gives no inbox delivery guarantee.
A crash after provider acceptance can cause a repeat notification with the same Message-ID and ticket
reference. If a final lease expires after an unrecorded acceptance, its delivery outcome is uncertain.
