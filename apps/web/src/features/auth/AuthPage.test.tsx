import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthPage } from './AuthPage';

const { appEnv, mockAuth, beginAppleSignInMock } = vi.hoisted(() => ({
  appEnv: {
    appName: 'React Template App',
    apiBaseUrl: '',
    googleClientId: 'google-client-id',
    appleServiceId: 'apple-service-id',
    appleRedirectUri: 'https://example.com/callback',
    stripePublishableKey: 'pk_test',
    turnstileSiteKey: 'turnstile-site-key',
    features: { store: true, subscriptions: true, billing: true },
  },
  mockAuth: {
    requestPhoneCode: vi.fn(),
    register: vi.fn(),
    login: vi.fn(),
    loginWithGoogle: vi.fn(),
    loginWithApple: vi.fn(),
  },
  beginAppleSignInMock: vi.fn(),
}));

vi.mock('../../config/env', () => ({ appEnv }));
vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('../../session/socialAuth', () => ({ beginAppleSignIn: () => beginAppleSignInMock() }));
vi.mock('./TurnstileWidget', () => ({
  TurnstileWidget: ({ onTokenChange }: { onTokenChange: (token: string) => void }) => (
    <button type="button" onClick={() => onTokenChange('turnstile-token')}>
      Complete human verification
    </button>
  ),
}));
vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  GoogleLogin: ({ onSuccess, onError }: { onSuccess: (payload: { credential?: string }) => void; onError: () => void }) => (
    <div>
      <button type="button" onClick={() => onSuccess({ credential: 'google-token' })}>
        Google success
      </button>
      <button type="button" onClick={() => onSuccess({})}>
        Google missing credential
      </button>
      <button type="button" onClick={onError}>
        Google error
      </button>
    </div>
  ),
}));

function VerifyRoute() {
  const { search, state } = useLocation();
  return (
    <div>
      <div>Verify route</div>
      <div data-testid="handover">{`${search} ${(state as { phoneNumber: string }).phoneNumber}`}</div>
    </div>
  );
}

