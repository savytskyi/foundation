import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../api/http';
import {
  createPurchaseAttempts,
  createRequestId,
  needsNewRequestId,
  PaymentFailedError,
  usePurchaseAttempts,
} from './purchaseAttempt';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('purchase attempts', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('gives different inputs different IDs and remembers each until it is settled', () => {
    const { result } = renderHook(() => usePurchaseAttempts('store', 'user-1'));
    const first = result.current.requestIdFor('product', 'pm_1');

    expect(result.current.requestIdFor('product', 'pm_2')).not.toBe(first);
    expect(result.current.requestIdFor('product', 'pm_1')).toBe(first);

    result.current.settle('product', 'pm_1');
    expect(result.current.requestIdFor('product', 'pm_1')).not.toBe(first);
  });

  test('survives a reload, but is separate for every account and kind of purchase', () => {
    const first = createPurchaseAttempts('store', 'user-1').requestIdFor('product');

    expect(createPurchaseAttempts('store', 'user-1').requestIdFor('product')).toBe(first);
    expect(createPurchaseAttempts('store', 'user-2').requestIdFor('product')).not.toBe(first);
    expect(createPurchaseAttempts('subscription', 'user-1').requestIdFor('product')).not.toBe(first);
  });

  test('keeps unresolved attempts beyond the Stripe idempotency window', () => {
    vi.useFakeTimers();
    const attempts = createPurchaseAttempts('store', 'user-1');
    const first = attempts.requestIdFor('product');

    vi.advanceTimersByTime(23 * 60 * 60 * 1000);
    expect(attempts.requestIdFor('product')).toBe(first);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(attempts.requestIdFor('product')).toBe(first);
  });

  test('finds an unresolved request by product and card when the Stripe mapping changed', () => {
    const attempts = createPurchaseAttempts('store', 'user-1');
    const original = attempts.requestIdFor('credits', 'former_mapping', 'pm_1');
    const inputs = createPurchaseAttempts('store', 'user-1').storeInputs('credits', 'pm_1');
    expect(inputs).toEqual(['credits', 'former_mapping', 'pm_1']);
    expect(attempts.requestIdFor(...inputs!)).toBe(original);
    expect(attempts.storeInputs('credits', 'pm_2')).toBeUndefined();
  });

  test('lists purchases with an unknown outcome', () => {
    const attempts = createPurchaseAttempts('store', 'user-1');
    attempts.rememberPurchase('ignored', 'never started');
    attempts.requestIdFor('no answer yet');
    attempts.requestIdFor('product', 'pm_1');
    attempts.rememberPurchase('purchase-1', 'product', 'pm_1');

    expect(attempts.openPurchases()).toEqual([{ inputs: ['product', 'pm_1'], purchaseId: 'purchase-1' }]);
  });

  test('works without storage and ignores damaged data', () => {
    window.localStorage.setItem('template-react-app.purchase-attempts.store.user-1', '{broken');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    const attempts = createPurchaseAttempts('store', 'user-1');

    expect(attempts.requestIdFor('product')).toBe(attempts.requestIdFor('product'));
  });

  test('resumes the oldest unsettled checkout after multiple mappings were saved', () => {
    vi.useFakeTimers();
    const attempts = createPurchaseAttempts('store', 'user-1');
    attempts.requestIdFor('credits', 'original', 'pm_1');
    vi.advanceTimersByTime(1);
    attempts.requestIdFor('credits', 'replacement', 'pm_1');

    expect(attempts.storeInputs('credits', 'pm_1')).toEqual(['credits', 'original', 'pm_1']);
    attempts.settle('credits', 'original', 'pm_1');
    expect(attempts.storeInputs('credits', 'pm_1')).toEqual(['credits', 'replacement', 'pm_1']);
  });

  test.each([
    '[]',
    JSON.stringify({ '["product"]': null }),
    JSON.stringify({ '[ "product" ]': { requestId: 'damaged', createdAt: 1, purchaseId: 'invalid' } }),
  ])('quarantines malformed storage (%s)', (stored) => {
    window.localStorage.setItem('template-react-app.purchase-attempts.store.user-1', stored);
    const attempts = createPurchaseAttempts('store', 'user-1');

    expect(attempts.quarantineMalformedAttempts()).toBe(true);
    expect(attempts.openPurchases()).toEqual([]);
    attempts.dismissReconciliation();
    expect(attempts.quarantineMalformedAttempts()).toBe(false);
  });

  test('uses the in-memory attempt when browser policy blocks all storage access', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('Storage disabled'); });
    }
    const attempts = createPurchaseAttempts('store', 'user-1');
    const requestId = attempts.requestIdFor('credits');

    expect(attempts.quarantineMalformedAttempts()).toBe(false);
    expect(attempts.requestIdFor('credits')).toBe(requestId);
    attempts.settle('credits');
    expect(attempts.requestIdFor('credits')).not.toBe(requestId);
  });

  test.each([
    [new PaymentFailedError('Declined'), true],
    [new ApiError('Declined', 402, null), true],
    [new ApiError('Any text', 409, { code: 'REQUEST_ENDED' }), true],
    // The code decides, whatever the text says.
    [new ApiError('Please start a new one', 409, { code: 'REQUEST_IN_PROGRESS' }), false],
    [new ApiError('This request is already processing', 409, null), false],
    [new ApiError('Unavailable', 503, null), false],
    [new TypeError('Failed to fetch'), false],
  ])('%s: new request ID needed = %s', (error, expected) => {
    expect(needsNewRequestId(error)).toBe(expected);
  });

  test('creates a UUID without crypto.randomUUID', () => {
    const { crypto } = globalThis;
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });

    expect(createRequestId()).toMatch(UUID_PATTERN);
    expect(createRequestId()).not.toBe(createRequestId());
  });
});
