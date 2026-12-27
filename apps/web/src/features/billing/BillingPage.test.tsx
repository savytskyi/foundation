import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../../api/http';
import { BillingPage } from './BillingPage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const {
  appEnv,
  getAttributionMock,
  useStripeMock,
  mockAuth,
  getInvoicesMock,
  getPaymentMethodsMock,
  getSubscriptionPlansMock,
  getUserSubscriptionsMock,
  setDefaultPaymentMethodMock,
  removePaymentMethodMock,
  createStripeSubscriptionMock,
  cancelStripeSubscriptionMock,
  trackPurchaseCompletedMock,
} = vi.hoisted(() => ({
  appEnv: { stripePublishableKey: 'pk_test', features: { store: true, subscriptions: true, billing: true } },
  getAttributionMock: vi.fn(),
  useStripeMock: vi.fn(),
  mockAuth: { apiFetch: vi.fn(), user: { id: 'user-1' } },
  getInvoicesMock: vi.fn(),
  getPaymentMethodsMock: vi.fn(),
  getSubscriptionPlansMock: vi.fn(),
  getUserSubscriptionsMock: vi.fn(),
  setDefaultPaymentMethodMock: vi.fn(),
  removePaymentMethodMock: vi.fn(),
  createStripeSubscriptionMock: vi.fn(),
  cancelStripeSubscriptionMock: vi.fn(),
  trackPurchaseCompletedMock: vi.fn(),
}));

vi.mock('../../config/env', () => ({ appEnv }));
vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../analytics/attribution', () => ({
  getAttribution: () => getAttributionMock(),
}));
vi.mock('@stripe/react-stripe-js', () => ({ useStripe: () => useStripeMock() }));
vi.mock('../../api/billing', () => ({
  getInvoices: () => getInvoicesMock(),
  getPaymentMethods: () => getPaymentMethodsMock(),
  getSubscriptionPlans: () => getSubscriptionPlansMock(),
  getUserSubscriptions: () => getUserSubscriptionsMock(),
  setDefaultPaymentMethod: (...args: unknown[]) => setDefaultPaymentMethodMock(...args),
  removePaymentMethod: (...args: unknown[]) => removePaymentMethodMock(...args),
  createStripeSubscription: (...args: unknown[]) => createStripeSubscriptionMock(...args),
  cancelStripeSubscription: (...args: unknown[]) => cancelStripeSubscriptionMock(...args),
}));
vi.mock('../../analytics/client', () => ({
  trackPurchaseCompleted: (...args: unknown[]) => trackPurchaseCompletedMock(...args),
}));
vi.mock('./AddPaymentMethodForm', () => ({
  AddPaymentMethodForm: ({ onPaymentMethodAdded }: { onPaymentMethodAdded: (paymentMethod: unknown) => void }) => (
    <button type="button" onClick={() => onPaymentMethodAdded({ id: 'db-pm-added' })}>
      Mock add card
    </button>
  ),
}));

function renderPage(path = '/billing') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <BillingPage />
    </MemoryRouter>,
  );
}

