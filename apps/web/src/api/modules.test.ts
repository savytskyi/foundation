import { describe, expect, test, vi } from 'vitest';
import {
  confirmPasswordReset,
  exchangeAppleToken,
  exchangeGoogleToken,
  fetchCurrentUser,
  loginWithPassword,
  logoutSession,
  refreshAccessToken,
  registerWithPassword,
  requestPasswordReset,
  resendVerificationEmail,
  requestPhoneCode,
  verifyPhoneCode,
} from './auth';
import {
  addPaymentMethod,
  cancelStripeSubscription,
  createSetupIntent,
  createStripeSubscription,
  getInvoices,
  getPaymentMethods as getBillingPaymentMethods,
  getSubscriptionPlans,
  getUserSubscriptions,
  removePaymentMethod,
  setDefaultPaymentMethod,
} from './billing';
import { deleteAccount, updateProfileDetails, uploadProfilePhoto } from './profile';
import {
  connectSocialAccount,
  disconnectSocialAccount,
  getFAQs,
  submitSupportRequest,
} from './settings';
import {
  getCredits,
  getPremiumPackStatus,
  getProducts,
  getPurchases,
  finalizeStripePurchase,
  purchaseProduct,
} from './store';
import { syncUserAttribution } from './user';
import { answerLikeTheApi } from '../test/apiResponses';

