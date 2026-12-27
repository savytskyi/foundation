import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  allows,
  chooseConsent,
  confirmConsent,
  CONSENT_STORAGE_KEY,
  getVisitorConsent,
  onConsentChange,
  reconcileConsent,
  setPrivacyPanelOpen,
  useConsent,
} from './consent';

const env = vi.hoisted(() => ({ hasOptionalAnalytics: true }));
vi.mock('../config/env', () => ({ hasOptionalAnalytics: () => env.hasOptionalAnalytics }));

const yes = { analytics: true, marketing: true };
const no = { analytics: false, marketing: false };
const stored = () => JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
const given = (choice: Record<string, unknown>) =>
  localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ version: 1, owner: null, synced: false, ...choice }));

beforeEach(() => {
  env.hasOptionalAnalytics = true;
  localStorage.clear();
});

describe('the choice of this browser', () => {
  test('is no until somebody says yes', () => {
    expect([allows('analytics'), allows('marketing')]).toEqual([false, false]);
    chooseConsent({ analytics: true, marketing: false }, null);
    expect([allows('analytics'), allows('marketing')]).toEqual([true, false]);
  });

  test.each([
    ['damaged', 'not json'],
    ['from another version', JSON.stringify({ version: 0, ...yes, owner: null, synced: false })],
    ['incomplete', JSON.stringify({ version: 1, analytics: true })],
    ['not a boolean', JSON.stringify({ version: 1, analytics: 'true', marketing: 'true' })],
    ['also without marketing', JSON.stringify({ version: 1, analytics: true, marketing: 1 })],
  ])('does not count when it is %s', (_name, value) => {
    localStorage.setItem(CONSENT_STORAGE_KEY, value);
    expect(allows('analytics')).toBe(false);
  });

  test('does not count when nothing optional is configured', () => {
    given(yes);
    env.hasOptionalAnalytics = false;
    expect(allows('analytics')).toBe(false);
    expect(reconcileConsent({ id: 'ada', consent: yes })).toBeNull();
    expect(stored()).toMatchObject({ owner: null });
  });

  test('replaces an older yes even when storage is full', () => {
    given(yes);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    chooseConsent(no, null);
    expect(allows('analytics')).toBe(false);
  });

  test('lasts for the page when storage is blocked', () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    expect(allows('analytics')).toBe(false);
    chooseConsent(yes, null);
    expect(allows('analytics')).toBe(true);
    chooseConsent(no, null);
    expect(allows('analytics')).toBe(false);
  });

  test('tells listeners, also about other tabs, until they leave', () => {
    const listener = vi.fn();
    const stop = onConsentChange(listener);
    chooseConsent(yes, null);
    window.dispatchEvent(new StorageEvent('storage', { key: CONSENT_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    expect(listener).toHaveBeenCalledTimes(3);

    stop();
    chooseConsent(no, null);
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(listener).toHaveBeenCalledTimes(3);
  });

  test('goes into a new account only if no user made it', () => {
    expect(getVisitorConsent()).toBeUndefined();
    chooseConsent(yes, null);
    expect(getVisitorConsent()).toEqual(yes);
    chooseConsent(yes, 'ada');
    expect(getVisitorConsent()).toBeUndefined();
  });
});

describe('reconcileConsent', () => {
  test.each([
    ['nobody chose', null, null, null, null],
    ['only the account has one', null, yes, null, { ...yes, owner: 'ada', synced: true }],
    ['only the visitor chose', yes, null, yes, { ...yes, owner: 'ada', synced: false }],
    ['an older server knows no consent', yes, undefined, yes, { ...yes, owner: 'ada', synced: false }],
    ['both agree', yes, yes, null, { ...yes, owner: 'ada', synced: true }],
    ['the visitor refused, the account allows', no, yes, no, { ...no, owner: 'ada', synced: false }],
    ['the visitor allows, the account refuses', yes, no, null, { ...no, owner: 'ada', synced: true }],
    ['both limit something else', { analytics: true, marketing: false }, { analytics: false, marketing: true }, no, { ...no, synced: false }],
    ['a withdrawal never reached the account', { ...no, owner: 'ada' }, yes, no, { ...no, synced: false }],
    ['the account withdrew elsewhere', { ...yes, owner: 'ada', synced: true }, no, null, { ...no, synced: true }],
    ['the account allowed more elsewhere', { ...no, owner: 'ada', synced: true }, yes, null, { ...no, synced: true }],
    ['another user left a yes', { ...yes, owner: 'ben', synced: true }, null, null, null],
    ['another user left a no', { ...no, owner: 'ben', synced: true }, yes, null, { ...yes, owner: 'ada', synced: true }],
  ])('%s', (_name, device, account, tell, after) => {
    if (device) {
      given(device);
    }
    expect(reconcileConsent({ id: 'ada', consent: account })).toEqual(tell);
    if (after) {
      expect(stored()).toMatchObject(after);
    } else {
      expect(stored()).toBeNull();
    }
  });
});

test('confirmConsent marks only the choice that was sent', () => {
  chooseConsent(yes, 'ada');
  confirmConsent('ben', yes);
  confirmConsent('ada', no);
  confirmConsent('ada', { analytics: true, marketing: false });
  expect(stored()).toMatchObject({ synced: false });
  confirmConsent('ada', yes);
  expect(stored()).toMatchObject({ synced: true });
});

test('useConsent follows the choice and the panel', () => {
  const { result } = renderHook(() => useConsent());
  expect(result.current).toEqual({ choice: null, isOpen: false, isAvailable: true });
  act(() => {
    chooseConsent(yes, 'ada');
    setPrivacyPanelOpen(true);
  });
  expect(result.current).toEqual({ choice: { ...yes, owner: 'ada', synced: false }, isOpen: true, isAvailable: true });
  act(() => setPrivacyPanelOpen(false));
});
