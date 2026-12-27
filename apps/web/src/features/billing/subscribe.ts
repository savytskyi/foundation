import type { Stripe } from '@stripe/stripe-js';
import { getAttribution } from '../../analytics/attribution';
import { trackPurchaseCompleted } from '../../analytics/client';
import { createStripeSubscription, getUserSubscriptions } from '../../api/billing';
import type { JsonRequest } from '../../api/http';
import type { Subscription, SubscriptionPlan } from '../../api/types';
import type { Feedback } from '../../components/ui';
import { needsNewRequestId, PaymentFailedError, type PurchaseAttempts } from '../../payments/purchaseAttempt';
import { confirmStripeCardPaymentIfNeeded } from '../../payments/stripe';

// Stripe tells the server about a payment a moment after it tells the browser.
const ENTITLEMENT_CHECK_DELAYS_MS = [0, 1500, 3000];

/** Access is what the server says it is, so a confirmed card alone is not a started subscription. */
async function waitForEntitlement(request: JsonRequest, planId: string): Promise<Subscription | null> {
  for (const delay of ENTITLEMENT_CHECK_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    const subscriptions = await getUserSubscriptions(request).catch(() => []);
    const entitled = subscriptions.find(({ plan, isEntitled }) => plan.id === planId && isEntitled);

    if (entitled) {
      return entitled;
    }
  }

  return null;
}

type SubscribeContext = {
  request: JsonRequest;
  stripe: Pick<Stripe, 'confirmCardPayment'>;
  attempts: PurchaseAttempts;
};

/** Starts, resumes, pays for or switches to a plan. Throws when that failed or its outcome is unknown. */
export async function subscribeToPlan(
  { request, stripe, attempts }: SubscribeContext,
  plan: SubscriptionPlan,
  cardId: string,
): Promise<Feedback> {
  const attemptInputs = [plan.id, cardId];

  try {
    const result = await createStripeSubscription(
      request,
      plan.id,
      cardId,
      attempts.requestIdFor(...attemptInputs),
      getAttribution(),
      ...(plan.offerRevision === undefined ? [] : [plan.offerRevision]),
    );

    if (result.paymentIntentStatus === 'requires_payment_method') {
      throw new PaymentFailedError('The payment failed. Try again or use another card.');
    }

    const paidNow = Boolean(result.paymentIntentClientSecret);
    const confirmedAmount = await confirmStripeCardPaymentIfNeeded(stripe, result, cardId);

    let entitled: Subscription | null = result.subscription;

    if (confirmedAmount && 'processing' in confirmedAmount) {
      entitled = null;
    } else if (!entitled.isEntitled) {
      entitled = await waitForEntitlement(request, plan.id);
    }

    if (!entitled) {
      // Keeps the request ID: choosing the plan again must continue this payment.
      return {
        tone: 'info',
        message: `Your payment for ${plan.name} is still being processed. Try again to check the payment status.`,
      };
    }

    attempts.settle(...attemptInputs);

    switch (result.subscriptionAction) {
      case 'plan_changed':
        return { tone: 'success', message: `Your subscription was switched to ${plan.name}.` };
      case 'reactivated':
        return { tone: 'success', message: `${plan.name} subscription resumed.` };
      case 'unchanged':
        return {
          tone: 'success',
          message: paidNow
            ? `Payment received. ${plan.name} is active.`
            : `${plan.name} subscription is already active.`,
        };
      default: {
        if (entitled.status === 'TRIALING') {
          return { tone: 'success', message: `${plan.name} trial started.` };
        }
        const paid = confirmedAmount && 'amountCents' in confirmedAmount
          ? confirmedAmount : result.paidInvoiceAmount;
        if (paid && typeof paid.amountCents === 'number' && typeof paid.currency === 'string' && Number.isSafeInteger(paid.amountCents) && paid.amountCents > 0 && /^[A-Z]{3}$/.test(paid.currency)) {
          trackPurchaseCompleted({
            purchaseKind: 'subscription',
            provider: 'stripe',
            productId: plan.id,
            providerProductId: plan.stripePriceId,
            productName: plan.name,
            priceCents: paid.amountCents,
            currency: paid.currency,
            duration: plan.interval.toLowerCase(),
            planId: plan.id,
            subscriptionId: result.subscription.id,
          });
        }
        return { tone: 'success', message: `${plan.name} subscription started.` };
      }
    }
  } catch (error) {
    if (needsNewRequestId(error)) {
      attempts.settle(...attemptInputs);
    }

    throw error;
  }
}
