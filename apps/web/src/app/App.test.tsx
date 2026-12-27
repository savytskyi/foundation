import { render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import { appEnv } from '../config/env';
import { App } from './App';

const useAuthMock = vi.fn();

vi.mock('../session/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock('./AppShell', () => ({
  AppShell: () => (
    <div>
      <div>Protected shell</div>
      <Outlet />
    </div>
  ),
}));

vi.mock('../features/auth/AuthPage', () => ({
  AuthPage: ({ initialMode = 'signin' }: { initialMode?: 'signin' | 'register' }) => (
    <div>Auth page: {initialMode}</div>
  ),
}));
vi.mock('../features/auth/PasswordResetPages', () => ({
  ForgotPasswordPage: () => <div>Forgot password page</div>,
  ResetPasswordPage: () => <div>Reset password page</div>,
}));
vi.mock('../features/auth/PhoneVerificationPage', () => ({ PhoneVerificationPage: () => <div>Phone verify</div> }));
vi.mock('../features/dashboard/DashboardPage', () => ({ DashboardPage: () => <div>Dashboard page</div> }));
vi.mock('../features/store/StorePage', () => ({ StorePage: () => <div>Store page</div> }));
vi.mock('../features/billing/BillingPage', () => ({ BillingPage: () => <div>Billing page</div> }));
vi.mock('../features/profile/ProfilePage', () => ({ ProfilePage: () => <div>Profile page</div> }));
vi.mock('../features/settings/SettingsPage', () => ({ SettingsPage: () => <div>Settings page</div> }));

describe('App routes', () => {
  test('shows the boot screen while auth is restoring', () => {
    useAuthMock.mockReturnValue({ isAuthenticated: false, isBootstrapping: true });
    render(
      <MemoryRouter initialEntries={['/auth']}>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByText('Restoring your session...')).toBeInTheDocument();
  });

  test('renders guest routes for unauthenticated users', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: false, isBootstrapping: false });
    render(
      <MemoryRouter initialEntries={['/auth']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Auth page: signin')).toBeInTheDocument();
  });

  test('renders explicit login and signup guest routes', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: false, isBootstrapping: false });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Auth page: signin')).toBeInTheDocument();

    unmount();

    render(
      <MemoryRouter initialEntries={['/signup']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Auth page: register')).toBeInTheDocument();
  });

  test('renders password reset guest routes', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: false, isBootstrapping: false });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/auth/forgot-password']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Forgot password page')).toBeInTheDocument();

    unmount();

    render(
      <MemoryRouter initialEntries={['/auth/reset-password/user-token/reset-token']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Reset password page')).toBeInTheDocument();
  });

  test('redirects authenticated users away from guest routes', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: true, isBootstrapping: false });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();

    unmount();

    render(
      <MemoryRouter initialEntries={['/signup']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });

  test('allows password reset links even when a session exists', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: true, isBootstrapping: false });
    render(
      <MemoryRouter initialEntries={['/auth/reset-password/user-token/reset-token']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Reset password page')).toBeInTheDocument();
  });

  test('redirects unauthenticated users away from protected routes and unknown paths', async () => {
    useAuthMock.mockReturnValue({ isAuthenticated: false, isBootstrapping: false });
    const { rerender } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Auth page: signin')).toBeInTheDocument();

    rerender(
      <MemoryRouter initialEntries={['/missing']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Auth page: signin')).toBeInTheDocument();
  });

  test.each([
    ['/auth/verify-phone', false, 'Phone verify'],
    ['/store', true, 'Store page'],
    ['/billing', true, 'Billing page'],
    ['/profile', true, 'Profile page'],
    ['/settings', true, 'Settings page'],
  ])('opens %s', async (path, isAuthenticated, text) => {
    useAuthMock.mockReturnValue({ isAuthenticated, isBootstrapping: false, user: { id: 'u' } });
    render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  test('has no store and billing pages when those features are off', async () => {
    Object.assign(appEnv.features, { store: false, billing: false });
    useAuthMock.mockReturnValue({ isAuthenticated: true, isBootstrapping: false, user: { id: 'u' } });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/store']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    unmount();
    render(
      <MemoryRouter initialEntries={['/billing']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    Object.assign(appEnv.features, { store: true, billing: true });
  });
});
