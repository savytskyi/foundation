import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../../api/http';
import { createPurchaseAttempts } from '../../payments/purchaseAttempt';
import { StorePage } from './StorePage';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const {
  appEnv,
  getAttributionMock,
  useStripeMock,
  mockAuth,
  getCreditsMock,
  getPremiumPackStatusMock,
  getProductsMock,
  getPurchasesMock,
  getPaymentMethodsMock,
  purchaseProductMock,
  finalizeStripePurchaseMock,
  trackPurchaseCompletedMock,
} = vi.hoisted(() => ({
  appEnv: { stripePublishableKey: 'pk_test', features: { store: true, subscriptions: true, billing: true } },
  getAttributionMock: vi.fn(),
  useStripeMock: vi.fn(),
  mockAuth: { apiFetch: vi.fn(), user: { id: 'user-1' } },
  getCreditsMock: vi.fn(),
  getPremiumPackStatusMock: vi.fn(),
  getProductsMock: vi.fn(),
  getPurchasesMock: vi.fn(),
  getPaymentMethodsMock: vi.fn(),
  purchaseProductMock: vi.fn(),
  finalizeStripePurchaseMock: vi.fn(),
  trackPurchaseCompletedMock: vi.fn(),
}));

vi.mock('../../config/env', () => ({ appEnv }));
vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../analytics/attribution', () => ({
  getAttribution: () => getAttributionMock(),
}));
vi.mock('@stripe/react-stripe-js', () => ({ useStripe: () => useStripeMock() }));
vi.mock('../../api/billing', () => ({ getPaymentMethods: () => getPaymentMethodsMock() }));
vi.mock('../../api/store', () => ({
  getCredits: () => getCreditsMock(),
  getPremiumPackStatus: () => getPremiumPackStatusMock(),
  getProducts: () => getProductsMock(),
  getPurchases: () => getPurchasesMock(),
  purchaseProduct: (...args: unknown[]) => purchaseProductMock(...args),
  finalizeStripePurchase: (...args: unknown[]) => finalizeStripePurchaseMock(...args),
}));
vi.mock('../../analytics/client', () => ({
  trackPurchaseCompleted: (...args: unknown[]) => trackPurchaseCompletedMock(...args),
}));

function renderPage(path = '/store') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StorePage />
    </MemoryRouter>,
  );
}

async function buyButton() {
  const button = await screen.findByRole('button', { name: 'Buy now' });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}

