/**
 * The real API (routes, validation, services, PostgreSQL) on ECO_API_PORT, with simulated Stripe,
 * App Store, Google Play, social login, SMS and e-mail. Tests steer the providers through the
 * control port, the way a customer, a bank or a store would change things from outside.
 *
 * Runs inside apps/api (its tsx, its node_modules) and reuses the test
 * helpers of the API. It never touches a development database: see testDatabase.ts there.
 */
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';

const { apps, ports, urls } = require('../lib/config.js');
const api = (file: string) => require(path.join(apps.api, 'src', file));

process.env.JEST_WORKER_ID = `ecosystem_${ports.api}`;
if (process.env.ECO_VERBOSE) process.env.TEST_VERBOSE = '1';
const output = console.log.bind(console);
api('__tests__/integration/env.ts');
Object.assign(process.env, {
  FRONTEND_URL: urls.web,
  ADMIN_FRONTEND_URL: urls.admin,
  BACKEND_URL: urls.api,
  // Every test uses its own X-Forwarded-For, so that tests do not share per-address limits.
  TRUST_PROXY: 'true',
  TURNSTILE_SITE_KEY: 'eco-site-key',
});

const { state, default: FakeStripe, signedEvent } = api('__tests__/integration/fakeStripe.ts');
const PASSWORD = 'ecosystem-password';
const DAY = 86_400_000;
const seconds = () => Math.floor(Date.now() / 1000);

if (process.env.ECO_BILLING_FREE === '1') {
  process.env.API_BILLING_ENABLED = 'false';
  for (const key of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'APPLE_APP_BUNDLE_ID', 'GOOGLE_PLAY_PACKAGE_NAME']) {
    delete process.env[key];
  }
}

// ------------------------------------------------------------------ Stripe
// Behaviour depends on the card, as with Stripe's test cards, so tests can run in parallel.
const cardError = () => Object.assign(new Error('Your card was declined.'), { type: 'StripeCardError', code: 'card_declined', statusCode: 402 });
const outages = new Set<string>(); // customers for whom Stripe is "down"
const defaultCard = new Map<string, string>();
const invoiceOf = new Map<string, string>(); // payment intent -> invoice
let sequence = 0;
const nextId = (prefix: string) => `${prefix}_eco${++sequence}`;

function assertUp(customer: unknown) {
  if (outages.has(String(customer))) throw Object.assign(new Error('Stripe is unavailable'), { type: 'StripeConnectionError' });
}

function openInvoice(amount: number, status: string) {
  const id = nextId('in');
  const paymentIntent = nextId('pi');
  invoiceOf.set(paymentIntent, id);
  return {
    id, status, currency: 'usd', amount_due: amount, amount_paid: status === 'paid' ? amount : 0,
    confirmation_secret: { client_secret: `${paymentIntent}_secret_eco` },
    payments: { data: [{ status: status === 'paid' ? 'paid' : 'open', payment: { type: 'payment_intent', payment_intent: paymentIntent } }] },
  };
}

class Stripe extends FakeStripe {
  setupIntents = { create: async () => { const id = nextId('seti'); return { id, client_secret: `${id}_secret_eco` }; } };
  invoices = {
    list: async ({ customer }: any) => ({
      data: [...state.subs.values()].filter((s: any) => s.customer === customer).map((s: any) => ({
        id: s.latest_invoice.id, number: s.latest_invoice.id, status: s.latest_invoice.status, currency: 'usd',
        total: s.latest_invoice.amount_due, amount_paid: s.latest_invoice.amount_paid, created: s.start_date,
      })),
    }),
  };
  invoicePayments = {
    list: async ({ payment }: any) => {
      const invoice = invoiceOf.get(payment.payment_intent);
      return { data: invoice ? [{ invoice }] : [] };
    },
  };

