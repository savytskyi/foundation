import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/http';
import type { AdminRole, Product, SubscriptionPlan } from '../../../src/api/types';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  currentAdminRole: { value: 'SUPPORT' as AdminRole | null },
  currentAdminMfaEnabled: { value: true },
}));

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({
    apiFetch: mocks.apiFetch,
    user: {
      id: 'admin-1',
      name: 'Admin User',
      email: 'admin@example.com',
      isStaff: true,
      adminRole: mocks.currentAdminRole.value,
      adminMfaEnabled: mocks.currentAdminMfaEnabled.value,
      isActive: true,
      emailVerified: true,
    },
  }),
}));

import { ProductsPage } from '../../../src/features/catalog/ProductsPage';
import { SubscriptionPlansPage } from '../../../src/features/catalog/SubscriptionPlansPage';

const product: Product = {
  id: 'product-1',
  name: 'Credits Pack',
  description: null,
  priceCents: 499,
  currency: 'USD',
  isConsumable: true,
  value: 50,
  metadata: null,
  stripeProductId: null,
  appleProductId: null,
  googleProductId: null,
};

const plan: SubscriptionPlan = {
  id: 'plan-1',
  name: 'Pro Plan',
  description: null,
  priceCents: 999,
  currency: 'USD',
  interval: 'MONTH',
  stripePriceId: null,
  appleProductId: null,
  googleProductId: null,
};

function mockApiFetch({
  products = [product],
  plans = [plan],
}: {
  products?: Product[];
  plans?: SubscriptionPlan[];
} = {}) {
  mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/api/admin/products' && init?.method === 'POST') {
      return { ...product, id: 'product-2' };
    }

    if (path === '/api/admin/products/product-1' && init?.method === 'PATCH') {
      return { ...product, name: 'Updated Credits Pack' };
    }

    if (path === '/api/admin/subscription-plans' && init?.method === 'POST') {
      return { ...plan, id: 'plan-2' };
    }

    if (path === '/api/admin/subscription-plans/plan-1' && init?.method === 'PATCH') {
      return { ...plan, name: 'Updated Pro Plan' };
    }

    if (path === '/api/admin/products') {
      return products;
    }

    if (path === '/api/admin/subscription-plans') {
      return plans;
    }

    throw new Error(`Unexpected request: ${path}`);
  });
}

function getRequestBody(path: string, method: string) {
  const call = mocks.apiFetch.mock.calls.find(([requestPath, init]) => requestPath === path && init?.method === method);

  if (!call) {
    throw new Error(`Request was not made: ${method} ${path}`);
  }

  return JSON.parse(String(call[1]?.body));
}

function getMutationCalls() {
  return mocks.apiFetch.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
}

