const session = { access: 'access-token', user: { id: 'user-1' } };

const responses: Record<string, unknown> = {
  '/api/users/me': session.user,
  '/api/auth/login': session,
  '/api/auth/register': session,
  '/api/auth/phone/verify': session,
  '/api/auth/google': session,
  '/api/auth/apple': session,
  '/api/auth/refresh': { access: 'access-token' },
  '/api/products': [],
  '/api/users/purchases': [],
  '/api/payments/payment-methods': [],
  '/api/payments/invoices': [],
  '/api/subscriptions/plans': [],
  '/api/subscriptions/user-subscriptions': [],
  '/api/subscriptions/create-stripe-subscription': { subscription: { id: 'subscription-1' } },
  '/api/settings/faqs': [],
};

/** The smallest answer the app accepts from each endpoint. */
export async function answerLikeTheApi(path: string) {
  if (path === '/api/payments/add-payment-method' || path.endsWith('/set-default')) {
    return { id: 'card-1', isDefault: true };
  }
  return responses[path] ?? {};
}
