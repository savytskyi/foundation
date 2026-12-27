import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AppShell } from './AppShell';

const logoutMock = vi.fn().mockResolvedValue(undefined);
const apiFetchMock = vi.fn();
const useAuthMock = vi.fn();

vi.mock('../session/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

describe('AppShell', () => {
  const authenticatedUser = {
    name: 'Jane Developer',
    email: 'jane@example.com',
    phoneNumber: null,
    emailVerified: true,
  };

  beforeEach(() => {
    logoutMock.mockClear();
    apiFetchMock.mockReset();
    useAuthMock.mockReset();
    useAuthMock.mockReturnValue({
      user: authenticatedUser,
      logout: logoutMock,
      apiFetch: apiFetchMock,
    });
  });

  test('renders navigation, the current title, and nested content', () => {
    render(
      <MemoryRouter initialEntries={['/billing']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/billing" element={<div>Billing content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Billing').length).toBeGreaterThan(0);
    expect(screen.getByText('Billing content')).toBeInTheDocument();
    expect(screen.getByText('Jane Developer')).toBeInTheDocument();
  });

  test('uses the overview title for unmatched routes and logs out', async () => {
    render(
      <MemoryRouter initialEntries={['/unknown']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="*" element={<div>Unknown route</div>} />
          </Route>
          <Route path="/login" element={<div>Login route</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Overview').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Logout' })[0]);
    expect(await screen.findByText('Login route')).toBeInTheDocument();
    expect(logoutMock).toHaveBeenCalled();
  });

  test('shows the email verification banner and resends the verification email', async () => {
    apiFetchMock.mockResolvedValueOnce({
      message: 'Verification email sent successfully',
      email: 'jane@example.com',
    });
    useAuthMock.mockReturnValue({
      user: {
        ...authenticatedUser,
        emailVerified: false,
      },
      logout: logoutMock,
      apiFetch: apiFetchMock,
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<div>Dashboard content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Email not verified')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send verification email' }));

    expect(apiFetchMock).toHaveBeenCalledWith('/api/auth/resend-verification', { method: 'POST' });
    expect(await screen.findByText('Verification email sent to jane@example.com.')).toBeInTheDocument();
  });

  test('surfaces verification resend failures and restores the action state', async () => {
    apiFetchMock.mockRejectedValueOnce('timeout');
    useAuthMock.mockReturnValue({
      user: {
        ...authenticatedUser,
        emailVerified: false,
      },
      logout: logoutMock,
      apiFetch: apiFetchMock,
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<div>Dashboard content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send verification email' }));

    expect(await screen.findByText('Unable to send verification email.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send verification email' })).toBeEnabled();
  });

  test('uses account fallbacks and backend verification error messages', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('Email service unavailable'));
    useAuthMock.mockReturnValue({
      user: {
        name: null,
        email: null,
        phoneNumber: null,
        emailVerified: false,
      },
      logout: logoutMock,
      apiFetch: apiFetchMock,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<div>Dashboard content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Guest')).toBeInTheDocument();
    expect(screen.getByText('No contact method')).toBeInTheDocument();
    expect(screen.queryByText('Email not verified')).not.toBeInTheDocument();

    unmount();
    useAuthMock.mockReturnValue({
      user: {
        ...authenticatedUser,
        emailVerified: false,
      },
      logout: logoutMock,
      apiFetch: apiFetchMock,
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<div>Dashboard content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send verification email' }));
    expect(await screen.findByText('Email service unavailable')).toBeInTheDocument();
  });

  test('looks again for a verified e-mail address when the user comes back', () => {
    const refreshProfile = vi.fn();
    const auth = { logout: logoutMock, apiFetch: apiFetchMock, refreshProfile };
    useAuthMock.mockReturnValue({ ...auth, user: { ...authenticatedUser, emailVerified: false } });
    const shell = (
      <MemoryRouter>
        <AppShell />
      </MemoryRouter>
    );
    const view = render(shell);
    fireEvent.focus(window);
    expect(refreshProfile).toHaveBeenCalledTimes(1);

    useAuthMock.mockReturnValue({ ...auth, user: authenticatedUser });
    view.unmount();
    render(shell);
    fireEvent.focus(window);
    expect(refreshProfile).toHaveBeenCalledTimes(1);
  });

  test('leaves switched-off features out of the navigation', async () => {
    vi.stubEnv('VITE_FEATURE_STORE', 'false');
    vi.stubEnv('VITE_FEATURE_SUBSCRIPTIONS', 'false');
    vi.resetModules();
    const { AppShell: SmallShell } = await import('./AppShell');
    const router = await import('react-router-dom');
    render(
      <router.MemoryRouter>
        <SmallShell />
      </router.MemoryRouter>,
    );
    expect(screen.queryByText('Store')).not.toBeInTheDocument();
    expect(screen.queryByText('Billing')).not.toBeInTheDocument();
    expect(screen.getAllByText('Profile').length).toBeGreaterThan(0);
    vi.unstubAllEnvs();
  });

  describe('moving between pages', () => {
    function Broken(): never {
      throw new Error('Page crashed');
    }

    function renderShell(path: string) {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/dashboard" element={<div>Dashboard content</div>} />
              <Route path="/profile" element={<div>Profile content</div>} />
              <Route path="/store" element={<Broken />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    }

    test('names the page and moves the focus to it, but not on the first page', () => {
      renderShell('/dashboard');
      expect(document.title).toMatch(/^Overview · /);
      expect(document.body).toHaveFocus();

      fireEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0]);
      expect(document.title).toMatch(/^Profile · /);
      expect(screen.getByRole('main')).toHaveFocus();
    });

    test('a broken page leaves the navigation working', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const reload = vi.fn();
      vi.stubGlobal('location', { ...window.location, reload });
      renderShell('/store');

      expect(screen.getByRole('alert')).toHaveTextContent('This page could not be shown.');
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(reload).toHaveBeenCalled();
      vi.unstubAllGlobals();

      fireEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0]);
      expect(screen.getByText('Profile content')).toBeInTheDocument();
    });
  });
});
