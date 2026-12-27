import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { appEnv, loadStripeMock, elementsMock, captureAppErrorMock } = vi.hoisted(() => ({
  appEnv: { stripePublishableKey: 'pk_test' },
  loadStripeMock: vi.fn(),
  elementsMock: vi.fn(),
  captureAppErrorMock: vi.fn(),
}));

vi.mock('../config/env', () => ({ appEnv }));
vi.mock('../sentry', () => ({ captureAppError: (...args: unknown[]) => captureAppErrorMock(...args) }));
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe: (...args: unknown[]) => loadStripeMock(...args) }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ stripe, children }: { stripe: unknown; children: ReactNode }) => {
    elementsMock(stripe);
    return children;
  },
}));

async function renderLayout() {
  vi.resetModules();
  const { StripeLayout } = await import('./StripeLayout');
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<StripeLayout />}>
          <Route path="/" element={<div>Page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText('Page')).toBeInTheDocument();
  return elementsMock.mock.lastCall?.[0] as Promise<unknown> | null;
}

describe('StripeLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appEnv.stripePublishableKey = 'pk_test';
  });

  test('gives its pages the Stripe account of this app', async () => {
    loadStripeMock.mockResolvedValue('stripe');
    await expect(renderLayout()).resolves.toBe('stripe');
    expect(loadStripeMock).toHaveBeenCalledWith('pk_test');
  });

  test('never contacts Stripe when payments are not configured', async () => {
    appEnv.stripePublishableKey = '';
    expect(await renderLayout()).toBeNull();
    expect(loadStripeMock).not.toHaveBeenCalled();
  });

  test('keeps the page usable when Stripe is blocked', async () => {
    const error = new Error('Failed to load Stripe.js');
    loadStripeMock.mockRejectedValue(error);
    await expect(renderLayout()).resolves.toBeNull();
    expect(captureAppErrorMock).toHaveBeenCalledWith(error, 'payments.stripe.load');
  });
});
