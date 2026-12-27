import { billingEnabled } from '../../app/billing';
import { useEffect, useRef, useState } from 'react';
import { decodeAdminUserDetail } from '../../api/catalog';
import { getErrorMessage, getMutationErrorMessage, hasErrorCode } from '../../api/http';
import type { AdminRole, UserDetail } from '../../api/types';
import { useAuth } from '../../app/AuthProvider';
import { usePermissions } from '../../app/usePermissions';
import { MfaCodeField, MfaEnrollmentHelp } from '../../components/AdminMfa';
import type { FeedbackMessage } from '../../components/Feedback';
import { Field, ReadOnlyField } from '../../components/Field';
import { SectionCard } from '../../components/SectionCard';
import { parseMfaCode } from '../../utils/adminMfa';
import { formatAdminRole } from '../../utils/adminRoles';
import {
  buildUserUpdatePayload,
  describeUserUpdate,
  getUnauthorizedUserUpdateFields,
  MAX_CREDITS,
  userUpdateRequiresMfa,
  type UserFormState,
  type UserUpdatePayload,
  type UserUpdateReview,
} from './userUpdate';

type AccountSectionProps = {
  userPath: string;
  user: UserDetail;
  form: UserFormState;
  onChange: (changes: Partial<UserFormState>) => void;
  onSaved: (user: UserDetail) => void;
  /** Loads the user again and keeps the edits. */
  onRefresh: () => Promise<UserDetail>;
  onFeedback: (message: FeedbackMessage | null) => void;
};

function formatBoolean(value: boolean): string {
  return value ? 'Yes' : 'No';
}

