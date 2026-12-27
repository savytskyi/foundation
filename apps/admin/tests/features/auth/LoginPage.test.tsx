import { Route, Routes, MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../src/app/AuthProvider';
import { LoginPage } from '../../../src/features/auth/LoginPage';

vi.mock('../../../src/sentry', () => ({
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

const adminUserWithoutMfa = {
  ...adminUser,
  adminMfaEnabled: false,
};

const fetchMock = vi.fn<typeof fetch>();

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

async function renderLoginPage(state?: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/users" element={<div>Users home</div>} />
          <Route path="/products" element={<div>Products home</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Restoring admin session...')).not.toBeInTheDocument());
}

function getLoginRequest() {
  return getRequest('/api/admin/auth/login');
}

function getRequest(url: string) {
  const call = fetchMock.mock.calls.find(([requestUrl]) => requestUrl === url);
  if (!call) {
    throw new Error(`Request was not made: ${url}`);
  }

  return call[1] as RequestInit;
}

function getRequests(url: string) {
  return fetchMock.mock.calls
    .filter(([requestUrl]) => requestUrl === url)
    .map(([, init]) => init as RequestInit);
}

describe('LoginPage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('submits trimmed credentials and redirects after a successful login', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUser }));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), '  ada@example.com  ');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Users home')).toBeInTheDocument();
    const loginRequest = getLoginRequest();
    expect(loginRequest.credentials).toBe('include');
    expect(JSON.parse(String(loginRequest.body))).toEqual({
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    });
  });

  it('shows the backend error when credentials are rejected', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid credentials' }, 401));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Invalid credentials. If MFA is enabled, enter a new code from your authenticator app.'),
      ).toBeInTheDocument();
    });
  });

  it('shows non-401 backend login errors without MFA-specific guidance', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Admin access required' }, 403));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Admin access required')).toBeInTheDocument();
    expect(screen.queryByText(/if MFA is enabled/i)).not.toBeInTheDocument();
  });

  it('explains a network failure when the login request fails before receiving an API response', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Could not reach the server. Check your connection and try again.')).toBeInTheDocument();
  });

  it('submits the authenticator code when one is provided', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUser }));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.type(screen.getByLabelText(/authenticator code/i), '123 456');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Users home')).toBeInTheDocument();
    expect(JSON.parse(String(getLoginRequest().body))).toEqual({
      email: 'ada@example.com',
      password: 'correct horse battery staple',
      mfaCode: '123456',
    });
  });

  it('enrolls MFA after login when the admin has no MFA device', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockResolvedValueOnce(jsonResponse({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/admin' }, 201))
      .mockResolvedValueOnce(jsonResponse({ secret: 'NEWSETUPKEY123', otpauthUrl: 'otpauth://totp/admin-new' }, 201))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-2', user: adminUser }));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('button', { name: /start mfa setup/i })).toBeInTheDocument();
    expect(screen.getByText('MFA is not enrolled for ada@example.com.')).toBeInTheDocument();
    expect(screen.queryByText('Users home')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/current password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /start mfa setup/i }));

    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open authenticator app/i })).toHaveAttribute('href', 'otpauth://totp/admin');

    await userEvent.click(screen.getByRole('button', { name: /generate new key/i }));

    expect(await screen.findByText('NEWSETUPKEY123')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open authenticator app/i })).toHaveAttribute('href', 'otpauth://totp/admin-new');

    await userEvent.type(screen.getByLabelText(/verification code/i), '123 456');
    await userEvent.click(screen.getByRole('button', { name: /verify and continue/i }));

    expect(await screen.findByText('Users home')).toBeInTheDocument();
    const setupRequests = getRequests('/api/admin/auth/mfa/setup');
    const verifyRequest = getRequest('/api/admin/auth/mfa/verify');
    expect(setupRequests).toHaveLength(2);
    expect(setupRequests[0].headers instanceof Headers ? setupRequests[0].headers.get('Authorization') : null).toBe('Bearer access-1');
    expect(setupRequests.map((request) => JSON.parse(String(request.body)))).toEqual([
      { password: 'correct horse battery staple' },
      { password: 'correct horse battery staple' },
    ]);
    expect(JSON.parse(String(verifyRequest.body))).toEqual({
      mfaCode: '123456',
      password: 'correct horse battery staple',
    });
  });

  it('uses a generic admin account label during MFA enrollment when email is missing', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: { ...adminUserWithoutMfa, email: null } }));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('MFA is not enrolled for this admin account.')).toBeInTheDocument();
  });

  it('requires password re-auth before starting MFA setup', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.click(await screen.findByRole('button', { name: /start mfa setup/i }));

    expect(await screen.findByText('Enter your current password to start MFA setup.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/admin/auth/mfa/setup')).toBe(false);
  });

  it('shows setup failures without leaving the MFA enrollment screen', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockResolvedValueOnce(jsonResponse({ error: 'MFA setup unavailable' }, 500));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.type(await screen.findByLabelText(/current password/i), 'correct horse battery staple');
    await userEvent.click(await screen.findByRole('button', { name: /start mfa setup/i }));

    expect(await screen.findByText('MFA setup unavailable')).toBeInTheDocument();
    expect(screen.getByText('Set Up Admin MFA')).toBeInTheDocument();
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument();
  });

  it('explains a network failure during MFA setup', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockRejectedValueOnce('setup failed');

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.type(await screen.findByLabelText(/current password/i), 'correct horse battery staple');
    await userEvent.click(await screen.findByRole('button', { name: /start mfa setup/i }));

    expect(await screen.findByText('Could not reach the server. Check your connection and try again.')).toBeInTheDocument();
    expect(screen.getByText('Set Up Admin MFA')).toBeInTheDocument();
  });

  it('validates MFA setup verification codes before sending them', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockResolvedValueOnce(jsonResponse({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/admin' }, 201));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.type(await screen.findByLabelText(/current password/i), 'correct horse battery staple');
    await userEvent.click(await screen.findByRole('button', { name: /start mfa setup/i }));

    await userEvent.type(await screen.findByLabelText(/verification code/i), '12345');
    await userEvent.click(screen.getByRole('button', { name: /verify and continue/i }));

    expect(await screen.findByText('Admin MFA code must be 6 digits.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/admin/auth/mfa/verify')).toBe(false);
  });

  it('explains a network failure during MFA verification', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockResolvedValueOnce(jsonResponse({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/admin' }, 201))
      .mockRejectedValueOnce('verify failed');

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.type(await screen.findByLabelText(/current password/i), 'correct horse battery staple');
    await userEvent.click(await screen.findByRole('button', { name: /start mfa setup/i }));
    await userEvent.type(await screen.findByLabelText(/verification code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /verify and continue/i }));

    expect(await screen.findByText('Could not reach the server. Check your connection and try again.')).toBeInTheDocument();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
  });

  it('does not submit when the authenticator code is incomplete', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401));

    await renderLoginPage();

    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'correct horse battery staple');
    await userEvent.type(screen.getByLabelText(/authenticator code/i), '12345');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Authenticator code must be 6 digits.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/admin/auth/login')).toBe(false);
  });

  it('returns to the page that asked for a sign-in', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'No session' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUser }));

    await renderLoginPage({ from: '/products' });
    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'password-1');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Products home')).toBeInTheDocument();
  });

  it('does not offer the form while a session is being restored', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

    const rendered = renderLoginPage();
    expect(screen.getByText('Restoring admin session...')).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();

    answer(jsonResponse({ error: 'No session' }, 401));
    await rendered;
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it('explains when the session could not be restored because the server is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await renderLoginPage();

    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the server.');
  });

  it('never uses the customer login', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'Invalid credentials' }, 401));

    await renderLoginPage();
    await userEvent.type(screen.getByLabelText(/email/i), 'ada@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'password-1');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await screen.findByRole('alert');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/admin/auth/refresh', '/api/admin/auth/login']);
  });

  it('lets an admin leave the MFA enrollment screen', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'access-1', user: adminUserWithoutMfa }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await renderLoginPage();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
    expect(getRequest('/api/admin/auth/logout').method).toBe('POST');
  });
});
