# Deployment

## Order

1. Back up the database ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)).
2. `npm ci -w apps/api && npm run build -w apps/api` in the root folder (needs no database). The other commands on this
   page run in `apps/api`.
3. `npm run db:deploy` with the production `DATABASE_URL`. The build does not run migrations, so add this step
   if your host only runs build and start.
4. `npm start`. Startup fails and lists every problem when the configuration is unsafe.
5. Health checks: `/health/live` for restarts, `/health` for traffic (503 when the database is unreachable).

The process needs up to 25 seconds to finish running requests after `SIGTERM`.

## Required in production

`NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL`, three different random secrets (`JWT_SECRET`,
`REFRESH_TOKEN_SECRET`, `ADMIN_MFA_ENCRYPTION_KEY`), and https addresses in `FRONTEND_URL`, `ADMIN_FRONTEND_URL` and
`BACKEND_URL`. Depending on use: `STRIPE_WEBHOOK_SECRET`, `TURNSTILE_*` with Twilio, `APPLE_ROOT_CA_PEM` and
`APPLE_APP_STORE_APP_ID` with App Store purchases.

- **`TRUST_PROXY`**: the number of proxies in front of the API (often `1`). Wrong values make all visitors share one
  rate limit, or let them forge their address.
- **Session cookies**: `SameSite=Strict`, so the web app, the admin app and the API need the same registrable domain, for
  example `app.example.com`, `admin.example.com` and `api.example.com`.
- **Nightly job**: `node dist/scripts/reconcileBilling.js 7`. Exit code 1 means something could not be repaired.
- Events go to PostHog only when `POSTHOG_API_KEY` is set, and only for users whose stored choice allows it.

## Running it

- **Logs** are one JSON object per line in production: `time`, `level`, `requestId`, `message`, `details`. The same
  ID is in the `X-Request-Id` answer header and in Sentry (`request_id`), so a customer's report leads to the log
  lines. An ID sent by a proxy is continued.
- **Database connections.** Reserve up to `DATABASE_POOL_MAX + DATABASE_STRIPE_POOL_MAX` connections per API
  process. Both pools connect to the same PostgreSQL database. The defaults are 10 general and 2 Stripe connections.
  For a 10-connection budget per process, set the limits to 8 and 2. Multiply by peak replica count, including
  rollout overlap, and leave room for migrations, jobs, other clients and PostgreSQL's reserved connections.
  The default connection wait is 10 seconds and the default statement timeout is 30 seconds. Monitor both pools
  under provider latency in staging. [Stripe pool behavior](../../../docs/ACCOUNT_OPERATIONAL_INVARIANTS.md#stripe-connection-pool)
- **Webhooks** answer 400 when an event is refused and 503 when a genuine one could not be processed. Alert on 503;
  the provider repeats the event.
- **Several processes** are fine: limits and used Apple nonces are in Redis, webhook events are claimed in the
  database. Exceptions: the general limit of `/api` counts per process.
- **Growth**: `ProcessedWebhookEvent` and `EmailVerification` are never cleaned up. Rows older than 90 days can go:
  no provider repeats an event for that long.

## Database changes and billing reconciliation

For a fresh deployment, apply all checked-in migrations with `npm run db:deploy`. Rehearse future migrations or data imports on a restricted copy of the target backup before applying them to a populated database. See [backup and recovery](BACKUP_AND_RECOVERY.md).

Review provider mappings and terms before enabling Stripe. Confirm the database and Stripe account before running `npm run billing:reconcile -w apps/api` for an approved lookback. Reconciliation can cancel renewal after a confirmed full refund of the current funded period. See the [billing reconciliation guide](../../../docs/BILLING_INVARIANTS.md#historical-reconciliation).

## Rotating credentials

A key that was ever committed, or shared by e-mail or chat, counts as known: deleting the file does not take it out of the
history or out of other clones. Then replace it:

- [ ] Firebase / Google Cloud: create a new key for the service account, deploy it, then delete the old key. Look
      through the audit log for use you do not recognise.
- [ ] If the same account was used for Google Play or Pub/Sub, check its access there, and prefer one account per
      purpose with only the roles it needs.
- [ ] New `JWT_SECRET` and `REFRESH_TOKEN_SECRET` if the example values were ever used. Everybody signs in again.
- [ ] Other keys: Stripe, Twilio, Mailgun, LiveKit, PubNub, Turnstile.
