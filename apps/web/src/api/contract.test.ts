import { disconnectSocialAccount, submitSupportRequest } from './settings';
import { describe, expect, test, vi } from 'vitest';
import fixtures from '@saas-template/contracts/response-fixtures.json';
import contract from '@saas-template/contracts/client-contract.json';
import {
  exchangeAppleToken,
  exchangeGoogleToken,
  loginWithPassword,
  logoutSession,
  refreshAccessToken,
  registerWithPassword,
  requestPhoneCode,
  verifyPhoneCode,
} from './auth';
import { addPaymentMethod, cancelStripeSubscription, createStripeSubscription, setDefaultPaymentMethod } from './billing';
import { createJsonRequest, type JsonRequest } from './http';
import { deleteAccount } from './profile';
import { finalizeStripePurchase, getProducts, purchaseProduct } from './store';
import { updateConsent } from './user';
import { answerLikeTheApi } from '../test/apiResponses';

const { requests } = contract;

// One entry per contract request the web app sends, called with the contract's own values.
const calls: Record<string, (request: JsonRequest) => Promise<unknown>> = {
  register: (request) => {
    const { name, email, password } = requests.register.body;
    return registerWithPassword(request, name, email, password);
  },
  login: (request) => loginWithPassword(request, requests.login.body.email, requests.login.body.password),
  webRefresh: (request) => refreshAccessToken(request, requests.webRefresh.body.userId),
  webLogout: (request) => logoutSession(request, { accessToken: 'access-token', ...requests.webLogout.body }),
  appleSignIn: (request) => {
    const { authToken, nonce, name } = requests.appleSignIn.body;
    return exchangeAppleToken(request, authToken, nonce, name);
  },
  googleSignIn: (request) => exchangeGoogleToken(request, requests.googleSignIn.body.authToken),
  phoneRequest: (request) => {
    const { phoneNumber, turnstileToken } = requests.phoneRequest.body;
    return requestPhoneCode(request, phoneNumber, turnstileToken);
  },
  phoneVerify: (request) => {
    const { phoneNumber, verificationCode } = requests.phoneVerify.body;
    return verifyPhoneCode(request, phoneNumber, verificationCode);
  },
  customerProducts: getProducts,
  purchaseWithStripe: (request) => purchaseProduct(request, requests.purchaseWithStripe.body),
  finalizeStripePurchase: (request) =>
    finalizeStripePurchase(request, requests.finalizeStripePurchase.body.purchaseId),
  createStripeSubscription: (request) => {
    const { planId, paymentMethodId, requestId } = requests.createStripeSubscription.body;
    return createStripeSubscription(request, planId, paymentMethodId, requestId);
  },
  cancelSubscription: (request) =>
    cancelStripeSubscription(request, requests.cancelSubscription.body.subscriptionId),
  addPaymentMethod: (request) => addPaymentMethod(request, requests.addPaymentMethod.body.paymentMethodId, true),
  setDefaultPaymentMethod: (request) => setDefaultPaymentMethod(request, fixtures.defaultPaymentMethod.id),
  disconnectGoogle: (request) => disconnectSocialAccount(request, 'google'),
  submitSupport: (request) => submitSupportRequest(request, requests.submitSupport.body),
  updateConsent: (request) => updateConsent(request, requests.updateConsent.body),
  deleteAccount: (request) => deleteAccount(request, requests.deleteAccount.body.password),
};

const webRequests = Object.entries(requests).filter(([, entry]) => entry.clients.includes('web'));

describe('client contract', () => {
  test('decodes the product catalog and rejects invalid product rows before rendering', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(fixtures.customerProducts)
      .mockResolvedValueOnce([null])
      .mockResolvedValueOnce([{ ...fixtures.customerProducts[0], currency: 4 }]);
    const client = request as unknown as JsonRequest;
    expect(await getProducts(client)).toEqual(fixtures.customerProducts);
    await expect(getProducts(client)).rejects.toThrow('unexpected answer');
    await expect(getProducts(client)).rejects.toThrow('unexpected answer');
  });

  test('decodes shared response fixtures using production request functions', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(fixtures.cookieSession)
      .mockResolvedValueOnce(fixtures.stripeSubscription)
      .mockResolvedValueOnce(fixtures.stripePurchase)
      .mockResolvedValueOnce(fixtures.defaultPaymentMethod)
      .mockResolvedValueOnce(fixtures.supportRequest);
    const client = request as unknown as JsonRequest;

    const session = await calls.login(client);
    expect(session).toMatchObject({ user: { id: 'u', email: null }, access: 'new-access' });
    expect(session).not.toHaveProperty('refresh');
    expect(await calls.createStripeSubscription(client)).toMatchObject({
      subscription: { isEntitled: true, canceledAt: null, plan: { id: 'sub.monthly', priceCents: 999 } },
      paymentIntentClientSecret: null,
    });
    expect(await calls.purchaseWithStripe(client)).toMatchObject({
      purchase: { status: 'PENDING', product: { id: 'credits' } },
      paymentIntentStatus: 'requires_action',
    });
    expect(await calls.setDefaultPaymentMethod(client)).toMatchObject({ stripePaymentMethodId: 'pm_u', isDefault: true });
    expect(await calls.submitSupport(client)).toMatchObject({ requestId: fixtures.supportRequest.requestId });
  });

  test('preserves the machine-readable retry code from a purchase conflict', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json(fixtures.retryableConflict, { status: 409 }),
    ));
    try {
      await expect(calls.purchaseWithStripe(createJsonRequest())).rejects.toMatchObject({
        status: 409,
        code: 'REQUEST_IN_PROGRESS',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('covers every request the contract lists for the web app', () => {
    expect(Object.keys(calls).sort()).toEqual(webRequests.map(([name]) => name).sort());
  });

  test.each(webRequests)('%s matches the contract', async (name, entry) => {
    const request = vi.fn().mockImplementation(answerLikeTheApi);
    if (name === 'addPaymentMethod' || name === 'setDefaultPaymentMethod') {
      request.mockResolvedValueOnce(fixtures.defaultPaymentMethod);
    }

    await calls[name](request as unknown as JsonRequest);

    const [path, init] = request.mock.calls[0] as [string, RequestInit];
    expect(path).toBe(entry.path);
    expect(init.method).toBe(entry.method);
    expect(init.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(
      'body' in entry ? entry.body : undefined,
    );

    // Only requests that start, renew or end a session may touch the cookie.
    const usesCookie = 'headers' in entry || (entry.responseKeys as string[]).includes('refresh');
    expect(new Headers(init.headers).get('X-Session-Transport')).toBe(usesCookie ? 'cookie' : null);
    expect(init.credentials).toBe(usesCookie ? 'include' : undefined);
  });
});
