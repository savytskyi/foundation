import { UnexpectedResponseError } from './validate';
import type { JsonRequest } from './http';
import type {
  BillingInvoice,
  PaymentMethod,
  Subscription,
  SubscriptionIntentResponse,
  SubscriptionPlan,
} from './types';
import { expectList, expectObject } from './validate';

export async function getSubscriptionPlans(request: JsonRequest) {
  return expectList(await request<SubscriptionPlan[]>('/api/subscriptions/plans'));
}

export async function getUserSubscriptions(request: JsonRequest, includeManageable = false) {
  const path = '/api/subscriptions/user-subscriptions';
  return expectList(await request<Subscription[]>(includeManageable ? path + '?includeManageable=true' : path));
}

export async function getPaymentMethods(request: JsonRequest) {
  return expectList(await request<PaymentMethod[]>('/api/payments/payment-methods'));
}

export async function getInvoices(request: JsonRequest) {
  return expectList(await request<BillingInvoice[]>('/api/payments/invoices'));
}

export function createSetupIntent(request: JsonRequest) {
  return request<{ clientSecret: string; setupIntentId: string }>('/api/payments/create-setup-intent', {
    method: 'POST',
  });
}

function decodePaymentMethod(value: PaymentMethod): PaymentMethod {
  if (typeof expectObject(value).id !== 'string' || typeof value.isDefault !== 'boolean') {
    throw new UnexpectedResponseError();
  }
  return value;
}

export async function addPaymentMethod(request: JsonRequest, paymentMethodId: string, makeDefault: boolean) {
  return decodePaymentMethod(await request<PaymentMethod>('/api/payments/add-payment-method', {
    method: 'POST',
    body: JSON.stringify({ paymentMethodId, makeDefault }),
  }));
}

export async function setDefaultPaymentMethod(request: JsonRequest, paymentMethodId: string) {
  return decodePaymentMethod(await request<PaymentMethod>(`/api/payments/payment-methods/${paymentMethodId}/set-default`, {
    method: 'POST',
  }));
}

export function removePaymentMethod(request: JsonRequest, paymentMethodId: string) {
  return request<null>(`/api/payments/payment-methods/${paymentMethodId}`, {
    method: 'DELETE',
  });
}

export async function createStripeSubscription(
  request: JsonRequest,
  planId: string,
  paymentMethodId: string,
  requestId: string,
  attribution?: Record<string, unknown>,
  offerRevision?: number,
) {
  return expectObject(
    await request<SubscriptionIntentResponse>('/api/subscriptions/create-stripe-subscription', {
      method: 'POST',
      body: JSON.stringify({ planId, paymentMethodId, requestId, attribution, offerRevision }),
    }),
    'subscription',
  );
}

export function cancelStripeSubscription(request: JsonRequest, subscriptionId: string) {
  return request<Subscription>('/api/subscriptions/cancel-subscription', {
    method: 'POST',
    body: JSON.stringify({ subscriptionId }),
  });
}
