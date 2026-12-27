import type { JsonRequest } from './http';
import type { Product, Purchase, PurchaseIntentResponse } from './types';
import { expectList, expectObject, expectProducts } from './validate';

export async function getProducts(request: JsonRequest) {
  return expectProducts(await request<Product[]>('/api/products', { method: 'GET' }));
}

export function getCredits(request: JsonRequest) {
  return request<{ credits: number }>('/api/users/credits');
}

export function getPremiumPackStatus(request: JsonRequest) {
  return request<{ hasPremiumPack: boolean }>('/api/users/premium-pack');
}

export async function getPurchases(request: JsonRequest) {
  return expectList(await request<Purchase[]>('/api/users/purchases'));
}

export async function getRecentPurchases(request: JsonRequest) {
  return expectList(await request<Purchase[]>('/api/users/purchases?limit=4'));
}

export async function purchaseProduct(
  request: JsonRequest,
  input: {
    productId: string;
    stripeProductId: string;
    paymentMethodId?: string;
    requestId: string;
    offerRevision?: number;
    attribution?: Record<string, unknown>;
  },
) {
  return expectObject(
    await request<PurchaseIntentResponse>('/api/products/purchase-with-stripe', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  );
}

export async function finalizeStripePurchase(request: JsonRequest, purchaseId: string) {
  return expectObject(
    await request<PurchaseIntentResponse>('/api/products/finalize-stripe-purchase', {
      method: 'POST',
      body: JSON.stringify({ purchaseId }),
    }),
  );
}