describe('StorePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    getPurchasesMock.mockResolvedValue([]);
    appEnv.stripePublishableKey = 'pk_test';
    getAttributionMock.mockReturnValue(undefined);
    useStripeMock.mockReturnValue({ confirmCardPayment: vi.fn().mockResolvedValue({}) });
    getCreditsMock.mockResolvedValue({ credits: 10 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getProductsMock.mockResolvedValue([
      {
        id: 'product-1',
        name: 'Credits pack',
        description: 'Extra credits',
        priceCents: 500,
        currency: 'USD',
        isConsumable: true,
        value: 50,
        stripeProductId: 'stripe_product_1',
      },
    ]);
    getPaymentMethodsMock.mockResolvedValue([]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'SUCCEEDED' },
      paymentIntentStatus: 'succeeded',
    });
    finalizeStripePurchaseMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'SUCCEEDED' },
      paymentIntentStatus: 'succeeded',
    });
  });

  test('renders store data and prompts for a payment method', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByText('One-time purchases')).toBeInTheDocument());
    expect(await screen.findByText(/Add a card in/i)).toBeInTheDocument();
    expect(await screen.findByText('Credits pack')).toBeInTheDocument();
  });

  test('handles purchase success and stripe confirmation', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({});
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    await waitFor(() => expect(purchaseProductMock).toHaveBeenCalled());
    expect(confirmCardPayment).toHaveBeenCalledWith('secret');
    expect(finalizeStripePurchaseMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'purchase_1');
    expect(confirmCardPayment.mock.invocationCallOrder[0]).toBeLessThan(
      finalizeStripePurchaseMock.mock.invocationCallOrder[0],
    );
    expect(await screen.findByText('Credits pack purchased successfully.')).toBeInTheDocument();
  });

  test('does not treat missing Stripe client secrets as purchase success', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({});
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
    });
    finalizeStripePurchaseMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    expect(
      await screen.findByText('This payment is not complete and cannot be continued here.'),
    ).toBeInTheDocument();
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(screen.queryByText('Credits pack purchased successfully.')).not.toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('confirms purchases when Stripe returns a client secret without a status', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({});
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: undefined,
      paymentIntentClientSecret: 'secret',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    await waitFor(() =>
      expect(confirmCardPayment).toHaveBeenCalledWith('secret', {
        payment_method: 'pm_1',
      }),
    );
    expect(finalizeStripePurchaseMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'purchase_1');
  });

  test('shows purchase errors when stripe is unavailable or cards are missing', async () => {
    appEnv.stripePublishableKey = '';
    const firstView = renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());
    expect(await screen.findByText('Card payments are not available right now.')).toBeInTheDocument();

    appEnv.stripePublishableKey = 'pk_test';
    useStripeMock.mockReturnValue({ confirmCardPayment: vi.fn() });
    firstView.unmount();
    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());
    expect(await screen.findByText('Add a payment method in billing before purchasing store items.')).toBeInTheDocument();
  });

  test('shows ownership and disables products that are not sold on the web', async () => {
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: true });
    getPurchasesMock.mockResolvedValue([{ id: 'p1', status: 'SUCCEEDED', product: { id: 'premium_pack' } }]);
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    getProductsMock.mockResolvedValue([
      {
        id: 'premium_pack',
        name: 'Premium Pack',
        description: null,
        priceCents: 2500,
        currency: 'USD',
        isConsumable: false,
        value: 1,
        metadata: { type: 'premium_pack' },
        stripeProductId: 'premium_pack',
      },
      {
        id: 'product-2',
        name: 'Mystery Item',
        description: null,
        priceCents: 200,
        currency: 'USD',
        isConsumable: true,
        value: 1,
        stripeProductId: null,
      },
    ]);

    renderPage();

    expect(await screen.findByText('Unlocked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Owned' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Not available on the web' })).toBeDisabled();
  });

  test('owns permanent products by completed purchase only, whatever they are called', async () => {
    const product = { priceCents: 100, currency: 'USD', value: 1, stripeProductId: 's', description: null };
    getProductsMock.mockResolvedValue([
      { ...product, id: 'a', name: 'Bought', isConsumable: false },
      { ...product, id: 'premium_pack', name: 'Refunded', isConsumable: false },
      { ...product, id: 'c', name: 'Credits', isConsumable: true },
    ]);
    getPurchasesMock.mockResolvedValue([
      { id: '1', status: 'SUCCEEDED', product: { id: 'a' } },
      { id: '2', status: 'REFUNDED', product: { id: 'premium_pack' } },
      { id: '3', status: 'SUCCEEDED', product: { id: 'c' } },
    ]);

    renderPage();

    expect(await screen.findAllByRole('button', { name: 'Owned' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Buy now' })).toHaveLength(2);
  });

  test('falls back to the first reusable saved card when no default card is usable', async () => {
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: null, isDefault: true },
      { id: 'db-pm-2', stripePaymentMethodId: 'pm_2', isDefault: false },
    ]);

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    await waitFor(() =>
      expect(purchaseProductMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
        productId: 'product-1',
        stripeProductId: 'stripe_product_1',
        paymentMethodId: 'pm_2',
        requestId: expect.stringMatching(UUID_PATTERN),
        attribution: undefined,
      }),
    );
  });

  test('sends attribution with the purchase and surfaces payment-method failures', async () => {
    const attribution = { utmSource: 'google', utmCampaign: 'launch' };
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getAttributionMock.mockReturnValue(attribution);
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_payment_method',
      paymentIntentClientSecret: 'secret',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    await waitFor(() => expect(purchaseProductMock).toHaveBeenCalled());
    expect(purchaseProductMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
      productId: 'product-1',
      stripeProductId: 'stripe_product_1',
      paymentMethodId: 'pm_1',
      requestId: expect.stringMatching(UUID_PATTERN),
      attribution,
    });
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText('The payment failed. Try again or use another card.'),
    ).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  test('reports a payment that is still pending without claiming success', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useStripeMock.mockReturnValue({ confirmCardPayment: vi.fn().mockResolvedValue({}) });
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    });
    finalizeStripePurchaseMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    expect(await screen.findByText(/Your payment for Credits pack is still being processed/)).toBeInTheDocument();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  test('surfaces payment failures returned by finalizing a Stripe purchase', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    useStripeMock.mockReturnValue({ confirmCardPayment: vi.fn().mockResolvedValue({}) });
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    });
    finalizeStripePurchaseMock.mockResolvedValue({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_payment_method',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    expect(
      await screen.findByText('The payment failed. Try again or use another card.'),
    ).toBeInTheDocument();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  test('asks the server to fulfil a payment that succeeded but is not recorded yet', async () => {
    const confirmCardPayment = vi.fn();
    useStripeMock.mockReturnValue({ confirmCardPayment });
    getPaymentMethodsMock.mockResolvedValue([{ id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true }]);
    purchaseProductMock.mockResolvedValueOnce({
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'succeeded',
    });

    renderPage();
    fireEvent.click(await buyButton());

    expect(await screen.findByText('Credits pack purchased successfully.')).toBeInTheDocument();
    expect(finalizeStripePurchaseMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'purchase_1');
    expect(confirmCardPayment).not.toHaveBeenCalled();
  });

  test('uses a fallback message for unknown failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getPaymentMethodsMock.mockResolvedValue([{ id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true }]);
    purchaseProductMock.mockRejectedValueOnce('nope');

    renderPage();
    fireEvent.click(await buyButton());

    expect(await screen.findByText('Unable to complete your purchase.')).toBeInTheDocument();
  });

  test('preselects the product from the address without buying it', async () => {
    getPaymentMethodsMock.mockResolvedValue([{ id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true }]);
    renderPage('/store?product=product-1');

    const card = (await screen.findByText('Credits pack')).closest('article');
    expect(card).toHaveAttribute('aria-current', 'true');
    expect(purchaseProductMock).not.toHaveBeenCalled();
  });

  test('requires a purchase ID before finalizing a confirmed Stripe purchase', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);
    purchaseProductMock.mockResolvedValue({
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    });

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    expect(
      await screen.findByText('The server did not return a purchase. Please try again.'),
    ).toBeInTheDocument();
    expect(finalizeStripePurchaseMock).not.toHaveBeenCalled();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  test('reports a completed purchase to analytics', async () => {
    const attribution = { utmSource: 'google', utmCampaign: 'launch' };
    getAttributionMock.mockReturnValue(attribution);
    getPaymentMethodsMock.mockResolvedValue([
      { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
    ]);

    renderPage();

    await waitFor(() => expect(screen.getByText('Credits pack')).toBeInTheDocument());
    fireEvent.click(await buyButton());

    await waitFor(() =>
      expect(purchaseProductMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
        productId: 'product-1',
        stripeProductId: 'stripe_product_1',
        paymentMethodId: 'pm_1',
        requestId: expect.stringMatching(UUID_PATTERN),
        attribution,
      }),
    );
    expect(trackPurchaseCompletedMock).toHaveBeenCalledWith({
      purchaseKind: 'one_time',
      provider: 'stripe',
      productId: 'product-1',
      providerProductId: 'stripe_product_1',
      productName: 'Credits pack',
      priceCents: 500,
      currency: 'USD',
      isConsumable: true,
      value: 50,
    });
    expect(finalizeStripePurchaseMock).not.toHaveBeenCalled();
    expect(await screen.findByText('Credits pack purchased successfully.')).toBeInTheDocument();
  });

  test('renders empty catalog and bootstrap load failures', async () => {
    getProductsMock.mockResolvedValueOnce([]);

    const emptyView = renderPage();

    expect(await screen.findByText('Nothing for sale yet')).toBeInTheDocument();

    getProductsMock.mockRejectedValueOnce(new Error('Catalog unavailable'));
    emptyView.unmount();
    const failedView = renderPage();

    expect(await screen.findByText('Catalog unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Nothing for sale yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Credits pack')).toBeInTheDocument();
    failedView.unmount();

    getProductsMock.mockRejectedValueOnce('nope');
    renderPage();

    expect(await screen.findByText('Unable to load store products.')).toBeInTheDocument();
  });

  test('does not commit store load errors after unmounting', async () => {
    let rejectProducts: (error: Error) => void = () => undefined;
    const productsPromise = new Promise((_, reject) => {
      rejectProducts = reject;
    });
    getProductsMock.mockReturnValue(productsPromise);

    const view = renderPage();

    view.unmount();
    rejectProducts(new Error('Store failed after unmount'));
    await expect(productsPromise).rejects.toThrow('Store failed after unmount');
  });

  describe('request IDs', () => {
    const paymentIntent = {
      purchase: { id: 'purchase_1', status: 'PENDING' },
      paymentIntentStatus: 'requires_action',
      paymentIntentClientSecret: 'secret',
    };

    async function buy(times: number) {
      renderPage();
      await screen.findByText('Credits pack');

      for (let attempt = 1; attempt <= times; attempt += 1) {
        fireEvent.click(await buyButton());
        await waitFor(() => expect(purchaseProductMock).toHaveBeenCalledTimes(attempt));
      }

      await waitFor(() => expect(screen.getByRole('button', { name: 'Buy now' })).toBeEnabled());
      return purchaseProductMock.mock.calls.map(([, input]) => (input as { requestId: string }).requestId);
    }

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      getPaymentMethodsMock.mockResolvedValue([
        { id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true },
      ]);
    });

    test.each([
      ['a network failure', new TypeError('Failed to fetch')],
      ['a server error', new ApiError('Request failed', 500, null)],
      ['an unavailable server', new ApiError('Request failed', 503, null)],
      ['a request that is still processing', new ApiError('Already processing', 409, { code: 'REQUEST_IN_PROGRESS' })],
      ['an unexpected error reported as a 400', new ApiError('Database unavailable', 400, null)],
    ])('reuses the ID after %s and renews it after success', async (_label, error) => {
      purchaseProductMock.mockRejectedValueOnce(error);

      const [first, retry, next] = await buy(3);

      expect(first).toMatch(UUID_PATTERN);
      expect(retry).toBe(first);
      expect(next).not.toBe(first);
    });

    test.each([
      ['a card error', () => purchaseProductMock.mockRejectedValueOnce(new ApiError('Card declined', 402, null))],
      [
        'a request the server will not continue',
        () =>
          purchaseProductMock.mockRejectedValueOnce(
            new ApiError('This request has ended', 409, { code: 'REQUEST_ENDED' }),
          ),
      ],
      [
        'a declined card',
        () =>
          purchaseProductMock.mockResolvedValueOnce({ ...paymentIntent, paymentIntentStatus: 'requires_payment_method' }),
      ],
    ])('renews the ID after %s', async (_label, fail) => {
      fail();
      const [first, next] = await buy(2);
      expect(next).not.toBe(first);
    });

    test('renews the ID after a failed confirmation but not after an unknown one', async () => {
      const confirmCardPayment = vi
        .fn()
        .mockResolvedValueOnce({ error: { message: 'Connection lost' } })
        .mockResolvedValueOnce({ error: { message: 'Declined', payment_intent: { status: 'requires_payment_method' } } });
      useStripeMock.mockReturnValue({ confirmCardPayment });
      purchaseProductMock.mockResolvedValueOnce(paymentIntent).mockResolvedValueOnce(paymentIntent);

      finalizeStripePurchaseMock
        .mockResolvedValueOnce({ purchase: { id: 'purchase_1', status: 'PENDING' }, paymentIntentStatus: 'requires_action' })
        .mockResolvedValueOnce({
          purchase: { id: 'purchase_1', status: 'PENDING' },
          paymentIntentStatus: 'requires_payment_method',
        });

      const [first, retry, next] = await buy(3);

      expect(retry).toBe(first);
      expect(next).not.toBe(first);
    });

    test('believes the server when the browser lost sight of a payment that went through', async () => {
      useStripeMock.mockReturnValue({
        confirmCardPayment: vi.fn().mockResolvedValue({ error: { message: 'Connection lost' } }),
      });
      purchaseProductMock.mockResolvedValueOnce(paymentIntent);

      await buy(1);

      expect(screen.getByText('Credits pack purchased successfully.')).toBeInTheDocument();
      expect(screen.queryByText('Connection lost')).not.toBeInTheDocument();
    });

    test('a declined card needs a new ID even if the server cannot be asked', async () => {
      useStripeMock.mockReturnValue({
        confirmCardPayment: vi
          .fn()
          .mockResolvedValue({ error: { message: 'Declined', payment_intent: { status: 'requires_payment_method' } } }),
      });
      purchaseProductMock.mockResolvedValueOnce(paymentIntent);
      finalizeStripePurchaseMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const [first, next] = await buy(2);
      expect(next).not.toBe(first);
    });

    test('keeps the ID across a page reload, so a retry cannot pay twice', async () => {
      purchaseProductMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const [first] = await buy(1);
      cleanup();

      const ids = await buyAgain();
      expect(ids[1]).toBe(first);
    });

    async function buyAgain() {
      renderPage();
      fireEvent.click(await buyButton());
      await waitFor(() => expect(purchaseProductMock).toHaveBeenCalledTimes(2));
      return purchaseProductMock.mock.calls.map(([, input]) => (input as { requestId: string }).requestId);
    }

    test.each([
      ['SUCCEEDED', 'succeeded', /Your last payment went through/, false],
      ['PENDING', 'processing', /Your last payment is not finished/, true],
      ['FAILED', 'canceled', null, false],
    ])('after a reload asks what became of a %s payment', async (status, paymentIntentStatus, message, keepsId) => {
      const attempts = createPurchaseAttempts('store', 'user-1');
      const inputs = ['product-1', 'stripe_product_1', 'pm_1'];
      const requestId = attempts.requestIdFor(...inputs);
      attempts.rememberPurchase('purchase_9', ...inputs);
      finalizeStripePurchaseMock.mockResolvedValueOnce({ purchase: { id: 'purchase_9', status }, paymentIntentStatus });

      renderPage();

      await screen.findByText('Credits pack');
      expect(finalizeStripePurchaseMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'purchase_9');
      if (message) {
        expect(screen.getByText(message)).toBeInTheDocument();
      } else {
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      }
      expect(attempts.requestIdFor(...inputs) === requestId).toBe(keepsId);
    });

    test('still opens the store when a past payment cannot be looked up', async () => {
      const attempts = createPurchaseAttempts('store', 'user-1');
      attempts.requestIdFor('x');
      attempts.rememberPurchase('purchase_9', 'x');
      finalizeStripePurchaseMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      renderPage();

      expect(await screen.findByText('Credits pack')).toBeInTheDocument();
      expect(await screen.findByText(/Your last payment is not finished/)).toBeInTheDocument();
      expect(attempts.openPurchases()).toHaveLength(1);
    });

    test('recovers valid attempts alongside malformed saved data', async () => {
      const key = 'template-react-app.purchase-attempts.store.user-1';
      const currentInputs = ['product-1', 'stripe_product_1', 'pm_1'];
      const valid = { requestId: 'original-accepted-attempt', createdAt: Date.now(), purchaseId: 'purchase_pending' };
      localStorage.setItem(key, JSON.stringify({
        'invalid key': { ...valid, purchaseId: 'purchase_corrupt' },
        [JSON.stringify(currentInputs)]: valid,
        '["another-product"]': { ...valid, purchaseId: { invalid: true } },
      }));
      finalizeStripePurchaseMock.mockResolvedValue({
        purchase: { id: valid.purchaseId, status: 'PENDING' }, paymentIntentStatus: 'processing',
      });

      const view = renderPage();
      expect(await screen.findByText(/A saved purchase could not be recovered/)).toBeInTheDocument();
      await buyButton();
      expect(finalizeStripePurchaseMock).toHaveBeenCalledExactlyOnceWith(mockAuth.apiFetch, valid.purchaseId);
      expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ [JSON.stringify(currentInputs)]: valid });
      expect(createPurchaseAttempts('store', 'user-1').requestIdFor(...currentInputs)).toBe(valid.requestId);
      view.unmount();

      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Dismiss purchase notice' }));
      expect(screen.queryByText(/A saved purchase could not be recovered/)).not.toBeInTheDocument();
    });

    test('reuses the ID when finalizing the purchase fails', async () => {
      purchaseProductMock.mockResolvedValueOnce(paymentIntent);
      finalizeStripePurchaseMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const [first, retry] = await buy(2);
      expect(retry).toBe(first);
    });
  });

  test('shows the server message and refreshes ownership when the product is already owned', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getPaymentMethodsMock.mockResolvedValue([{ id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true }]);
    purchaseProductMock.mockRejectedValueOnce(new ApiError('You already own this product', 409, null));

    renderPage();
    await screen.findByText('Credits pack');
    fireEvent.click(await buyButton());

    expect(await screen.findByText('You already own this product')).toBeInTheDocument();
    expect(getPurchasesMock).toHaveBeenCalledTimes(2);
  });

  test('loads the catalog independently and disables checkout until purchases can be read', async () => {
    getPurchasesMock.mockRejectedValueOnce(new Error('Purchase history unavailable'));
    renderPage();

    expect(await screen.findByText('Credits pack')).toBeInTheDocument();
    expect(await screen.findByText('Purchase history unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buy now' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Buy now' })).toBeEnabled());
  });

  test('uses catalog ownership without reading the full purchase history', async () => {
    const product = (await getProductsMock())[0];
    getProductsMock.mockResolvedValue([
      { ...product, isOwned: false },
      { ...product, id: 'premium', name: 'Premium', isConsumable: false, isOwned: true },
    ]);
    getPurchasesMock.mockClear();
    renderPage();

    await buyButton();
    expect(screen.getByRole('button', { name: 'Owned' })).toBeDisabled();
    expect(getPurchasesMock).not.toHaveBeenCalled();
  });

  test('continues a saved payment when the current product no longer has a Stripe mapping', async () => {
    const [product] = await getProductsMock();
    getProductsMock.mockResolvedValue([{ ...product, stripeProductId: null }]);
    getPaymentMethodsMock.mockResolvedValue([{ stripePaymentMethodId: 'pm_1', isDefault: true }]);
    const oldRequestId = createPurchaseAttempts('store', 'user-1').requestIdFor(product.id, 'old_mapping', 'pm_1');

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue payment' }));
    expect(await screen.findByText('Credits pack purchased successfully.')).toBeInTheDocument();
    expect(purchaseProductMock).toHaveBeenCalledExactlyOnceWith(mockAuth.apiFetch, expect.objectContaining({
      requestId: oldRequestId, stripeProductId: 'old_mapping',
    }));
  });

  test('does not charge if another tab settles the only saved checkout for an unmapped product', async () => {
    const [product] = await getProductsMock();
    getProductsMock.mockResolvedValue([{ ...product, stripeProductId: null }]);
    getPaymentMethodsMock.mockResolvedValue([{ stripePaymentMethodId: 'pm_1', isDefault: true }]);
    const otherTab = createPurchaseAttempts('store', 'user-1');
    const inputs = [product.id, 'old_mapping', 'pm_1'];
    otherTab.requestIdFor(...inputs);

    renderPage();
    const continuePayment = await screen.findByRole('button', { name: 'Continue payment' });
    expect(continuePayment).toBeEnabled();
    otherTab.settle(...inputs);
    fireEvent.click(continuePayment);

    expect(await screen.findByText('This item is no longer available for web checkout.')).toBeInTheDocument();
    expect(purchaseProductMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Not available on the web' })).toBeDisabled();
  });

  test('reloads a changed offer even with legacy ownership and requires another checkout action', async () => {
    const [product] = await getProductsMock();
    getProductsMock.mockClear();
    getProductsMock.mockResolvedValueOnce([{ ...product, offerRevision: 1 }])
      .mockResolvedValue([{ ...product, offerRevision: 2, name: 'Updated credits' }]);
    getPaymentMethodsMock.mockResolvedValue([{ stripePaymentMethodId: 'pm_1', isDefault: true }]);
    purchaseProductMock.mockRejectedValueOnce(new ApiError('The offer changed', 409, { code: 'OFFER_CHANGED' }));

    renderPage();
    fireEvent.click(await buyButton());
    expect(await screen.findByText('The offer changed')).toBeInTheDocument();
    expect(screen.getByText('Updated credits')).toBeInTheDocument();
    expect(purchaseProductMock).toHaveBeenCalledTimes(1);
    fireEvent.click(await buyButton());
    expect(await screen.findByText('Updated credits purchased successfully.')).toBeInTheDocument();
    const [, first] = purchaseProductMock.mock.calls[0];
    const [, second] = purchaseProductMock.mock.calls[1];
    expect(first.offerRevision).toBe(1);
    expect(second.offerRevision).toBe(2);
    expect(second.requestId).not.toBe(first.requestId);
  });

  test.each([
    ['REFUNDED', false, 'This payment was reversed and the purchase is no longer available.'],
    ['SUCCEEDED', true, 'Payment received for Credits pack. The purchased benefit is awaiting confirmation.'],
  ])('explains a %s payment that grants no access', async (status, awaitingFulfillment, message) => {
    const [product] = await getProductsMock();
    getProductsMock.mockClear();
    getProductsMock.mockResolvedValue([{ ...product, isOwned: false }]);
    getPaymentMethodsMock.mockResolvedValue([{ stripePaymentMethodId: 'pm_1', isDefault: true }]);
    const result = { purchase: { id: 'purchase_1', status, awaitingFulfillment }, paymentIntentStatus: 'succeeded' };
    purchaseProductMock.mockResolvedValueOnce(result);
    finalizeStripePurchaseMock.mockResolvedValue(result);

    renderPage();
    fireEvent.click(await buyButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
    await buyButton();
    expect(trackPurchaseCompletedMock).not.toHaveBeenCalled();
    expect(getProductsMock).toHaveBeenCalledTimes(awaitingFulfillment ? 2 : 1);
    expect(getPurchasesMock).not.toHaveBeenCalled();
  });

  test('ignores answers that arrive after the page was closed', async () => {
    let resolveCredits!: (value: { credits: number }) => void;
    getCreditsMock.mockReturnValue(new Promise((resolve) => (resolveCredits = resolve)));
    const view = renderPage();
    await waitFor(() => expect(getCreditsMock).toHaveBeenCalled());
    view.unmount();
    await act(async () => resolveCredits({ credits: 1 }));
    expect(screen.queryByText('Credits pack')).not.toBeInTheDocument();
  });

  test('does not load balances after closing while a past payment is looked up', async () => {
    const attempts = createPurchaseAttempts('store', 'user-1');
    attempts.requestIdFor('x');
    attempts.rememberPurchase('purchase_9', 'x');
    let resolveFinalize!: (value: unknown) => void;
    finalizeStripePurchaseMock.mockReturnValueOnce(new Promise((resolve) => (resolveFinalize = resolve)));
    const view = renderPage();
    view.unmount();
    await act(async () => resolveFinalize({ purchase: { id: 'purchase_9', status: 'SUCCEEDED' } }));
    expect(getCreditsMock).not.toHaveBeenCalled();
    expect(getPurchasesMock).not.toHaveBeenCalled();
    expect(attempts.openPurchases()).toEqual([]);
  });

  test('keeps showing the store when only the reload after a purchase fails', async () => {
    getPaymentMethodsMock.mockResolvedValue([{ id: 'db-pm-1', stripePaymentMethodId: 'pm_1', isDefault: true }]);
    renderPage();
    const button = await buyButton();
    getCreditsMock.mockRejectedValueOnce(new Error('Reload failed'));
    fireEvent.click(button);

    expect(await screen.findByText('Reload failed')).toBeInTheDocument();
    expect(screen.getByText('Credits pack purchased successfully.')).toBeInTheDocument();
  });

  test('says nothing about a failure that arrives after the page was closed', async () => {
    let rejectCredits!: (error: Error) => void;
    getCreditsMock.mockReturnValue(new Promise((_, reject) => (rejectCredits = reject)));
    const view = renderPage();
    await waitFor(() => expect(getCreditsMock).toHaveBeenCalled());
    view.unmount();
    await act(async () => rejectCredits(new Error('Too late')));
    expect(screen.queryByText('Too late')).not.toBeInTheDocument();
  });
});
