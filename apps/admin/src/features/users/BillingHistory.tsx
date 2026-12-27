import { memo } from 'react';
import type { UserPurchase, UserSubscription } from '../../api/types';
import { DataTable } from '../../components/DataTable';
import { SectionCard } from '../../components/SectionCard';
import { StatusBadge } from '../../components/StatusBadge';
import { formatDateTime, formatMaybe, formatMoney } from '../../utils/format';

/** Access is decided by the server. The status only explains why. */
function describeSubscriptionAccess(subscription: UserSubscription): string {
  if (!subscription.isEntitled) {
    return 'No access';
  }

  if (subscription.status === 'CANCELED') {
    return 'Has access until the period ends, will not renew';
  }

  return subscription.status === 'PAST_DUE' ? 'Has access during the grace period, payment failed' : 'Has access';
}

function isPartiallyRefunded(purchase: UserPurchase): boolean {
  return purchase.status !== 'REFUNDED' && Boolean(purchase.refundedAmountCents);
}

function ProviderBadge({ provider }: { provider: string }) {
  return <StatusBadge label={provider} tone={provider === 'ADMIN' ? 'info' : 'default'} />;
}

// Memoized: these lists can be long, and the page renders on every key typed into its form.
export const SubscriptionHistory = memo(function SubscriptionHistory({ subscriptions }: { subscriptions: UserSubscription[] }) {
  return (
    <SectionCard title="Subscriptions" description="All subscriptions for this user, including admin-granted and store-backed records.">
      <DataTable
        label="Subscriptions"
        columns={['Plan', 'Provider', 'Status', 'Period', 'Created']}
        message={subscriptions.length === 0 ? 'No subscriptions yet.' : null}
      >
        {subscriptions.map((subscription) => (
          <tr key={subscription.id}>
            <td>
              {subscription.plan.name}
              <div className="table__meta">{formatMoney(subscription.plan.priceCents, subscription.plan.currency)}</div>
            </td>
            <td>
              <ProviderBadge provider={subscription.provider} />
            </td>
            <td>
              <StatusBadge
                label={subscription.status}
                tone={subscription.status === 'ACTIVE' ? 'success' : subscription.status === 'EXPIRED' ? 'danger' : 'warning'}
              />
              <div className="table__meta">{describeSubscriptionAccess(subscription)}</div>
            </td>
            <td>
              <div>{formatDateTime(subscription.currentPeriodStart)}</div>
              <div className="table__meta">to {formatDateTime(subscription.currentPeriodEnd)}</div>
              {subscription.canceledAt ? (
                <div className="table__meta">Canceled {formatDateTime(subscription.canceledAt)}</div>
              ) : null}
            </td>
            <td>{formatDateTime(subscription.createdAt)}</td>
          </tr>
        ))}
      </DataTable>
    </SectionCard>
  );
});

export const PurchaseHistory = memo(function PurchaseHistory({ purchases }: { purchases: UserPurchase[] }) {
  return (
    <SectionCard title="Purchases" description="One-time purchases and admin grants associated with this user.">
      <DataTable
        label="Purchases"
        columns={['Product', 'Provider', 'Status', 'Amount', 'Created']}
        message={purchases.length === 0 ? 'No purchases yet.' : null}
      >
        {purchases.map((purchase) => (
          <tr key={purchase.id}>
            <td>
              {purchase.acceptedOffer?.name ?? purchase.product.name}
              <div className="table__meta">{formatMaybe(purchase.product.description)}</div>
            </td>
            <td>
              <ProviderBadge provider={purchase.provider} />
            </td>
            <td>
              <StatusBadge
                label={purchase.status}
                tone={purchase.status === 'SUCCEEDED' ? 'success' : purchase.status === 'FAILED' ? 'danger' : 'warning'}
              />
            </td>
            <td>
              {purchase.amountVerified === false ? 'Amount unavailable' : formatMoney(purchase.amountCents, purchase.currency)}
              {purchase.paymentAccessRevoked ? <div className="table__meta">Access revoked</div> : null}
              {purchase.amountVerified !== false && isPartiallyRefunded(purchase) ? (
                <div className="table__meta">{formatMoney(purchase.refundedAmountCents!, purchase.currency)} refunded</div>
              ) : null}
            </td>
            <td>{formatDateTime(purchase.createdAt)}</td>
          </tr>
        ))}
      </DataTable>
    </SectionCard>
  );
});
