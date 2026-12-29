import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { describeError } from '../../api/http';
import { getAfterSignInPath, keepSelection } from '../../session/afterSignIn';
import { Notice, SegmentedControl } from '../../components/ui';
import { appEnv } from '../../config/env';
import { useAuth } from '../../session/AuthProvider';
import { GoogleSignInButton } from '../../session/GoogleSignInButton';
import { beginAppleSignIn } from '../../session/socialAuth';
import {
  describeNewPasswordProblem,
  isEmail,
  isInternationalPhone,
  MIN_PASSWORD_LENGTH,
} from '../../utils/validation';
import { TurnstileWidget } from './TurnstileWidget';

type AuthMode = 'signin' | 'register';
type AuthMethod = 'email' | 'phone';

type AuthPageProps = {
  initialMode?: AuthMode;
};

function SocialButtons({
  busy,
  onError,
  onGoogleCredential,
  onAppleLogin,
}: {
  busy: boolean;
  onError: (message: string) => void;
  onGoogleCredential: (credential: string) => Promise<void>;
  onAppleLogin: () => Promise<void>;
}) {
  const isAppleConfigured = Boolean(appEnv.appleServiceId && appEnv.appleRedirectUri);

  return (
    <div className="social-auth-actions">
      {appEnv.googleClientId ? (
        <GoogleSignInButton onCredential={onGoogleCredential} onError={onError} />
      ) : null}

      {isAppleConfigured ? (
        <button type="button" className="social-button apple-button" onClick={() => void onAppleLogin()} disabled={busy}>
          Continue with Apple
        </button>
      ) : null}
    </div>
  );
}

