import Stripe from 'stripe';
import { StripeService } from '../services/stripeService';
import { getInvoiceClientSecret, getInvoicePaymentIntentId, getLatestInvoice, resolveSubscriptionState } from '../services/subscription/stripeSubscriptionState';

/**
 * Checks the Stripe calls this app depends on against Stripe's test mode
 * (BUG-19). Creates one test customer, product, price and subscription, pays
 * with a test card, refunds it, and removes everything it can. Needs no database.
 *
 *   STRIPE_SECRET_KEY=sk_test_... npm run stripe:smoke
 */
async function main(): Promise<void> {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  if (!/^(sk|rk)_test_/.test(key)) {
    throw new Error('Refusing to run: STRIPE_SECRET_KEY must be a test-mode key');
  }

  const service = new StripeService();
  const stripe: InstanceType<typeof Stripe> = (service as any).stripe;
  const check = (name: string, ok: unknown) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) process.exitCode = 1;
  };

  const customer = await stripe.customers.create({ name: 'Template smoke test' });
  const product = await stripe.products.create({ name: 'Template smoke test' });
  try {
    const card = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
    const [monthly, yearly] = await Promise.all((['month', 'year'] as const).map((interval) =>
      stripe.prices.create({ product: product.id, currency: 'usd', unit_amount: 999, recurring: { interval } })));

    const created = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: monthly.id }],
      default_payment_method: card.id,
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payments', 'latest_invoice.confirmation_secret'],
    });
    const invoice = getLatestInvoice(created)!;
    const paymentIntentId = getInvoicePaymentIntentId(invoice);
    check('subscription is created with the expanded fields', created.status === 'incomplete');
    check('client secret is available', getInvoiceClientSecret(invoice));
    check('payment intent is found through invoice.payments', paymentIntentId);
    check('an unpaid subscription gives no access', resolveSubscriptionState(created).currentPeriodEnd <= new Date());

    await stripe.paymentIntents.confirm(paymentIntentId!, { payment_method: card.id, return_url: 'https://example.com' });
    const paid = await service.retrieveSubscription(created.id);
    check('subscription is active after payment', resolveSubscriptionState(paid).status === 'ACTIVE');
    check('invoice is found from the payment intent', await service.findInvoiceIdForPaymentIntent(paymentIntentId!) === invoice.id);

    await stripe.subscriptions.update(created.id, {
      items: [{ id: paid.items.data[0].id, price: yearly.id }],
      payment_behavior: 'error_if_incomplete',
      proration_behavior: 'always_invoice',
    });
    const changed = await service.retrieveSubscription(created.id);
    check('plan change keeps one active subscription', changed.status === 'active' && changed.items.data[0].price.id === yearly.id);

    const refund = await stripe.refunds.create({ payment_intent: paymentIntentId! });
    check('refund is accepted', ['succeeded', 'pending'].includes(refund.status ?? ''));
    check('billable subscriptions are listed', (await service.listBillableSubscriptionIds(customer.id)).includes(created.id));
    await service.cancelSubscriptionImmediately(created.id);
    await service.cancelSubscriptionImmediately(created.id);
    check('cancelling twice is harmless', (await service.listBillableSubscriptionIds(customer.id)).length === 0);
  } finally {
    await stripe.customers.del(customer.id);
    await stripe.products.update(product.id, { active: false });
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
