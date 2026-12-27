import { billingEnabled } from '../../app/billing';
import { getAdminUserDetail } from '../../api/catalog';
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { UserDetail } from '../../api/types';
import { useAuth } from '../../app/AuthProvider';
import { useUnsavedChanges } from '../../app/UnsavedChanges';
import { usePermissions } from '../../app/usePermissions';
import { useResource } from '../../app/useResource';
import { Feedback, type FeedbackMessage } from '../../components/Feedback';
import { ReadOnlyField } from '../../components/Field';
import { Notice } from '../../components/Notice';
import { PageHeader } from '../../components/PageHeader';
import { SectionCard } from '../../components/SectionCard';
import { formatDateTime } from '../../utils/format';
import { AccountSection } from './AccountSection';
import { AttributionSection } from './AttributionSection';
import { BillingGrants } from './BillingGrants';
import { PurchaseHistory, SubscriptionHistory } from './BillingHistory';
import { useGrantCatalog } from './useGrantCatalog';
import { createUserFormState, hasUserFormChanges, rebaseUserForm, type UserFormState } from './userUpdate';

type UserRecord = { user: UserDetail; form: UserFormState };

export function UserDetailPage() {
  const { userId } = useParams();

  if (!userId) {
    return <Notice tone="error">User id is missing from the route.</Notice>;
  }

  // The key starts every user with empty state, so one user's data, form or codes can
  // never be shown or submitted for another.
  return <UserDetailView key={userId} userId={userId} />;
}

function UserDetailView({ userId }: { userId: string }) {
  const { apiFetch } = useAuth();
  const permissions = usePermissions();
  const userPath = `/api/admin/users/${encodeURIComponent(userId)}`;
  const load = useCallback(async (): Promise<UserRecord> => {
    const user = await getAdminUserDetail(apiFetch, userId);
    return { user, form: createUserFormState(user) };
  }, [apiFetch, userId]);
  const { data: record, error, isLoading, reload, update } = useResource(load, 'Unable to load user');
  // Loaded separately: a problem with the catalog must not hide the user.
  const grantCatalog = useGrantCatalog(billingEnabled && permissions.canManageBilling);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  useUnsavedChanges(record !== null && hasUserFormChanges(record.form, record.user));

  /** Takes over the server's current data and keeps what the admin has typed, also during the request. */
  const refreshUser = async (): Promise<UserDetail> => {
    const user = await getAdminUserDetail(apiFetch, userId);
    update((current) => ({ user, form: rebaseUserForm(current.form, current.user, user) }));
    return user;
  };

  /** Shows a grant that the server has already confirmed. */
  const showGrant = async (text: string) => {
    setFeedback({ tone: 'success', text });

    try {
      await refreshUser();
    } catch {
      // Not an error of the grant: reporting it as one would invite a second grant.
      setFeedback({ tone: 'success', text: `${text} The page could not be refreshed, so it still shows the old data.` });
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="User Detail"
        title={record?.user.name ?? (isLoading ? 'Loading user...' : 'User')}
        documentTitle="User"
        description="Inspect account state, adjust profile data, extend access, and grant purchases."
      />

      {error ? <Notice tone="error">{error}</Notice> : null}
      <Feedback message={feedback} onDismiss={() => setFeedback(null)} />

      {record ? (
        <>
          <div className="stats-grid">
            <StatCard label="Created" value={formatDateTime(record.user.createdAt)} />
            <StatCard label="Last Seen" value={formatDateTime(record.user.lastSeenAt)} />
            {billingEnabled ? <StatCard label="Subscriptions" value={record.user._count.subscriptions} /> : null}
            {billingEnabled ? <StatCard label="Purchases" value={record.user._count.oneTimePurchases} /> : null}
          </div>

          <div className="two-column-grid">
            <AccountSection
              userPath={userPath}
              user={record.user}
              form={record.form}
              onChange={(changes) => update((current) => ({ ...current, form: { ...current.form, ...changes } }))}
              onSaved={(user) => update(() => ({ user, form: createUserFormState(user) }))}
              onRefresh={refreshUser}
              onFeedback={setFeedback}
            />

            <div className="stack-grid">
              {(record.user.isStaff || record.user.adminRole) && permissions.canManageAccess ? <MfaRecoveryCard isEnrolled={record.user.adminMfaEnabled} /> : null}
              <AttributionSection attribution={record.user.attribution} />
              {billingEnabled ? <BillingGrants isStaffAccount={record.user.isStaff} catalog={grantCatalog} userPath={userPath} onGranted={showGrant} onFeedback={setFeedback} /> : null}
            </div>
          </div>

          {billingEnabled ? <SubscriptionHistory subscriptions={record.user.subscriptions} /> : null}
          {billingEnabled ? <PurchaseHistory purchases={record.user.oneTimePurchases} /> : null}
        </>
      ) : isLoading ? (
        <SectionCard title="Loading" description="Fetching the latest user, subscription, and purchase data.">
          <div>Loading user detail...</div>
        </SectionCard>
      ) : (
        <div className="card-actions">
          <button type="button" className="button button--primary" onClick={reload}>
            Try again
          </button>
          <Link to="/users" className="button button--ghost">
            Back to users
          </Link>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MfaRecoveryCard({ isEnrolled }: { isEnrolled: boolean }) {
  return (
    <SectionCard title="Admin MFA Recovery" description="MFA enrollment state for this staff account.">
      <ReadOnlyField label="Admin MFA">{isEnrolled ? 'Enabled' : 'Not enrolled'}</ReadOnlyField>
      <div className="helper-text">
        If this admin lost their authenticator, remove staff access and save with your MFA code. The backend clears their admin MFA secret when staff access is removed. Then restore staff access and their role so they can sign in and enroll MFA again.
      </div>
    </SectionCard>
  );
}
