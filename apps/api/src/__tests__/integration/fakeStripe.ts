// In-memory Stripe with Stripe-like idempotency keys. No network.
// Outside Jest (sandbox.ts) the real module is loaded before this one replaces it.
const Actual: any = typeof jest === 'undefined' ? require('stripe') : jest.requireActual('stripe');
const Real = Actual.default ?? Actual;
export const state: any = {};
let seq = 0;
const id = (p: string) => `${p}_${++seq}`;
export function resetStripe() {
  Object.assign(state, { calls: [], defaults: new Map(), onCustomerCreate: null, onCustomerDefault: null, onCustomerRead: null, onAttach: null, idem: new Map(), subs: new Map(), pis: new Map(), pms: new Map(), prices: new Map([
    ['price_sub.monthly', { id: 'price_sub.monthly', active: true, unit_amount: 999, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } }],
    ['price_sub.annual', { id: 'price_sub.annual', active: true, unit_amount: 9999, currency: 'usd', recurring: { interval: 'year', interval_count: 1 } }],
  ]), invoices: new Map(), canceled: [], onSubscriptionCreated: null, piStatus: 'succeeded', basil: true });
}
resetStripe();
export const nowS = () => Math.floor(Date.now() / 1000);
export function makeSub(over: any = {}) {
  const sid = over.id ?? id('sub');
  const s = { id: sid, object: 'subscription', status: 'active', cancel_at_period_end: false, metadata: {}, start_date: nowS(),
    items: { data: [{ price: { id: 'price_sub.monthly' }, current_period_start: nowS(), current_period_end: nowS() + 30 * 86400 }] },
    // Invoice shape from API 2025-03-31.basil onwards: payment_intent / paid no longer exist.
    latest_invoice: { id: id('in'), status: 'paid', amount_due: 999, amount_paid: 999, currency: 'usd', confirmation_secret: { client_secret: 'pi_x_secret_y' } }, ...over };
  state.subs.set(sid, s); return s;
}
async function idem(key: string | undefined, fn: () => any) {
  if (key && state.idem.has(key)) return state.idem.get(key);
  const r = await fn(); if (key) state.idem.set(key, r); return r;
}
export default class FakeStripe {
  static webhooks = Real.webhooks;
  webhooks = new Real('sk_test_x').webhooks;
  customers = {
    create: (_p: any, o: any) => idem(o?.idempotencyKey, async () => {
      state.calls.push(['customers.create', o?.idempotencyKey]);
      await state.onCustomerCreate?.();
      return { id: id('cus') };
    }),
    retrieve: async (c: string, _params?: object, options?: { maxNetworkRetries?: number }) => {
      const snapshot = { id: c, invoice_settings: { default_payment_method: state.defaults.get(c) ?? null } };
      if (options?.maxNetworkRetries === 0) await state.onCustomerRead?.();
      return snapshot;
    },
    update: async (c: string, p: any) => {
      state.calls.push(['customers.update', c, p]);
      if (p.invoice_settings?.default_payment_method) {
        await state.onCustomerDefault?.(p.invoice_settings.default_payment_method);
        state.defaults.set(c, p.invoice_settings.default_payment_method);
      }
      return { id: c };
    },
  };
  setupIntents = {
    create: async (params: { customer: string }) => {
      state.calls.push(['setupIntents.create', params.customer]);
      const intentId = id('seti');
      return { id: intentId, client_secret: `${intentId}_secret_fixture` };
    },
  };
  paymentMethods = {
    retrieve: async (p: string) => ({ id: p, type: 'card', customer: state.pms.get(p) ?? null, card: { last4: '4242', brand: 'visa', exp_month: 1, exp_year: 2040 } }),
    attach: async (p: string, o: any) => { await state.onAttach?.(p); state.pms.set(p, o.customer); return { id: p }; }, detach: async (p: string) => {
      if (!state.pms.delete(p)) throw Object.assign(new Error('The payment method is not attached to a customer'), { type: 'StripeInvalidRequestError', statusCode: 400 });
      return { id: p };
    },
  };
  prices = {
    retrieve: async (id: string) => {
      const price = state.prices.get(id);
      if (!price) throw Object.assign(new Error('No such price'), { statusCode: 404 });
      return price;
    },
  };
  invoices = {
    list: ({ subscription }: { subscription: string }) => ({
      async *[Symbol.asyncIterator]() {
        yield* state.invoices.get(subscription) ?? [];
      },
    }),
  };
  subscriptions = {
    create: (p: any, o: any) => idem(o?.idempotencyKey, async () => {
      state.calls.push(['subscriptions.create', p, o]);
      const s = makeSub({ customer: p.customer, metadata: p.metadata ?? {}, items: { data: [{ price: { id: p.items[0].price }, current_period_start: nowS(), current_period_end: nowS() + 30 * 86400 }] } });
      const price = state.prices.get(p.items[0].price);
      if (price) {
        s.latest_invoice.amount_paid = price.unit_amount;
        s.latest_invoice.amount_due = price.unit_amount;
        s.latest_invoice.currency = price.currency;
      }
      if (state.onSubscriptionCreated) await state.onSubscriptionCreated(s);
      return s;
    }),
    retrieve: async (s: string) => { const x = state.subs.get(s); if (!x) throw Object.assign(new Error('No such subscription'), { statusCode: 404 }); return x; },
    update: async (s: string, p: any) => Object.assign(state.subs.get(s), p),
    list: ({ customer }: any) => ({ async *[Symbol.asyncIterator]() { for (const s of state.subs.values()) if (s.customer === customer && s.status !== 'canceled') yield s; } }),
    cancel: async (s: string) => { state.canceled.push(s); const x = state.subs.get(s); if (x) x.status = 'canceled'; return x; },
  };
  paymentIntents = {
    create: (p: any, o: any) => idem(o?.idempotencyKey, () => { const r = { id: id('pi'), status: state.piStatus, client_secret: 'cs', ...p }; state.pis.set(r.id, r); state.calls.push(['paymentIntents.create', p, o]); return r; }),
    retrieve: async (p: string) => state.pis.get(p),
    cancel: async (p: string) => { state.canceled.push(p); return Object.assign(state.pis.get(p), { status: 'canceled' }); },
    list: ({ customer }: any) => ({ async *[Symbol.asyncIterator]() { for (const p of state.pis.values()) if (p.customer === customer) yield p; } }),
  };
}
export function signedEvent(type: string, object: any, over: any = {}) {
  const payload = JSON.stringify({ id: id('evt') + '_' + Math.random(), object: 'event', type, created: nowS(), data: { object }, ...over });
  return { payload, header: Real.webhooks.generateTestHeaderString({ payload, secret: 'whsec_audit_fake' }) };
}
