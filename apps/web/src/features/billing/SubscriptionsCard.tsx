import type { Subscription } from '../../api/types';
import { EmptyState, SectionCard } from '../../components/ui';
import { describeSubscription, getStoreSubscription } from '../../payments/subscription';

type SubscriptionsCardProps = {
  subscriptions: Subscription[];
  busyKey: string | null;
  onCancel: (subscriptionId: string) => Promise<void>;
};

export function SubscriptionsCard({ subscriptions, busyKey, onCancel }: SubscriptionsCardProps) {
  return (
    <SectionCard title="Your subscriptions">
      {subscriptions.length > 0 ? (
        <div className="stack-list">
          {subscriptions.map((subscription) => {
            const store = getStoreSubscription(subscription);

            return (
              <div key={subscription.id} className="list-item list-item-stretch">
                <div>
                  <strong>{subscription.plan.name}</strong>
                  <p>{describeSubscription(subscription)}</p>
                </div>
                {store ? (
                  <a className="ghost-button" href={store.url} target="_blank" rel="noreferrer">
                    Manage in {store.name}
                  </a>
                ) : subscription.provider === 'STRIPE' && (subscription.isManageable ?? ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(subscription.status)) ? (
                  <button
                    type="button"
                    className="ghost-button danger-text"
                    onClick={() => void onCancel(subscription.id)}
                    disabled={busyKey !== null}
                  >
                    {busyKey === `cancel:${subscription.id}` ? 'Cancelling...' : 'Cancel'}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No subscriptions yet"
          description="Pick a plan once you have saved a card."
        />
      )}
    </SectionCard>
  );
}
