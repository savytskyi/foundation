import {
  addPlanInterval,
  firstValidStoreDate,
  parseStoreDateValue,
  resolveSubscriptionPeriodStart,
  subtractPlanInterval,
} from '../../../services/subscription/subscriptionPeriod';

describe('subscriptionPeriod', () => {
  describe('parseStoreDateValue', () => {
    it('clones valid Date instances and rejects invalid ones', () => {
      const source = new Date('2024-01-02T03:04:05.000Z');
      const parsed = parseStoreDateValue(source);

      expect(parsed).toEqual(source);
      expect(parsed).not.toBe(source);
      expect(parseStoreDateValue(new Date('invalid'))).toBeNull();
    });

    it('parses supported numeric and string date formats', () => {
      const timestamp = Date.UTC(2024, 0, 2, 3, 4, 5);

      expect(parseStoreDateValue(timestamp)?.toISOString()).toBe('2024-01-02T03:04:05.000Z');
      expect(parseStoreDateValue(` ${timestamp} `)?.toISOString()).toBe('2024-01-02T03:04:05.000Z');
      expect(parseStoreDateValue('2024-01-02 03:04:05 Etc/GMT')?.toISOString()).toBe(
        '2024-01-02T03:04:05.000Z',
      );
      expect(parseStoreDateValue('2024-01-02T03:04:05.000Z')?.toISOString()).toBe(
        '2024-01-02T03:04:05.000Z',
      );
    });

    it('returns null for unsupported, blank, and non-finite values', () => {
      expect(parseStoreDateValue(Number.POSITIVE_INFINITY)).toBeNull();
      expect(parseStoreDateValue(Number.MAX_VALUE)).toBeNull();
      expect(parseStoreDateValue('')).toBeNull();
      expect(parseStoreDateValue('9'.repeat(400))).toBeNull();
      expect(parseStoreDateValue('999999999999999999999999999999999999999999')).toBeNull();
      expect(parseStoreDateValue('not-a-date')).toBeNull();
      expect(parseStoreDateValue({ value: '2024-01-02' })).toBeNull();
    });
  });

  describe('firstValidStoreDate', () => {
    it('returns the first parsable value from the provided keys', () => {
      const source = {
        purchaseDate: '',
        expiresDate: '2024-02-03T04:05:06.000Z',
        fallbackDate: Date.UTC(2024, 2, 4, 5, 6, 7),
      };

      expect(
        firstValidStoreDate(source, ['purchaseDate', 'expiresDate', 'fallbackDate'])?.toISOString(),
      ).toBe('2024-02-03T04:05:06.000Z');
      expect(firstValidStoreDate(source, ['purchaseDate'])).toBeNull();
    });
  });

  describe('plan interval math', () => {
    it('adds and subtracts intervals with month-end rollover handling', () => {
      const start = new Date('2024-01-31T10:20:30.400Z');

      expect(addPlanInterval(start, { interval: 'MONTH', intervalCount: 1 }).toISOString()).toBe(
        '2024-02-29T10:20:30.400Z',
      );
      expect(
        subtractPlanInterval(new Date('2024-03-31T10:20:30.400Z'), {
          interval: 'MONTH',
          intervalCount: 1,
        }).toISOString(),
      ).toBe('2024-02-29T10:20:30.400Z');
    });

    it('normalizes invalid interval counts and floors fractional values', () => {
      const start = new Date('2024-05-15T00:00:00.000Z');

      expect(addPlanInterval(start, { interval: 'YEAR', intervalCount: 1.9 }).toISOString()).toBe(
        '2025-05-15T00:00:00.000Z',
      );
      expect(
        subtractPlanInterval(new Date('2024-06-15T00:00:00.000Z'), {
          interval: 'MONTH',
          intervalCount: 0,
        }).toISOString(),
      ).toBe('2024-05-15T00:00:00.000Z');
    });

    it('defaults missing intervals and interval counts to a single month', () => {
      const start = new Date('2024-05-15T00:00:00.000Z');

      expect(addPlanInterval(start, {}).toISOString()).toBe('2024-06-15T00:00:00.000Z');
      expect(
        subtractPlanInterval(new Date('2024-06-15T00:00:00.000Z'), {
          intervalCount: null,
        }).toISOString(),
      ).toBe('2024-05-15T00:00:00.000Z');
    });
  });

  describe('resolveSubscriptionPeriodStart', () => {
    it('uses the trusted store start when it is valid and not after the period end', () => {
      const periodEnd = new Date('2024-03-31T00:00:00.000Z');
      const storePeriodStart = new Date('2024-03-01T00:00:00.000Z');

      expect(
        resolveSubscriptionPeriodStart({
          periodEnd,
          plan: { interval: 'MONTH', intervalCount: 1 },
          storePeriodStart,
        }),
      ).toBe(storePeriodStart);
    });

    it('falls back to the plan interval when the store start is invalid or after the period end', () => {
      const periodEnd = new Date('2024-03-31T00:00:00.000Z');

      expect(
        resolveSubscriptionPeriodStart({
          periodEnd,
          plan: { interval: 'MONTH', intervalCount: 1 },
          storePeriodStart: new Date('invalid'),
        }).toISOString(),
      ).toBe('2024-02-29T00:00:00.000Z');

      expect(
        resolveSubscriptionPeriodStart({
          periodEnd,
          plan: { interval: 'MONTH', intervalCount: 1 },
          storePeriodStart: new Date('2024-04-01T00:00:00.000Z'),
        }).toISOString(),
      ).toBe('2024-02-29T00:00:00.000Z');
    });
  });
});
