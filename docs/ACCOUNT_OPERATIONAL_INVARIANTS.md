# Account, privacy and operational invariants

Account writes recheck the active account and session before changing profile, identity, consent, push or support data. Staff writes also check the current role and audit the previous values under lock. PostgreSQL enforces account and device constraints.

## Account integrity and attribution

The database allows only one active owner for each device token and push type. A registration moves ownership to the signed-in account. Register different push types separately and keep the sign-out and deletion cleanup in place. A verified email requires a nonblank address.

The API applies the account's stored consent to attribution. Analytics covers visitor and session identifiers, sanitized landing and referrer paths, and campaign context. Marketing covers ad-click and AppsFlyer identifiers. Account deletion clears local attribution. Restrict access to accounting and support identifiers retained for refunds, disputes and other operational obligations.

Platform exports and backups have their own retention. Previously exported events, profiles and identity aliases require a provider-side erasure process. Repeat the check after in-flight deliveries settle.

## Support delivery

Set a working Mailgun API key and domain and an explicit, monitored `ADMIN_EMAIL` mailbox. Use the existing ticket ID to retrieve and action the durable record with authorized database access or the project's support tooling. While delivery is off, the worker leaves attempts and due dates alone. When the service starts with delivery enabled, it sends previously pending tickets that are due through the same claims and backoff. Tickets already marked sent or terminally failed stay in those states. Review terminal tickets manually before explicitly scheduling another attempt. The standard worker poll is 30 seconds.

Provider acceptance and recording the local sent marker cannot share a transaction. The existing claim and support reference let operators recognize duplicates if a worker fails after provider acceptance. The poller waits for its in-flight delivery on normal shutdown.

## Public billing compatibility

The customer clients read catalog IDs and mappings, pricing, ownership, fulfillment state and accepted offer details. The mobile contract includes subscription ownership, creation dates and provider identity fields used in billing and restore flows. Google purchase receipts, attribution, provider synchronization timestamps, dispute bookkeeping and other internal columns are excluded from customer purchase responses. The App Store and Play sync outcome still returns the exact submitted references required to acknowledge or finish purchases. Product metadata is a deliberately public catalog extension, so keep private data out of it.

Offset pagination is deterministic on a fixed result set. Concurrent insertions or deletions between page requests can still shift offsets. Provider-side changes observed during another successful card projection may be applied on a subsequent read. Google purchase finalization can still occupy an API database connection while awaiting the provider.

## Stripe connection pool

First-time customer provisioning and replacement take the payment account lock and recheck the session before creating an external customer. A second request uses the customer ID the first request committed. The initial operation reuses its Stripe idempotency key across checkout and card setup. Replacing a missing customer uses a key scoped to the replaced ID. A retry after a failed local commit reuses the Stripe customer for the same request parameters.

Stripe customer provisioning, card writes, and subscription reversal transactions run on a separate connection pool against the same PostgreSQL database. The locks still coordinate across API instances. Card reconciliation reads Stripe before beginning a short API database transaction and skips the projection if the account row is busy. The next read can reconcile the projection once the write completes. Operations that modify the same account still serialize on its row lock.

Set `DATABASE_STRIPE_POOL_MAX` to size the Stripe pool. The default is two connections per API process, in addition to the general `DATABASE_POOL_MAX` limit. Budget for both limits across replicas, background workers, and other database clients. To retain a ten-connection budget per process, configure eight general and two Stripe connections.
