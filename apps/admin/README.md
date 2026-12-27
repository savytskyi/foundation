# Admin panel

Staff interface for the [API](../api): users, subscriptions, purchases, and the catalog.
Vite, React, and TypeScript. Staff manage the same customers and catalog used by the web app and both [mobile templates](../../docs/ARCHITECTURE.md#mobile-clients).

## Setup

You need Node 24 and a running backend.

1. **Start the backend** on `http://localhost:3000`, with its database migrated and seeded. See the [quick start](../../README.md#run-it-locally).
2. **Create the first admin.** In the root folder:

   ```sh
   ADMIN_BOOTSTRAP_EMAIL=you@example.com ADMIN_BOOTSTRAP_PASSWORD='a long password' npm run admin:create
   ```

   This creates a super admin and refuses to run once one exists. The panel has no sign-up, on purpose.
3. **Start the panel:**

   ```sh
   npm ci
   npm run dev
   ```

4. Open `http://localhost:5173` and sign in. The first sign-in asks you to enroll an authenticator app. Nothing else
   is available before that.

In development, Vite forwards `/api` to `http://localhost:3000`, or to `VITE_API_BASE_URL` if it is set. The port is
fixed because the backend allows specific origins.

## Adding more admins

There are no invitations. The person registers as a normal user and verifies their email. A super admin then opens
that user, turns on **Staff access**, and picks a role. The person needs an email and a password to sign in here.

| Role | Can do |
|---|---|
| `SUPPORT` | See everything. Edit name, bio, birthdate, and photo of customers |
| `BILLING` | Also change credits of customers, grant them subscriptions and purchases, edit the catalog |
| `SUPER_ADMIN` | Also change email, phone, status, roles, and staff accounts |

The backend enforces these rules on every request. The panel only mirrors them, so that people see what they can do.
`e2e/authorization.e2e.ts` checks the rules against a running backend, without the panel.
Credits, access changes, grants, and catalog changes also need a current authenticator code.

**Lost authenticator:** another super admin removes staff access from the account and then restores it. The person
enrolls again at the next sign-in. Keep at least two super admins.

**Not available**, because the backend has no endpoint for it: refunds, cancelling a customer's subscription, and
deleting users. Disabling a user blocks sign-in but does not stop paid subscriptions.

## Configuration

Copy `.env.example` to `.env`. Everything is optional in development.

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend address, such as `https://api.example.com`. **Required to build** |
| `VITE_APP_NAME` | Product name shown in the panel and the browser tab |
| `VITE_SENTRY_DSN` | Turns on error reporting |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Upload source maps during the build |
| `KEEP_SOURCEMAPS` | `true` publishes source maps with the app |

## Customization

- **Name:** `VITE_APP_NAME`. **Colors and layout:** `src/styles.css`.
- **A new page:** add a folder in `src/features`, a route in `src/app/App.tsx`, and a link in `src/components/AppShell.tsx`.
  Load data with `useResource`, and protect forms with `useUnsavedChanges`.
- **A new role or permission:** change the API first (`apps/api/src/middleware/adminAuth.ts`), then
  `src/app/usePermissions.ts` and the table in `e2e/authorization.e2e.ts`.

| Folder | Content |
|---|---|
| `src/api` | HTTP client, error types, API types |
| `src/app` | Session, routes, permissions, data loading, unsaved changes |
| `src/components` | UI without business rules |
| `src/features` | One folder per area. Features do not import each other |

Known gaps are in [docs/KNOWN_LIMITATIONS.md](../../docs/KNOWN_LIMITATIONS.md).

## Deployment

`npm run build` writes a static site to `dist/`. Serve it over HTTPS and send unknown paths to `index.html`.

- **Same site as the API.** The session is an httpOnly cookie with `SameSite=Strict`, so the panel and the API must
  share a domain, for example `admin.example.com` and `api.example.com`. Otherwise, every reload signs the admin out.
- Set `ADMIN_FRONTEND_URL` on the backend to the exact address of the panel.
- **Security headers.** Send these with every file. The most important one stops other sites from showing the panel in a
  frame. `npm run preview` sends the same headers, and the end-to-end tests run with them.

  ```
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://api.example.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  ```

  Replace the API address. With Sentry, also add the origin of your DSN to `connect-src`.

## Sessions

The access token lives in memory only. After a reload, or when it expires, the refresh cookie provides a new one.
Signing out ends every session of that account. If the server cannot confirm a sign-out, the panel says so and tries
again on the next load instead of signing back in.

## Checks

```sh
npm run lint
npm run typecheck
npm run coverage   # all tests; requires 100% coverage
npm run build
```

### End-to-end tests

These run the production build in Chromium against the real backend, with a throw-away database and made-up accounts:

```sh
# In apps/api (needs Docker). Restart the sandbox before every run: it resets data and rate limits.
npm run db:generate
npm run test:db
PORT=3100 npm run sandbox

# In apps/admin. The backend accepts one origin only. If port 5173 is taken, start the sandbox with
# ADMIN_FRONTEND_URL=http://localhost:5373 and the tests with E2E_PORT=5373.
npx playwright install chromium   # once
npm run e2e
```

The sandbox is also a safe way to try or demonstrate the panel: `VITE_API_BASE_URL=http://localhost:3100 npm run dev`.
It prints the accounts and the authenticator secret.

### Contract with the backend

The tests compare the requests of the panel with [packages/contracts](../../packages/contracts/README.md).
