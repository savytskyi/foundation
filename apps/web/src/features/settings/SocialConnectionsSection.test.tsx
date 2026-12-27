import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../../api/http';
import type { User } from '../../api/types';
import { SocialConnectionsSection } from './SocialConnectionsSection';

const { appEnv, mockAuth, connectSocialAccountMock, disconnectSocialAccountMock, beginAppleSignInMock } = vi.hoisted(() => ({
  appEnv: {
    googleClientId: 'google-client-id',
    appleServiceId: 'apple-service-id',
    appleRedirectUri: 'https://example.com/callback',
  },
  mockAuth: {
    apiFetch: vi.fn(),
    refreshProfile: vi.fn().mockResolvedValue(undefined),
    user: {
      googleId: null,
      appleId: null,
      hasPassword: undefined,
    } as Partial<User>,
  },
  connectSocialAccountMock: vi.fn(),
  disconnectSocialAccountMock: vi.fn(),
  beginAppleSignInMock: vi.fn(),
}));

vi.mock('../../config/env', () => ({ appEnv }));
vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../api/settings', () => ({
  connectSocialAccount: (...args: unknown[]) => connectSocialAccountMock(...args),
  disconnectSocialAccount: (...args: unknown[]) => disconnectSocialAccountMock(...args),
}));
vi.mock('../../session/socialAuth', () => ({ beginAppleSignIn: () => beginAppleSignInMock() }));
vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  GoogleLogin: ({ onSuccess, onError }: { onSuccess: (payload: { credential?: string }) => void; onError: () => void }) => (
    <div>
      <button type="button" onClick={() => onSuccess({ credential: 'google-token' })}>
        Connect Google
      </button>
      <button type="button" onClick={() => onSuccess({})}>
        Google missing credential
      </button>
      <button type="button" onClick={onError}>
        Google connect error
      </button>
    </div>
  ),
}));

describe('SocialConnectionsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user.googleId = null;
    mockAuth.user.appleId = null;
    mockAuth.user.hasPassword = undefined;
    appEnv.googleClientId = 'google-client-id';
    appEnv.appleServiceId = 'apple-service-id';
    appEnv.appleRedirectUri = 'https://example.com/callback';
    connectSocialAccountMock.mockResolvedValue({ message: 'connected successfully' });
    disconnectSocialAccountMock.mockResolvedValue({ message: 'disconnected successfully' });
    beginAppleSignInMock.mockResolvedValue({ idToken: 'apple-token', nonce: 'apple-nonce' });
  });

  test('connects and disconnects Google and Apple', async () => {
    render(<SocialConnectionsSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    await waitFor(() =>
      expect(connectSocialAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'google', 'google-token', {
        nonce: undefined,
        password: undefined,
      }),
    );
    expect(mockAuth.refreshProfile).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('connected successfully')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    await waitFor(() =>
      expect(connectSocialAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'apple', 'apple-token', {
        nonce: 'apple-nonce',
        password: undefined,
      }),
    );
    expect(mockAuth.refreshProfile).toHaveBeenCalledTimes(2);

    mockAuth.user.googleId = 'google-id';
    mockAuth.user.appleId = 'apple-id';
    render(<SocialConnectionsSection />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]);
    await waitFor(() =>
      expect(disconnectSocialAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'google'),
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[1]);
    await waitFor(() =>
      expect(disconnectSocialAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'apple'),
    );
    expect(mockAuth.refreshProfile).toHaveBeenCalledTimes(4);
    expect(await screen.findByText('disconnected successfully')).toBeInTheDocument();
  });

  test('shows provider acquisition and backend errors', async () => {
    render(<SocialConnectionsSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Google missing credential' }));
    expect(await screen.findByText('Google Sign In did not return a credential.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Google connect error' }));
    expect(await screen.findByText('Google Sign In failed.')).toBeInTheDocument();

    connectSocialAccountMock.mockRejectedValueOnce(new Error('Google account already linked'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    expect(await screen.findByText('Google account already linked')).toBeInTheDocument();

    beginAppleSignInMock.mockRejectedValueOnce(new Error('Apple popup closed'));
    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    expect(await screen.findByText('Apple popup closed')).toBeInTheDocument();

    mockAuth.user.googleId = 'google-id';
    disconnectSocialAccountMock.mockRejectedValueOnce(new Error('Cannot disconnect the only authentication method'));
    render(<SocialConnectionsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Cannot disconnect the only authentication method')).toBeInTheDocument();
  });

  test('shows disabled provider state when client configuration is missing', () => {
    appEnv.googleClientId = '';
    appEnv.appleServiceId = '';
    appEnv.appleRedirectUri = '';
    render(<SocialConnectionsSection />);
    screen.getAllByRole('button', { name: 'Not available' }).forEach((button) => expect(button).toBeDisabled());
  });

  test('uses fallback error messages for non-Error failures', async () => {
    connectSocialAccountMock.mockRejectedValueOnce('no google token');

    render(<SocialConnectionsSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    expect(await screen.findByText('Unable to connect google.')).toBeInTheDocument();

    beginAppleSignInMock.mockRejectedValueOnce('popup blocked');
    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    expect(await screen.findByText('Unable to connect Apple.')).toBeInTheDocument();

    mockAuth.user.googleId = 'google-id';
    render(<SocialConnectionsSection />);
    disconnectSocialAccountMock.mockRejectedValueOnce('disconnect failed');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Unable to disconnect google.')).toBeInTheDocument();
  });

  test('asks for the password before the provider when the account has one', async () => {
    mockAuth.user.hasPassword = true;
    render(<SocialConnectionsSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    expect(screen.getByText('Enter your current password first.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    expect(beginAppleSignInMock).not.toHaveBeenCalled();
    expect(connectSocialAccountMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Current password/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));
    await waitFor(() =>
      expect(connectSocialAccountMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'apple', 'apple-token', {
        nonce: 'apple-nonce',
        password: 'secret',
      }),
    );
  });

  test('asks for the password after an older profile without hasPassword is refused', async () => {
    connectSocialAccountMock.mockRejectedValueOnce(new ApiError('Password required', 400, { code: 'PASSWORD_REQUIRED' }));
    render(<SocialConnectionsSection />);
    expect(screen.queryByLabelText(/^Current password/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    expect(await screen.findByLabelText(/^Current password/)).toBeInTheDocument();
  });

  test('says nothing when the user closes the Apple window', async () => {
    beginAppleSignInMock.mockResolvedValueOnce(null);
    render(<SocialConnectionsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect Apple' }));

    await waitFor(() => expect(beginAppleSignInMock).toHaveBeenCalled());
    expect(connectSocialAccountMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each([
    [{ googleId: 'g', appleId: null }, true],
    [{ googleId: 'g', appleId: 'a' }, false],
  ])('asks for a password only while something can be connected: %o', (linked, asks) => {
    Object.assign(mockAuth.user, linked, { hasPassword: true });
    render(<SocialConnectionsSection />);
    expect(Boolean(screen.queryByLabelText(/^Current password/))).toBe(asks);
  });
});
