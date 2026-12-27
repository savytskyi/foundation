import type { Product, UserDetail } from './types';

export type AdminJsonRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTextOrNull(value: unknown): boolean {
  return value == null || typeof value === 'string';
}

function isDateOrNull(value: unknown): boolean {
  return value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
}

function isProduct(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && typeof value.currency === 'string' && Number.isSafeInteger(value.priceCents)
    && typeof value.isConsumable === 'boolean' && Number.isSafeInteger(value.value)
    && ['description', 'stripeProductId', 'appleProductId', 'googleProductId'].every((field) => isTextOrNull(value[field]));
}

function unexpectedAnswer(resource: string): never {
  throw new Error(`The API sent invalid ${resource} data. Check the API address and try again.`);
}

export async function getAdminProducts(request: AdminJsonRequest): Promise<Product[]> {
  const value = await request<Product[]>('/api/admin/products', { method: 'GET' });
  if (!Array.isArray(value) || !value.every(isProduct)) unexpectedAnswer('product');
  return value;
}

export async function getAdminUserDetail(request: AdminJsonRequest, userId: string): Promise<UserDetail> {
  const response = await request(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'GET' });
  const value = decodeAdminUserDetail(response, userId);
  return value ?? unexpectedAnswer('user detail');
}

function isHistoryRow(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value.id === 'string' && typeof value.provider === 'string'
    && typeof value.status === 'string' && isDateOrNull(value.createdAt);
}

export function decodeAdminUserDetail(value: unknown, userId: string): UserDetail | null {
  if (!isRecord(value) || value.id !== userId || typeof value.name !== 'string'
    || !Number.isSafeInteger(value.credits) || !isRecord(value._count)
    || !Number.isSafeInteger(value._count.subscriptions) || !Number.isSafeInteger(value._count.oneTimePurchases)
    || typeof value.status !== 'string'
    || ![value.email, value.phoneNumber, value.bio, value.profilePhotoUrl, value.adminRole].every(isTextOrNull)
    || ![value.birthdate, value.createdAt, value.updatedAt, value.lastSeenAt, value.emailVerifiedAt].every(isDateOrNull)
    || !Array.isArray(value.subscriptions) || !value.subscriptions.every((row) => isHistoryRow(row)
      && isRecord(row.plan) && typeof row.plan.name === 'string'
      && Number.isSafeInteger(row.plan.priceCents) && typeof row.plan.currency === 'string'
      && typeof row.isEntitled === 'boolean'
      && [row.currentPeriodStart, row.currentPeriodEnd, row.canceledAt].every(isDateOrNull))
    || !Array.isArray(value.oneTimePurchases) || !value.oneTimePurchases.every((row) => isHistoryRow(row)
      && isRecord(row.product) && typeof row.product.name === 'string'
      && isTextOrNull(row.product.description)
      && Number.isSafeInteger(row.amountCents) && typeof row.currency === 'string'
      && (row.refundedAmountCents == null || Number.isSafeInteger(row.refundedAmountCents))
      && (row.acceptedOffer == null || (isRecord(row.acceptedOffer) && typeof row.acceptedOffer.name === 'string')))) {
    return null;
  }
  return value as UserDetail;
}
