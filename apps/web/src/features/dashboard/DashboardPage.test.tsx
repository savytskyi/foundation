import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { appEnv } from '../../config/env';
import type { User } from '../../api/types';
import { DashboardPage } from './DashboardPage';

const mockAuth = {
  user: {
    name: 'Jane',
    email: 'jane@example.com',
    phoneNumber: '+15551234567',
    emailVerified: true,
    googleId: 'google-id',
    appleId: null,
  } as Partial<User>,
  apiFetch: vi.fn(),
};
const baseUser = { ...mockAuth.user };

const getCreditsMock = vi.fn();
const getPremiumPackStatusMock = vi.fn();
const getPurchasesMock = vi.fn();
const getUserSubscriptionsMock = vi.fn();

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../api/store', () => ({
  getCredits: () => getCreditsMock(),
  getPremiumPackStatus: () => getPremiumPackStatusMock(),
  getRecentPurchases: () => getPurchasesMock(),
}));
vi.mock('../../api/billing', () => ({
  getUserSubscriptions: () => getUserSubscriptionsMock(),
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = { ...baseUser };
  });

  test('renders a populated dashboard', async () => {
    getCreditsMock.mockResolvedValue({ credits: 120 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: true });
    getPurchasesMock.mockResolvedValue([
      {
        id: 'purchase-1',
        amountCents: 500,
        currency: 'USD',
        provider: 'STRIPE',
        createdAt: '2024-01-01T00:00:00.000Z',
        product: { name: 'Credits pack' },
      },
    ]);
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        status: 'ACTIVE',
        provider: 'STRIPE',
        currentPeriodEnd: '2024-02-01T00:00:00.000Z',
        isEntitled: true,
        plan: { id: 'plan-1', name: 'Monthly Pro' },
      },
    ]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByText('Loading credits...')).toBeInTheDocument();
    await screen.findByText('Credits pack');
    expect(screen.getByText('Hello, Jane')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
    expect(screen.getAllByText('Monthly Pro').length).toBeGreaterThan(0);
    expect(screen.getByText('Credits pack')).toBeInTheDocument();
    expect(screen.getByText('Google')).toBeInTheDocument();
  });

  test('renders empty states and API errors', async () => {
    getCreditsMock.mockResolvedValue({ credits: 0 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    const firstView = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('No purchases yet')).toBeInTheDocument());
    expect(screen.getByText('No subscriptions yet')).toBeInTheDocument();

    getCreditsMock.mockRejectedValueOnce(new Error('Dashboard failed'));
    firstView.unmount();
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dashboard failed')).toBeInTheDocument();
    expect(await screen.findByText('No purchases yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('Dashboard failed')).not.toBeInTheDocument());
    expect(getPurchasesMock).toHaveBeenCalledTimes(2);
  });

  test('retries each failed billing resource independently', async () => {
    getCreditsMock.mockResolvedValue({ credits: 5 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: true }).mockRejectedValueOnce(new Error('Premium unavailable'));
    getPurchasesMock.mockResolvedValue([]).mockRejectedValueOnce(new Error('Purchases unavailable'));
    getUserSubscriptionsMock.mockResolvedValue([]).mockRejectedValueOnce(new Error('Subscriptions unavailable'));
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    for (const [message, recovered] of [
      ['Premium unavailable', 'Unlocked'],
      ['Purchases unavailable', 'No purchases yet'],
      ['Subscriptions unavailable', 'No subscriptions yet'],
    ]) {
      const error = await screen.findByText(message);
      fireEvent.click(error.parentElement!.querySelector('button')!);
      expect(await screen.findByText(recovered)).toBeInTheDocument();
    }
    expect(getCreditsMock).toHaveBeenCalledTimes(1);
    expect(getPremiumPackStatusMock).toHaveBeenCalledTimes(2);
    expect(getPurchasesMock).toHaveBeenCalledTimes(2);
    expect(getUserSubscriptionsMock).toHaveBeenCalledTimes(2);
  });

  test('renders alternate identity fallbacks and trialing subscriptions', async () => {
    mockAuth.user = {
      ...baseUser,
      name: undefined,
      email: 'jane@example.com',
      emailVerified: false,
      phoneNumber: null,
      googleId: null,
      appleId: 'apple-id',
    };
    getCreditsMock.mockResolvedValue({ credits: 5 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([
      {
        id: 'subscription-1',
        status: 'TRIALING',
        provider: 'STRIPE',
        currentPeriodEnd: '2024-02-01T00:00:00.000Z',
        isEntitled: true,
        plan: { id: 'plan-1', name: 'Monthly Trial' },
      },
    ]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Hello, there')).toBeInTheDocument());
    expect(screen.getByText('Not owned')).toBeInTheDocument();
    expect(screen.getByText('Pending verification')).toBeInTheDocument();
    expect(screen.getAllByText('Not linked').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getAllByText('Monthly Trial').length).toBeGreaterThan(0);
  });

  test('uses the fallback dashboard error for non-error failures', async () => {
    getCreditsMock.mockRejectedValueOnce('nope');
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Unable to load credits.')).toBeInTheDocument();
  });

  test('renders not-linked email state when no email is available', async () => {
    mockAuth.user = {
      ...baseUser,
      email: null,
      emailVerified: false,
    };
    getCreditsMock.mockResolvedValue({ credits: 0 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Hello, Jane')).toBeInTheDocument());
    expect(screen.getAllByText('Not linked').length).toBeGreaterThan(0);
  });

  test('does not commit dashboard data after unmounting during load', async () => {
    let resolveCredits: (value: { credits: number }) => void = () => undefined;
    const creditsPromise = new Promise<{ credits: number }>((resolve) => {
      resolveCredits = resolve;
    });
    getCreditsMock.mockReturnValue(creditsPromise);
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: true });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    const view = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    view.unmount();
    resolveCredits({ credits: 99 });
    await expect(creditsPromise).resolves.toEqual({ credits: 99 });
  });

  test('does not commit dashboard errors after unmounting during load failure', async () => {
    let rejectCredits: (error: Error) => void = () => undefined;
    const creditsPromise = new Promise<{ credits: number }>((_, reject) => {
      rejectCredits = reject;
    });
    getCreditsMock.mockReturnValue(creditsPromise);
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    const view = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    view.unmount();
    rejectCredits(new Error('Dashboard failed after unmount'));
    await expect(creditsPromise).rejects.toThrow('Dashboard failed after unmount');
  });

  test.each([
    { status: 'ACTIVE', provider: 'STRIPE', isEntitled: false, hint: 'Pick a plan from billing.' },
    { status: 'ACTIVE', provider: 'STRIPE', isEntitled: true, hint: /^Renews / },
    { status: 'CANCELED', provider: 'STRIPE', isEntitled: true, hint: /^Cancelled\. Access until / },
    { status: 'ACTIVE', provider: 'ADMIN', isEntitled: true, hint: /^Access until / },
    { status: 'PAST_DUE', provider: 'STRIPE', isEntitled: true, hint: /^Payment failed\. Access until / },
  ])('describes a $provider $status subscription with isEntitled=$isEntitled', async ({ hint, ...subscription }) => {
    getCreditsMock.mockResolvedValue({ credits: 0 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([
      {
        id: 'purchase-1',
        amountCents: 500,
        currency: 'USD',
        provider: 'STRIPE',
        status: 'REFUNDED',
        createdAt: '2024-01-01T00:00:00.000Z',
        product: { name: 'Credits pack' },
      },
    ]);
    getUserSubscriptionsMock.mockResolvedValue([
      { id: 's', currentPeriodEnd: '2099-02-01T00:00:00.000Z', plan: { id: 'p', name: 'Pro' }, ...subscription },
    ]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText(hint)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Refunded/)).toBeInTheDocument();
  });

  test('leaves out features that are switched off, including their requests', async () => {
    Object.assign(appEnv.features, { store: false, subscriptions: false, billing: false });

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Hello, Jane')).toBeInTheDocument();
    expect(screen.queryByText('Credits')).not.toBeInTheDocument();
    expect(screen.queryByText('Billing')).not.toBeInTheDocument();
    expect(getCreditsMock).not.toHaveBeenCalled();
    expect(getUserSubscriptionsMock).not.toHaveBeenCalled();

    Object.assign(appEnv.features, { store: true, subscriptions: true, billing: true });
  });

  test.each([
    { store: true, subscriptions: false },
    { store: false, subscriptions: true },
  ])('shows only the feature that is on: %o', async (features) => {
    Object.assign(appEnv.features, features);
    getCreditsMock.mockResolvedValue({ credits: 0 });
    getPremiumPackStatusMock.mockResolvedValue({ hasPremiumPack: false });
    getPurchasesMock.mockResolvedValue([]);
    getUserSubscriptionsMock.mockResolvedValue([]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    await screen.findByText('Hello, Jane');
    expect(Boolean(screen.queryByText('Recent purchases'))).toBe(features.store);
    expect(Boolean(screen.queryByText('Subscriptions'))).toBe(features.subscriptions);
    Object.assign(appEnv.features, { store: true, subscriptions: true });
  });
});
