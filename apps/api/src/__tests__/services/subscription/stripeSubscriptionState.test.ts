import {
  getInvoiceClientSecret,
  getInvoicePaymentIntentId,
  getLatestInvoice,
  getPaymentGraceMs,
  getStripePriceId,
  resolveSubscriptionState,
} from '../../../services/subscription/stripeSubscriptionState';
import { isEntitledSubscription } from '../../../services/subscription/entitlement';

const DAY = 86_400;
const NOW = 1_800_000_000;
const now = new Date(NOW * 1000);
const date = (seconds: number) => new Date(seconds * 1000);
const subscription = (data: object = {}, item: object = {}) => ({
  id: 'sub_1',
  status: 'active',
  items: { data: [{ price: { id: 'price_1' }, current_period_start: NOW - DAY, current_period_end: NOW + 29 * DAY, ...item }] },
  ...data,
});
const resolve = (...args: Parameters<typeof subscription>) => resolveSubscriptionState(subscription(...args), now);

const originalGrace = process.env.STRIPE_PAST_DUE_GRACE_DAYS;
beforeEach(() => { delete process.env.STRIPE_PAST_DUE_GRACE_DAYS; });
afterAll(() => {
  if (originalGrace === undefined) delete process.env.STRIPE_PAST_DUE_GRACE_DAYS;
  else process.env.STRIPE_PAST_DUE_GRACE_DAYS = originalGrace;
});

describe('resolveSubscriptionState', () => {
  it.each([
    ['active', 'ACTIVE', true],
    ['trialing', 'TRIALING', true],
    ['past_due', 'PAST_DUE', true],
    ['unpaid', 'PAST_DUE', false],
    ['incomplete', 'PAST_DUE', false],
    ['paused', 'PAST_DUE', false],
    ['a_status_from_the_future', 'PAST_DUE', false],
    ['canceled', 'EXPIRED', false],
    ['incomplete_expired', 'EXPIRED', false],
  ])('Stripe status %s becomes %s, access: %s', (status, expected, access) => {
    const state = resolve({ status });
    expect(state.status).toBe(expected);
    expect(isEntitledSubscription(state, now)).toBe(access);
  });

  it.each(['active', 'trialing'])('keeps an %s subscription usable until the end after a cancellation', (status) => {
    expect(resolve({ status, cancel_at_period_end: true, canceled_at: NOW - 60 })).toEqual({
      status: 'CANCELED', currentPeriodStart: date(NOW - DAY), currentPeriodEnd: date(NOW + 29 * DAY), canceledAt: date(NOW - 60),
    });
    expect(resolve({ status, cancel_at_period_end: true }).canceledAt).toEqual(now);
  });

  it('keeps the time an ended subscription was canceled', () => {
    expect(resolve({ status: 'canceled', canceled_at: NOW - 60 }).canceledAt).toEqual(date(NOW - 60));
    expect(resolve({ status: 'canceled' }).canceledAt).toEqual(now);
  });

  it('counts the grace period from the start of the unpaid period, and never beyond its end', () => {
    expect(resolve({ status: 'past_due' }).currentPeriodEnd).toEqual(date(NOW + 6 * DAY));
    expect(resolve({ status: 'past_due' }, { current_period_end: NOW + DAY }).currentPeriodEnd).toEqual(date(NOW + DAY));
    process.env.STRIPE_PAST_DUE_GRACE_DAYS = '0';
    expect(isEntitledSubscription(resolve({ status: 'past_due' }), now)).toBe(false);
  });

  it.each([7, 0])('ends access at the exact %i-day grace boundary', (days) => {
    process.env.STRIPE_PAST_DUE_GRACE_DAYS = String(days);
    const subscription = resolve({ status: 'past_due' });
    const cutoff = subscription.currentPeriodEnd.getTime();
    expect(isEntitledSubscription(subscription, new Date(cutoff - 1000))).toBe(true);
    expect(isEntitledSubscription(subscription, new Date(cutoff))).toBe(false);
    expect(isEntitledSubscription(subscription, new Date(cutoff + 1000))).toBe(false);
  });

  it('grants nothing when Stripe reports no period', () => {
    const state = resolve({ items: { data: [] }, start_date: NOW - DAY });
    expect(state).toMatchObject({ currentPeriodStart: date(NOW - DAY), currentPeriodEnd: date(NOW - DAY) });
    expect(isEntitledSubscription(state, now)).toBe(false);
  });
});

it.each([[undefined, 7], ['3', 3], ['0', 0], ['-1', 7], ['soon', 7]])('a grace setting of %s means %i days', (value, days) => {
  if (value !== undefined) process.env.STRIPE_PAST_DUE_GRACE_DAYS = value;
  expect(getPaymentGraceMs()).toBe(days * DAY * 1000);
});

describe('invoice details', () => {
  const payment = (status: string, payment_intent: unknown) => ({ status, payment: { payment_intent } }) as any;

  it('finds the payment intent of the paid payment, or else of the first one', () => {
    expect(getInvoicePaymentIntentId({ payments: { data: [payment('canceled', 'pi_1'), payment('paid', { id: 'pi_2' })] } })).toBe('pi_2');
    expect(getInvoicePaymentIntentId({ payments: { data: [payment('open', 'pi_1')] } })).toBe('pi_1');
    for (const invoice of [undefined, null, {}, { payments: { data: [] } }, { payments: { data: [payment('open', null)] } }]) {
      expect(getInvoicePaymentIntentId(invoice)).toBeNull();
    }
  });

  it('returns a usable client secret only', () => {
    expect(getInvoiceClientSecret({ confirmation_secret: { client_secret: ' secret ' } })).toBe('secret');
    for (const invoice of [undefined, null, {}, { confirmation_secret: { client_secret: '  ' } }]) {
      expect(getInvoiceClientSecret(invoice)).toBeNull();
    }
  });

  it('reads the latest invoice only when Stripe expanded it', () => {
    expect(getLatestInvoice(subscription({ latest_invoice: { id: 'in_1' } }))).toEqual({ id: 'in_1' });
    expect(getLatestInvoice(subscription({ latest_invoice: 'in_1' }))).toBeNull();
    expect(getLatestInvoice(subscription())).toBeNull();
  });

  it('reads the price in both shapes', () => {
    expect(getStripePriceId(subscription())).toBe('price_1');
    expect(getStripePriceId(subscription({}, { price: 'price_2' }))).toBe('price_2');
    expect(getStripePriceId(subscription({ items: null }))).toBeNull();
  });
});
