import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../../api/http';
import type { User } from '../../api/types';
import { SettingsPage } from './SettingsPage';

const resolveApiUrlMock = vi.fn((path: string) => `https://api.example.com${path}`);
const mockAuth = {
  apiFetch: vi.fn(),
  logout: vi.fn().mockResolvedValue(undefined),
  endSession: vi.fn(),
  user: {
    name: 'Jane Developer',
    email: 'jane@example.com',
    phoneNumber: '+15551234567',
    googleId: 'google-id',
    appleId: null,
    hasPassword: undefined,
  } as Partial<User>,
};
const mockEnv = vi.hoisted(() => ({ features: { billing: true, attribution: true } }));
const deleteAccountMock = vi.fn();
const baseUser = { ...mockAuth.user };

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../api/profile', () => ({ deleteAccount: (...args: unknown[]) => deleteAccountMock(...args) }));
vi.mock('../../sentry', () => ({ captureAppError: vi.fn() }));
vi.mock('../../config/env', () => ({
  appEnv: mockEnv,
  hasOptionalAnalytics: () => mockEnv.features.attribution,
  resolveApiUrl: (path: string) => resolveApiUrlMock(path),
}));
vi.mock('../../session/PrivacyPanel', () => ({ PrivacySettings: () => <div>Privacy settings</div> }));
vi.mock('./FAQSection', () => ({ FAQSection: () => <div>FAQ section</div> }));
vi.mock('./SupportRequestSection', () => ({ SupportRequestSection: () => <div>Support section</div> }));
vi.mock('./SocialConnectionsSection', () => ({ SocialConnectionsSection: () => <div>Social connections section</div> }));

function LoginRoute() {
  return (
    <div>
      <div>Login route</div>
      <div>{(useLocation().state as { notice?: string } | null)?.notice}</div>
    </div>
  );
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/login" element={<LoginRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

function confirmDeletion(password?: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  if (password !== undefined) {
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: password } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Yes, delete my account' }));
}

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleteAccountMock.mockResolvedValue({});
    mockAuth.logout.mockResolvedValue(undefined);
    mockAuth.user = { ...baseUser };
  });

  test('renders account details and backend legal links', () => {
    renderPage();

    expect(screen.getByText('Jane Developer')).toBeInTheDocument();
    expect(screen.getByText('FAQ section')).toBeInTheDocument();
    expect(screen.getByText('Support section')).toBeInTheDocument();
    expect(screen.getByText('Social connections section')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Privacy Policy/ })).toHaveAttribute(
      'href',
      'https://api.example.com/api/settings/privacy-policy',
    );
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('Not linked')).toBeInTheDocument();
  });

  test('renders safe account fallbacks for partially linked users', () => {
    mockAuth.user = {
      ...baseUser,
      name: undefined,
      email: null,
      phoneNumber: null,
      googleId: null,
      appleId: 'apple-id',
    };

    renderPage();

    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.getAllByText('Not linked')).toHaveLength(3);
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  test('logs out and deletes accounts through the backend', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(await screen.findByText('Login route')).toBeInTheDocument();

    renderPage();
    confirmDeletion('secret');

    await waitFor(() => expect(deleteAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'secret'));
    await waitFor(() => expect(mockAuth.endSession).toHaveBeenCalled());
  });

  test.each([
    [new Error('Delete failed'), 'Delete failed'],
    ['nope', 'Unable to delete your account.'],
  ])('shows why the account was not deleted and stays signed in', async (error, message) => {
    deleteAccountMock.mockRejectedValueOnce(error);
    renderPage();
    confirmDeletion();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mockAuth.endSession).not.toHaveBeenCalled();
  });

  test('needs a second step to delete, which can be left', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(deleteAccountMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    expect(screen.queryByRole('button', { name: 'Yes, delete my account' })).not.toBeInTheDocument();
    expect(deleteAccountMock).not.toHaveBeenCalled();
  });

  test('asks for the password exactly when the account has one', async () => {
    mockAuth.user.hasPassword = true;
    const view = renderPage();
    confirmDeletion();
    expect(screen.getByText('Enter your password to delete your account.')).toBeInTheDocument();
    expect(deleteAccountMock).not.toHaveBeenCalled();
    view.unmount();

    mockAuth.user.hasPassword = false;
    renderPage();
    confirmDeletion();
    expect(screen.queryByLabelText(/^Password/)).not.toBeInTheDocument();
    await waitFor(() => expect(deleteAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, undefined));
  });

  test('explains a 503 and keeps the user signed in when billing could not be cancelled', async () => {
    deleteAccountMock.mockRejectedValueOnce(new ApiError('Billing could not be cancelled', 503, null));
    renderPage();
    confirmDeletion();

    expect(
      await screen.findByText('Billing could not be cancelled. Please try again in a few minutes.'),
    ).toBeInTheDocument();
    expect(mockAuth.endSession).not.toHaveBeenCalled();
  });

  test('warns that store subscriptions outlive the deleted account', async () => {
    deleteAccountMock.mockResolvedValueOnce({ activeStoreSubscriptions: ['APPLE'] });
    renderPage();
    confirmDeletion();

    expect(await screen.findByText(/Your Apple App Store subscription keeps billing until you cancel it/)).toBeInTheDocument();
  });

  test('has no billing link when nothing is for sale', () => {
    mockEnv.features.billing = false;
    renderPage();
    expect(screen.queryByText('Manage billing')).not.toBeInTheDocument();
    mockEnv.features.billing = true;
  });
});
