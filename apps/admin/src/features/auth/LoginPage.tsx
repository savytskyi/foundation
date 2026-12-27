import { FormEvent, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ApiError, getErrorMessage } from '../../api/http';
import { useAuth } from '../../app/AuthProvider';
import { APP_NAME } from '../../branding';
import { Notice } from '../../components/Notice';
import { normalizeMfaCodeInput, parseMfaCode } from '../../utils/adminMfa';

type MfaSetupState = {
  secret: string;
  otpauthUrl: string;
};

export function LoginPage() {
  const { isAuthenticated, isBootstrapping, login, logout, sessionNotice, startMfaSetup, user, verifyMfaSetup } = useAuth();
  const location = useLocation();
  // Set by RequireAuth, so signing in returns to the page that asked for it.
  const returnTo = (location.state as { from?: string } | null)?.from ?? '/users';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [mfaSetup, setMfaSetup] = useState<MfaSetupState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStartingMfaSetup, setIsStartingMfaSetup] = useState(false);
  const [isVerifyingMfaSetup, setIsVerifyingMfaSetup] = useState(false);

  const handleStartMfaSetup = async () => {
    setSetupError(null);

    if (!setupPassword) {
      setSetupError('Enter your current password to start MFA setup.');
      return;
    }

    setIsStartingMfaSetup(true);

    try {
      const setup = await startMfaSetup(setupPassword);
      setMfaSetup(setup);
      setSetupCode('');
    } catch (startError) {
      setSetupError(getErrorMessage(startError, 'Unable to start MFA setup'));
    } finally {
      setIsStartingMfaSetup(false);
    }
  };

  const handleVerifyMfaSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSetupError(null);

    try {
      const parsedCode = parseMfaCode(setupCode);
      setIsVerifyingMfaSetup(true);
      await verifyMfaSetup(parsedCode, setupPassword);
      setSetupPassword('');
    } catch (verifyError) {
      setSetupError(getErrorMessage(verifyError, 'Unable to verify MFA setup'));
    } finally {
      setIsVerifyingMfaSetup(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (mfaCode && !/^\d{6}$/.test(mfaCode)) {
      setError('Authenticator code must be 6 digits.');
      return;
    }

    setIsSubmitting(true);

    try {
      await login(email.trim(), password, mfaCode || undefined);
      setPassword('');
      setMfaCode('');
    } catch (submitError) {
      // The backend does not say which part was wrong, and refuses a code that was already used.
      setError(
        submitError instanceof ApiError && submitError.status === 401
          ? `${submitError.message}. If MFA is enabled, enter a new code from your authenticator app.`
          : getErrorMessage(submitError, 'Unable to sign in'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isBootstrapping) {
    return (
      <div className="screen-center">
        <div className="loading-panel">Restoring admin session...</div>
      </div>
    );
  }

  if (isAuthenticated && user?.adminMfaEnabled) {
    return <Navigate to={returnTo} replace />;
  }

  if (isAuthenticated) {
    return renderMfaEnrollment();
  }

  return (
    <div className="login-layout">
      <div className="login-hero">
        <div className="sidebar__eyebrow">{APP_NAME}</div>
        <h1>Operate the app without operating blind.</h1>
        <p>
          This panel uses staff-only backend routes, secure refresh cookies, and short-lived access tokens.
        </p>
      </div>

      <form className="card login-card" onSubmit={handleSubmit}>
        <h2>Admin Sign In</h2>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <label className="field">
          <span>Authenticator code</span>
          <input
            type="text"
            value={mfaCode}
            onChange={(event) => setMfaCode(normalizeMfaCodeInput(event.target.value))}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            placeholder="Required if MFA is enabled"
          />
        </label>

        <div className="helper-text">
          Lost your authenticator? Ask a super admin to remove and restore staff access from your user record, then sign in and enroll again. There is no self-service MFA bypass.
        </div>

        {error ? <Notice tone="error">{error}</Notice> : sessionNotice ? <Notice tone="error">{sessionNotice}</Notice> : null}

        <button type="submit" className="button button--primary" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </div>
  );

  function renderMfaEnrollment() {
    return (
      <div className="login-layout">
        <div className="login-hero">
          <div className="sidebar__eyebrow">Admin MFA</div>
          <h1>Finish securing your admin account.</h1>
          <p>Admin access is blocked until this account has an authenticator app enrolled.</p>
        </div>

        <form className="card login-card" onSubmit={handleVerifyMfaSetup}>
          <h2>Set Up Admin MFA</h2>
          <p>Confirm your password, then use an authenticator app to generate 6-digit codes for admin access.</p>

          <label className="field">
            <span>Current password</span>
            <input
              type="password"
              value={setupPassword}
              onChange={(event) => setSetupPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {!mfaSetup ? (
            <>
              <div className="notice notice--error">
                MFA is not enrolled for {user?.email ?? 'this admin account'}.
              </div>
              <button type="button" className="button button--primary" disabled={isStartingMfaSetup} onClick={() => void handleStartMfaSetup()}>
                {isStartingMfaSetup ? 'Starting setup...' : 'Start MFA setup'}
              </button>
            </>
          ) : (
            <>
              <div className="field">
                <span>Setup key</span>
                <div className="field-value">{mfaSetup.secret}</div>
              </div>
              <div className="card-actions">
                <a className="button button--ghost" href={mfaSetup.otpauthUrl}>
                  Open authenticator app
                </a>
                <button type="button" className="button button--ghost" disabled={isStartingMfaSetup} onClick={() => void handleStartMfaSetup()}>
                  Generate new key
                </button>
              </div>
              <div className="helper-text">If the authenticator link does not open, add the setup key manually.</div>
              <label className="field">
                <span>Verification code</span>
                <input
                  type="text"
                  value={setupCode}
                  onChange={(event) => setSetupCode(normalizeMfaCodeInput(event.target.value))}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={6}
                  required
                />
              </label>
              <button type="submit" className="button button--primary" disabled={isVerifyingMfaSetup}>
                {isVerifyingMfaSetup ? 'Verifying...' : 'Verify and continue'}
              </button>
            </>
          )}

          <div className="helper-text">
            Recovery: if you lose your authenticator after enrollment, a super admin must remove and restore staff access from your admin user record.
          </div>
          {setupError ? <Notice tone="error">{setupError}</Notice> : null}
          <button type="button" className="button button--ghost" onClick={() => void logout()}>
            Sign out
          </button>
        </form>
      </div>
    );
  }
}
