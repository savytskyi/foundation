import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../src/app/AuthProvider';
import { RequireAuth } from '../../src/app/RequireAuth';

vi.mock('../../src/sentry', () => ({
  clearSentryTrail: vi.fn(),
  captureAppError: vi.fn(),
}));

const adminUser = {
  id: 'admin-1',
  name: 'Ada Admin',
  email: 'ada@example.com',
  isStaff: true,
  adminRole: 'SUPER_ADMIN',
  adminMfaEnabled: true,
  isActive: true,
  emailVerified: true,
};

const fetchMock = vi.fn<typeof fetch>();

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function renderProtectedRoute() {
  return render(
    <MemoryRouter initialEntries={['/users']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Login page</div>} />
          <Route element={<RequireAuth />}>
            <Route path="/users" element={<div>Protected users</div>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('RequireAuth', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('renders the protected route after the admin session is restored', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUser }));

    renderProtectedRoute();

    expect(await screen.findByText('Protected users')).toBeInTheDocument();
  });

  it('redirects to login when the admin refresh cookie is invalid', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401));

    renderProtectedRoute();

    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  it('redirects to login when the restored admin session is not MFA enrolled', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      accessToken: 'access-1',
      user: {
        ...adminUser,
        adminMfaEnabled: false,
      },
    }));

    renderProtectedRoute();

    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });
});
