import { useState, type ReactNode } from 'react';
import { useAuth } from '../../session/AuthProvider';
import { connectSocialAccount, disconnectSocialAccount, type SocialProvider } from '../../api/settings';
import { ApiError, describeError } from '../../api/http';
import { Notice } from '../../components/ui';
import { appEnv } from '../../config/env';
import { GoogleSignInButton } from '../../session/GoogleSignInButton';
import { beginAppleSignIn } from '../../session/socialAuth';

type SupportedSocialProvider = Exclude<SocialProvider, 'facebook'>;

type ProviderCardProps = {
  title: string;
  description: string;
  status: string;
  action: ReactNode;
};

function ProviderCard({ title, description, status, action }: ProviderCardProps) {
  return (
    <div className="social-connection-card">
      <div>
        <div className="social-connection-top">
          <strong>{title}</strong>
          <span className={`status-pill${status === 'Connected' ? ' status-pill-active' : ''}`}>{status}</span>
        </div>
        <p>{description}</p>
      </div>
      <div>{action}</div>
    </div>
  );
}

export function SocialConnectionsSection() {
  const { apiFetch, user, refreshProfile } = useAuth();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<SupportedSocialProvider | null>(null);
  const [password, setPassword] = useState('');
  const [serverWantsPassword, setServerWantsPassword] = useState(false);
  const needsPassword = user?.hasPassword ?? serverWantsPassword;
  const isAppleConfigured = Boolean(appEnv.appleServiceId && appEnv.appleRedirectUri);

  /** Asked before the provider's window opens: its token works once and must not be wasted. */
  function hasRequiredPassword() {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (needsPassword && !password) {
      setErrorMessage('Enter your current password first.');
      return false;
    }

    return true;
  }

  async function handleConnect(provider: SupportedSocialProvider, authToken: string, nonce?: string) {
    if (!hasRequiredPassword()) {
      return;
    }

    setBusyProvider(provider);

    try {
      const response = await connectSocialAccount(apiFetch, provider, authToken, {
        nonce,
        password: needsPassword ? password : undefined,
      });
      setPassword('');
      await refreshProfile();
      setSuccessMessage(response.message);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PASSWORD_REQUIRED') {
        setServerWantsPassword(true);
      }
      setErrorMessage(describeError(error, `Unable to connect ${provider}.`));
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleAppleConnect() {
    if (!hasRequiredPassword()) {
      return;
    }

    try {
      const result = await beginAppleSignIn();
      if (!result) {
        return; // The user closed Apple's window.
      }
      await handleConnect('apple', result.idToken, result.nonce);
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to connect Apple.'));
    }
  }

  async function handleDisconnect(provider: SupportedSocialProvider) {
    setBusyProvider(provider);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await disconnectSocialAccount(apiFetch, provider);
      await refreshProfile();
      setSuccessMessage(response.message);
    } catch (error) {
      setErrorMessage(describeError(error, `Unable to disconnect ${provider}.`));
    } finally {
      setBusyProvider(null);
    }
  }

  return (
    <div className="form-stack">
      {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
      {successMessage ? <Notice tone="success">{successMessage}</Notice> : null}

      {needsPassword && ((!user?.googleId && appEnv.googleClientId) || (!user?.appleId && isAppleConfigured)) ? (
        <label className="field">
          <span>Current password (needed to connect)</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
      ) : null}

      <ProviderCard
        title="Google"
        description="Sign in with your Google account."
        status={user?.googleId ? 'Connected' : 'Available'}
        action={
          user?.googleId ? (
            <button
              type="button"
              className="ghost-button"
              onClick={() => void handleDisconnect('google')}
              disabled={busyProvider !== null}
            >
              {busyProvider === 'google' ? 'Working...' : 'Disconnect'}
            </button>
          ) : appEnv.googleClientId ? (
            <GoogleSignInButton
              onCredential={(credential) => handleConnect('google', credential)}
              onError={setErrorMessage}
            />
          ) : (
            <button type="button" className="ghost-button" disabled>
              Not available
            </button>
          )
        }
      />

      <ProviderCard
        title="Apple"
        description="Sign in with your Apple account."
        status={user?.appleId ? 'Connected' : 'Available'}
        action={
          user?.appleId ? (
            <button
              type="button"
              className="ghost-button"
              onClick={() => void handleDisconnect('apple')}
              disabled={busyProvider !== null}
            >
              {busyProvider === 'apple' ? 'Working...' : 'Disconnect'}
            </button>
          ) : isAppleConfigured ? (
            <button
              type="button"
              className="social-button apple-button"
              onClick={() => void handleAppleConnect()}
              disabled={busyProvider !== null}
            >
              {busyProvider === 'apple' ? 'Working...' : 'Connect Apple'}
            </button>
          ) : (
            <button type="button" className="ghost-button" disabled>
              Not available
            </button>
          )
        }
      />
    </div>
  );
}
