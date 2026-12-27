import { BadRequestError, ServiceUnavailableError } from '../lib/errors';

/**
 * Stripe errors carry the HTTP status of Stripe's own answer. Passing that on
 * would, for example, turn a wrong API key into a 401 and log the customer out.
 * Only problems with the card are meant for the customer.
 */
export function toPaymentError(error: unknown): unknown {
  const type = (error as { type?: unknown } | null)?.type;
  if (typeof type !== 'string' || !type.startsWith('Stripe')) {
    return error;
  }

  if (type === 'StripeCardError') {
    return Object.assign(new Error((error as Error).message), { statusCode: 402 });
  }

  // Repeating the request with a card Stripe does not accept can never work.
  if (type === 'StripeInvalidRequestError' && (error as { param?: unknown }).param === 'payment_method') {
    return new BadRequestError('This card cannot be used. Please enter it again or use another one.');
  }

  return new ServiceUnavailableError('The payment provider is not available right now. Please try again shortly.');
}

/**
 * Ends a payment request with an error that tells the client what it can do.
 * Anything unexpected stays a 5xx: the customer may have been charged, so the
 * client has to retry with the same request ID and must not start over.
 */
export function throwPaymentError(cause: unknown): never {
  throw toPaymentError(cause);
}
