import type { Stripe } from '@stripe/stripe-js';

type StripeIntentLike = {
  paymentIntentClientSecret?: string | null;
  paymentIntentStatus?: string | null;
};

export class PaymentConfirmationError extends Error {
  /** True when Stripe says this payment failed; false when its state is unknown. */
  paymentFailed: boolean;

  constructor(message: string, paymentFailed: boolean) {
    super(message);
    this.name = 'PaymentConfirmationError';
    this.paymentFailed = paymentFailed;
  }
}

/** Runs the card confirmation step (3-D Secure) when Stripe still needs one. */
export async function confirmStripeCardPaymentIfNeeded(
  stripe: Pick<Stripe, 'confirmCardPayment'>,
  intent: StripeIntentLike,
  paymentMethodId?: string,
  errorMessage = 'Your bank could not confirm the payment.',
) {
  const { paymentIntentClientSecret: clientSecret, paymentIntentStatus: status } = intent;

  if (status === 'processing') return { processing: true } as const;
  if (status === 'succeeded') {
    return;
  }

  if (!clientSecret) {
    if (status) {
      throw new PaymentConfirmationError('This payment is not complete and cannot be continued here.', false);
    }

    return; // Nothing had to be paid.
  }

  const confirmation =
    !status && paymentMethodId
      ? await stripe.confirmCardPayment(clientSecret, { payment_method: paymentMethodId })
      : await stripe.confirmCardPayment(clientSecret);

  if (confirmation.error) {
    const failedStatus = confirmation.error.payment_intent?.status;
    throw new PaymentConfirmationError(
      confirmation.error.message ?? errorMessage,
      failedStatus === 'requires_payment_method' || failedStatus === 'canceled',
    );
  }

  const confirmedStatus = confirmation.paymentIntent?.status;
  if (confirmedStatus && confirmedStatus !== 'succeeded' && confirmedStatus !== 'processing') {
    throw new PaymentConfirmationError('This payment is not complete yet. Try again to continue it.', false);
  }

  if (confirmedStatus === 'processing' || !confirmedStatus) return { processing: true } as const;
  const paid = confirmation.paymentIntent;
  if (paid?.status === 'succeeded' && Number.isSafeInteger(paid.amount) && paid.amount > 0
    && /^[a-z]{3}$/i.test(paid.currency)) {
    return { amountCents: paid.amount, currency: paid.currency.toUpperCase() };
  }
}
