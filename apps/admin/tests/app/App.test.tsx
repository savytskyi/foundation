import { MemoryRouter, Outlet } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const billing = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../src/app/billing', () => ({ get billingEnabled() { return billing.enabled; } }));
afterEach(() => { billing.enabled = true; });

vi.mock('../../src/app/RequireAuth', () => ({
  RequireAuth: () => <Outlet />,
}));

vi.mock('../../src/components/AppShell', () => ({
  AppShell: () => (
    <div>
      <div>App shell</div>
      <Outlet />
    </div>
  ),
}));

vi.mock('../../src/features/auth/LoginPage', () => ({
  LoginPage: () => <div>Login route</div>,
}));

vi.mock('../../src/features/catalog/ProductsPage', () => ({
  ProductsPage: () => <div>Products route</div>,
}));

vi.mock('../../src/features/catalog/SubscriptionPlansPage', () => ({
  SubscriptionPlansPage: () => <div>Subscription plans route</div>,
}));

vi.mock('../../src/features/users/UserDetailPage', () => ({
  UserDetailPage: () => <div>User detail route</div>,
}));

vi.mock('../../src/features/users/UsersPage', () => ({
  UsersPage: () => <div>Users route</div>,
}));

import { App } from '../../src/app/App';

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App routes', () => {
  it.each([
    ['/login', 'Login route'],
    ['/users', 'Users route'],
    ['/users/user-1', 'User detail route'],
    ['/subscription-plans', 'Subscription plans route'],
    ['/products', 'Products route'],
  ])('renders %s through the expected route', (path, expectedText) => {
    renderApp(path);

    expect(screen.getByText(expectedText)).toBeInTheDocument();
  });

  it.each(['/products', '/subscription-plans'])('redirects %s to users with billing off', (path) => {
    billing.enabled = false;
    renderApp(path);

    expect(screen.getByText('Users route')).toBeInTheDocument();
    expect(screen.queryByText(/Products route|Subscription plans route/)).not.toBeInTheDocument();
  });

  it('redirects the admin root and unknown paths to users', () => {
    renderApp('/unknown-route');

    expect(screen.getByText('Users route')).toBeInTheDocument();
    expect(screen.getByText('App shell')).toBeInTheDocument();
  });
});