  constructor() {
    super();
    const base: any = { customers: (this as any).customers, intents: (this as any).paymentIntents, subs: (this as any).subscriptions };
    (this as any).customers = {
      ...base.customers,
      update: async (id: string, p: any) => {
        const card = p.invoice_settings?.default_payment_method;
        if (card) defaultCard.set(id, card);
        return base.customers.update(id, p);
      },
    };
    (this as any).paymentIntents = {
      ...base.intents,
      create: async (p: any, o: any) => {
        assertUp(p.customer);
        if (p.payment_method?.includes('declined')) throw cardError();
        const intent = await base.intents.create(p, o);
        if (!intent.isSetUp) {
          intent.isSetUp = true;
          intent.client_secret = `${intent.id}_secret_eco`;
          intent.status = p.payment_method?.includes('3ds') ? 'requires_action' : p.payment_method?.includes('slow') ? 'processing' : 'succeeded';
        }
        return { ...intent };
      },
    };
    (this as any).subscriptions = {
      ...base.subs,
      // The API asks for `default_incomplete`: the first invoice stays open until the customer's
      // browser or phone confirms it, also for cards that need no 3-D Secure.
      create: async (p: any, o: any) => {
        assertUp(p.customer);
        const subscription = await base.subs.create(p, o);
        if (!subscription.isSetUp) {
          Object.assign(subscription, { isSetUp: true, status: 'incomplete', latest_invoice: openInvoice(999, 'open') });
          subscription.items.data[0].id = nextId('si');
        }
        return { ...subscription };
      },
      update: async (id: string, p: any) => {
        const subscription = state.subs.get(id);
        assertUp(subscription?.customer);
        const { items, ...rest } = p;
        if (items) {
          if (p.default_payment_method?.includes('declined')) throw cardError();
          subscription.items.data[0].price = { id: items[0].price };
          subscription.latest_invoice = openInvoice(9999, 'paid');
        }
        return { ...Object.assign(subscription, rest) };
      },
      list: (p: any) => { assertUp(p.customer); return base.subs.list(p); },
      cancel: async (id: string) => { assertUp(state.subs.get(id)?.customer); return base.subs.cancel(id); },
    };
  }
}

