import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from '../../../src/api/http';
import type { UserDetail } from '../../../src/api/types';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), adminRole: 'SUPER_ADMIN' }));

const billing = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../../src/app/billing', () => ({ get billingEnabled() { return billing.enabled; } }));
afterEach(() => { billing.enabled = true; });

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ apiFetch: mocks.apiFetch, user: { id: 'admin-1', adminRole: mocks.adminRole, adminMfaEnabled: true } }),
}));

import { UserDetailPage } from '../../../src/features/users/UserDetailPage';

const catalogEntry = { description: null, priceCents: 100, currency: 'USD', value: 1, isConsumable: true };

const baseUser: UserDetail = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  phoneNumber: null,
  bio: null,
  birthdate: null,
  profilePhotoUrl: null,
  emailVerified: true,
  emailVerifiedAt: null,
  credits: 10,
  status: 'ACTIVE',
  isActive: true,
  isStaff: false,
  adminRole: null,
  adminMfaEnabled: false,
  attribution: null,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
  lastSeenAt: null,
  subscriptions: [],
  oneTimePurchases: [],
  _count: { subscriptions: 0, oneTimePurchases: 0 },
};

/** A small stand-in for the backend. Tests change `users` or replace `mutate`. */
let users: Record<string, UserDetail | Error>;
let mutate: (path: string, body: Record<string, unknown>) => unknown;

function mutations() {
  return mocks.apiFetch.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
}

async function renderUser(id = 'user-1') {
  const router = createMemoryRouter([{ path: '/users/:userId', element: <UserDetailPage /> }], {
    initialEntries: [`/users/${id}`],
  });
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(screen.queryByText('Loading user detail...')).not.toBeInTheDocument());
  return router;
}

async function typeInto(label: RegExp, value: string) {
  await userEvent.clear(screen.getByLabelText(label));
  await userEvent.type(screen.getByLabelText(label), value);
}

const typeCode = (index: number) => userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[index], '123456');
const click = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

