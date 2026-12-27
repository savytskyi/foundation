import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import contract from '@saas-template/contracts/client-contract.json';
import { AuthProvider, useAuth } from '../../src/app/AuthProvider';
import { UserDetailPage } from '../../src/features/users/UserDetailPage';

vi.mock('../../src/sentry', () => ({ clearSentryTrail: vi.fn(), captureAppError: vi.fn() }));

const { requests } = contract;
const covered = new Set<string>();
const fetchMock = vi.fn<typeof fetch>();

const admin = {
  id: 'admin-1',
  name: 'Boss',
  email: 'boss@example.com',
  isStaff: true,
  adminRole: 'SUPER_ADMIN',
  adminMfaEnabled: true,
  isActive: true,
  emailVerified: true,
};

const user = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  phoneNumber: null,
  bio: null,
  birthdate: null,
  profilePhotoUrl: null,
  credits: 0,
  status: 'ACTIVE',
  isActive: true,
  isStaff: false,
  adminRole: null,
  adminMfaEnabled: false,
  emailVerified: true,
  attribution: null,
  createdAt: '2024-01-01T00:00:00.000Z',
  lastSeenAt: null,
  subscriptions: [],
  oneTimePurchases: [],
  _count: { subscriptions: 0, oneTimePurchases: 0 },
};

const catalogEntry = { description: null, priceCents: 100, currency: 'USD', value: 1, isConsumable: true };

function respond(path: string, method: string): unknown {
  if (path.startsWith('/api/admin/auth/')) return { accessToken: 'token', user: admin };
  if (path === '/api/admin/subscription-plans') return [{ ...catalogEntry, id: 'sub.monthly', name: 'Monthly', interval: 'MONTH' }];
  if (path === '/api/admin/products') return [{ ...catalogEntry, id: 'credits', name: 'Credits' }];
  if (path === '/api/admin/users/user-1' || method === 'POST') return user;
  throw new Error(`Unexpected request: ${method} ${path}`);
}

/** Sends the contract's own values through the real provider. */
function AuthActions() {
  const { login, verifyMfaSetup } = useAuth();
  const [done, setDone] = useState('');
  const { email, password, mfaCode } = requests.adminLogin.body;
  const verify = requests.adminMfaVerify.body;

  return (
    <>
      <button type="button" onClick={() => void login(email, password, mfaCode).then(() => setDone('login done'))}>
        login
      </button>
      <button type="button" onClick={() => void verifyMfaSetup(verify.mfaCode, verify.password).then(() => setDone('verify done'))}>
        verify
      </button>
      <span>{done}</span>
    </>
  );
}

function expectContractRequest(name: keyof typeof requests) {
  const entry = requests[name];
  const path = entry.path.replace(':userId', 'user-1');
  const call = fetchMock.mock.calls.find(([url, init]) => url === path && init?.method === entry.method);

  expect(call, `${entry.method} ${path} was not sent`).toBeDefined();
  const body = call?.[1]?.body;
  expect(body === undefined ? undefined : JSON.parse(String(body))).toEqual('body' in entry ? entry.body : undefined);
  covered.add(name);
}

async function renderUser() {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/users/user-1']}>
        <Routes>
          <Route path="/users/:userId" element={<UserDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
  await screen.findByRole('button', { name: 'Apply subscription' });
}

describe('client contract', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url, init) => new Response(JSON.stringify(respond(String(url), init?.method ?? 'GET'))));
    vi.stubGlobal('fetch', fetchMock);
  });

  it('sends login and MFA verification as agreed', async () => {
    render(
      <AuthProvider>
        <AuthActions />
      </AuthProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'login' }));
    await screen.findByText('login done');
    expectContractRequest('adminLogin');

    await userEvent.click(screen.getByRole('button', { name: 'verify' }));
    await screen.findByText('verify done');
    expectContractRequest('adminMfaVerify');
  });

  it('sends an email and phone change as agreed', async () => {
    const { email, phoneNumber, mfaCode } = requests.adminUpdateIdentity.body;
    await renderUser();

    await userEvent.clear(screen.getByLabelText(/^email$/i));
    await userEvent.type(screen.getByLabelText(/^email$/i), email);
    await userEvent.type(screen.getByLabelText(/^phone$/i), phoneNumber);
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], mfaCode);
    await userEvent.click(screen.getByRole('button', { name: 'Save user' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm changes' }));

    await screen.findByText('User updated.');
    expectContractRequest('adminUpdateIdentity');
  });

  it('sends grants with catalogue IDs as agreed', async () => {
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce(requests.adminGrantSubscription.body.requestId as ReturnType<typeof crypto.randomUUID>)
      .mockReturnValueOnce(requests.adminGrantPurchase.body.requestId as ReturnType<typeof crypto.randomUUID>);
    await renderUser();

    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[1], requests.adminGrantSubscription.body.mfaCode);
    await userEvent.click(screen.getByRole('button', { name: 'Apply subscription' }));
    await screen.findByText('Subscription updated.');
    expectContractRequest('adminGrantSubscription');
    expectContractRequest('adminUserDetail');
    expectContractRequest('adminProducts');

    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[2], requests.adminGrantPurchase.body.mfaCode);
    await userEvent.click(screen.getByRole('button', { name: 'Grant purchase' }));
    await waitFor(() => expect(screen.getByText('Purchase granted.')).toBeInTheDocument());
    expectContractRequest('adminGrantPurchase');
  });

  it('relies only on error codes that the contract defines', () => {
    const sources = import.meta.glob<string>('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
    const used = Object.values(sources).flatMap((source) =>
      [...source.matchAll(/(?:\.code === |hasErrorCode\(\w+, )'([A-Z_]+)'/g)].map(([, code]) => code),
    );

    expect(used).toContain('ADMIN_MFA_INVALID_CODE');
    expect(Object.keys(contract.errorCodes)).toEqual(expect.arrayContaining(used));
  });

  it('covers every request the contract lists for the admin app', () => {
    const adminRequests = Object.entries(requests).filter(([, entry]) => entry.clients.includes('admin'));
    expect([...covered].sort()).toEqual(adminRequests.map(([name]) => name).sort());
  });
});
