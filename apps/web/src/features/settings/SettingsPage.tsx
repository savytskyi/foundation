import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteAccount } from '../../api/profile';
import { describeError } from '../../api/http';
import { Notice, PageHeader, SectionCard } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { PrivacySettings } from '../../session/PrivacyPanel';
import { appEnv, hasOptionalAnalytics, resolveApiUrl } from '../../config/env';
import { FAQSection } from './FAQSection';
import { SocialConnectionsSection } from './SocialConnectionsSection';
import { SupportRequestSection } from './SupportRequestSection';

const STORE_NAMES = { APPLE: 'Apple App Store', GOOGLE: 'Google Play' };

function describeDeletion(activeStoreSubscriptions: Array<keyof typeof STORE_NAMES> = []) {
  if (activeStoreSubscriptions.length === 0) {
    return 'Your account was deleted.';
  }

  const stores = activeStoreSubscriptions.map((store) => STORE_NAMES[store]).join(' and ');
  return `Your account was deleted. Your ${stores} subscription keeps billing until you cancel it there.`;
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { apiFetch, endSession, logout, user } = useAuth();
  const [deletePassword, setDeletePassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConfirmingDeletion, setIsConfirmingDeletion] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    navigate('/login', { replace: true });
  }

  async function handleDeleteAccount() {
    setErrorMessage(null);

    if (user?.hasPassword && !deletePassword) {
      setErrorMessage('Enter your password to delete your account.');
      return;
    }

    setIsDeleting(true);

    try {
      const result = await deleteAccount(apiFetch, deletePassword || undefined);
      const notice = describeDeletion(result.activeStoreSubscriptions);
      void endSession(notice); // The sessions of the account are over; this removes the cookie.
      navigate('/login', { replace: true, state: { notice } });
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to delete your account.'));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Settings"
        title="Account settings"
      />

      {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}

      <div className="two-column-grid">
        <SectionCard title="Account overview">
          <div className="detail-list">
            <div className="detail-row"><span>Name</span><strong>{user?.name ?? 'Unknown'}</strong></div>
            <div className="detail-row"><span>Email</span><strong>{user?.email ?? 'Not linked'}</strong></div>
            <div className="detail-row"><span>Phone</span><strong>{user?.phoneNumber ?? 'Not linked'}</strong></div>
            <div className="detail-row"><span>Google</span><strong>{user?.googleId ? 'Connected' : 'Not linked'}</strong></div>
            <div className="detail-row"><span>Apple</span><strong>{user?.appleId ? 'Connected' : 'Not linked'}</strong></div>
          </div>

          <div className="action-grid settings-links-grid">
            <Link className="action-card" to="/profile">
              <strong>Edit profile</strong>
              <span>Update your name, photo, bio and birthdate.</span>
            </Link>
            {appEnv.features.billing ? (
              <Link className="action-card" to="/billing">
                <strong>Manage billing</strong>
                <span>Your cards, plan and invoices.</span>
              </Link>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard title="Social connections" description="Other ways to sign in to this account.">
          <SocialConnectionsSection />
        </SectionCard>
      </div>

      <div className="two-column-grid">
        <SectionCard title="FAQs">
          <FAQSection />
        </SectionCard>

        <SectionCard title="Support and bug reports">
          <SupportRequestSection />
        </SectionCard>
      </div>

      <div className="two-column-grid">
        <SectionCard title="Legal">
          <div className="stack-list">
            <a className="action-card" href={resolveApiUrl('/api/settings/privacy-policy')} target="_blank" rel="noreferrer">
              <strong>Privacy Policy</strong>
              <span>How your data is used.</span>
            </a>
            <a className="action-card" href={resolveApiUrl('/api/settings/terms-of-service')} target="_blank" rel="noreferrer">
              <strong>Terms of Service</strong>
              <span>The rules for using this service.</span>
            </a>
          </div>
        </SectionCard>

        {hasOptionalAnalytics() ? (
          <SectionCard title="Privacy" description="What this app may record about how you use it.">
            <PrivacySettings />
          </SectionCard>
        ) : null}
      </div>

      <div className="two-column-grid">
        <SectionCard title="Session controls" description="Logging out ends your session on all your devices.">
          <button type="button" className="primary-button" onClick={() => void handleLogout()} disabled={isLoggingOut}>
            {isLoggingOut ? 'Logging out...' : 'Logout'}
          </button>
        </SectionCard>

        <SectionCard title="Delete account" description="Stops Stripe billing and erases your personal data. This cannot be undone.">
          <div className="form-stack">
            {isConfirmingDeletion ? (
              <>
                {user?.hasPassword === false ? null : (
                  <label className="field">
                    <span>{user?.hasPassword ? 'Password' : 'Password (if this account has one)'}</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={deletePassword}
                      onChange={(event) => setDeletePassword(event.target.value)}
                    />
                  </label>
                )}

                <div className="button-row">
                  <button type="button" className="danger-button" onClick={() => void handleDeleteAccount()} disabled={isDeleting}>
                    {isDeleting ? 'Deleting account...' : 'Yes, delete my account'}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => {
                      setIsConfirmingDeletion(false);
                      setDeletePassword('');
                    }}
                    disabled={isDeleting}
                  >
                    Keep my account
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className="danger-button" onClick={() => setIsConfirmingDeletion(true)}>
                Delete account
              </button>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
