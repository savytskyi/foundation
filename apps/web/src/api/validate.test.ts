import { describe, expect, test, vi } from 'vitest';
import { fetchCurrentUser, loginWithPassword, refreshAccessToken } from './auth';
import { addPaymentMethod, createStripeSubscription, setDefaultPaymentMethod } from './billing';
import { getProducts, purchaseProduct } from './store';
import type { JsonRequest } from './http';
import { UnexpectedResponseError } from './validate';

const answer = (body: unknown) => vi.fn().mockResolvedValue(body) as unknown as JsonRequest;
const HTML = '<!doctype html><title>Wrong server</title>';
const user = { id: 'user-1' };

describe('answers the app cannot work with', () => {
  test.each([
    ['a web page instead of a list', () => getProducts(answer(HTML))],
    ['an object instead of a list', () => getProducts(answer({ products: [] }))],
    ['a web page instead of a purchase', () =>
      purchaseProduct(answer(HTML), { productId: 'p', stripeProductId: 's', requestId: 'r' })],
    ['nothing instead of a purchase', () =>
      purchaseProduct(answer(null), { productId: 'p', stripeProductId: 's', requestId: 'r' })],
    ['a subscription answer without the subscription', () => createStripeSubscription(answer({}), 'p', 'c', 'r')],
    ['a web page instead of the user', () => fetchCurrentUser(answer(HTML), 'token')],
    ['a user without an ID', () => fetchCurrentUser(answer({ name: 'Jane' }), 'token')],
    ['a session without a user', () => loginWithPassword(answer({ access: 'a' }), 'e', 'p')],
    ['a session without an access token', () => loginWithPassword(answer({ user }), 'e', 'p')],
    ['an empty access token', () => refreshAccessToken(answer({ access: '' }), 'refresh')],
  ])('refuses %s', async (_label, call) => {
    await expect(call()).rejects.toBeInstanceOf(UnexpectedResponseError);
  });

  test.each([
    { id: 'pm_1' },
    { id: 1, isDefault: true },
  ])('refuses to confirm a card change with an incomplete response (%j)', async (card) => {
    await expect(addPaymentMethod(answer(card), 'pm_1', true)).rejects.toBeInstanceOf(UnexpectedResponseError);
    await expect(setDefaultPaymentMethod(answer(card), 'pm_1')).rejects.toBeInstanceOf(UnexpectedResponseError);
  });

  test.each([{ description: 8 }, { isOwned: 'false' }])('refuses malformed catalog data (%j)', async (field) => {
    const product = { id: 'p', name: 'Credits', priceCents: 500, currency: 'USD', isConsumable: true, value: 10 };
    await expect(getProducts(answer([{ ...product, ...field }]))).rejects.toBeInstanceOf(UnexpectedResponseError);
  });

  test('accepts an answer to a refresh', async () => {
    await expect(refreshAccessToken(answer({ access: 'a' }), 'user-1')).resolves.toEqual({ access: 'a' });
  });
});
