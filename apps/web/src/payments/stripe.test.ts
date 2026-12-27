import { describe, expect, test, vi } from 'vitest';
import { confirmStripeCardPaymentIfNeeded } from './stripe';

describe('confirmStripeCardPaymentIfNeeded', () => {
  test('confirms payment when a client secret exists and status is null', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({});

    await confirmStripeCardPaymentIfNeeded(
      { confirmCardPayment } as never,
      { paymentIntentClientSecret: 'secret', paymentIntentStatus: undefined },
      'pm_1',
    );

    expect(confirmCardPayment).toHaveBeenCalledWith('secret', {
      payment_method: 'pm_1',
    });
  });

  test('confirms without payment method when status requires action', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({});

    await confirmStripeCardPaymentIfNeeded(
      { confirmCardPayment } as never,
      { paymentIntentClientSecret: 'secret', paymentIntentStatus: 'requires_action' },
      'pm_1',
    );

    expect(confirmCardPayment).toHaveBeenCalledWith('secret');
  });

  test('skips confirmation when payment already succeeded', async () => {
    const confirmCardPayment = vi.fn();

    await confirmStripeCardPaymentIfNeeded(
      { confirmCardPayment } as never,
      { paymentIntentClientSecret: 'secret', paymentIntentStatus: 'succeeded' },
    );

    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('skips confirmation when payment already succeeded without a client secret', async () => {
    const confirmCardPayment = vi.fn();

    await confirmStripeCardPaymentIfNeeded(
      { confirmCardPayment } as never,
      { paymentIntentStatus: 'succeeded' },
    );

    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('skips confirmation when no payment intent exists', async () => {
    const confirmCardPayment = vi.fn();

    await confirmStripeCardPaymentIfNeeded(
      { confirmCardPayment } as never,
      {},
    );

    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('throws when an incomplete payment intent has no client secret', async () => {
    const confirmCardPayment = vi.fn();

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentStatus: 'requires_action' },
      ),
    ).rejects.toThrow('This payment is not complete and cannot be continued here.');
    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('leaves a payment alone that Stripe is still processing', async () => {
    const confirmCardPayment = vi.fn();
    await confirmStripeCardPaymentIfNeeded({ confirmCardPayment } as never, {
      paymentIntentClientSecret: 'secret',
      paymentIntentStatus: 'processing',
    });
    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('throws when Stripe returns a confirmation error', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({
      error: { message: '3DS failed' },
    });

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentClientSecret: 'secret' },
      ),
    ).rejects.toThrow('3DS failed');
  });

  test('uses the supplied fallback message when Stripe omits an error message', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({
      error: {},
    });

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentClientSecret: 'secret' },
        undefined,
        'Card confirmation failed.',
      ),
    ).rejects.toThrow('Card confirmation failed.');
  });

  test('throws when Stripe confirmation remains incomplete', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({
      paymentIntent: { id: 'pi_1', status: 'requires_action' },
    });

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentClientSecret: 'secret', paymentIntentStatus: 'requires_action' },
      ),
    ).rejects.toThrow('This payment is not complete yet. Try again to continue it.');
  });

  test('throws incomplete confirmation errors even when Stripe omits the payment intent id', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({
      paymentIntent: { status: 'requires_action' },
    });

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentClientSecret: 'secret', paymentIntentStatus: 'requires_action' },
      ),
    ).rejects.toThrow('This payment is not complete yet. Try again to continue it.');
  });

  test('handles Stripe confirmation results without a payment intent id', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({
      paymentIntent: { status: 'succeeded' },
    });

    await expect(
      confirmStripeCardPaymentIfNeeded(
        { confirmCardPayment } as never,
        { paymentIntentClientSecret: 'secret', paymentIntentStatus: 'requires_action' },
      ),
    ).resolves.toBeUndefined();
  });
});