function renderPage(initialEntry = '/login') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/login" element={<AuthPage initialMode="signin" />} />
        <Route path="/signup" element={<AuthPage initialMode="register" />} />
        <Route path="/auth/verify-phone" element={<VerifyRoute />} />
        <Route path="/billing" element={<div>Billing route</div>} />
        <Route path="/dashboard" element={<div>Dashboard route</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AuthPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appEnv.googleClientId = 'google-client-id';
    appEnv.appleServiceId = 'apple-service-id';
    appEnv.appleRedirectUri = 'https://example.com/callback';
    appEnv.turnstileSiteKey = 'turnstile-site-key';
    mockAuth.requestPhoneCode.mockResolvedValue(undefined);
    mockAuth.register.mockResolvedValue(undefined);
    mockAuth.login.mockResolvedValue(undefined);
    mockAuth.loginWithGoogle.mockResolvedValue(undefined);
    mockAuth.loginWithApple.mockResolvedValue(undefined);
    beginAppleSignInMock.mockResolvedValue({ idToken: 'apple-token', nonce: 'apple-nonce', name: 'Jane Doe' });
  });

  test('validates and submits the phone sign-in flow', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(screen.getByText('Enter your phone number with its country code, for example +1 555 123 4567.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('+1 555 123 4567'), {
      target: { value: '+1 555 123 4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));

    // Without a country code the backend rejects the number.
    fireEvent.change(screen.getByPlaceholderText('+1 555 123 4567'), { target: { value: '555 123 4567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(screen.getByText(/with its country code/)).toBeInTheDocument();
    expect(mockAuth.requestPhoneCode).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('+1 555 123 4567'), { target: { value: '+1 555 123 4567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    await waitFor(() => expect(mockAuth.requestPhoneCode).toHaveBeenCalledWith('+1 555 123 4567', 'turnstile-token'));
    expect(await screen.findByText('Verify route')).toBeInTheDocument();
  });

  test('validates email sign-in and registration flows', async () => {
    const view = renderPage();
    const form = view.container.querySelector('form');
    expect(form).not.toBeNull();

    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'invalid' } });
    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: '123456' } });
    fireEvent.submit(form!);
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: '' } });
    fireEvent.submit(form!);
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(mockAuth.login).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: 'super-secret' } });
    fireEvent.submit(form!);
    await waitFor(() => expect(mockAuth.login).toHaveBeenCalledWith('jane@example.com', 'super-secret'));
    expect(await screen.findByText('Dashboard route')).toBeInTheDocument();

    view.unmount();
    const registerView = renderPage('/signup');
    const registerForm = registerView.container.querySelector('form');
    expect(registerForm).not.toBeNull();
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'super-secret' } });
    fireEvent.submit(registerForm!);
    expect(screen.getByText('Enter your full name to create an account.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Jane Developer'), { target: { value: 'Jane Developer' } });
    fireEvent.submit(registerForm!);
    await waitFor(() =>
      expect(mockAuth.register).toHaveBeenCalledWith('Jane Developer', 'jane@example.com', 'super-secret'),
    );
  });

  test('requires 8 characters to sign up but lets older accounts sign in', async () => {
    const signup = renderPage('/signup');
    fireEvent.change(screen.getByPlaceholderText('Jane Developer'), { target: { value: 'Jane' } });
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: '1234567' } });
    fireEvent.submit(signup.container.querySelector('form')!);
    expect(screen.getByText('Password must be at least 8 characters long.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'x'.repeat(73) } });
    fireEvent.submit(signup.container.querySelector('form')!);
    expect(screen.getByText('Password must be at most 72 characters long.')).toBeInTheDocument();
    expect(mockAuth.register).not.toHaveBeenCalled();

    signup.unmount();
    const login = renderPage('/login');
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: '123456' } });
    fireEvent.submit(login.container.querySelector('form')!);
    await waitFor(() => expect(mockAuth.login).toHaveBeenCalledWith('jane@example.com', '123456'));
  });

  test('renders social auth actions on login and signup pages', () => {
    const loginView = renderPage('/login');
    expect(screen.getByRole('button', { name: 'Google success' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with Apple' })).toBeInTheDocument();

    loginView.unmount();
    renderPage('/signup');
    expect(screen.getByRole('button', { name: 'Google success' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with Apple' })).toBeInTheDocument();
  });

  test('switches between login and signup route modes', () => {
    renderPage('/login');

    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect(screen.getByPlaceholderText('+1 555 123 4567')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    expect(screen.getByPlaceholderText('name@example.com')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByPlaceholderText('Jane Developer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Phone' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('button', { name: 'Phone' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Jane Developer')).not.toBeInTheDocument();
  });

  test('hides sign-in methods that are not configured', () => {
    appEnv.googleClientId = '';
    appEnv.appleServiceId = '';
    appEnv.appleRedirectUri = '';
    appEnv.turnstileSiteKey = '';

    renderPage('/login');

    expect(screen.queryByText('Or continue with')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Phone' })).not.toBeInTheDocument();
    expect(screen.queryByText(/configur|VITE_/i)).not.toBeInTheDocument();
  });

  test('handles Google and Apple social auth success and errors', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Google missing credential' }));
    expect(screen.getByText('Google Sign In did not return a credential.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Google error' }));
    expect(screen.getByText('Google Sign In failed.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Google success' }));
    await waitFor(() => expect(mockAuth.loginWithGoogle).toHaveBeenCalledWith('google-token'));
    expect(await screen.findByText('Dashboard route')).toBeInTheDocument();

    renderPage();
    beginAppleSignInMock.mockRejectedValueOnce(new Error('Apple popup closed'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }));
    expect(await screen.findByText('Apple popup closed')).toBeInTheDocument();

    beginAppleSignInMock.mockResolvedValueOnce({ idToken: 'apple-token', nonce: 'apple-nonce', name: 'Jane Doe' });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }));
    await waitFor(() => expect(mockAuth.loginWithApple).toHaveBeenCalledWith('apple-token', 'apple-nonce', 'Jane Doe'));
  });

  test('surfaces backend failures from phone, email, Google, and Apple auth', async () => {
    const phoneView = renderPage();
    mockAuth.requestPhoneCode.mockRejectedValueOnce(new Error('SMS unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.change(screen.getByPlaceholderText('+1 555 123 4567'), {
      target: { value: '+1 555 123 4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(await screen.findByText('SMS unavailable')).toBeInTheDocument();

    phoneView.unmount();
    const emailView = renderPage();
    mockAuth.login.mockRejectedValueOnce('nope');
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: 'super-secret' } });
    fireEvent.submit(emailView.container.querySelector('form')!);
    expect(await screen.findByText('Unable to sign in.')).toBeInTheDocument();

    emailView.unmount();
    const googleView = renderPage();
    mockAuth.loginWithGoogle.mockRejectedValueOnce(new Error('Google backend rejected token'));
    fireEvent.click(screen.getByRole('button', { name: 'Google success' }));
    expect(await screen.findByText('Google backend rejected token')).toBeInTheDocument();

    googleView.unmount();
    renderPage();
    beginAppleSignInMock.mockRejectedValueOnce('popup blocked');
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }));
    expect(await screen.findByText('Apple Sign In failed.')).toBeInTheDocument();
  });

  test('uses fallback auth errors for non-error phone and Google failures and backend login errors', async () => {
    const phoneView = renderPage();
    mockAuth.requestPhoneCode.mockRejectedValueOnce('nope');
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.change(screen.getByPlaceholderText('+1 555 123 4567'), {
      target: { value: '+1 555 123 4567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(await screen.findByText('Unable to send verification code.')).toBeInTheDocument();

    phoneView.unmount();
    const emailView = renderPage();
    mockAuth.login.mockRejectedValueOnce(new Error('Invalid password'));
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('Your password'), { target: { value: 'super-secret' } });
    fireEvent.submit(emailView.container.querySelector('form')!);
    expect(await screen.findByText('Invalid password')).toBeInTheDocument();

    emailView.unmount();
    renderPage();
    mockAuth.loginWithGoogle.mockRejectedValueOnce('nope');
    fireEvent.click(screen.getByRole('button', { name: 'Google success' }));
    expect(await screen.findByText('Google Sign In failed.')).toBeInTheDocument();
  });

  test('keeps the plan from a pricing link through sign-up and login', async () => {
    renderPage('/signup?plan=sub.monthly');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: 'jane@example.com' } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'password-1' } });
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByText('Billing route')).toBeInTheDocument();
  });

  test('hands the phone number over without putting it in the address', async () => {
    renderPage('/login?plan=sub.monthly&utm=x');
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.change(document.querySelector('input[type="tel"]')!, { target: { value: '+15551234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByTestId('handover')).toHaveTextContent('?plan=sub.monthly +15551234567');
  });

  test('says nothing when the user closes the Apple window', async () => {
    beginAppleSignInMock.mockResolvedValueOnce(null);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Apple/ }));

    await waitFor(() => expect(beginAppleSignInMock).toHaveBeenCalled());
    expect(mockAuth.loginWithApple).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('needs human verification before sending a code', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.change(document.querySelector('input[type="tel"]')!, { target: { value: '+15551234567' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.getByText('Complete the human verification before requesting an SMS code.')).toBeInTheDocument();
    expect(mockAuth.requestPhoneCode).not.toHaveBeenCalled();
  });

  test('offers only the social provider that is configured', () => {
    appEnv.googleClientId = '';
    const appleOnly = renderPage();
    expect(screen.getByRole('button', { name: /Apple/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Google success' })).not.toBeInTheDocument();
    appleOnly.unmount();

    appEnv.googleClientId = 'google-client-id';
    appEnv.appleRedirectUri = '';
    renderPage();
    expect(screen.queryByRole('button', { name: /Apple/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Google success' })).toBeInTheDocument();
  });
});