const deliver = async (type: string, object: unknown, over = {}) => {
  const { payload, header } = signedEvent(type, object, over);
  const response = await fetch(`${urls.api}/api/webhooks/stripe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': header }, body: payload,
  });
  return response.status;
};

const subscriptionEvent = (subscription: any) => deliver('customer.subscription.updated', { ...subscription });
const invoiceEvent = (type: string, subscription: any) => deliver(type, {
  ...subscription.latest_invoice, object: 'invoice', customer: subscription.customer,
  parent: { subscription_details: { subscription: subscription.id } }, lines: { data: [] },
});

/** What Stripe does after the customer confirmed a payment in the browser or on the phone. */
async function confirmPayment({ clientSecret, card, silent }: any) {
  const id = clientSecret.split('_secret_')[0];
  if (card?.includes('declined')) return { error: { message: 'Your card was declined.', payment_intent: { status: 'requires_payment_method' } } };

  const intent = state.pis.get(id);
  if (intent) {
    intent.status = 'succeeded';
    if (!silent) await deliver('payment_intent.succeeded', { ...intent, object: 'payment_intent' });
    return { paymentIntent: { id, status: 'succeeded' } };
  }
  const subscription = [...state.subs.values()].find((s: any) => s.latest_invoice?.confirmation_secret?.client_secret === clientSecret) as any;
  if (!subscription) throw new Error(`Unknown client secret ${clientSecret}`);
  if (subscription.status === 'canceled') return { error: { message: 'This payment was canceled.' } };
  subscription.status = 'active';
  Object.assign(subscription.latest_invoice, { status: 'paid', amount_paid: subscription.latest_invoice.amount_due });
  subscription.latest_invoice.payments.data[0].status = 'paid';
  if (!silent) {
    await subscriptionEvent(subscription);
    await invoiceEvent('invoice.paid', subscription);
  }
  return { paymentIntent: { id, status: 'succeeded' } };
}

// ------------------------------------------------------------------ Stores, sign-in, messages
const appleTransactions = new Map<string, any>();
const googleReceipts = new Map<string, any>();
const emails: any[] = [];

function simulateServices() {
  const { TwilioService } = api('services/twilioService.ts');
  TwilioService.prototype.sendVerificationCode = async () => ({ success: true, message: 'sent', expiresAt: new Date(Date.now() + 600_000).toISOString() });
  TwilioService.prototype.verifyCode = async (_phone: string, code: string) => ({ success: code === '123456', message: code === '123456' ? 'ok' : 'Invalid verification code' });

  api('services/emailService.ts').EmailService.prototype.sendEmail = async (mail: any) => { emails.push(mail); };

  // A social token is "<provider>:<e-mail>". For Apple the hash of the nonce is part of it, as in Apple's real token.
  const identity = (token: string, provider: string) => {
    const [name, email, hash] = token.split('|');
    return name === provider && email ? { [`${provider}Id`]: `${provider}-${email}`, email, emailVerified: true, name: 'Social User', hash } : null;
  };
  api('services/googleAuthService.ts').GoogleAuthService.prototype.validateToken = async (token: string) => identity(token, 'google');
  api('services/appleAuthService.ts').AppleAuthService.prototype.validateToken = async (token: string, _name: string, nonce: string) => {
    const found = identity(token, 'apple');
    const expected = require('node:crypto').createHash('sha256').update(nonce ?? '').digest('hex');
    return found && found.hash === expected ? found : null;
  };

  const unknown = { status: 'error', message: 'The store does not answer' };
  const { AppleTransactionValidator } = api('services/apple/appleTransactionValidator.ts');
  const validate = async ({ transactionId }: any) => {
    const found = appleTransactions.get(transactionId);
    return found ? { ...found, startDate: found.startDate && new Date(found.startDate), expiresDate: found.expiresDate && new Date(found.expiresDate) } : unknown;
  };
  AppleTransactionValidator.prototype.validateSubscription = validate;
  AppleTransactionValidator.prototype.validateOneTimePurchase = validate;

  const google = api('services/iapSubscriptionService.ts').IapSubscriptionService.prototype;
  google.isGoogleSingleQuantityProduct = async () => true;
  google.verifyGoogleReceipt = async (_app: string, _product: string, token: string) => googleReceipts.get(token) ?? { error: true, message: 'The store does not answer' };
  google.finalizeGoogleProductPurchase = async () => ({ acknowledged: true, consumed: true });
}

// ------------------------------------------------------------------ Control port
function controls(helpers: any): Record<string, (body: any) => Promise<unknown>> {
  const { prisma, makeAdmin, makeUser, TOTP_SECRET, uuid } = helpers;
  const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const customerOf = async (userId: string) => (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).stripeCustomerId;
  const liveSubscription = async (userId: string) => {
    const customer = await customerOf(userId);
    return [...state.subs.values()].filter((s: any) => s.customer === customer).at(-1) as any;
  };

  return {
    'reset-emails': async () => { emails.length = 0; },
    emails: async ({ to }) => emails.filter((mail) => mail.to === to),
    admin: async ({ role }) => {
      const email = `${role.toLowerCase()}-${unique()}@example.com`;
      const admin = await makeAdmin(role, { name: role, email }, PASSWORD);
      return { id: admin.id, email, password: PASSWORD, secret: TOTP_SECRET };
    },
    customer: async ({ card = 'pm_ok', name = 'Customer' }) => {
      const key = unique();
      const customer = `cus_${key}`;
      const email = `customer-${key}@example.com`;
      const user = await makeUser({ name, email, stripeCustomerId: customer }, PASSWORD);
      const cardId = `${card}_${key}`;
      state.pms.set(cardId, customer);
      state.defaults.set(customer, cardId);
      await prisma.paymentMethod.create({ data: { userId: user.id, type: 'CARD', stripePaymentMethodId: cardId, isDefault: true, last4: '4242', brand: 'visa' } });
      return { id: user.id, email, password: PASSWORD, card: cardId };
    },
    'stripe/confirm': confirmPayment,
    'stripe/outage': async ({ userId, on }) => { const id = await customerOf(userId); if (on) outages.add(id); else outages.delete(id); },
    'stripe/state': async ({ userId }) => {
      const customer = await customerOf(userId);
      return {
        payments: [...state.pis.values()].filter((p: any) => p.customer === customer).map((p: any) => ({ id: p.id, status: p.status, amount: p.amount })),
        subscriptions: [...state.subs.values()].filter((s: any) => s.customer === customer)
          .map((s: any) => ({ id: s.id, status: s.status, price: s.items.data[0].price.id, cancelAtPeriodEnd: s.cancel_at_period_end })),
      };
    },
    /** Money goes back. `partial` refunds part of it, `dispute` is a chargeback with that result. */
    'stripe/refund': async ({ userId, partial, dispute }) => {
      const customer = await customerOf(userId);
      const subscription = await liveSubscription(userId);
      const intent = [...state.pis.values()].filter((p: any) => p.customer === customer).at(-1) as any;
      const paymentIntent = intent?.id ?? subscription.latest_invoice.payments.data[0].payment.payment_intent;
      const amount = intent?.amount ?? subscription.latest_invoice.amount_due;
      return dispute
        ? deliver('charge.dispute.closed', { id: nextId('dp'), object: 'dispute', status: dispute, payment_intent: paymentIntent, amount })
        : deliver('charge.refunded', { id: nextId('ch'), object: 'charge', payment_intent: paymentIntent, amount, amount_refunded: partial ?? amount, refunded: !partial });
    },
    /** Renewal, failed renewal or end, as Stripe reports it. `late` replays an outdated state. */
    'stripe/subscription': async ({ userId, event, daysPastDue = 0 }) => {
      const subscription = await liveSubscription(userId);
      const item = subscription.items.data[0];
      const outdated = { ...subscription };
      if (event === 'renewed') {
        Object.assign(item, { current_period_start: item.current_period_end, current_period_end: item.current_period_end + 30 * 86_400 });
        Object.assign(subscription, { status: 'active', latest_invoice: openInvoice(999, 'paid') });
        return [await subscriptionEvent(subscription), await invoiceEvent('invoice.paid', subscription)];
      }
      if (event === 'payment-failed') {
        Object.assign(item, { current_period_start: seconds() - daysPastDue * 86_400, current_period_end: seconds() + 30 * 86_400 });
        Object.assign(subscription, { status: 'past_due', latest_invoice: openInvoice(999, 'open') });
        return [await subscriptionEvent(subscription), await invoiceEvent('invoice.payment_failed', subscription)];
      }
      if (event === 'ended') {
        subscription.status = 'canceled';
        const ended = await deliver('customer.subscription.deleted', { ...subscription });
        return [ended, await deliver('customer.subscription.updated', outdated, { created: seconds() - 60 })];
      }
      throw new Error(`Unknown event ${event}`);
    },
    'store/apple': async ({ transactionId, ...result }) => { appleTransactions.set(transactionId, { status: 'valid', originalTransactionId: transactionId, transactionId, ...result }); },
    'store/google': async ({ token, userId, days = 30, kind = 'subscription', ...over }) => {
      googleReceipts.set(token, kind === 'subscription'
        ? { kind: 'androidpublisher#subscriptionPurchase', obfuscatedExternalAccountId: userId, orderId: `GPA.${token}`, paymentState: 1,
            startTimeMillis: String(Date.now()), expiryTimeMillis: String(Date.now() + days * DAY), ...over }
        : { kind: 'androidpublisher#productPurchase', obfuscatedExternalAccountId: userId, orderId: `GPA.${token}`, purchaseState: 0, consumptionState: 0, acknowledgementState: 1, ...over });
    },
    'store/google-notify': async (data) => {
      const { GoogleWebhookHandler } = api('services/webhookHandlers/googleWebhookHandlers.ts');
      return new GoogleWebhookHandler().handleNotification({ packageName: 'com.audit.app', ...data }, uuid());
    },
    'store/apple-notify': async ({ type, subtype, transaction, renewal }) => {
      const response = await fetch(`${urls.api}/api/webhooks/apple`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(helpers.appleNotification(type, subtype, transaction, renewal)),
      });
      return response.status;
    },
    /** Lets the paid period known to the API end now. Stripe keeps its own period. */
    'time/expire': async ({ userId }) => prisma.subscription.updateMany({ where: { userId }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } }),
  };
}

function startControlPort(helpers: any) {
  const operations = controls(helpers);
  return http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const operation = operations[(req.url ?? '').slice(1)];
    try {
      if (!operation) throw new Error(`Unknown operation ${req.url}`);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify((await operation(raw ? JSON.parse(raw) : {})) ?? null));
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String((error as Error).stack) }));
    }
  }).listen(ports.control, '127.0.0.1');
}

async function main() {
  const { connectToTestServer, getWorkerDatabase, migrate, recreateDatabase } = api('__tests__/integration/testDatabase.ts');
  const database = getWorkerDatabase(process.env.JEST_WORKER_ID!);
  const server = await connectToTestServer();
  await recreateDatabase(server, database).finally(() => server.end());
  migrate(database);

  const stripePath = require.resolve('stripe', { paths: [apps.api] });
  require.cache[stripePath]!.exports = Object.assign(Stripe, { default: Stripe });
  simulateServices();
  const helpers = api('__tests__/integration/helpers.ts');
  await helpers.reset();
  await api('scripts/seedFAQs.ts').seedFAQs();

  await once(startControlPort(helpers), 'listening');
  const apiServer = api('index.ts').createApp().listen(ports.api, '127.0.0.1');
  await once(apiServer, 'listening');
  output(`Ecosystem API on ${urls.api}, control on ${urls.control}`);
}

main().catch((error) => {
  process.stderr.write(`Ecosystem backend failed: ${error?.stack ?? error}\n`);
  process.exit(1);
});
