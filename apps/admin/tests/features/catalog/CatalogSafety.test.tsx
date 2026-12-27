import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from '../../../src/api/http';
import type { Product } from '../../../src/api/types';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({ apiFetch: mocks.apiFetch, user: { id: 'admin-1', adminRole: 'BILLING', adminMfaEnabled: true } }),
}));

import { UnsavedChangesGuard } from '../../../src/app/UnsavedChanges';
import { ProductsPage } from '../../../src/features/catalog/ProductsPage';

const makeProduct = (overrides: Partial<Product>): Product => ({
  id: 'product-1',
  name: 'Small pack',
  description: null,
  priceCents: 499,
  currency: 'USD',
  isConsumable: true,
  value: 50,
  metadata: null,
  stripeProductId: 'prod_1',
  appleProductId: null,
  googleProductId: null,
  ...overrides,
});

/** A small stand-in for the backend. */
let products: Product[] | Error;
let mutate: (path: string, body: Record<string, unknown>) => unknown;

async function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/products', element: <UnsavedChangesGuard><ProductsPage /></UnsavedChangesGuard> },
    ],
    { initialEntries: ['/products'] },
  );
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(screen.queryByText('Loading products...')).not.toBeInTheDocument());
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const nameField = () => screen.getByLabelText('Name');
const mutations = () => mocks.apiFetch.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');

describe('catalog safety', () => {
  beforeEach(() => {
    products = [makeProduct({}), makeProduct({ id: 'product-2', name: 'Big pack' })];
    mutate = () => ({});
    mocks.apiFetch.mockReset();
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method && init.method !== 'GET') return mutate(path, JSON.parse(String(init.body)));
      if (products instanceof Error) throw products;
      return products;
    });
  });

  it('asks before another entry replaces unsaved edits', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await renderPage();
    await click('Edit Small pack');
    expect(confirm).not.toHaveBeenCalled();

    await userEvent.type(nameField(), ' plus');
    await click('Edit Big pack');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(nameField()).toHaveValue('Small pack plus');

    confirm.mockReturnValue(true);
    await click('Edit Big pack');
    expect(nameField()).toHaveValue('Big pack');
  });

  it('does not send an edit without changes', async () => {
    await renderPage();
    await click('Edit Small pack');
    await click('Save changes');

    expect(await screen.findByText('No changes to save.')).toBeInTheDocument();
    expect(mutations()).toHaveLength(0);

    await click('Dismiss');
    expect(screen.queryByText('No changes to save.')).not.toBeInTheDocument();
  });

  it('asks for a new code and keeps the form when the backend refuses the code', async () => {
    mutate = () => {
      throw new ApiError('Invalid admin MFA code', 403, null, 'ADMIN_MFA_INVALID_CODE');
    };
    await renderPage();
    await click('Edit Small pack');
    await userEvent.type(nameField(), ' plus');
    await userEvent.type(screen.getByLabelText('Admin MFA code'), '123456{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(/code is wrong or has expired\. Nothing was changed/);
    expect(nameField()).toHaveValue('Small pack plus');
    expect(screen.getByLabelText('Admin MFA code')).toHaveValue('');
  });

  it('locks the form while saving, so nothing typed then can be lost', async () => {
    let finish!: (value: unknown) => void;
    mutate = () => new Promise((resolve) => { finish = resolve; });
    await renderPage();
    await userEvent.type(nameField(), 'New pack');
    await userEvent.type(screen.getByLabelText('Admin MFA code'), '123456{Enter}');

    expect(nameField()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit Small pack' })).toBeDisabled();
    expect(mutations()).toHaveLength(1);

    await act(async () => finish({}));
    expect(nameField()).toBeEnabled();
  });

  it('reports a confirmed save as saved when only the reload fails, and can load again', async () => {
    mutate = () => {
      products = new Error('Backend unavailable');
      return {};
    };
    await renderPage();
    await userEvent.type(nameField(), 'New pack');
    await userEvent.type(screen.getByLabelText('Admin MFA code'), '123456');
    await click('Create product');

    expect(await screen.findByText('Product created.')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Backend unavailable');
    expect(within(screen.getByRole('region', { name: 'Current products' })).getByText('Small pack')).toBeInTheDocument();

    products = [makeProduct({ name: 'New pack' })];
    await click('Try again');
    expect(await screen.findByText('New pack')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not claim that a save without an answer failed', async () => {
    mutate = () => {
      throw new NetworkError(null);
    };
    await renderPage();
    await userEvent.type(nameField(), 'New pack');
    await userEvent.type(screen.getByLabelText('Admin MFA code'), '123456');
    await click('Create product');

    expect(await screen.findByRole('alert')).toHaveTextContent(/may have been applied/);
    expect(nameField()).toHaveValue('New pack');
  });
});
