import { ResourceStatus } from '../../components/ResourceStatus';
import { Link } from 'react-router-dom';
import { getCredits, getPremiumPackStatus, getRecentPurchases } from '../../api/store';
import { getUserSubscriptions } from '../../api/billing';
import { EmptyState, PageHeader, SectionCard, StatCard } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { useApiData } from '../../session/useApiData';
import { appEnv } from '../../config/env';
import { formatCurrency, formatDate, formatProvider } from '../../utils/format';
import { describeSubscription } from '../../payments/subscription';

const UNPAID_PURCHASE_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
};

export function DashboardPage() {
  const { user } = useAuth();
  const { store: hasStore, subscriptions: hasSubscriptions, billing: hasBilling } = appEnv.features;
  const credits = useApiData(getCredits, 'Unable to load credits.', { enabled: hasStore });
  const premium = useApiData(getPremiumPackStatus, 'Unable to load premium status.', { enabled: hasStore });
  const purchases = useApiData(getRecentPurchases, 'Unable to load purchases.', { enabled: hasStore });
  const subscriptions = useApiData(getUserSubscriptions, 'Unable to load subscriptions.', { enabled: hasSubscriptions });
  const activeSubscription = subscriptions.data?.find((subscription) => subscription.isEntitled);

  return (
    <div className="page-stack">
      <PageHeader
        featured
        eyebrow="Overview"
        title={`Hello, ${user?.name ?? 'there'}`}
      />

      {hasBilling ? (
        <div className="stats-grid">
          {hasStore ? credits.data && !credits.error
            ? <StatCard label="Credits" value={String(credits.data.credits)} />
            : <ResourceStatus error={credits.error} label="Loading credits..." onRetry={() => void credits.reload()} />
            : null}
          {hasStore ? premium.data && !premium.error
            ? <StatCard label="Premium pack" value={premium.data.hasPremiumPack ? 'Unlocked' : 'Not owned'} />
            : <ResourceStatus error={premium.error} label="Loading premium status..." onRetry={() => void premium.reload()} />
            : null}
          {hasSubscriptions && subscriptions.data && !subscriptions.error ? (
            <StatCard
              label="Active subscription"
              value={activeSubscription ? activeSubscription.plan.name : 'None'}
              hint={activeSubscription ? describeSubscription(activeSubscription) : 'Pick a plan from billing.'}
            />
          ) : null}
        </div>
      ) : null}

      <div className="two-column-grid">
        <SectionCard
          title="Quick actions"
        >
          <div className="action-grid">
            {hasStore ? (
              <Link className="action-card" to="/store">
                <strong>Store</strong>
                <span>Buy credits and permanent upgrades.</span>
              </Link>
            ) : null}
            {hasBilling ? (
              <Link className="action-card" to="/billing">
                <strong>Billing</strong>
                <span>Manage your cards, plan and invoices.</span>
              </Link>
            ) : null}
            <Link className="action-card" to="/profile">
              <strong>Profile</strong>
              <span>Update your name, bio, birthdate and photo.</span>
            </Link>
            <Link className="action-card" to="/settings">
              <strong>Settings</strong>
              <span>Sign-in methods, support and account actions.</span>
            </Link>
          </div>
        </SectionCard>

        <SectionCard
          title="Sign-in methods"
        >
          <div className="detail-list">
            <div className="detail-row"><span>Email</span><strong>{user?.email ? (user.emailVerified ? 'Verified' : 'Pending verification') : 'Not linked'}</strong></div>
            <div className="detail-row"><span>Phone</span><strong>{user?.phoneNumber ?? 'Not linked'}</strong></div>
            <div className="detail-row"><span>Google</span><strong>{user?.googleId ? 'Connected' : 'Not linked'}</strong></div>
            <div className="detail-row"><span>Apple</span><strong>{user?.appleId ? 'Connected' : 'Not linked'}</strong></div>
          </div>
        </SectionCard>
      </div>

      {hasBilling ? (
        <div className="two-column-grid">
          {hasStore ? (
            <SectionCard title="Recent purchases">
              {!purchases.data || purchases.error ? (
                <ResourceStatus error={purchases.error} label="Loading purchases..." onRetry={() => void purchases.reload()} />
              ) : purchases.data.length > 0 ? (
                <div className="stack-list">
                  {purchases.data.slice(0, 4).map((purchase) => (
                    <div key={purchase.id} className="list-item">
                      <div>
                        <strong>{purchase.product.name}</strong>
                        <p>
                          {formatCurrency(purchase.amountCents, purchase.currency)} via {formatProvider(purchase.provider)}
                          {UNPAID_PURCHASE_LABELS[purchase.status] ? ` • ${UNPAID_PURCHASE_LABELS[purchase.status]}` : ''}
                        </p>
                      </div>
                      <span>{formatDate(purchase.createdAt)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No purchases yet"
                  description="Your one-time purchases will appear here."
                  action={<Link className="ghost-button" to="/store">Open store</Link>}
                />
              )}
            </SectionCard>
          ) : null}

          {hasSubscriptions ? (
            <SectionCard title="Subscriptions">
              {!subscriptions.data || subscriptions.error ? (
                <ResourceStatus error={subscriptions.error} label="Loading subscriptions..." onRetry={() => void subscriptions.reload()} />
              ) : subscriptions.data.length > 0 ? (
                <div className="stack-list">
                  {subscriptions.data.map((subscription) => (
                    <div key={subscription.id} className="list-item">
                      <div>
                        <strong>{subscription.plan.name}</strong>
                        <p>{describeSubscription(subscription)}</p>
                      </div>
                      <span>{formatProvider(subscription.provider)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No subscriptions yet"
                  description="Choose a plan in billing."
                  action={<Link className="ghost-button" to="/billing">Open billing</Link>}
                />
              )}
            </SectionCard>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
