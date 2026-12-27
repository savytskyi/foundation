import type { Stripe } from '@stripe/stripe-js';
import { getAttribution } from '../../analytics/attribution';
import { trackPurchaseCompleted } from '../../analytics/client';
import { describeError, type JsonRequest } from '../../api/http';
import { finalizeStripePurchase, purchaseProduct } from '../../api/store';
import type { Product, PurchaseIntentResponse } from '../../api/types';
import { needsNewRequestId, PaymentFailedError, type PurchaseAttempts } from '../../payments/purchaseAttempt';
import { confirmStripeCardPaymentIfNeeded, PaymentConfirmationError } from '../../payments/stripe';

function isFulfilled(response: PurchaseIntentResponse) {
  return response.purchase?.status === 'SUCCEEDED'
    && !response.purchase.awaitingFulfillment && !response.purchase.paymentAccessRevoked;
}

function isReversed(response: PurchaseIntentResponse) {
  return response.purchase?.status === 'REFUNDED' || response.purchase?.paymentAccessRevoked === true;
}

function isFailed(response: PurchaseIntentResponse) {
  return (
    !isFulfilled(response) &&
    (isReversed(response) || response.purchase?.status === 'FAILED' ||
      response.paymentIntentStatus === 'requires_payment_method' ||
      response.paymentIntentStatus === 'canceled')
  );
}

type PurchaseContext = {
  request: JsonRequest;
  stripe: Pick<Stripe, 'confirmCardPayment'>;
  attempts: PurchaseAttempts;
};

/** The browser's view of a payment is a hint. What the server finds at Stripe decides. */
async function confirmAndFinalize(
  { request, stripe, attempts }: PurchaseContext,
  response: PurchaseIntentResponse,
  cardId: string,
  attemptInputs: string[],
) {
  const purchaseId = response.purchase?.id;
  if (!purchaseId) {
    throw new Error('The server did not return a purchase. Please try again.');
  }

  attempts.rememberPurchase(purchaseId, ...attemptInputs);
  let confirmationError: unknown = null;

  try {
    await confirmStripeCardPaymentIfNeeded(stripe, response, cardId);
  } catch (error) {
    confirmationError = error;
  }

  try {
    const finalized = await finalizeStripePurchase(request, purchaseId);

    if (!confirmationError || isFulfilled(finalized) || finalized.paymentIntentStatus === 'processing') {
      return finalized;
    }

    throw isFailed(finalized)
      ? new PaymentFailedError(describeError(confirmationError, 'The payment failed.'))
      : confirmationError;
  } catch (error) {
    // Stripe already told the browser that this payment failed; the lost answer changes nothing.
    throw confirmationError instanceof PaymentConfirmationError && confirmationError.paymentFailed
      ? confirmationError
      : error;
  }
}

/** Buys one product. Throws when the payment failed or its outcome is unknown. */
export async function buyProduct(
  context: PurchaseContext,
  product: Product & { stripeProductId: string },
  cardId: string,
): Promise<'fulfilled' | 'processing' | 'awaiting_fulfillment'> {
  const { request, attempts } = context;
  const attemptInputs = attempts.storeInputs(product.id, cardId) ?? [product.id, product.stripeProductId, cardId];

  let response: PurchaseIntentResponse;
  try {
    response = await purchaseProduct(request, {
      productId: product.id,
      stripeProductId: product.stripeProductId,
      paymentMethodId: cardId,
      requestId: attempts.requestIdFor(...attemptInputs),
      attribution: getAttribution(),
      ...(product.offerRevision !== undefined && { offerRevision: product.offerRevision }),
    });

    if (!isFulfilled(response) && !isFailed(response)) {
      response = await confirmAndFinalize(context, response, cardId, attemptInputs);
    }

    if (isReversed(response)) {
      throw new PaymentFailedError('This payment was reversed and the purchase is no longer available.');
    }
    if (isFailed(response)) {
      throw new PaymentFailedError('The payment failed. Try again or use another card.');
    }

    if (!isFulfilled(response)) {
      return response.purchase?.awaitingFulfillment ? 'awaiting_fulfillment' : 'processing';
    }
  } catch (error) {
    if (needsNewRequestId(error)) {
      attempts.settle(...attemptInputs);
    }

    throw error;
  }

  attempts.settle(...attemptInputs);
  const terms = response.purchase?.acceptedOffer;
  trackPurchaseCompleted({
    purchaseKind: 'one_time',
    provider: 'stripe',
    productId: product.id,
    providerProductId: terms?.stripeProductId ?? product.stripeProductId,
    productName: terms?.name ?? product.name,
    priceCents: response.purchase?.amountCents ?? product.priceCents,
    currency: response.purchase?.currency ?? product.currency,
    isConsumable: terms?.isConsumable ?? product.isConsumable,
    value: terms?.effect.grantedCredits ?? product.value,
  });
  return 'fulfilled';
}

/**
 * The page may have been closed or reloaded in the middle of a payment. Asks the server
 * how those ended. Returns null when there is nothing to tell.
 */
export async function recoverOpenPurchases(
  request: JsonRequest,
  attempts: PurchaseAttempts,
): Promise<'fulfilled' | 'unfinished' | null> {
  let outcome: 'fulfilled' | 'unfinished' | null = null;

  for (const { inputs, purchaseId } of attempts.openPurchases()) {
    const response = await finalizeStripePurchase(request, purchaseId).catch(() => null);

    if (!response) {
      outcome = 'unfinished';
      continue;
    }

    if (isFulfilled(response) || isFailed(response)) {
      attempts.settle(...inputs);
    }

    if (!isFailed(response) && outcome !== 'unfinished') {
      outcome = isFulfilled(response) ? 'fulfilled' : 'unfinished';
    }
  }

  return outcome;
}