describe('api modules', () => {
  test('auth endpoints send the expected paths and payloads', async () => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);

    await fetchCurrentUser(request, 'token');
    await loginWithPassword(request, 'user@example.com', 'secret');
    await registerWithPassword(request, 'Jane', 'user@example.com', 'secret');
    await requestPhoneCode(request, '+15551234567', 'turnstile-token');
    await verifyPhoneCode(request, '+15551234567', '123456');
    await requestPasswordReset(request, 'user@example.com');
    await confirmPasswordReset(request, 'uid/with+chars', 'reset-token.123', 'new-password');
    await exchangeGoogleToken(request, 'google-token');
    await exchangeAppleToken(request, 'apple-token', 'apple-nonce', 'Jane Doe');
    await exchangeAppleToken(request, 'apple-token', 'apple-nonce');
    await refreshAccessToken(request, 'user-1');
    await logoutSession(request, { accessToken: 'token', userId: 'user-1' });
    await resendVerificationEmail(request);

    expect(request).toHaveBeenNthCalledWith(1, '/api/users/me', expect.objectContaining({ headers: expect.any(Headers) }));
    expect((request.mock.calls[1][1] as RequestInit).body).toBe(JSON.stringify({ email: 'user@example.com', password: 'secret' }));
    expect((request.mock.calls[2][1] as RequestInit).body).toBe(JSON.stringify({ name: 'Jane', email: 'user@example.com', password: 'secret' }));
    expect((request.mock.calls[3][1] as RequestInit).body).toBe(JSON.stringify({ phoneNumber: '+15551234567', turnstileToken: 'turnstile-token' }));
    expect((request.mock.calls[4][1] as RequestInit).body).toBe(JSON.stringify({ phoneNumber: '+15551234567', verificationCode: '123456' }));
    expect((request.mock.calls[5][1] as RequestInit).body).toBe(JSON.stringify({ email: 'user@example.com' }));
    expect(request).toHaveBeenNthCalledWith(
      7,
      '/api/auth/password-reset/confirm/uid%2Fwith%2Bchars/reset-token.123',
      expect.objectContaining({ method: 'POST' }),
    );
    expect((request.mock.calls[6][1] as RequestInit).body).toBe(JSON.stringify({ password: 'new-password' }));
    expect((request.mock.calls[7][1] as RequestInit).body).toBe(JSON.stringify({ authToken: 'google-token' }));
    expect((request.mock.calls[8][1] as RequestInit).body).toBe(
      JSON.stringify({ authToken: 'apple-token', nonce: 'apple-nonce', name: 'Jane Doe' }),
    );
    expect((request.mock.calls[9][1] as RequestInit).body).toBe(
      JSON.stringify({ authToken: 'apple-token', nonce: 'apple-nonce' }),
    );
    expect((request.mock.calls[10][1] as RequestInit).body).toBe(JSON.stringify({ userId: 'user-1' }));
    expect((request.mock.calls[11][1] as RequestInit).method).toBe('POST');
    expect(request).toHaveBeenNthCalledWith(13, '/api/auth/resend-verification', { method: 'POST' });
  });

  test('auth endpoints include attribution, and consent where an account may be created', async () => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);
    const attribution = { utmSource: 'google', gclid: 'gclid-123' };
    const consent = { analytics: true, marketing: true };

    await loginWithPassword(request, 'user@example.com', 'secret', attribution);
    await registerWithPassword(request, 'Jane', 'user@example.com', 'secret', { attribution, consent });
    await verifyPhoneCode(request, '+15551234567', '123456', { attribution, consent });
    await exchangeGoogleToken(request, 'google-token', { attribution, consent });
    await exchangeAppleToken(request, 'apple-token', 'apple-nonce', 'Jane Doe', { attribution, consent });

    expect((request.mock.calls[0][1] as RequestInit).body).toBe(JSON.stringify({ email: 'user@example.com', password: 'secret', attribution }));
    expect((request.mock.calls[1][1] as RequestInit).body).toBe(JSON.stringify({ name: 'Jane', email: 'user@example.com', password: 'secret', attribution, consent }));
    expect((request.mock.calls[2][1] as RequestInit).body).toBe(JSON.stringify({ phoneNumber: '+15551234567', verificationCode: '123456', attribution, consent }));
    expect((request.mock.calls[3][1] as RequestInit).body).toBe(JSON.stringify({ authToken: 'google-token', attribution, consent }));
    expect((request.mock.calls[4][1] as RequestInit).body).toBe(
      JSON.stringify({ authToken: 'apple-token', nonce: 'apple-nonce', name: 'Jane Doe', attribution, consent }),
    );
  });

  test('requests manageable subscriptions only for the billing view', async () => {
    const request = vi.fn().mockResolvedValue([]);
    await expect(getUserSubscriptions(request, true)).resolves.toEqual([]);
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/subscriptions/user-subscriptions?includeManageable=true');
  });

  test('store and billing endpoints use the shared authenticated request contract', async () => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);

    await getProducts(request);
    await getCredits(request);
    await getPremiumPackStatus(request);
    await getPurchases(request);
    await getBillingPaymentMethods(request);
    await purchaseProduct(request, { productId: 'prod', stripeProductId: 'stripe_prod', paymentMethodId: 'pm_1', requestId: 'request-1' });
    await finalizeStripePurchase(request, 'purchase_1');

    await getSubscriptionPlans(request);
    await getUserSubscriptions(request);
    await getBillingPaymentMethods(request);
    await getInvoices(request);
    await createSetupIntent(request);
    await addPaymentMethod(request, 'pm_2', true);
    await setDefaultPaymentMethod(request, 'db-pm-id');
    await removePaymentMethod(request, 'db-pm-id');
    await createStripeSubscription(request, 'plan-1', 'pm_2', 'request-2');
    await cancelStripeSubscription(request, 'sub-1');
    await syncUserAttribution(request, { utmSource: 'google', campaign: 'launch' }, 'access-token');
    await getFAQs(request);
    await submitSupportRequest(request, {
      title: 'Need help',
      email: 'jane@example.com',
      description: 'A detailed support request.',
      isBugReport: true,
    });
    await connectSocialAccount(request, 'google', 'google-token');
    await connectSocialAccount(request, 'apple', 'apple-token', { nonce: 'apple-nonce', password: 'secret' });
    await disconnectSocialAccount(request, 'apple');

    expect(request).toHaveBeenCalledWith('/api/products', { method: 'GET' });
    expect(request).toHaveBeenCalledWith('/api/users/credits');
    expect(request).toHaveBeenCalledWith('/api/users/premium-pack');
    expect(request).toHaveBeenCalledWith('/api/users/purchases');
    expect(request).toHaveBeenCalledWith('/api/payments/payment-methods');
    expect(request).toHaveBeenCalledWith('/api/products/purchase-with-stripe', expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith('/api/products/finalize-stripe-purchase', expect.objectContaining({ method: 'POST' }));
    expect((request.mock.calls[6][1] as RequestInit).body).toBe(JSON.stringify({ purchaseId: 'purchase_1' }));
    expect(request).toHaveBeenCalledWith('/api/subscriptions/plans');
    expect(request).toHaveBeenCalledWith('/api/subscriptions/user-subscriptions');
    expect(request).toHaveBeenCalledWith('/api/payments/payment-methods');
    expect(request).toHaveBeenCalledWith('/api/payments/invoices');
    expect(request).toHaveBeenCalledWith('/api/payments/create-setup-intent', { method: 'POST' });
    expect(request).toHaveBeenCalledWith('/api/payments/add-payment-method', expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith('/api/payments/payment-methods/db-pm-id/set-default', { method: 'POST' });
    expect(request).toHaveBeenCalledWith('/api/payments/payment-methods/db-pm-id', { method: 'DELETE' });
    expect(request).toHaveBeenCalledWith('/api/subscriptions/create-stripe-subscription', expect.objectContaining({ method: 'POST' }));
    const subscriptionCall = request.mock.calls.find(([path]) => path === '/api/subscriptions/create-stripe-subscription');
    const subscriptionBody = JSON.parse((subscriptionCall?.[1] as RequestInit).body as string) as Record<string, unknown>;
    expect(subscriptionBody).toEqual({ planId: 'plan-1', paymentMethodId: 'pm_2', requestId: 'request-2' });
    expect(request).toHaveBeenCalledWith('/api/subscriptions/cancel-subscription', expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith(
      '/api/users/attribution',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ attribution: { utmSource: 'google', campaign: 'launch' } }),
        headers: expect.any(Headers),
      }),
    );
    expect(request).toHaveBeenCalledWith('/api/settings/faqs');
    expect(request).toHaveBeenCalledWith('/api/settings/support', expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith('/api/settings/social/connect', expect.objectContaining({ method: 'POST' }));
    expect(request).toHaveBeenCalledWith('/api/settings/social/apple', { method: 'DELETE' });

    const appleConnectCall = request.mock.calls.find(
      ([path, init]) =>
        path === '/api/settings/social/connect' &&
        (init as RequestInit).body ===
          JSON.stringify({ provider: 'apple', authToken: 'apple-token', nonce: 'apple-nonce', password: 'secret' }),
    );
    expect(appleConnectCall).toBeTruthy();

    const attributionCall = request.mock.calls.find(([path]) => path === '/api/users/attribution');
    const attributionHeaders = attributionCall?.[1]?.headers as Headers;
    expect(attributionHeaders.get('Accept')).toBe('application/json');
    expect(attributionHeaders.get('Content-Type')).toBe('application/json');
    expect(attributionHeaders.get('Authorization')).toBe('Bearer access-token');
  });

  test('Stripe subscriptions send the caller request ID and attribution', async () => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);
    const attribution = { utmSource: 'google', campaign: 'launch' };

    await createStripeSubscription(request, 'plan-1', 'pm_1', 'request-1', attribution);

    expect(JSON.parse((request.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      planId: 'plan-1',
      paymentMethodId: 'pm_1',
      requestId: 'request-1',
      attribution,
    });
  });

  test('profile endpoints send the expected update and delete payloads', async () => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);

    await updateProfileDetails(request, { name: 'Jane', bio: 'Hello', birthdate: '2024-01-01' });
    await uploadProfilePhoto(request, 'base64-data');
    await deleteAccount(request, 'secret');
    await deleteAccount(request);

    expect(request).toHaveBeenNthCalledWith(
      1,
      '/api/settings/profile',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ name: 'Jane', bio: 'Hello', birthdate: '2024-01-01' }),
      }),
    );
    expect(request).toHaveBeenNthCalledWith(
      2,
      '/api/users/profile/photo',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ imageBase64: 'base64-data' }) }),
    );
    expect(request).toHaveBeenNthCalledWith(
      3,
      '/api/settings/account',
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ password: 'secret' }) }),
    );
    expect(request).toHaveBeenNthCalledWith(
      4,
      '/api/settings/account',
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({}) }),
    );
  });
});
