# Backup and recovery

Everything that matters is in PostgreSQL. Redis holds counters and used nonces and needs no backup. Profile photos
are in Firebase Storage. Keep the secrets in a secret manager: without `ADMIN_MFA_ENCRYPTION_KEY` every admin has to
set up MFA again, even with a perfect database backup.

## What to set up

- **Point-in-time recovery** at your database host, kept for at least 7 days. It limits the loss to minutes.
- **A daily dump** in another account or at another provider, encrypted, kept for 30 days. It protects from losing
  the host or its account.
- **A restore test** every few months. A backup nobody has restored is a hope.

```bash
pg_dump --format=custom --no-owner --no-privileges --file=app.dump "$DATABASE_URL"
```

Use a `pg_dump` at least as new as the server. The dump contains personal data: treat it like the database, and
delete it on schedule.

## Before a migration

Migrations only go forward. Take a dump, run `npm run db:deploy`, check `/health`. If a migration fails, Prisma stops
and marks it; fix the cause, then `npx prisma migrate resolve --rolled-back <name>` and deploy again. If the new
version does not work although the migration did, deploy the old code when the change was additive. Otherwise restore.

## Restoring

1. Stop the API, so that nothing is written and no webhook is answered. Providers repeat events for hours or days.
2. Restore into a **new, empty** database. Keep the damaged one.

   ```bash
   createdb app_restored
   pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$NEW_DATABASE_URL" app.dump
   ```
3. `DATABASE_URL="$NEW_DATABASE_URL" npx prisma migrate status` must say that the schema is up to date, or list the
   migrations that `npm run db:deploy` still has to run.
4. Compare the number of users, subscriptions and purchases with what you expect.
5. Do the next section, then start the API with the new address.

## After restoring an older state

The world went on after the backup. In this order:

- [ ] **Change `JWT_SECRET` and `REFRESH_TOKEN_SECRET`.** The restored `tokenVersion` values make sessions valid again
      that were ended after the backup, by a logout, a password change or a block. Everybody signs in again.
- [ ] **Repeat account deletions and blocks** made after the backup. Keep a list of them outside the database: the
      deleted people are back in the restored one.
- [ ] **Repair billing**: `npm run billing:reconcile -- <days since the backup, plus one>`. It reads the state from the
      providers and adds Stripe subscriptions and payments that are missing. App Store and Google Play purchases made
      in the gap come back when the customer restores purchases in the app. Exit code 1 means that something needs a
      person.
- [ ] Purchases made in the gap by accounts that were also created in the gap cannot be matched. Find them in Stripe
      by date and refund or recreate them.
- [ ] Credits spent in the gap are back, and grants by admins in the gap are lost. Decide per case.

The steps for dump, restore and `migrate status` were run against PostgreSQL 16 with the seeded schema in December
2026. Restoring a production-sized database was not.

## Targets

With point-in-time recovery: at most 5 minutes of data lost, back within an hour. With the daily dump only: up to
24 hours lost. These are starting points; measure yours in a restore test.
