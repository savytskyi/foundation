import { billingEnabled } from './billing';
import { canManageBilling } from '../utils/adminRoles';
import { useAuth } from './AuthProvider';

/**
 * What the panel offers the signed-in admin. This only decides what is shown:
 * the backend checks the role, the session and the code again on every request.
 */
export function usePermissions() {
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const hasMfa = Boolean(user?.adminMfaEnabled);
  const hasBillingRole = billingEnabled && canManageBilling(role);
  const isSuperAdmin = role === 'SUPER_ADMIN';

  return {
    role,
    hasBillingRole,
    isSuperAdmin,
    /** Credits, grants and the catalog. */
    canManageBilling: hasBillingRole && hasMfa,
    /** Email, phone, status, roles and staff accounts. */
    canManageAccess: isSuperAdmin && hasMfa,
    needsMfaEnrollment: hasBillingRole && !hasMfa,
  };
}