describe('catalog role access', () => {
  beforeEach(() => {
    mocks.apiFetch.mockReset();
    mocks.currentAdminRole.value = 'SUPPORT';
    mocks.currentAdminMfaEnabled.value = true;
    mockApiFetch();
  });

  it('renders products as read-only for support admins', async () => {
    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Credits Pack')).toBeInTheDocument();
    expect(screen.getByText(/creating or editing products requires a billing or super admin role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('renders products as read-only when the admin has no catalog role', async () => {
    mocks.currentAdminRole.value = null;

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Credits Pack')).toBeInTheDocument();
    expect(screen.getByText(/creating or editing products requires a billing or super admin role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create product/i })).not.toBeInTheDocument();
  });

  it('surfaces product loading failures and leaves the table empty', async () => {
    mocks.apiFetch.mockRejectedValueOnce(new Error('Products unavailable'));

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Products unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Loading products...')).not.toBeInTheDocument();
    expect(screen.getByText('The products could not be loaded.')).toBeInTheDocument();
  });

  it('uses a safe product loading fallback for non-Error failures', async () => {
    mocks.apiFetch.mockRejectedValueOnce('network failed');

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Unable to load products')).toBeInTheDocument();
    expect(screen.queryByText('Loading products...')).not.toBeInTheDocument();
    expect(screen.getByText('The products could not be loaded.')).toBeInTheDocument();
  });

  it('renders non-consumable product definitions distinctly', async () => {
    mockApiFetch({
      products: [
        {
          ...product,
          isConsumable: false,
        },
      ],
    });

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Credits Pack')).toBeInTheDocument();
    expect(screen.getByText('Non-consumable')).toBeInTheDocument();
  });

  it('renders product management controls for billing admins', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Credits Pack')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create product/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument();
  });

  it('requires MFA enrollment before billing admins can manage products', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.currentAdminMfaEnabled.value = false;

    render(<ProductsPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Credits Pack')).toBeInTheDocument();
    expect(screen.getByText('Admin MFA Required')).toBeInTheDocument();
    expect(screen.getByText(/set up admin MFA before creating or editing products/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /set up admin mfa/i })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: /create product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('sends MFA code when creating a product', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(getRequestBody('/api/admin/products', 'POST')).toMatchObject({
      name: 'Bonus Credits',
      mfaCode: '123456',
    });
  });

  it('validates and transforms product create payloads before sending them', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    await userEvent.type(screen.getByLabelText(/description/i), 'Adds bonus credits');
    await userEvent.clear(screen.getByLabelText(/price \(smallest/i));
    await userEvent.type(screen.getByLabelText(/price \(smallest/i), '1299');
    await userEvent.clear(screen.getByLabelText(/^currency$/i));
    await userEvent.type(screen.getByLabelText(/^currency$/i), 'eur');
    await userEvent.clear(screen.getByLabelText(/^value$/i));
    await userEvent.type(screen.getByLabelText(/^value$/i), '25');
    fireEvent.change(screen.getByLabelText(/metadata json/i), {
      target: { value: '{"sku":"bonus","credits":25}' },
    });
    await userEvent.type(screen.getByLabelText(/stripe product id/i), 'prod_bonus');
    await userEvent.type(screen.getByLabelText(/apple product id/i), 'bonus.apple');
    await userEvent.type(screen.getByLabelText(/google product id/i), 'bonus.google');
    await userEvent.selectOptions(screen.getByLabelText(/purchase effect/i), 'credits');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    await waitFor(() => {
      expect(getRequestBody('/api/admin/products', 'POST')).toEqual({
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: 'Bonus Credits',
        description: 'Adds bonus credits',
        priceCents: 1299,
        currency: 'EUR',
        isConsumable: true,
        purchaseEffect: { kind: 'credits' },
        value: 25,
        metadata: { sku: 'bonus', credits: 25 },
        stripeProductId: 'prod_bonus',
        appleProductId: 'bonus.apple',
        googleProductId: 'bonus.google',
        mfaCode: '123456',
      });
    });
  });

  it('shows a clear product metadata error before sending invalid JSON', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    fireEvent.change(screen.getByLabelText(/metadata json/i), {
      target: { value: '{not-json' },
    });
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(await screen.findByText('Metadata must be valid JSON.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('sends only the edited fields of an existing product', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.click(screen.getByRole('button', { name: /edit/i }));
    await userEvent.clear(screen.getByLabelText(/^name$/i));
    await userEvent.type(screen.getByLabelText(/^name$/i), 'Updated Credits Pack');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    // Unchanged fields are left out: they could undo a newer change by another admin.
    await waitFor(() => {
      expect(getRequestBody('/api/admin/products/product-1', 'PATCH')).toEqual({
        name: 'Updated Credits Pack',
        mfaCode: '123456',
      });
    });
    expect(await screen.findByText('Product updated.')).toBeInTheDocument();
  });

  it('cancels product edits without sending a mutation request', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.click(screen.getByRole('button', { name: /edit/i }));
    await userEvent.clear(screen.getByLabelText(/^name$/i));
    await userEvent.type(screen.getByLabelText(/^name$/i), 'Unsaved Product Name');
    await userEvent.click(screen.getByRole('button', { name: /cancel edit/i }));

    expect(screen.getByRole('button', { name: /create product/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^name$/i)).toHaveValue('');
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('surfaces product save failures while keeping the edited values', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/products' && init?.method === 'POST') {
        throw new Error('Product save rejected');
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(await screen.findByText('Product save rejected')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Bonus Credits')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create product/i })).toBeEnabled();
  });

  it('uses a safe product save fallback when the mutation rejects a non-Error value', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/products' && init?.method === 'POST') {
        throw 'save failed';
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(await screen.findByText('Unable to save product')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Bonus Credits')).toBeInTheDocument();
  });

  it('blocks product mutations with malformed MFA before sending a request', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Bonus Credits');
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(await screen.findByText('Admin MFA code must be 6 digits.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('rejects invalid effects and creates a permanent feature with an explicit key after the request ends', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mockApiFetch({ products: [{ ...product, isGrantable: false }] });
    const apiFetch = mocks.apiFetch.getMockImplementation()!;
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST' && getMutationCalls().length === 1) {
        throw new ApiError('Start another request', 409, null, 'REQUEST_ENDED');
      }
      return apiFetch(path, init);
    });

    render(<ProductsPage />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('row', { name: /Credits Pack.*Draft/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^name$/i), 'Report exports');
    await userEvent.type(screen.getByLabelText(/stripe product id/i), 'prod_exports');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    const create = screen.getByRole('button', { name: 'Create product' });
    await userEvent.click(create);
    expect(await screen.findByText('Choose a purchase effect before adding a payment provider.')).toBeInTheDocument();

    const effect = screen.getByLabelText('Purchase effect');
    await userEvent.selectOptions(effect, 'credits');
    await userEvent.click(create);
    expect(await screen.findByText('Enter a credit quantity greater than zero.')).toBeInTheDocument();

    await userEvent.selectOptions(effect, 'feature');
    await userEvent.click(create);
    expect(await screen.findByText(/Enter a feature key/)).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);

    await userEvent.type(screen.getByLabelText('Feature key'), 'report_exports');
    await userEvent.click(create);
    expect(await screen.findByText('Start another request')).toBeInTheDocument();
    await userEvent.click(create);
    expect(await screen.findByText('Product created.')).toBeInTheDocument();
    const [first, second] = getMutationCalls().map(([, init]) => JSON.parse(init.body));
    expect(second).toMatchObject({
      purchaseEffect: { kind: 'feature', key: 'report_exports' },
      stripeProductId: 'prod_exports', isConsumable: false,
    });
    expect(second.requestId).not.toBe(first.requestId);
  });

  it('retains the configured permanent feature key when editing its catalog entry', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mockApiFetch({
      products: [{
        ...product, isConsumable: false, isGrantable: true,
        metadata: { purchaseEffect: { kind: 'feature', key: 'report_exports' } },
      }],
    });
    render(<ProductsPage />, { wrapper: MemoryRouter });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Credits Pack' }));

    expect(screen.getByLabelText('Purchase effect')).toHaveValue('feature');
    expect(screen.getByLabelText('Feature key')).toHaveValue('report_exports');
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('renders subscription plans as read-only for support admins', async () => {
    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Pro Plan')).toBeInTheDocument();
    expect(screen.getByText(/creating or editing plans requires a billing or super admin role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create plan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('renders subscription plans as read-only when the admin has no catalog role', async () => {
    mocks.currentAdminRole.value = null;

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Pro Plan')).toBeInTheDocument();
    expect(screen.getByText(/creating or editing plans requires a billing or super admin role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create plan/i })).not.toBeInTheDocument();
  });

  it('surfaces subscription plan loading failures and leaves the table empty', async () => {
    mocks.apiFetch.mockRejectedValueOnce(new Error('Plans unavailable'));

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Plans unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Loading plans...')).not.toBeInTheDocument();
    expect(screen.getByText('The plans could not be loaded.')).toBeInTheDocument();
  });

  it('uses a safe subscription plan loading fallback for non-Error failures', async () => {
    mocks.apiFetch.mockRejectedValueOnce('network failed');

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Unable to load subscription plans')).toBeInTheDocument();
    expect(screen.queryByText('Loading plans...')).not.toBeInTheDocument();
    expect(screen.getByText('The plans could not be loaded.')).toBeInTheDocument();
  });

  it('renders subscription plan management controls for billing admins', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Pro Plan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create plan/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument();
  });

  it('requires MFA enrollment before billing admins can manage subscription plans', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.currentAdminMfaEnabled.value = false;

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Pro Plan')).toBeInTheDocument();
    expect(screen.getByText('Admin MFA Required')).toBeInTheDocument();
    expect(screen.getByText(/set up admin MFA before creating or editing plans/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /set up admin mfa/i })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: /create plan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('sends MFA code when creating a subscription plan', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Plus Plan');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create plan/i }));

    expect(getRequestBody('/api/admin/subscription-plans', 'POST')).toMatchObject({
      name: 'Plus Plan',
      mfaCode: '123456',
    });
  });

  it('validates and transforms subscription plan create payloads before sending them', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Plus Plan');
    await userEvent.type(screen.getByLabelText(/description/i), 'Annual access');
    await userEvent.clear(screen.getByLabelText(/price \(smallest/i));
    await userEvent.type(screen.getByLabelText(/price \(smallest/i), '1999');
    await userEvent.clear(screen.getByLabelText(/^currency$/i));
    await userEvent.type(screen.getByLabelText(/^currency$/i), 'gbp');
    await userEvent.selectOptions(screen.getByLabelText(/interval/i), 'YEAR');
    await userEvent.type(screen.getByLabelText(/stripe price id/i), 'price_plus');
    await userEvent.type(screen.getByLabelText(/apple product id/i), 'plus.apple');
    await userEvent.type(screen.getByLabelText(/google product id/i), 'plus.google');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create plan/i }));

    await waitFor(() => {
      expect(getRequestBody('/api/admin/subscription-plans', 'POST')).toEqual({
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: 'Plus Plan',
        description: 'Annual access',
        priceCents: 1999,
        currency: 'GBP',
        interval: 'YEAR',
        stripePriceId: 'price_plus',
        appleProductId: 'plus.apple',
        googleProductId: 'plus.google',
        mfaCode: '123456',
      });
    });
  });

  it('sends only the edited fields of an existing plan, with normalized numbers', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.click(screen.getByRole('button', { name: /edit/i }));
    await userEvent.clear(screen.getByLabelText(/^name$/i));
    await userEvent.type(screen.getByLabelText(/^name$/i), 'Annual Pro Plan');
    await userEvent.clear(screen.getByLabelText(/price \(smallest/i));
    await userEvent.type(screen.getByLabelText(/price \(smallest/i), '9999');
    await userEvent.clear(screen.getByLabelText(/^currency$/i));
    await userEvent.type(screen.getByLabelText(/^currency$/i), 'eur');
    await userEvent.selectOptions(screen.getByLabelText(/interval/i), 'YEAR');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(getRequestBody('/api/admin/subscription-plans/plan-1', 'PATCH')).toEqual({
        name: 'Annual Pro Plan',
        priceCents: 9999,
        currency: 'EUR',
        interval: 'YEAR',
        mfaCode: '123456',
      });
    });
    expect(await screen.findByText('Subscription plan updated.')).toBeInTheDocument();
  });

  it('cancels subscription plan edits without sending a mutation request', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.click(screen.getByRole('button', { name: /edit/i }));
    await userEvent.clear(screen.getByLabelText(/^name$/i));
    await userEvent.type(screen.getByLabelText(/^name$/i), 'Unsaved Plan Name');
    await userEvent.click(screen.getByRole('button', { name: /cancel edit/i }));

    expect(screen.getByRole('button', { name: /create plan/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^name$/i)).toHaveValue('');
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('surfaces subscription plan save failures while keeping the edited values', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/subscription-plans' && init?.method === 'POST') {
        throw new Error('Plan save rejected');
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Plus Plan');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create plan/i }));

    expect(await screen.findByText('Plan save rejected')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Plus Plan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create plan/i })).toBeEnabled();
  });

  it('uses a safe subscription plan save fallback when the mutation rejects a non-Error value', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/subscription-plans' && init?.method === 'POST') {
        throw 'save failed';
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Plus Plan');
    await userEvent.type(screen.getByLabelText(/admin mfa code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /create plan/i }));

    expect(await screen.findByText('Unable to save subscription plan')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Plus Plan')).toBeInTheDocument();
  });

  it('blocks subscription plan mutations with malformed MFA before sending a request', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    await screen.findByText('Pro Plan');

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Plus Plan');
    await userEvent.click(screen.getByRole('button', { name: /create plan/i }));

    expect(await screen.findByText('Admin MFA code must be 6 digits.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it.each([
    [/price \(smallest/i, '', /price must be a whole number/i],
    [/^value$/i, '', /value must be a whole number/i],
    [/^currency$/i, 'US', /currency must be a 3-letter code/i],
    [/^name$/i, '', /name must be between 1 and 150/i],
    [/metadata json/i, '[1]', /metadata must be a json object/i],
  ])('does not save a product when %s is %j', async (label, value, message) => {
    mocks.currentAdminRole.value = 'BILLING';
    render(<ProductsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Credits Pack');

    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: 'Pack' } });
    fireEvent.change(screen.getByLabelText(/admin mfa code/i), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await userEvent.click(screen.getByRole('button', { name: /create product/i }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('distinguishes an empty catalog from one that could not be loaded', async () => {
    mockApiFetch({ products: [], plans: [] });

    render(<ProductsPage />, { wrapper: MemoryRouter });
    expect(await screen.findByText('No products yet.')).toBeInTheDocument();
    render(<SubscriptionPlansPage />, { wrapper: MemoryRouter });
    expect(await screen.findByText('No plans yet.')).toBeInTheDocument();
  });
});
