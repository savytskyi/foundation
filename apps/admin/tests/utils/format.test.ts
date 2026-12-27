import { describe, expect, it } from 'vitest';
import { formatDateInput, formatMaybe, formatMoney, stringifyMetadata } from '../../src/utils/format';

describe('format utilities', () => {
  it('normalizes API date strings for date inputs', () => {
    expect(formatDateInput('2024-02-03T10:30:00.000Z')).toBe('2024-02-03');
    expect(formatDateInput(null)).toBe('');
    expect(formatDateInput(undefined)).toBe('');
  });

  it('uses a stable fallback for missing display values', () => {
    expect(formatMaybe(null)).toBe('Not set');
    expect(formatMaybe(undefined)).toBe('Not set');
    expect(formatMaybe('   ')).toBe('Not set');
    expect(formatMaybe('Ada')).toBe('Ada');
  });

  it('pretty-prints metadata for editable JSON fields', () => {
    expect(stringifyMetadata(null)).toBe('');
    expect(stringifyMetadata({ credits: 50, nested: { kind: 'bonus' } })).toBe(
      JSON.stringify({ credits: 50, nested: { kind: 'bonus' } }, null, 2),
    );
  });

  it('uses the number of decimals of the currency', () => {
    expect(formatMoney(999, 'USD')).toBe('$9.99');
    expect(formatMoney(1000, 'JPY')).toBe('¥1,000');
    expect(formatMoney(1500, 'KWD').replace(/\s/g, ' ')).toBe('KWD 1.500');
  });

  it('shows the raw amount when the currency code is invalid', () => {
    expect(formatMoney(999, '??')).toBe('999 ??');
  });
});
