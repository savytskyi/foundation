import type { Subscription } from '../api/types';
import { formatDate, formatProvider } from '../utils/format';

/** One line saying where a subscription stands and what happens at the end of its period. */
export function describeSubscription({ status, provider, currentPeriodEnd, isEntitled }: Subscription): string {
  const end = formatDate(currentPeriodEnd);

  if (!isEntitled) {
    return status === 'PAST_DUE' ? 'Payment needed' : 'Ended';
  }

  switch (status) {
    case 'PAST_DUE':
      return `Payment failed. Access until ${end}`;
    case 'CANCELED':
      return `Cancelled. Access until ${end}`;
    case 'TRIALING':
      return `Trial until ${end}`;
    default:
      return provider === 'ADMIN' ? `Access until ${end}` : `Renews ${end}`;
  }
}

/** Apple and Google only let the customer change these subscriptions in their own store. */
export function getStoreSubscription(subscription: Subscription): { name: string; url: string } | null {
  if (subscription.provider !== 'APPLE' && subscription.provider !== 'GOOGLE') {
    return null;
  }

  return {
    name: formatProvider(subscription.provider),
    url:
      subscription.provider === 'APPLE'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions',
  };
}
