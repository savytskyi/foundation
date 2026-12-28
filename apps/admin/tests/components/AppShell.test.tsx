import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminSessionUser } from '../../src/api/types';

const adminUser: AdminSessionUser = {
  id: 'admin-1',
  name: 'Ada Admin',
  email: 'ada@example.com',
  isStaff: true,
  adminRole: 'SUPER_ADMIN',
  adminMfaEnabled: true,
  isActive: true,
  emailVerified: true,
};

const mocks = vi.hoisted(() => ({
  logout: vi.fn(),
  currentUser: { value: null as AdminSessionUser | null },
}));

const billing = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../src/app/billing', () => ({ get billingEnabled() { return billing.enabled; } }));
afterEach(() => { billing.enabled = true; });

vi.mock('../../src/app/AuthProvider', () => ({
  useAuth: () => ({
    user: mocks.currentUser.value,
    logout: mocks.logout,
  }),
}));

import { AppShell } from '../../src/components/AppShell';

function renderShell(path = '/subscription-plans', Shell = AppShell) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/users" element={<div>Users child route</div>} />
          <Route path="/subscription-plans" element={<div>Plans child route</div>} />
          <Route path="/products" element={<div>Products child route</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('AppShell', () => {
  beforeEach(() => {
    mocks.logout.mockReset();
    mocks.currentUser.value = adminUser;
  });

  it('offers a keyboard shortcut to content and focuses it after navigation', async () => {
    const user = userEvent.setup();
    renderShell();
    const main = screen.getByRole('main');
    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#' + main.id);
    await user.tab();
    await user.keyboard('{Enter}');
    expect(main).toHaveTextContent('Users child route');
    expect(main).toHaveFocus();
  });

  it('renders admin navigation, identity, and the active child route', async () => {
    renderShell();

    expect(screen.getByText('Admin Panel')).toBeInTheDocument();
    expect(screen.getByText('Ada Admin')).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(screen.getByText('Plans child route')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/users');
    expect(screen.getByRole('link', { name: 'Products' })).toHaveAttribute('href', '/products');
    expect(screen.getByRole('link', { name: 'Subscription Plans' })).toHaveClass('sidebar__link--active');

    await userEvent.click(screen.getByRole('button', { name: /logout/i }));

    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it('shows user navigation without any catalog links with billing off', async () => {
    billing.enabled = false;
    vi.resetModules();
    const { AppShell: BillingFreeShell } = await import('../../src/components/AppShell');
    renderShell('/users', BillingFreeShell);

    expect(screen.getByRole('link', { name: 'Users' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Products|Subscription Plans/ })).not.toBeInTheDocument();
    expect(screen.getByText('Users child route')).toBeInTheDocument();
  });

  it('uses a no-email fallback for admins without an email address', () => {
    mocks.currentUser.value = { ...adminUser, email: null };

    renderShell('/users');

    expect(screen.getByText('No email')).toBeInTheDocument();
    expect(screen.getByText('Users child route')).toBeInTheDocument();
  });
});
