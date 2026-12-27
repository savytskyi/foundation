import { usePermissions } from '../../app/usePermissions';
import { MfaEnrollmentHelp } from '../../components/AdminMfa';
import { LoadError } from '../../components/LoadError';
import { SectionCard } from '../../components/SectionCard';
import { formatAdminRole } from '../../utils/adminRoles';
import { GrantPurchaseForm, GrantSubscriptionForm, type GrantFormProps } from './GrantForms';
import type { useGrantCatalog } from './useGrantCatalog';

type BillingGrantsProps = GrantFormProps & { isStaffAccount: boolean; catalog: ReturnType<typeof useGrantCatalog> };

/** The grant forms, or the reason why they are not available. */
export function BillingGrants({ isStaffAccount, catalog, ...formProps }: BillingGrantsProps) {
  const permissions = usePermissions();

  if (permissions.needsMfaEnrollment) {
    return (
      <SectionCard title="Billing Actions" description="Granting subscriptions and purchases requires admin MFA enrollment.">
        <MfaEnrollmentHelp action="granting billing items" />
      </SectionCard>
    );
  }

  if (!permissions.canManageBilling) {
    return (
      <SectionCard title="Billing Actions" description="Granting subscriptions and purchases requires a billing or super admin role.">
        <div className="helper-text">
          Your {formatAdminRole(permissions.role)} role can view subscription and purchase history, but cannot create admin grants.
        </div>
      </SectionCard>
    );
  }

  if (isStaffAccount && !permissions.isSuperAdmin) {
    return (
      <SectionCard title="Billing Actions" description="Grant subscriptions and purchases.">
        <div className="helper-text">Only a super admin can grant billing items to a staff account.</div>
      </SectionCard>
    );
  }

  // Data can be left over from before the admin's role changed, so wait for the current load.
  if (!catalog.data || catalog.isLoading) {
    return (
      <SectionCard title="Billing Actions" description="Grant subscriptions and purchases.">
        {catalog.error ? <LoadError message={catalog.error} onRetry={catalog.reload} /> : <div>Loading plans and products...</div>}
      </SectionCard>
    );
  }

  return (
    <>
      <GrantSubscriptionForm plans={catalog.data.plans} {...formProps} />
      <GrantPurchaseForm products={catalog.data.products} {...formProps} />
    </>
  );
}
