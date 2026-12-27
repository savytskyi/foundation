import type { Subscription, SubscriptionPlan } from '../../api/types';
import { EmptyState, SectionCard } from '../../components/ui';
import { describeSubscription } from '../../payments/subscription';
import { formatCurrency, formatInterval } from '../../utils/format';

function canResume(subscription: Subscription) {
  return subscription.provider === 'STRIPE' && subscription.status === 'CANCELED' && subscription.isEntitled;
}

function needsPayment(subscription: Subscription) {
  return subscription.provider === 'STRIPE' && subscription.status === 'PAST_DUE';
}

type PlansCardProps = {
  plans: SubscriptionPlan[];
  subscriptions: Subscription[];
  selectedPlanId: string | null;
  busyKey: string | null;
  checkoutAvailable: boolean;
  onSubscribe: (plan: SubscriptionPlan) => Promise<void>;
};

export function PlansCard({ plans, subscriptions, selectedPlanId, busyKey, checkoutAvailable, onSubscribe }: PlansCardProps) {
  return (
    <SectionCard title="Subscription plans">
      {plans.length > 0 ? (
        <div className="product-grid">
          {plans.map((plan) => {
            const subscription = subscriptions.find(
              (candidate) => candidate.plan.id === plan.id && (candidate.isEntitled || candidate.isManageable),
            );
            const isResumable = Boolean(subscription && canResume(subscription));
            const isUnpaid = Boolean(subscription && needsPayment(subscription));
            const isActivePlan = Boolean(subscription) && !isResumable && !isUnpaid;
            const switchesPlan = subscriptions.some(
              (candidate) =>
                candidate.plan.id !== plan.id && candidate.provider === 'STRIPE' && candidate.isEntitled,
            );
            const isSelected = plan.id === selectedPlanId;

            return (
              <article
                key={plan.id}
                className={`product-card${isSelected ? ' product-card-selected' : ''}`}
                aria-current={isSelected || undefined}
              >
                <div className="product-card-top">
                  <span className="product-badge">{formatInterval(plan.interval)}</span>
                  <strong>{formatCurrency(plan.priceCents, plan.currency)}</strong>
                </div>
                <h3>{plan.name}</h3>
                {plan.description ? <p>{plan.description}</p> : null}
                <div className="product-card-footer">
                  {subscription ? <span>{describeSubscription(subscription)}</span> : null}
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => void onSubscribe(plan)}
                    disabled={!checkoutAvailable || isActivePlan || busyKey !== null || !plan.stripePriceId}
                  >
                    {busyKey === `subscribe:${plan.id}`
                      ? 'Processing...'
                      : isActivePlan
                        ? 'Active'
                        : isResumable
                          ? 'Resume'
                          : isUnpaid
                            ? 'Pay now'
                            : !plan.stripePriceId
                              ? 'Not available on the web'
                              : switchesPlan
                                ? 'Switch to this plan'
                                : 'Subscribe'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No plans available"
          description="Please check back later."
        />
      )}
    </SectionCard>
  );
}