/** Edits one user. Sensitive changes are reviewed before they are sent. */
export function AccountSection({ userPath, user, form, onChange, onSaved, onRefresh, onFeedback }: AccountSectionProps) {
  const { apiFetch, user: currentAdmin } = useAuth();
  const { role, hasBillingRole, isSuperAdmin, canManageAccess, canManageBilling, needsMfaEnrollment } = usePermissions();
  const [mfaCode, setMfaCode] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [review, setReview] = useState<(UserUpdateReview & { payload: UserUpdatePayload }) | null>(null);
  const reviewRef = useRef<HTMLDivElement>(null);

  const isOwnAccount = currentAdmin?.id === user.id;
  // The backend refuses to let super admins remove their own access.
  const canChangeAccountState = canManageAccess && !isOwnAccount;
  // The backend lets only super admins change staff accounts, whatever the field.
  const canSave = !user.isStaff || isSuperAdmin;

  useEffect(() => {
    reviewRef.current?.focus();
  }, [review]);

  const updateForm = (changes: Partial<UserFormState>) => {
    onChange(changes);
    // A review describes the form as it was.
    setReview(null);
  };

  const showError = (text: string) => onFeedback({ tone: 'error', text });

  const sendUpdate = async (payload: UserUpdatePayload) => {
    setIsSaving(true);
    onFeedback(null);

    try {
      const response = await apiFetch(userPath, { method: 'PATCH', body: JSON.stringify(payload) });
      const updated = decodeAdminUserDetail(response, user.id);
      setMfaCode('');
      if (!updated) {
        showError('The API returned an invalid answer. Reload the page and check before saving again.');
        return;
      }
      onSaved(updated);
      onFeedback({ tone: 'success', text: 'User updated.' });
    } catch (error) {
      if (hasErrorCode(error, 'CREDITS_CHANGED')) {
        await showChangedCredits();
      } else {
        if (hasErrorCode(error, 'ADMIN_MFA_INVALID_CODE')) {
          setMfaCode('');
        }

        showError(getMutationErrorMessage(error, 'Unable to update user'));
      }
    } finally {
      setReview(null);
      setIsSaving(false);
    }
  };

  /** Credits were bought or spent since the page was loaded. Keeps the edits for another try. */
  const showChangedCredits = async () => {
    try {
      const latestUser = await onRefresh();
      showError(
        `Credits changed from ${user.credits} to ${latestUser.credits} since this page was loaded. Nothing was saved. Check the new value and save again.`,
      );
    } catch (error) {
      showError(`Credits changed since this page was loaded. Nothing was saved. ${getErrorMessage(error, 'Reload the page.')}`);
    }
  };

  const save = async () => {
    onFeedback(null);

    try {
      const payload = buildUserUpdatePayload(form, user);

      if (Object.keys(payload).length === 0) {
        onFeedback({ tone: 'success', text: 'No changes to save.' });
        return;
      }

      const unauthorizedFields = getUnauthorizedUserUpdateFields(payload, role);
      if (unauthorizedFields.length > 0) {
        throw new Error(`Your admin role cannot update ${unauthorizedFields.join(', ')}.`);
      }

      if (userUpdateRequiresMfa(payload)) {
        payload.mfaCode = parseMfaCode(mfaCode);
        setReview({ payload, ...describeUserUpdate(payload, user, isOwnAccount) });
        return;
      }

      await sendUpdate(payload);
    } catch (validationError) {
      showError(getErrorMessage(validationError, 'Unable to update user'));
    }
  };

  return (
    <SectionCard title="Account" description="Update the core user record in place.">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {/* Disabled while saving, because the answer replaces the form. */}
        <fieldset className="form-fields" disabled={isSaving}>
          <div className="form-grid">
            <Field label="Name">
              <input value={form.name} onChange={(event) => updateForm({ name: event.target.value })} />
            </Field>
            <Field label="Email">
              <input type="email" value={form.email} disabled={!canManageAccess} onChange={(event) => updateForm({ email: event.target.value, emailVerified: false })} />
            </Field>
            <Field label="Phone">
              <input type="tel" placeholder="+15551234567" value={form.phoneNumber} disabled={!canManageAccess} onChange={(event) => updateForm({ phoneNumber: event.target.value })} />
            </Field>
            <Field label="Birthdate">
              <input type="date" value={form.birthdate} onChange={(event) => updateForm({ birthdate: event.target.value })} />
            </Field>
            <Field label="Profile Photo URL" isWide>
              <input value={form.profilePhotoUrl} onChange={(event) => updateForm({ profilePhotoUrl: event.target.value })} />
            </Field>
            <Field label="Bio" isWide>
              <textarea value={form.bio} onChange={(event) => updateForm({ bio: event.target.value })} rows={4} />
            </Field>
            {billingEnabled && (canManageBilling ? (
              <Field label="Credits">
                <input type="number" min="0" max={MAX_CREDITS} value={form.credits} onChange={(event) => updateForm({ credits: event.target.value })} />
              </Field>
            ) : (
              <ReadOnlyField label="Credits">{user.credits}</ReadOnlyField>
            ))}
            {canManageAccess ? (
              <>
                <Field label="Status">
                  <select
                    value={form.status}
                    disabled={!canChangeAccountState}
                    onChange={(event) => updateForm({ status: event.target.value as UserFormState['status'], isActive: event.target.value === 'ACTIVE' })}
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </Field>
                <Field label="Admin role">
                  <select
                    value={form.adminRole}
                    disabled={!form.isStaff || !canChangeAccountState}
                    onChange={(event) => updateForm({ adminRole: event.target.value as AdminRole | '' })}
                  >
                    {/* The backend clears a role only together with staff access. */}
                    {form.adminRole === '' ? <option value="">No admin role</option> : null}
                    <option value="SUPPORT">SUPPORT</option>
                    <option value="BILLING">BILLING</option>
                    <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  </select>
                </Field>
              </>
            ) : (
              <>
                <ReadOnlyField label="Status">{user.status}</ReadOnlyField>
                <ReadOnlyField label="Admin role">{formatAdminRole(user.adminRole)}</ReadOnlyField>
              </>
            )}
          </div>

          {canManageAccess ? (
            <div className="toggle-grid">
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  disabled={!canChangeAccountState}
                  onChange={(event) => updateForm({ isActive: event.target.checked, status: event.target.checked ? 'ACTIVE' : 'INACTIVE' })}
                />
                <span>Enabled</span>
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={form.isStaff}
                  disabled={!canChangeAccountState}
                  onChange={(event) => updateForm({ isStaff: event.target.checked, adminRole: event.target.checked ? form.adminRole || 'SUPPORT' : '' })}
                />
                <span>Staff access</span>
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={Boolean(form.email.trim()) && form.emailVerified}
                  disabled={!canChangeAccountState || !form.email.trim()}
                  onChange={(event) => updateForm({ emailVerified: event.target.checked })}
                />
                <span>Email verified</span>
              </label>
            </div>
          ) : (
            <div className="form-grid">
              <ReadOnlyField label="Enabled">{formatBoolean(user.isActive)}</ReadOnlyField>
              <ReadOnlyField label="Staff access">{formatBoolean(user.isStaff)}</ReadOnlyField>
              <ReadOnlyField label="Email verified">{formatBoolean(user.emailVerified)}</ReadOnlyField>
            </div>
          )}

          {!isSuperAdmin ? (
            <div className="helper-text">
              {hasBillingRole
                ? 'Billing admins can update credits and grant billing items. Super admins are required for email, phone, and account access changes.'
                : 'Support admins can edit profile fields only. Billing or super admins can change credits and grant billing items. Super admins can change email, phone, and account access.'}
            </div>
          ) : null}

          {needsMfaEnrollment ? <MfaEnrollmentHelp action="changing sensitive user fields or billing grants" /> : null}

          {canManageBilling ? (
            <div className="form-grid">
              <MfaCodeField value={mfaCode} onChange={setMfaCode} />
              <div className="helper-text">
                {canManageAccess
                  ? 'Required when changing email, phone, credits, status, admin role, staff access, enabled state, or email verification.'
                  : 'Required when changing credits.'}
              </div>
            </div>
          ) : null}

          {canManageAccess && isOwnAccount ? (
            <div className="helper-text">This is your own account. Another super admin has to change its status, role, and staff access.</div>
          ) : null}

          {!canSave ? <div className="helper-text">This is a staff account. Only a super admin can change it.</div> : null}

          {review ? (
            <div className="review" role="group" aria-labelledby="review-title" tabIndex={-1} ref={reviewRef}>
              <h3 id="review-title">Confirm changes to {user.name}</h3>
              <ul>
                {[...review.changes, ...review.consequences].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div className="card-actions">
                <button type="button" className="button button--primary" onClick={() => void sendUpdate(review.payload)}>
                  {isSaving ? 'Saving...' : 'Confirm changes'}
                </button>
                <button type="button" className="button button--ghost" onClick={() => setReview(null)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="card-actions">
              <button type="submit" className="button button--primary" disabled={!canSave}>
                {isSaving ? 'Saving...' : 'Save user'}
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </SectionCard>
  );
}
