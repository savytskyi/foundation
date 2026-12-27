import { useStripe } from '@stripe/react-stripe-js';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  cancelStripeSubscription,
  getInvoices,
  getPaymentMethods,
  getSubscriptionPlans,
  getUserSubscriptions,
  removePaymentMethod,
  setDefaultPaymentMethod,
} from '../../api/billing';
import { ApiError, describeError } from '../../api/http';
import type { SubscriptionPlan } from '../../api/types';
import { Notice, PageHeader, SectionCard, type Feedback } from '../../components/ui';
import { ResourceStatus } from '../../components/ResourceStatus';
import { appEnv } from '../../config/env';
import { findReusableCard } from '../../payments/cards';
import { usePurchaseAttempts } from '../../payments/purchaseAttempt';
import { getCatalogSelection } from '../../session/afterSignIn';
import { useAuth } from '../../session/AuthProvider';
import { useApiData } from '../../session/useApiData';
import { formatDate } from '../../utils/format';
import { AddPaymentMethodForm } from './AddPaymentMethodForm';
import { InvoicesCard } from './InvoicesCard';
import { PaymentMethodsCard } from './PaymentMethodsCard';
import { PlansCard } from './PlansCard';
import { subscribeToPlan } from './subscribe';
import { SubscriptionsCard } from './SubscriptionsCard';

const loadBillingSubscriptions = (request: Parameters<typeof getUserSubscriptions>[0]) =>
  getUserSubscriptions(request, true);

export function BillingPage() {
  const { apiFetch, user } = useAuth();
  const stripe = useStripe();
  const location = useLocation();
  const attempts = usePurchaseAttempts('subscription', user?.id);
  const hasSubscriptions = appEnv.features.subscriptions;
  const cards = useApiData(getPaymentMethods, 'Unable to load payment methods.');
  const plans = useApiData(getSubscriptionPlans, 'Unable to load subscription plans.', { enabled: hasSubscriptions });
  const subscriptions = useApiData(loadBillingSubscriptions, 'Unable to load subscriptions.', { enabled: hasSubscriptions });
  const invoices = useApiData(getInvoices, 'Unable to load invoices.');
  const checkoutCardId = findReusableCard(cards.data ?? undefined)?.stripePaymentMethodId;
  const canSubscribe = cards.data !== null && subscriptions.data !== null && !cards.error && !subscriptions.error;
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  /** Runs one change and then shows the server's new state. A failed reload never looks like a failed change. */
  async function runAction(key: string, fallback: string, reload: () => Promise<unknown>, action: () => Promise<Feedback>) {
    setBusyKey(key);
    setFeedback(null);

    try {
      setFeedback(await action());
      await reload();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        await reload();
        if (error.code === 'OFFER_CHANGED') await plans.reload();
      }

      setFeedback({ tone: 'danger', message: describeError(error, fallback) });
    } finally {
      setBusyKey(null);
    }
  }

  function handleSetDefault(paymentMethodId: string) {
    return runAction(`default:${paymentMethodId}`, 'Unable to update your default payment method.', cards.reload, async () => {
      await setDefaultPaymentMethod(apiFetch, paymentMethodId);
      return { tone: 'success', message: 'Default payment method updated.' };
    });
  }

  function handleRemove(paymentMethodId: string) {
    return runAction(`remove:${paymentMethodId}`, 'Unable to remove your payment method.', cards.reload, async () => {
      await removePaymentMethod(apiFetch, paymentMethodId);
      return { tone: 'success', message: 'Payment method removed.' };
    });
  }

  const reloadSubscriptions = () => Promise.all([subscriptions.reload(), invoices.reload()]);

  function handleSubscribe(plan: SubscriptionPlan) {
    return runAction(`subscribe:${plan.id}`, 'Unable to create the subscription.', reloadSubscriptions, async () => {
      if (!appEnv.stripePublishableKey || !stripe) {
        return { tone: 'danger', message: 'Card payments are not available right now.' };
      }

      const cardId = checkoutCardId;
      if (!cardId) {
        return { tone: 'danger', message: 'Add a payment method before starting a subscription.' };
      }

      return subscribeToPlan({ request: apiFetch, stripe, attempts }, plan, cardId);
    });
  }

  function handleCancel(subscriptionId: string) {
    return runAction(`cancel:${subscriptionId}`, 'Unable to cancel the subscription.', reloadSubscriptions, async () => {
      const subscription = await cancelStripeSubscription(apiFetch, subscriptionId);
      return {
        tone: 'success',
        message: subscription.isEntitled
          ? `Subscription cancelled. You keep access until ${formatDate(subscription.currentPeriodEnd)}.`
          : 'Subscription cancelled.',
      };
    });
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Billing"
        title={hasSubscriptions ? 'Cards, subscriptions, and invoices' : 'Cards and invoices'}
      />

      {feedback ? <Notice tone={feedback.tone}>{feedback.message}</Notice> : null}

      <div className="two-column-grid">
        {cards.data && !cards.error ? (
          <PaymentMethodsCard
            paymentMethods={cards.data}
            busyKey={busyKey}
            onSetDefault={handleSetDefault}
            onRemove={handleRemove}
          />
        ) : <ResourceStatus error={cards.error} label="Loading payment methods..." onRetry={cards.reload} />}

        {cards.data && !cards.error ? (
          <SectionCard title="Add a card" description="Card details go straight to Stripe and are never stored here.">
            <AddPaymentMethodForm
              defaultToPrimary={cards.data.length === 0}
              onPaymentMethodAdded={async () => {
                setFeedback({ tone: 'success', message: 'Payment method added.' });
                await cards.reload();
              }}
            />
          </SectionCard>
        ) : null}
      </div>

      {hasSubscriptions ? (
        <div className="two-column-grid">
          {plans.data && !plans.error ? (
            <PlansCard
              plans={plans.data}
              subscriptions={subscriptions.data ?? []}
              checkoutAvailable={canSubscribe}
              selectedPlanId={getCatalogSelection(location.search).plan}
              busyKey={busyKey}
              onSubscribe={handleSubscribe}
            />
          ) : <ResourceStatus error={plans.error} label="Loading subscription plans..." onRetry={plans.reload} />}
          {subscriptions.data && !subscriptions.error ? (
            <SubscriptionsCard subscriptions={subscriptions.data} busyKey={busyKey} onCancel={handleCancel} />
          ) : <ResourceStatus error={subscriptions.error} label="Loading subscriptions..." onRetry={subscriptions.reload} />}
        </div>
      ) : null}

      <SectionCard title="Invoices">
        {invoices.data && !invoices.error ? (
          <InvoicesCard invoices={invoices.data} />
        ) : <ResourceStatus error={invoices.error} label="Loading invoices..." onRetry={invoices.reload} />}
      </SectionCard>
    </div>
  );
}
