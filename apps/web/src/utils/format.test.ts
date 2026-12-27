import { describe, expect, test } from 'vitest';
import { formatCalendarDate, formatCurrency, formatDate, formatInterval, formatProvider, maskPhoneNumber, toMajorUnits } from './format';

describe('format helpers', () => {
  test('formats valid and invalid currency values', () => {
    expect(formatCurrency(1250, 'USD')).toMatch(/12\.50|\$12\.50/);
    expect(formatCurrency(1250, 'INVALID')).toBe('12.50 INVALID');
  });

  test('formats dates and handles empty input', () => {
    expect(formatDate(null)).toBe('Not set');
    expect(formatDate('invalid-date')).toBe('Not set');
    expect(formatDate('2024-01-01T00:00:00.000Z')).toMatch(/2024/);
  });

  test('formats intervals and providers', () => {
    expect(formatInterval('MONTH')).toBe('Monthly');
    expect(formatInterval('YEAR')).toBe('Yearly');
    expect(formatProvider('STRIPE')).toBe('Stripe');
    expect(formatProvider('APPLE')).toBe('Apple');
    expect(formatProvider('GOOGLE')).toBe('Google Play');
    expect(formatProvider('ADMIN')).toBe('Admin');
    expect(formatProvider('CUSTOM')).toBe('CUSTOM');
  });

  test('masks long phone numbers and preserves shorter input', () => {
    expect(maskPhoneNumber(null)).toBe('No phone number');
    expect(maskPhoneNumber('12345')).toBe('12345');
    expect(maskPhoneNumber('+1 555 123 4567')).toBe('+155...67');
  });

  test.each([
    ['USD', 1000, 10],
    ['JPY', 1000, 1000],
    ['krw', 1000, 1000],
    ['KWD', 1000, 1],
    ['ISK', 1000, 10], // Two decimals at Stripe, unlike ISO 4217.
    ['UGX', 1000, 10],
  ])('knows how many decimals %s has', (currency, amount, expected) => {
    expect(toMajorUnits(amount, currency)).toBe(expected);
    expect(formatCurrency(amount, currency)).toContain(expected.toLocaleString());
  });

  test('shows a birthday on the same day in every time zone', () => {
    const original = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    expect(formatCalendarDate('1990-05-02T00:00:00.000Z')).toMatch(/\b2\b/);
    process.env.TZ = original;
    expect(formatCalendarDate(null)).toBe('Not set');
  });
});