describe('BillingPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    appEnv.stripePublishableKey = 'pk_test';
    appEnv.features.subscriptions = true;
    getAttributionMock.mockReturnValue(undefined);
    useStripeMock.mockReturnValue({ confirmCardPayment: vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } }) });
    getInvoicesMock.mockResolvedValue([
      {
        id: 'in_1',
        number: 'INV-0001',
        status: 'paid',
        currency: 'USD',
        totalCents: 999,
        amountPaidCents: 999,
        createdAt: '2024-01-15T00:00:00.000Z',
        invoicePdfUrl: 'https://stripe.test/invoices/in_1.pdf',
        hostedInvoiceUrl: 'https://stripe.test/invoices/in_1',
      },
    ]);
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true, brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
    ]);
    getSubscriptionPlansMock.mockResolvedValue([
      { id: 'plan-1', name: 'Monthly Pro', description: 'Access everything', priceCents: 999, currency: 'USD', interval: 'MONTH', stripePriceId: 'price_1' },
    ]);
    getUserSubscriptionsMock.mockResolvedValue([
      { id: 'subscription-1', plan: { id: 'plan-legacy', name: 'Legacy' }, status: 'ACTIVE', provider: 'STRIPE', currentPeriodEnd: '2024-02-01T00:00:00.000Z', isEntitled: false },
    ]);
    setDefaultPaymentMethodMock.mockResolvedValue({});
    removePaymentMethodMock.mockResolvedValue({});
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-new', isEntitled: true },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
      subscriptionAction: 'created',
    });
    cancelStripeSubscriptionMock.mockResolvedValue({});
  });

  test('renders billing data and manages payment methods', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByText('Cards, subscriptions, and invoices')).toBeInTheDocument());
    expect(screen.getByText('VISA ending in 4242')).toBeInTheDocument();
    expect(screen.getByText('Monthly Pro')).toBeInTheDocument();
    expect(screen.getByText('Invoice INV-0001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download PDF' })).toHaveAttribute('href', 'https://stripe.test/invoices/in_1.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(removePaymentMethodMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'db-pm-1'));

    fireEvent.click(screen.getByRole('button', { name: 'Mock add card' }));
    expect(await screen.findByText('Payment method added.')).toBeInTheDocument();
  });

  test('sets default cards and renders safe card detail fallbacks', async () => {
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true, brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
      { id: 'db-pm-2', stripePaymentMethodId: 'pm_2', isDefault: false, brand: null, last4: null, expMonth: null, expYear: null },
    ]);

    renderPage();

    expect(await screen.findByText('Card ending in 0000')).toBeInTheDocument();
    expect(screen.getByText('Expires --/--')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));

    await waitFor(() => expect(setDefaultPaymentMethodMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'db-pm-2'));
    expect(await screen.findByText('Default payment method updated.')).toBeInTheDocument();
  });

  test('falls back to the hosted invoice link when no PDF is available', async () => {
    getInvoicesMock.mockResolvedValue([
      {
        id: 'in_2',
        number: 'INV-0002',
        status: 'open',
        currency: 'USD',
        totalCents: 1999,
        amountPaidCents: 0,
        createdAt: '2024-01-16T00:00:00.000Z',
        invoicePdfUrl: null,
        hostedInvoiceUrl: 'https://stripe.test/invoices/in_2',
      },
    ]);

    renderPage();

    expect(await screen.findByRole('link', { name: 'Open invoice' })).toHaveAttribute(
      'href',
      'https://stripe.test/invoices/in_2',
    );
  });

  test('keeps the billing page usable when invoice loading fails', async () => {
    getInvoicesMock.mockRejectedValue(new Error('Invoices unavailable'));

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    expect(screen.getByText('Invoices unavailable')).toBeInTheDocument();
    expect(screen.getByText('VISA ending in 4242')).toBeInTheDocument();
  });

  test('uses fallback messages for non-error billing load and invoice failures', async () => {
    getInvoicesMock.mockRejectedValueOnce('nope');
    const invoiceView = renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    expect(screen.getByText('Unable to load invoices.')).toBeInTheDocument();

    invoiceView.unmount();
    getPaymentMethodsMock.mockRejectedValueOnce('nope');
    renderPage();

    expect(await screen.findByText('Unable to load payment methods.')).toBeInTheDocument();
    expect(await screen.findByText('Monthly Pro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled());
  });

  test('creates subscriptions, confirms stripe actions, and cancels active stripe subscriptions', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    useStripeMock.mockReturnValue({ confirmCardPayment });
    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'plan-1', 'pm_1', expect.stringMatching(UUID_PATTERN), undefined));
    expect(confirmCardPayment).toHaveBeenCalledWith('secret');
    expect(await screen.findByText('Monthly Pro subscription started.')).toBeInTheDocument();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(cancelStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'subscription-1'));
  });

  test('does not treat missing Stripe client secrets as subscription success', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useStripeMock.mockReturnValue({ confirmCardPayment });
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-new', isEntitled: true },
      paymentIntentStatus: 'requires_action',
      subscriptionAction: 'created',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    expect(
      await screen.findByText('This payment is not complete and cannot be continued here.'),
    ).toBeInTheDocument();
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(screen.queryByText('Monthly Pro subscription started.')).not.toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('confirms subscriptions when Stripe returns a client secret without a status', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    useStripeMock.mockReturnValue({ confirmCardPayment });
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-2', isEntitled: true },
      paymentIntentStatus: undefined,
      paymentIntentClientSecret: 'secret',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    await waitFor(() =>
      expect(confirmCardPayment).toHaveBeenCalledWith('secret', {
        payment_method: 'pm_1',
      }),
    );
  });

  test('allows cancelling past due stripe subscriptions', async () => {
    getUserSubscriptionsMock.mockResolvedValue([
      { id: 'subscription-1', plan: { id: 'plan-legacy', name: 'Legacy' }, status: 'PAST_DUE', provider: 'STRIPE', currentPeriodEnd: '2024-02-01T00:00:00.000Z' },
    ]);

    renderPage();

    await waitFor(() => expect(screen.getByText('Legacy')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(cancelStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'subscription-1'));
  });

  test('resumes scheduled cancellations without charging again', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        plan: { id: 'plan-1', name: 'Monthly Pro' },
        status: 'CANCELED',
        provider: 'STRIPE',
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-1', isEntitled: true },
      subscriptionAction: 'reactivated',
    });

    renderPage();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument());
    expect(screen.getByText('Resume')).toBeInTheDocument();
    expect(screen.getAllByText(/^Cancelled\. Access until/)).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

    await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'plan-1', 'pm_1', expect.stringMatching(UUID_PATTERN), undefined));
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(await screen.findByText('Monthly Pro subscription resumed.')).toBeInTheDocument();
  });

  test('uses the first reusable card and surfaces unchanged subscription responses', async () => {
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: null, isDefault: true, brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
      { id: 'db-pm-2', stripePaymentMethodId: 'pm_2', isDefault: false, brand: 'visa', last4: '4444', expMonth: 2, expYear: 2031 },
    ]);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-existing', isEntitled: true },
      subscriptionAction: 'unchanged',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'plan-1', 'pm_2', expect.stringMatching(UUID_PATTERN), undefined));
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(await screen.findByText('Monthly Pro subscription is already active.')).toBeInTheDocument();
  });

  test('shows billing errors when stripe is unavailable or there are no cards', async () => {
    appEnv.stripePublishableKey = '';
    const firstView = renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Card payments are not available right now.')).toBeInTheDocument();

    appEnv.stripePublishableKey = 'pk_test';
    getPaymentMethodsMock.mockResolvedValue([]);
    firstView.unmount();
    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Add a payment method before starting a subscription.')).toBeInTheDocument();
  });

  test('renders empty states when billing data has not been configured yet', async () => {
    getInvoicesMock.mockResolvedValue([]);
    getPaymentMethodsMock.mockResolvedValue([]);
    getSubscriptionPlansMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText('No payment methods yet')).toBeInTheDocument();
    expect(screen.getByText('No plans available')).toBeInTheDocument();
    expect(screen.getByText('No subscriptions yet')).toBeInTheDocument();
    expect(screen.getByText('No invoices yet')).toBeInTheDocument();
  });

  test('shows active plans, disabled manual plans, and invoice download fallbacks', async () => {
    getInvoicesMock.mockResolvedValue([
      {
        id: 'in_pending',
        number: null,
        status: null,
        currency: 'USD',
        totalCents: 4900,
        amountPaidCents: 0,
        createdAt: '2024-01-16T00:00:00.000Z',
        invoicePdfUrl: null,
        hostedInvoiceUrl: null,
      },
    ]);
    getSubscriptionPlansMock.mockResolvedValue([
      {
        id: 'plan-active',
        name: 'Active Plan',
        description: null,
        priceCents: 1999,
        currency: 'USD',
        interval: 'MONTH',
        stripePriceId: 'price_active',
      },
      {
        id: 'plan-manual',
        name: 'Manual Plan',
        description: null,
        priceCents: 9900,
        currency: 'USD',
        interval: 'YEAR',
        stripePriceId: null,
      },
    ]);
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-active',
        plan: { id: 'plan-active', name: 'Active Plan' },
        status: 'ACTIVE',
        provider: 'STRIPE',
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);

    renderPage();

    expect(await screen.findByRole('button', { name: 'Active' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Not available on the web' })).toBeDisabled();
    expect(screen.getByText('Invoice in_pending')).toBeInTheDocument();
    expect(screen.getByText(/Pending/)).toBeInTheDocument();
    expect(screen.getByText('Download unavailable')).toBeInTheDocument();
  });

  test('sends attribution and surfaces payment-method failures during subscription checkout', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    const attribution = { utmSource: 'google', utmCampaign: 'launch' };
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getAttributionMock.mockReturnValue(attribution);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-new', isEntitled: true },
      paymentIntentStatus: 'requires_payment_method',
      paymentIntentClientSecret: 'secret',
      subscriptionAction: 'created',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalled());
    expect(createStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'plan-1', 'pm_1', expect.stringMatching(UUID_PATTERN), attribution);
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText('The payment failed. Try again or use another card.'),
    ).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('reports a started subscription to analytics', async () => {
    const attribution = { utmSource: 'google', utmCampaign: 'launch' };
    getAttributionMock.mockReturnValue(attribution);
    useStripeMock.mockReturnValue({
      confirmCardPayment: vi.fn().mockResolvedValue({
        paymentIntent: { status: 'succeeded', amount: 149, currency: 'eur' },
      }),
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    await waitFor(() =>
      expect(createStripeSubscriptionMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'plan-1', 'pm_1', expect.stringMatching(UUID_PATTERN), attribution),
    );
    expect(trackPurchaseCompletedMock).toHaveBeenCalledWith({
      purchaseKind: 'subscription',
      provider: 'stripe',
      productId: 'plan-1',
      providerProductId: 'price_1',
      productName: 'Monthly Pro',
      priceCents: 149,
      currency: 'EUR',
      duration: 'month',
      planId: 'plan-1',
      subscriptionId: 'subscription-new',
    });
    expect(await screen.findByText('Monthly Pro subscription started.')).toBeInTheDocument();
  });

  test('surfaces load and billing action failures', async () => {
    getPaymentMethodsMock.mockRejectedValueOnce(new Error('Billing unavailable'));

    const failedView = renderPage();

    expect(await screen.findByText('Billing unavailable')).toBeInTheDocument();

    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true, brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
      { id: 'db-pm-2', stripePaymentMethodId: 'pm_2', isDefault: false, brand: 'mastercard', last4: '4444', expMonth: 2, expYear: 2031 },
    ]);
    setDefaultPaymentMethodMock.mockRejectedValueOnce(new Error('Default failed'));
    cancelStripeSubscriptionMock.mockRejectedValueOnce(new Error('Cancel failed'));

    failedView.unmount();
    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    expect(await screen.findByText('Default failed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Cancel failed')).toBeInTheDocument();
  });

  test('uses fallback messages for non-error billing action failures', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true, brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
      { id: 'db-pm-2', stripePaymentMethodId: 'pm_2', isDefault: false, brand: 'mastercard', last4: '4444', expMonth: 2, expYear: 2031 },
    ]);
    setDefaultPaymentMethodMock.mockRejectedValueOnce('nope');
    removePaymentMethodMock.mockRejectedValueOnce('nope');
    createStripeSubscriptionMock.mockRejectedValueOnce('nope');
    cancelStripeSubscriptionMock.mockRejectedValueOnce('nope');

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    expect(await screen.findByText('Unable to update your default payment method.')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    expect(await screen.findByText('Unable to remove your payment method.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Unable to create the subscription.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Unable to cancel the subscription.')).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('surfaces Error objects from payment-method removal and null subscription responses', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    removePaymentMethodMock.mockRejectedValueOnce(new Error('Remove failed'));
    createStripeSubscriptionMock.mockResolvedValueOnce({
      paymentIntentStatus: 'requires_payment_method',
      subscriptionAction: 'created',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Monthly Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Remove failed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(
      await screen.findByText('The payment failed. Try again or use another card.'),
    ).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('does not commit billing load errors after unmounting', async () => {
    let rejectPaymentMethods: (error: Error) => void = () => undefined;
    const paymentMethodsPromise = new Promise((_, reject) => {
      rejectPaymentMethods = reject;
    });
    getPaymentMethodsMock.mockReturnValue(paymentMethodsPromise);

    const view = renderPage();

    view.unmount();
    rejectPaymentMethods(new Error('Billing failed after unmount'));
    await expect(paymentMethodsPromise).rejects.toThrow('Billing failed after unmount');
  });

  test('reuses the request ID on retry and renews it once the subscription is settled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    createStripeSubscriptionMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    renderPage();
    await screen.findByText('Monthly Pro');

    for (const attempt of [1, 2, 3]) {
      await waitFor(() => expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
      await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalledTimes(attempt));
      if (attempt === 1) {
        expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
      }
    }

    const [first, retry, next] = createStripeSubscriptionMock.mock.calls.map((call) => call[3] as string);
    expect(retry).toBe(first);
    expect(next).not.toBe(first);
  });

  test('uses isEntitled, not status or dates, to decide whether a plan is active', async () => {
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'refunded',
        plan: { id: 'plan-1', name: 'Monthly Pro' },
        status: 'ACTIVE',
        provider: 'STRIPE',
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: false,
      },
    ]);
    const refunded = renderPage();
    expect(await screen.findByRole('button', { name: 'Subscribe' })).toBeEnabled();
    refunded.unmount();

    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'grace',
        plan: { id: 'plan-1', name: 'Monthly Pro' },
        status: 'PAST_DUE',
        provider: 'STRIPE',
        currentPeriodEnd: '2020-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Pay now' })).toBeEnabled();
    expect(screen.getAllByText(/^Payment failed\. Access until/)).toHaveLength(2);
  });

  test('switches plans on the existing subscription without reporting a new purchase', async () => {
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        plan: { id: 'plan-yearly', name: 'Yearly Pro' },
        status: 'ACTIVE',
        provider: 'STRIPE',
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-1', isEntitled: true },
      subscriptionAction: 'plan_changed',
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to this plan' }));

    expect(await screen.findByText('Your subscription was switched to Monthly Pro.')).toBeInTheDocument();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
  });

  test('shows why the server refused a conflicting subscription and reloads billing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    createStripeSubscriptionMock.mockRejectedValueOnce(
      new ApiError('You already have a subscription through APPLE', 409, null),
    );

    renderPage();
    await screen.findByText('Monthly Pro');
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));

    expect(await screen.findByText('You already have a subscription through APPLE')).toBeInTheDocument();
    expect(getUserSubscriptionsMock).toHaveBeenCalledTimes(2);
  });

  describe('activation', () => {
    const unpaid = {
      subscription: { id: 'subscription-new', isEntitled: false },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
      subscriptionAction: 'created',
    };
    const entitled = {
      id: 'subscription-new',
      plan: { id: 'plan-1', name: 'Monthly Pro' },
      status: 'ACTIVE',
      provider: 'STRIPE',
      currentPeriodEnd: '2099-02-01T00:00:00.000Z',
      isEntitled: true,
    };

    async function subscribe() {
      getUserSubscriptionsMock.mockResolvedValue([]);
      createStripeSubscriptionMock.mockResolvedValue(unpaid);
      renderPage();
      const button = await screen.findByRole('button', { name: 'Subscribe' });
      vi.useFakeTimers();
      fireEvent.click(button);
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    test('waits until the server grants access before claiming success', async () => {
      await subscribe();
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

      getUserSubscriptionsMock.mockResolvedValue([entitled]);
      await act(() => vi.advanceTimersByTimeAsync(1500));

      expect(screen.getByText('Monthly Pro subscription started.')).toBeInTheDocument();
      expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    });

    test('says that the payment is pending when access does not arrive, and keeps the request ID', async () => {
      await subscribe();
      getUserSubscriptionsMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await act(() => vi.advanceTimersByTimeAsync(5000));

      expect(screen.getByText(/Your payment for Monthly Pro is still being processed/)).toBeInTheDocument();
      expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
      await act(() => vi.advanceTimersByTimeAsync(5000));
      const [first, second] = createStripeSubscriptionMock.mock.calls.map((call) => call[3] as string);
      expect(second).toBe(first);
    });
  });

  test('retains the payment attempt while an entitled renewal is still processing', async () => {
    const confirmCardPayment = vi.fn()
      .mockResolvedValueOnce({ paymentIntent: { status: 'processing' } })
      .mockResolvedValueOnce({ paymentIntent: { status: 'succeeded' } });
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getUserSubscriptionsMock.mockResolvedValue([{
      id: 'renewal', plan: { id: 'plan-1', name: 'Monthly Pro' }, provider: 'STRIPE',
      status: 'PAST_DUE', isEntitled: true, isManageable: true,
    }]);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'renewal', status: 'PAST_DUE', isEntitled: true },
      subscriptionAction: 'unchanged', paymentIntentClientSecret: 'secret',
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay now' }));
    expect(await screen.findByText(/still being processed/)).toBeInTheDocument();
    expect(screen.queryByText(/Payment received/)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay now' }));
    expect(await screen.findByText(/Payment received/)).toBeInTheDocument();
    expect(createStripeSubscriptionMock.mock.calls[0][3]).toBe(createStripeSubscriptionMock.mock.calls[1][3]);
  });

  test('pays the open invoice of a past due subscription', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        plan: { id: 'plan-1', name: 'Monthly Pro' },
        status: 'PAST_DUE',
        provider: 'STRIPE',
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);
    createStripeSubscriptionMock.mockResolvedValue({
      subscription: { id: 'subscription-1', isEntitled: true },
      subscriptionAction: 'unchanged',
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay now' }));

    expect(await screen.findByText('Payment received. Monthly Pro is active.')).toBeInTheDocument();
    expect(confirmCardPayment).toHaveBeenCalledWith('secret');
  });

  test.each([
    ['APPLE', 'apps.apple.com'],
    ['GOOGLE', 'play.google.com'],
  ])('sends %s subscribers to their store instead of offering to cancel or resume', async (provider, host) => {
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        plan: { id: 'plan-1', name: 'Monthly Pro' },
        status: 'CANCELED',
        provider,
        currentPeriodEnd: '2099-02-01T00:00:00.000Z',
        isEntitled: true,
      },
    ]);

    renderPage();

    const link = await screen.findByRole('link', { name: /^Manage in/ });
    expect(link.getAttribute('href')).toContain(host);
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
  });

  test('tells how long access lasts after cancelling', async () => {
    cancelStripeSubscriptionMock.mockResolvedValue({
      id: 'subscription-1',
      isEntitled: true,
      currentPeriodEnd: '2099-02-10T12:00:00.000Z',
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText(/You keep access until .*2099/)).toBeInTheDocument();
  });

  test('a failed reload does not turn a successful change into a failure', async () => {
    renderPage();
    await screen.findByText('Monthly Pro');
    getPaymentMethodsMock.mockRejectedValueOnce(new Error('Reload failed'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(await screen.findByText('Reload failed')).toBeInTheDocument();
    expect(screen.getByText('Payment method removed.')).toBeInTheDocument();
  });

  test('waits for subscription state before enabling checkout and reports a trial without purchase analytics', async () => {
    let finish!: (value: unknown[]) => void;
    getUserSubscriptionsMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    createStripeSubscriptionMock.mockResolvedValueOnce({
      subscription: { id: 'trial-1', isEntitled: true, status: 'TRIALING' },
      subscriptionAction: 'created',
    });
    renderPage();

    const subscribe = await screen.findByRole('button', { name: 'Subscribe' });
    expect(subscribe).toBeDisabled();
    expect(createStripeSubscriptionMock).not.toHaveBeenCalled();
    await act(async () => finish([]));
    expect(subscribe).toBeEnabled();
    fireEvent.click(subscribe);
    expect(await screen.findByText('Monthly Pro trial started.')).toBeInTheDocument();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
  });

  test('reloads a changed offer and submits the new revision only after the user chooses the plan again', async () => {
    const [plan] = await getSubscriptionPlansMock();
    getSubscriptionPlansMock.mockClear();
    getSubscriptionPlansMock.mockResolvedValueOnce([{ ...plan, offerRevision: 4 }])
      .mockResolvedValue([{ ...plan, offerRevision: 5, name: 'Updated Monthly Pro' }]);
    createStripeSubscriptionMock.mockRejectedValueOnce(new ApiError('The offer changed', 409, { code: 'OFFER_CHANGED' }));
    renderPage();

    const subscribe = await screen.findByRole('button', { name: 'Subscribe' });
    await waitFor(() => expect(subscribe).toBeEnabled());
    fireEvent.click(subscribe);
    expect(await screen.findByText('The offer changed')).toBeInTheDocument();
    expect(screen.getByText('Updated Monthly Pro')).toBeInTheDocument();
    expect(createStripeSubscriptionMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await waitFor(() => expect(createStripeSubscriptionMock).toHaveBeenCalledTimes(2));
    const [first, second] = createStripeSubscriptionMock.mock.calls;
    expect(first[5]).toBe(4);
    expect(second[5]).toBe(5);
    expect(second[3]).not.toBe(first[3]);
  });

  test('retries a failed load', async () => {
    getPaymentMethodsMock.mockRejectedValueOnce(new Error('Billing unavailable'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Monthly Pro')).toBeInTheDocument();
  });

  test('preselects the plan from the address without subscribing', async () => {
    renderPage('/billing?plan=plan-1');
    const card = (await screen.findByText('Monthly Pro')).closest('article');
    expect(card).toHaveAttribute('aria-current', 'true');
    expect(createStripeSubscriptionMock).not.toHaveBeenCalled();
  });

  test('leaves out subscriptions when that feature is off', async () => {
    appEnv.features.subscriptions = false;
    renderPage();
    expect(await screen.findByText('Cards and invoices')).toBeInTheDocument();
    expect(screen.queryByText('Subscription plans')).not.toBeInTheDocument();
    expect(getSubscriptionPlansMock).not.toHaveBeenCalled();
  });

  test('ignores answers that arrive after the page was closed', async () => {
    let resolveInvoices!: (value: unknown[]) => void;
    getInvoicesMock.mockReturnValue(new Promise((resolve) => (resolveInvoices = resolve)));
    const view = renderPage();
    view.unmount();
    await act(async () => resolveInvoices([]));
    expect(screen.queryByText('Monthly Pro')).not.toBeInTheDocument();
  });

  test('reloads when the card was already removed elsewhere', async () => {
    removePaymentMethodMock.mockRejectedValueOnce(new ApiError('Payment method not found', 404, null));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Payment method not found')).toBeInTheDocument();
    expect(getPaymentMethodsMock).toHaveBeenCalledTimes(2);
  });
});
