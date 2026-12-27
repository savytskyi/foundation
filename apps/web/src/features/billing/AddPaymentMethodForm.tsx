import { CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { useState, type FormEvent } from 'react';
import { addPaymentMethod, createSetupIntent } from '../../api/billing';
import { describeError } from '../../api/http';
import type { PaymentMethod } from '../../api/types';
import { Notice } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { appEnv } from '../../config/env';

type AddPaymentMethodFormProps = {
  defaultToPrimary: boolean;
  onPaymentMethodAdded: (paymentMethod: PaymentMethod) => Promise<void> | void;
};

export function AddPaymentMethodForm({ defaultToPrimary, onPaymentMethodAdded }: AddPaymentMethodFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const { apiFetch } = useAuth();
  const [makeDefault, setMakeDefault] = useState(defaultToPrimary);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!appEnv.stripePublishableKey) {
    return (
      <div className="form-stack">
        <Notice tone="danger">Card payments are not available right now.</Notice>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!stripe || !elements) {
      setErrorMessage('Stripe is still loading.');
      return;
    }

    const card = elements.getElement(CardElement);
    if (!card) {
      setErrorMessage('The card form is not ready yet.');
      return;
    }

    setIsSubmitting(true);

    try {
      const intent = await createSetupIntent(apiFetch);
      const confirmation = await stripe.confirmCardSetup(intent.clientSecret, {
        payment_method: {
          card,
        },
      });

      if (confirmation.error) {
        throw new Error(confirmation.error.message ?? 'Unable to confirm card setup.');
      }

      const paymentMethodId = confirmation.setupIntent?.payment_method;
      const resolvedPaymentMethodId =
        typeof paymentMethodId === 'string' ? paymentMethodId : paymentMethodId?.id;

      if (!resolvedPaymentMethodId) {
        throw new Error('Stripe did not return a payment method identifier.');
      }

      const paymentMethod = await addPaymentMethod(apiFetch, resolvedPaymentMethodId, makeDefault);
      card.clear();
      await onPaymentMethodAdded(paymentMethod);
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to add your payment method.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
      {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}

      <label className="field">
        <span>Card details</span>
        <div className="card-element-shell">
          <CardElement options={{ hidePostalCode: true }} />
        </div>
      </label>

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={makeDefault}
          onChange={(event) => setMakeDefault(event.target.checked)}
        />
        <span>Use as my default payment method</span>
      </label>

      <button type="submit" className="primary-button" disabled={isSubmitting}>
        {isSubmitting ? 'Saving card...' : 'Add payment method'}
      </button>
    </form>
  );
}
