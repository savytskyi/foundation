# Payments

The app starts purchases, and the API decides what they are worth. After every purchase the app sends the store's
transaction to the API, which checks it with Apple or Google. Access follows `isEntitled` on the subscription.

| Platform | Pays with |
|---|---|
| iOS, macOS | App Store. Apple requires it for digital goods |
| Android | Google Play, or Stripe if the product has no store id |
| Web | Stripe |

Products and plans come from the API's database. Each has an optional Apple, Google and Stripe id.

## Rules in the code

- **One attempt, one `requestId`** (`payment_request_ids.dart`). It is stored on the device and reused after a timeout, a
  restart or a server error, so that a retry cannot charge twice. Only success, a declined card or `REQUEST_ENDED` ends it.
- **A store purchase is finished only when the API has processed it**, or says it is void. Until then the store keeps it and
  the app sends it again at the next start or sign-in. Google refunds purchases nobody finishes within three days.
- **A purchase belongs to one account.** The app gives the store the user's id. After switching accounts, the new account gets
  "belongs to another account", not the purchase.
- **Never two subscriptions.** While one runs, the others are not offered; plans are changed where the subscription is billed.
- Cancelling a store subscription opens the store. Only the customer can do it there, so deleting an account also names the
  stores that keep charging.

## Stripe

`STRIPE_PUBLISHABLE_KEY` in `.env`, from the same account and mode as the API's secret key. Use test mode and
[test cards](https://docs.stripe.com/testing): `4242…` succeeds, `4000 0025 0000 3155` asks for 3-D Secure, `4000 0000 0000 9995`
is declined.

## App Store

1. App Store Connect: sign the Paid Apps agreement, create a subscription group with your plans, and the one-time products.
   The ids must be the ones in the API's catalogue (`sub.monthly`, `sub.annual`, `credits`, `premium_package`).
2. *Users and Access > Integrations > In-App Purchase*: create a key for the API.
3. App information: set the server notification URL to `https://<your API>/api/webhooks/apple`. Its keys and certificates are
   described in [apps/api/docs/PAYMENTS.md](../../api/docs/PAYMENTS.md).
4. Test with a sandbox tester on a **real device**. Renewals are fast: a month takes five minutes.

The app uses StoreKit 2. There is no shared secret.

## Google Play

1. Create the products in Play Console and upload a build to the internal testing track. Keep multi-quantity disabled
   for every one-time product and purchase option. Repeat purchases of a supported consumable use separate orders.
2. Link a service account that can read the purchase options and view and manage orders. The checkout API requires
   that it can verify single-quantity options before opening a one-time product's store sheet.
3. Set up real-time notifications through Pub/Sub, as described in the API's documentation.
4. Add your Google account under *Setup > License testing* and install from the testing track.

## Check before release

On real devices, with sandbox accounts:

- [ ] Buy, and buy a consumable twice
- [ ] Kill the app while the store is confirming; the purchase arrives after the restart
- [ ] Buy in airplane mode after confirming; it arrives once back online
- [ ] Ask to Buy (Apple) and slow test card (Google): pending first, then granted
- [ ] Restore on a second device, and on another account (refused)
- [ ] Cancel, expire, subscribe again
- [ ] Failed renewal: "payment failed", access until the end of the grace period
- [ ] Refund: access ends
- [ ] Stripe with 3-D Secure, and closing the app during it
