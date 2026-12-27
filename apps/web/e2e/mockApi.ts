import type { Page } from '@playwright/test';

/**
 * The API as the browser sees it. The app under test is the real production build;
 * only the network is replaced, so these tests need no backend and no Stripe account.
 */
const user = {
  id: 'user-1',
  email: 'jane@example.com',
  phoneNumber: null,
  name: 'Jane Developer',
  profilePhotoUrl: null,
  appleId: null,
  googleId: null,
  facebookId: null,
  bio: 'Builder',
  birthdate: '1990-04-12T00:00:00.000Z',
  emailVerified: true,
  hasPassword: true,
};

const plan = {
  id: 'sub.monthly',
  name: 'Monthly Pro',
  description: 'Everything, billed monthly.',
  priceCents: 999,
  currency: 'USD',
  interval: 'MONTH',
  stripePriceId: 'price_monthly',
  appleProductId: null,
  googleProductId: null,
};

const product = {
  id: 'credits.100',
  name: '100 credits',
  description: 'Credits for one-off jobs.',
  priceCents: 500,
  currency: 'USD',
  isConsumable: true,
  value: 100,
  stripeProductId: 'prod_credits',
  appleProductId: null,
  googleProductId: null,
};

const card = {
  id: 'card-1',
  userId: user.id,
  type: 'CARD',
  provider: 'STRIPE',
  stripePaymentMethodId: 'pm_1',
  last4: '4242',
  expMonth: 1,
  expYear: 2032,
  brand: 'visa',
  isDefault: true,
};

const subscription = {
  id: 'subscription-1',
  status: 'ACTIVE',
  provider: 'STRIPE',
  currentPeriodStart: '2026-01-01T00:00:00.000Z',
  currentPeriodEnd: '2026-02-01T00:00:00.000Z',
  canceledAt: null,
  isEntitled: true,
  plan,
};

type Reply = { status?: number; body?: unknown };
type Handler = Reply | ((request: { body: Record<string, unknown>; token: string | null }) => Reply);

export class MockApi {
  readonly calls: Array<{ key: string; body: Record<string, unknown> }> = [];

  private handlers: Record<string, Handler> = {
    'GET /api/users/me': { body: user },
    'POST /api/auth/login': { body: { user, access: 'access-1' } },
    'POST /api/auth/register': { body: { user, access: 'access-1', isNewUser: true } },
    'POST /api/auth/refresh': { body: { access: 'access-1' } },
    'POST /api/auth/logout': { status: 204 },
    'POST /api/auth/password-reset': { body: { message: 'Sent' } },
    'POST /api/users/attribution': { body: { attribution: null } },
    'GET /api/users/credits': { body: { credits: 10 } },
    'GET /api/users/premium-pack': { body: { hasPremiumPack: false } },
    'GET /api/users/purchases': { body: [] },
    'GET /api/products': { body: [product] },
    'GET /api/payments/payment-methods': { body: [card] },
    'GET /api/payments/invoices': { body: [] },
    'GET /api/subscriptions/plans': { body: [plan] },
    'GET /api/subscriptions/user-subscriptions': { body: [] },
    'GET /api/settings/faqs': {
      body: [{ id: 'faq-1', question: 'How do I cancel?', answer: 'Open billing.', category: 'Billing', sortOrder: 1, isActive: true }],
    },
    'PUT /api/settings/profile': { body: {} },
  };

  on(key: string, handler: Handler) {
    this.handlers[key] = handler;
  }

  count(key: string) {
    return this.calls.filter((call) => call.key === key).length;
  }

  bodyOf(key: string) {
    return this.calls.find((call) => call.key === key)?.body;
  }

  async install(page: Page) {
    await page.route(({ hostname, pathname }) => hostname === 'localhost' && pathname.startsWith('/api/'), async (route) => {
      const request = route.request();
      const key = `${request.method()} ${new URL(request.url()).pathname}`;
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      this.calls.push({ key, body });

      const token = (await request.headerValue('authorization'))?.replace('Bearer ', '') ?? null;
      const handler = this.handlers[key] ?? { status: 404, body: { error: `No mock for ${key}` } };
      const reply = typeof handler === 'function' ? handler({ body, token }) : handler;
      const status = reply.status ?? 200;

      await route.fulfill(status === 204 ? { status } : { status, json: reply.body });
    });

    await page.route('https://js.stripe.com/**', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: STRIPE_STUB }),
    );
  }

  /** Buying needs a bank confirmation (3-D Secure), and the server has the last word. */
  acceptPayments() {
    this.on('POST /api/products/purchase-with-stripe', {
      body: {
        purchase: { id: 'purchase-1', status: 'PENDING' },
        paymentIntentStatus: 'requires_action',
        paymentIntentClientSecret: 'pi_secret',
      },
    });
    this.on('POST /api/products/finalize-stripe-purchase', () => {
      this.on('GET /api/users/credits', { body: { credits: 110 } });
      return { body: { purchase: { id: 'purchase-1', status: 'SUCCEEDED' }, paymentIntentStatus: 'succeeded' } };
    });
    this.on('POST /api/subscriptions/create-stripe-subscription', () => {
      this.on('GET /api/subscriptions/user-subscriptions', { body: [subscription] });
      return { body: { subscription, paymentIntentStatus: 'succeeded', subscriptionAction: 'created' } };
    });
  }
}

/** Just enough of Stripe.js for the card field to mount and a payment to be confirmed. */
const STRIPE_STUB = `
  window.Stripe = function Stripe() {
    const element = {
      mount(node) { node.textContent = 'Card number'; },
      on() { return element; }, off() { return element; }, once() { return element; },
      update() {}, unmount() {}, destroy() {}, clear() {},
    };
    return {
      elements: () => ({ create: () => element, getElement: () => element, update() {} }),
      createToken: async () => ({}),
      createPaymentMethod: async () => ({}),
      confirmCardPayment: async () => ({ paymentIntent: { status: 'succeeded' } }),
      confirmCardSetup: async () => ({ setupIntent: { payment_method: 'pm_1' } }),
      registerAppInfo() {}, _registerWrapper() {},
    };
  };
`;

/** Starts the page with a session already in the browser, as after an earlier visit. */
export async function signedIn(page: Page) {
  await page.addInitScript(
    (sessionUser) => {
      if (!sessionStorage.getItem('e2e.seeded')) {
        sessionStorage.setItem('e2e.seeded', 'yes');
        localStorage.setItem(
          'template-react-app.session',
          JSON.stringify({ id: 'session-1', user: sessionUser }),
        );
      }
    },
    user,
  );
}
