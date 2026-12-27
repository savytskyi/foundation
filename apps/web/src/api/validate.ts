import type { Product, SessionResponse, User } from './types';

/**
 * The server answered, but not with what this app can work with. The usual cause is a wrong
 * VITE_API_BASE_URL: a static host answers every path with 200 and an HTML page.
 */
export class UnexpectedResponseError extends Error {
  constructor() {
    super('The server sent an unexpected answer. Please try again later.');
    this.name = 'UnexpectedResponseError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// These check only what a wrong value would turn into a crash or a broken session.
// They are not a second copy of the server's schema.

export function expectList<T>(value: T[]): T[] {
  if (!Array.isArray(value)) {
    throw new UnexpectedResponseError();
  }
  return value;
}

export function expectProducts(value: Product[]): Product[] {
  for (const product of expectList(value)) {
    if (!isRecord(product) || typeof product.id !== 'string' || typeof product.name !== 'string'
      || (product.description != null && typeof product.description !== 'string')
      || !Number.isSafeInteger(product.priceCents) || typeof product.currency !== 'string'
      || typeof product.isConsumable !== 'boolean' || !Number.isSafeInteger(product.value)
      || (product.isOwned !== undefined && typeof product.isOwned !== 'boolean')
      || (product.stripeProductId != null && typeof product.stripeProductId !== 'string')) {
      throw new UnexpectedResponseError();
    }
  }
  return value;
}

export function expectObject<T extends object>(value: T, ...objectFields: Array<keyof T & string>): T {
  if (!isRecord(value) || objectFields.some((field) => !isRecord((value as Record<string, unknown>)[field]))) {
    throw new UnexpectedResponseError();
  }
  return value;
}

export function expectUser(value: User): User {
  if (typeof expectObject(value).id !== 'string') {
    throw new UnexpectedResponseError();
  }
  return value;
}

/** The token is sent with every later request, so a malformed one must never get that far. */
export function expectToken<T extends { access: string }>(value: T): T {
  const { access } = expectObject(value);
  if (typeof access !== 'string' || !access) {
    throw new UnexpectedResponseError();
  }
  return value;
}

export function expectSession(value: SessionResponse): SessionResponse {
  expectUser(expectToken(value).user);
  return value;
}
