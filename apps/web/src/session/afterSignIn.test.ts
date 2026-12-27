import { afterEach, describe, expect, test } from 'vitest';
import { appEnv } from '../config/env';
import { getAfterSignInPath, getCatalogSelection, keepSelection } from './afterSignIn';

describe('after sign-in', () => {
  afterEach(() => {
    Object.assign(appEnv.features, { store: true, subscriptions: true });
  });

  test.each([
    ['?plan=sub.monthly', '/billing?plan=sub.monthly'],
    ['?product=credits_100', '/store?product=credits_100'],
    ['?plan=a&product=b', '/billing?plan=a'],
    ['', '/dashboard'],
    ['?plan=', '/dashboard'],
    ['?plan=../evil', '/dashboard'],
    ['?plan=//evil.example', '/dashboard'],
    [`?plan=${'a'.repeat(65)}`, '/dashboard'],
    ['?plan=%3Cscript%3E', '/dashboard'],
  ])('%s continues to %s', (search, expected) => {
    expect(getAfterSignInPath({ search, state: null })).toBe(expected);
  });

  test('returns to the page the visitor was sent away from', () => {
    expect(getAfterSignInPath({ search: '', state: { from: '/settings' } })).toBe('/settings');
  });

  test('ignores a selection of a feature that is off', () => {
    Object.assign(appEnv.features, { store: false, subscriptions: false });
    expect(getAfterSignInPath({ search: '?plan=a', state: null })).toBe('/dashboard');
    expect(getAfterSignInPath({ search: '?product=a', state: null })).toBe('/dashboard');
  });

  test('carries only the valid selection between pages', () => {
    expect(keepSelection('?plan=a&utm_source=x')).toBe('?plan=a');
    expect(keepSelection('?product=b')).toBe('?product=b');
    expect(keepSelection('?plan=%20')).toBe('');
    expect(getCatalogSelection('?plan=-a')).toEqual({ plan: null, product: null });
  });
});
