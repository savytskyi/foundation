import type { PaymentMethod } from '../api/types';

/** The default card if Stripe can charge it, otherwise the first one it can. */
export function findReusableCard(paymentMethods: PaymentMethod[] = []): PaymentMethod | undefined {
  const reusable = paymentMethods.filter((paymentMethod) => paymentMethod.stripePaymentMethodId);
  return reusable.find((paymentMethod) => paymentMethod.isDefault) ?? reusable[0];
}