describe('UserDetailPage safety', () => {
  beforeEach(() => {
    mocks.adminRole = 'SUPER_ADMIN';
    users = { 'user-1': baseUser, 'user-2': { ...baseUser, id: 'user-2', name: 'Grace', credits: 0 } };
    mutate = (_path, body) => ({ ...baseUser, ...body });
    mocks.apiFetch.mockReset();
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method && init.method !== 'GET') return mutate(path, JSON.parse(String(init.body)));
      if (path === '/api/admin/subscription-plans') return [{ ...catalogEntry, id: 'sub.monthly', name: 'Monthly', interval: 'MONTH' }];
      if (path === '/api/admin/products') return [{ ...catalogEntry, id: 'credits', name: 'Credits' }];
      const user = users[path.replace('/api/admin/users/', '')];
      if (user instanceof Error) throw user;
      return user;
    });
  });

  it('keeps the user editable with billing disabled and makes no catalog requests', async () => {
    billing.enabled = false;
    await renderUser();

    expect(screen.getByRole('heading', { name: 'Ada' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save user' })).toBeInTheDocument();
    expect(screen.queryByText(/^(Subscriptions|Purchases|Grant Subscription|Grant Purchase)$/)).not.toBeInTheDocument();
    expect(mocks.apiFetch.mock.calls.map(([path]) => path)).toEqual(['/api/admin/users/user-1']);
  });

  it('sends a sensitive change only after it was reviewed', async () => {
    await renderUser();
    await typeInto(/^email$/i, 'new@example.com');
    await typeCode(0);
    await click('Save user');

    const review = await screen.findByRole('group', { name: 'Confirm changes to Ada' });
    expect(review).toHaveFocus();
    expect(review).toHaveTextContent('Email: ada@example.com → new@example.com');
    expect(mutations()).toHaveLength(0);

    await click('Cancel');
    expect(screen.queryByRole('group', { name: /confirm changes/i })).not.toBeInTheDocument();
    expect(mutations()).toHaveLength(0);

    await click('Save user');
    await click('Confirm changes');
    expect(await screen.findByText('User updated.')).toBeInTheDocument();
    expect(mutations()).toHaveLength(1);
  });

  it('drops a review when the form changes after it', async () => {
    await renderUser();
    await typeInto(/^credits$/i, '20');
    await typeCode(0);
    await click('Save user');
    await screen.findByRole('button', { name: 'Confirm changes' });

    await userEvent.type(screen.getByLabelText(/^credits$/i), '0');

    expect(screen.queryByRole('button', { name: 'Confirm changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save user' })).toBeInTheDocument();
  });

  it('does not overwrite credits that changed since the page was loaded', async () => {
    await renderUser();
    await typeInto(/^credits$/i, '20');
    await userEvent.type(screen.getByLabelText(/^bio$/i), 'VIP');
    await typeCode(0);
    await click('Save user');

    users['user-1'] = { ...baseUser, credits: 60 };
    mutate = (_path, body) => {
      expect(body).toMatchObject({ credits: 20, expectedCredits: 10 });
      throw new ApiError('The credits of this user have changed.', 409, null, 'CREDITS_CHANGED');
    };
    await click('Confirm changes');

    expect(await screen.findByText(/Credits changed from 10 to 60 since this page was loaded\. Nothing was saved/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^credits$/i)).toHaveValue(20);
    expect(screen.getByLabelText(/^bio$/i)).toHaveValue('VIP');

    await click('Save user');
    expect(await screen.findByText('Credits: 60 → 20')).toBeInTheDocument();
  });

  it('says that nothing was saved when the changed credits cannot be loaded', async () => {
    mutate = () => {
      users['user-1'] = new Error('Backend unavailable');
      throw new ApiError('The credits of this user have changed.', 409, null, 'CREDITS_CHANGED');
    };
    await renderUser();
    await typeInto(/^credits$/i, '20');
    await typeCode(0);
    await click('Save user');
    await click('Confirm changes');

    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was saved. Backend unavailable');
  });

  it('asks for a new code and keeps the form when the backend refuses the code', async () => {
    mutate = () => {
      throw new ApiError('Invalid admin MFA code', 403, null, 'ADMIN_MFA_INVALID_CODE');
    };
    await renderUser();
    await typeInto(/^credits$/i, '20');
    await typeCode(0);
    await click('Save user');
    await click('Confirm changes');

    expect(await screen.findByText(/authenticator code is wrong or has expired. Nothing was changed/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^credits$/i)).toHaveValue(20);
    expect(screen.getAllByLabelText(/admin mfa code/i)[0]).toHaveValue('');
  });

  it('shows a permission error from the backend as it is', async () => {
    mutate = () => {
      throw new ApiError('Only a super admin can change a staff account', 403, null);
    };
    await renderUser();
    await userEvent.type(screen.getByLabelText(/^name$/i), ' B');
    await click('Save user');

    expect(await screen.findByRole('alert')).toHaveTextContent('Only a super admin can change a staff account');
    expect(screen.queryByText('User updated.')).not.toBeInTheDocument();
    expect(mutations()).toHaveLength(1);
  });

  it.each([{ _count: null }, { id: 'another-user' }])('keeps the editor usable when update returns invalid user detail', async (fields) => {
    mutate = () => ({ ...baseUser, ...fields });
    await renderUser();
    await userEvent.type(screen.getByLabelText(/^name$/i), ' B');
    await click('Save user');

    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the page and check before saving again.');
    expect(screen.getByLabelText(/^name$/i)).toHaveValue('Ada B');
    expect(mutations()).toHaveLength(1);
  });

  it('keeps unsaved profile edits when a grant refreshes the user', async () => {
    mutate = () => {
      users['user-1'] = { ...baseUser, credits: 60 };
      return { purchases: [{ id: 'purchase-1' }] };
    };
    await renderUser();
    await userEvent.type(screen.getByLabelText(/^bio$/i), 'Half-written');
    await typeCode(2);
    await click('Grant purchase');

    expect(await screen.findByText('Purchase granted.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/^credits$/i)).toHaveValue(60));
    expect(screen.getByLabelText(/^bio$/i)).toHaveValue('Half-written');
  });

  it('keeps edits that are typed while a grant is running', async () => {
    let finish!: (value: unknown) => void;
    mutate = () => new Promise((resolve) => { finish = resolve; });
    await renderUser();
    await typeCode(2);
    await click('Grant purchase');
    await userEvent.type(screen.getByLabelText(/^bio$/i), 'Typed meanwhile');
    users['user-1'] = { ...baseUser, credits: 60 };
    await act(async () => finish({ purchases: [] }));

    await waitFor(() => expect(screen.getByLabelText(/^credits$/i)).toHaveValue(60));
    expect(screen.getByLabelText(/^bio$/i)).toHaveValue('Typed meanwhile');
  });

  it('locks the account form while it is being saved', async () => {
    let finish!: (value: unknown) => void;
    mutate = () => new Promise((resolve) => { finish = resolve; });
    await renderUser();
    await userEvent.type(screen.getByLabelText(/^bio$/i), 'VIP{Tab}');
    await click('Save user');
    expect(screen.getByLabelText(/^bio$/i)).toBeDisabled();

    await act(async () => finish({ ...baseUser, bio: 'VIP' }));
    expect(screen.getByLabelText(/^bio$/i)).toBeEnabled();
  });

  it('shows the user when only the plans and products cannot be loaded', async () => {
    const answer = mocks.apiFetch.getMockImplementation()!;
    let isCatalogDown = true;
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (isCatalogDown && path === '/api/admin/products') throw new Error('Catalog unavailable');
      return answer(path, init);
    });
    await renderUser();

    expect(await screen.findByText('Catalog unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save user' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Grant purchase' })).not.toBeInTheDocument();

    isCatalogDown = false;
    await click('Try again');
    expect(await screen.findByRole('button', { name: 'Grant purchase' })).toBeEnabled();
  });

  it('does not load plans and products for admins who cannot grant them', async () => {
    mocks.adminRole = 'SUPPORT';
    await renderUser();

    expect(mocks.apiFetch.mock.calls.map(([path]) => path)).toEqual(['/api/admin/users/user-1']);
  });

  it('keeps personal data out of the page title', async () => {
    await renderUser();

    expect(screen.getByRole('heading', { name: 'Ada' })).toBeInTheDocument();
    expect(document.title).toBe('User · Template Admin');
  });

  it('dismisses the result of an action', async () => {
    await renderUser();
    await click('Save user');
    expect(await screen.findByText('No changes to save.')).toBeInTheDocument();
    await click('Dismiss');
    expect(screen.queryByText('No changes to save.')).not.toBeInTheDocument();
  });

  it('does not report a confirmed grant as failed when only the refresh fails', async () => {
    mutate = () => {
      users['user-1'] = new Error('Backend unavailable');
      return { id: 'subscription-1' };
    };
    await renderUser();
    await typeCode(1);
    await click('Apply subscription');

    expect(await screen.findByText(/Subscription updated\. The page could not be refreshed/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('repeats a grant with the same request ID after a lost answer, and uses a new ID for the next grant', async () => {
    const ids: unknown[] = [];
    let answer: () => unknown = () => {
      throw new NetworkError(new TypeError('Failed to fetch'));
    };
    mutate = (_path, body) => {
      ids.push(body.requestId);
      return answer();
    };
    await renderUser();
    await typeCode(2);
    await click('Grant purchase');
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not confirm this grant.*not applied twice/);

    answer = () => ({ purchases: [] });
    await click('Grant purchase');
    expect(await screen.findByText('Purchase granted.')).toBeInTheDocument();
    expect(ids[1]).toBe(ids[0]);

    await typeCode(2);
    await click('Grant purchase');
    await waitFor(() => expect(ids).toHaveLength(3));
    expect(ids[2]).not.toBe(ids[0]);
  });

  it.each([
    ['the grant is changed', async () => typeInto(/^hours to add$/i, '48'), new NetworkError(null)],
    ['the backend ended the request', async () => undefined, new ApiError('Request ID was already used', 409, null, 'REQUEST_ENDED')],
  ])('uses a new request ID when %s', async (_label, change, error) => {
    const ids: unknown[] = [];
    mutate = (_path, body) => {
      ids.push(body.requestId);
      throw error;
    };
    await renderUser();
    await typeCode(1);
    await click('Apply subscription');
    await screen.findByRole('alert');
    await change();
    await click('Apply subscription');

    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[1]).not.toBe(ids[0]);
  });

  it('can deliberately start a distinct grant after a lost response, even without browser storage', async () => {
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage disabled'); });
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage disabled'); });
    const ids: unknown[] = [];
    let lost = true;
    mutate = (_path, body) => {
      ids.push(body.requestId);
      if (lost) throw new NetworkError(null);
      return { purchases: [] };
    };

    try {
      await renderUser();
      await typeCode(2);
      await click('Grant purchase');
      await screen.findByText(/did not confirm this grant/);
      await click('Grant purchase');
      await screen.findByText(/did not confirm this grant/);
      expect(ids[1]).toBe(ids[0]);

      const startNew = screen.getAllByRole('button', { name: 'Start a new grant' })[1];
      await typeInto(/^quantity$/i, '101');
      await userEvent.click(startNew);
      expect(await screen.findByRole('alert')).toHaveTextContent(/Quantity.*100/);
      expect(ids).toHaveLength(2);

      await typeInto(/^quantity$/i, '1');
      await userEvent.click(startNew);
      expect(await screen.findByText(/Ready to submit a separate grant/)).toBeInTheDocument();
      expect(screen.getAllByLabelText(/admin mfa code/i)[2]).toHaveValue('');

      lost = false;
      await typeCode(2);
      await click('Grant purchase');
      expect(await screen.findByText('Purchase granted.')).toBeInTheDocument();
      expect(ids[2]).not.toBe(ids[0]);
      await typeCode(2);
      await click('Grant purchase');
      await waitFor(() => expect(ids).toHaveLength(4));
      expect(ids[3]).not.toBe(ids[2]);
    } finally {
      read.mockRestore();
      write.mockRestore();
    }
  });

  it('shows when a purchase amount could not be verified and its access was revoked', async () => {
    users['user-1'] = {
      ...baseUser,
      oneTimePurchases: [{
        id: 'purchase-revoked', status: 'REFUNDED', provider: 'STRIPE',
        createdAt: baseUser.createdAt, amountCents: 500, currency: 'USD',
        amountVerified: false, paymentAccessRevoked: true,
        product: { id: 'credits', name: 'Credits', description: null },
      }],
    };

    await renderUser();
    const row = await screen.findByRole('row', { name: /Amount unavailable/ });
    expect(row).toHaveTextContent('Access revoked');
    expect(row).not.toHaveTextContent('$5.00');
  });

  it('asks for a new code when the backend refuses the code of a grant', async () => {
    mutate = () => {
      throw new ApiError('Invalid admin MFA code', 403, null, 'ADMIN_MFA_INVALID_CODE');
    };
    await renderUser();
    await typeInto(/^quantity$/i, '3');
    await typeCode(2);
    await click('Grant purchase');

    expect(await screen.findByRole('alert')).toHaveTextContent(/code is wrong or has expired/);
    expect(screen.getAllByLabelText(/admin mfa code/i)[2]).toHaveValue('');
    expect(screen.getByLabelText(/^quantity$/i)).toHaveValue(3);
  });

  it('sends a grant once when the button is clicked repeatedly', async () => {
    let finish!: (value: unknown) => void;
    mutate = () => new Promise((resolve) => { finish = resolve; });
    await renderUser();
    await typeCode(2);
    await userEvent.dblClick(screen.getByRole('button', { name: 'Grant purchase' }));

    expect(mutations()).toHaveLength(1);
    await act(async () => finish({ purchases: [] }));
  });

  it('keeps status and enabled in agreement, as the backend requires', async () => {
    await renderUser();

    await userEvent.click(screen.getByLabelText('Enabled'));
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('INACTIVE');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'ACTIVE');
    expect(screen.getByLabelText('Enabled')).toBeChecked();

    await userEvent.click(screen.getByLabelText('Enabled'));
    await userEvent.click(screen.getByLabelText('Enabled'));
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('ACTIVE');
  });

  it('does not offer to clear the role of a staff account, which the backend refuses', async () => {
    users['user-1'] = { ...baseUser, isStaff: true, adminRole: 'BILLING' };
    await renderUser();

    expect(screen.queryByRole('option', { name: 'No admin role' })).not.toBeInTheDocument();
  });

  it('lets only super admins grant billing items to a staff account', async () => {
    users['user-1'] = { ...baseUser, isStaff: true, adminRole: 'BILLING' };
    mocks.adminRole = 'BILLING';
    await renderUser();

    expect(await screen.findByText(/Only a super admin can grant billing items/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Grant purchase' })).not.toBeInTheDocument();
  });

  it('does not let super admins remove their own access', async () => {
    users['admin-1'] = { ...baseUser, id: 'admin-1', isStaff: true, adminRole: 'SUPER_ADMIN' };
    await renderUser('admin-1');

    expect(screen.getByRole('combobox', { name: 'Status' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Admin role' })).toBeDisabled();
    expect(screen.getByLabelText('Staff access')).toBeDisabled();
    expect(screen.getByLabelText('Enabled')).toBeDisabled();
    expect(screen.getByText(/This is your own account/)).toBeInTheDocument();
  });

  it('never shows one user under the address of another', async () => {
    const router = await renderUser();
    await typeInto(/^credits$/i, '999');
    await typeCode(0);
    users['user-2'] = new Error('User not found');

    await act(() => router.navigate('/users/user-2'));

    expect(await screen.findByText('User not found')).toBeInTheDocument();
    expect(screen.queryByText('Ada')).not.toBeInTheDocument();

    users['user-2'] = { ...baseUser, id: 'user-2', name: 'Grace', credits: 0 };
    await click('Try again');
    expect(await screen.findByRole('heading', { name: 'Grace' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^credits$/i)).toHaveValue(0);
    expect(screen.getAllByLabelText(/admin mfa code/i)[0]).toHaveValue('');
  });

  it('explains access, cancellation and refunds with the data of the server', async () => {
    const subscription = {
      provider: 'STRIPE',
      currentPeriodStart: '2024-01-01T00:00:00.000Z',
      currentPeriodEnd: '2024-02-01T00:00:00.000Z',
      canceledAt: null,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      stripeSubscriptionId: null,
      appleOriginalTransactionId: null,
      googlePurchaseToken: null,
      plan: { ...catalogEntry, id: 'sub.monthly', name: 'Monthly', interval: 'MONTH' as const, stripePriceId: null, appleProductId: null, googleProductId: null },
    };
    const purchase = {
      amountCents: 1000,
      currency: 'JPY',
      provider: 'STRIPE',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      stripePaymentIntentId: null,
      appleTransactionId: null,
      googleOrderId: null,
      product: { ...catalogEntry, id: 'credits', name: 'Credits', isConsumable: true, metadata: null, stripeProductId: null, appleProductId: null, googleProductId: null },
    };
    users['user-1'] = {
      ...baseUser,
      subscriptions: [
        { ...subscription, id: 's1', status: 'CANCELED', isEntitled: true, canceledAt: '2024-01-15T00:00:00.000Z' },
        { ...subscription, id: 's2', status: 'PAST_DUE', isEntitled: true },
        // The dates look fine, but the server says no: the server wins.
        { ...subscription, id: 's3', status: 'ACTIVE', isEntitled: false, currentPeriodEnd: '2999-01-01T00:00:00.000Z' },
      ],
      oneTimePurchases: [
        { ...purchase, id: 'p1', status: 'SUCCEEDED', refundedAmountCents: 400 },
        { ...purchase, id: 'p2', status: 'REFUNDED', refundedAmountCents: 1000 },
      ],
    };
    await renderUser();

    expect(screen.getByText('Has access until the period ends, will not renew')).toBeInTheDocument();
    expect(screen.getByText(/^Canceled /)).toBeInTheDocument();
    expect(screen.getByText('Has access during the grace period, payment failed')).toBeInTheDocument();
    expect(screen.getByText('No access')).toBeInTheDocument();
    expect(screen.getAllByText('¥1,000')).toHaveLength(2);
    expect(screen.getByText('¥400 refunded')).toBeInTheDocument();
    expect(screen.getAllByText(/refunded$/)).toHaveLength(1);
  });
});
