import { Elements } from '@stripe/react-stripe-js';
// The /pure entry contacts Stripe only when loadStripe is called.
import { loadStripe } from '@stripe/stripe-js/pure';
import { Outlet } from 'react-router-dom';
import { appEnv } from '../config/env';
import { captureAppError } from '../sentry';

// Outside the component, so that Stripe.js loads next to the page's data instead of after it.
const stripePromise = appEnv.stripePublishableKey
  ? loadStripe(appEnv.stripePublishableKey).catch((error: unknown) => {
      captureAppError(error, 'payments.stripe.load'); // Blocked or offline: the pages say payments are unavailable.
      return null;
    })
  : null;

/** Gives the routes inside it access to Stripe. */
export function StripeLayout() {
  return (
    <Elements stripe={stripePromise}>
      <Outlet />
    </Elements>
  );
}