export function AuthPage({ initialMode: mode = 'signin' }: AuthPageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const afterSignInPath = getAfterSignInPath(location);
  const selection = keepSelection(location.search);
  const hasPhoneSignIn = Boolean(appEnv.turnstileSiteKey);
  const hasSocialSignIn = Boolean(appEnv.googleClientId || (appEnv.appleServiceId && appEnv.appleRedirectUri));
  const auth = useAuth();
  const [method, setMethod] = useState<AuthMethod>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isPhoneSignIn = mode === 'signin' && method === 'phone';

  // The typed e-mail address survives switching between signing in and signing up; the rest starts over.
  useEffect(() => {
    setErrorMessage(null);
    setTurnstileToken('');
    setTurnstileResetSignal((current) => current + 1);

    if (mode === 'register') {
      setMethod('email');
    }
  }, [mode]);

  function findProblem() {
    if (isPhoneSignIn) {
      if (!isInternationalPhone(phoneNumber.trim())) {
        return 'Enter your phone number with its country code, for example +1 555 123 4567.';
      }
      return turnstileToken ? null : 'Complete the human verification before requesting an SMS code.';
    }

    if (!isEmail(email.trim())) {
      return 'Enter a valid email address.';
    }

    // Accounts created before the 8 character minimum must still be able to sign in.
    if (mode === 'signin') {
      return password ? null : 'Enter your password.';
    }

    return describeNewPasswordProblem(password) ?? (name.trim() ? null : 'Enter your full name to create an account.');
  }

  async function requestPhoneCode() {
    try {
      await auth.requestPhoneCode(phoneNumber.trim(), turnstileToken);
    } catch (error) {
      setTurnstileToken('');
      setTurnstileResetSignal((current) => current + 1);
      setErrorMessage(describeError(error, 'Unable to send verification code.'));
      return;
    }

    // In the history state, not the address, so the number stays out of logs and analytics.
    navigate(`/auth/verify-phone${selection}`, {
      state: { ...(location.state as object | null), notice: undefined, phoneNumber: phoneNumber.trim() },
    });
  }

  async function submitCredentials() {
    try {
      if (mode === 'register') {
        await auth.register(name.trim(), email.trim(), password);
      } else {
        await auth.login(email.trim(), password);
      }
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to sign in.'));
      return;
    }

    navigate(afterSignInPath, { replace: true });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = findProblem();
    setErrorMessage(problem);

    if (problem) {
      return;
    }

    setIsSubmitting(true);
    await (isPhoneSignIn ? requestPhoneCode() : submitCredentials());
    setIsSubmitting(false);
  }

  async function handleGoogleCredential(credential: string) {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await auth.loginWithGoogle(credential);
      navigate(afterSignInPath, { replace: true });
    } catch (error) {
      setErrorMessage(describeError(error, 'Google Sign In failed.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAppleLogin() {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await beginAppleSignIn();
      if (!result) {
        return; // The user closed Apple's window.
      }
      await auth.loginWithApple(result.idToken, result.nonce, result.name);
      navigate(afterSignInPath, { replace: true });
    } catch (error) {
      setErrorMessage(describeError(error, 'Apple Sign In failed.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleModeChange(nextMode: AuthMode) {
    navigate(`${nextMode === 'register' ? '/signup' : '/login'}${selection}`, {
      state: { ...(location.state as object | null), notice: undefined },
    });
  }

  function handleMethodChange(nextMethod: AuthMethod) {
    setMethod(nextMethod);
    setErrorMessage(null);
    setTurnstileToken('');
    setTurnstileResetSignal((current) => current + 1);
  }

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div className="auth-illustration" aria-hidden="true"><span /><span /><span /></div>
        <h1>{appEnv.appName}</h1>
        <p>Sign in to manage your account, your plan and your purchases.</p>
      </section>

      <section className="auth-card-section">
        <div className="auth-card">
          <SegmentedControl
            label="Auth mode"
            value={mode}
            options={[
              { value: 'signin', label: 'Sign in' },
              { value: 'register', label: 'Create account' },
            ]}
            onChange={handleModeChange}
          />

          <div className="auth-header-copy">
            <h2>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
            <p>{mode === 'signin' ? 'Pick the fastest way to sign in.' : 'Enter your details to get started.'}</p>
          </div>

          {notice ? <Notice tone="success">{notice}</Notice> : null}
          {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}

          {mode === 'signin' && hasPhoneSignIn ? (
            <SegmentedControl
              compact
              label="Auth method"
              value={method}
              options={[
                { value: 'email', label: 'Email' },
                { value: 'phone', label: 'Phone' },
              ]}
              onChange={handleMethodChange}
            />
          ) : null}

          <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
            {mode === 'register' ? (
              <label className="field">
                <span>Full name</span>
                <input autoComplete="name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} placeholder="Jane Developer" />
              </label>
            ) : null}

            {isPhoneSignIn ? (
              <>
                <label className="field">
                  <span>Phone number</span>
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={phoneNumber}
                    onChange={(event) => setPhoneNumber(event.target.value)}
                    placeholder="+1 555 123 4567"
                  />
                </label>
                <TurnstileWidget onTokenChange={setTurnstileToken} resetSignal={turnstileResetSignal} />
              </>
            ) : (
              <>
                <label className="field">
                  <span>Email address</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                  />
                </label>

                <label className="field">
                  <span>Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === 'register' ? `At least ${MIN_PASSWORD_LENGTH} characters` : 'Your password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  />
                </label>
              </>
            )}

            <button type="submit" className="primary-button" disabled={isSubmitting}>
              {isSubmitting
                ? 'Working...'
                : isPhoneSignIn
                  ? 'Send verification code'
                  : mode === 'signin'
                    ? 'Sign in'
                    : 'Create account'}
            </button>
          </form>

          {hasSocialSignIn ? (
            <>
              <div className="auth-divider">
                <span>Or continue with</span>
              </div>

              <SocialButtons
                busy={isSubmitting}
                onError={setErrorMessage}
                onGoogleCredential={handleGoogleCredential}
                onAppleLogin={handleAppleLogin}
              />
            </>
          ) : null}

          {mode === 'signin' ? (
            <p className="auth-footer-copy">
              Forgot your password? <Link to="/auth/forgot-password">Reset it by email</Link>.
            </p>
          ) : null}
        </div>
      </section>
    </main>
  );
}
