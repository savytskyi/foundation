// Stripe's currencies whose smallest unit is not 1/100. This follows Stripe's list, not
// ISO 4217: Stripe treats ISK and UGX, for example, as having two decimals.
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

function getCurrencyDecimals(currency: string): number {
  const code = currency.toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : THREE_DECIMAL_CURRENCIES.has(code) ? 3 : 2;
}

/** Amounts arrive in the currency's smallest unit: 1000 is $10.00 but ¥1000. */
export function toMajorUnits(amount: number, currency: string): number {
  return amount / 10 ** getCurrencyDecimals(currency);
}

export function formatCurrency(amount: number, currency: string): string {
  const value = toMajorUnits(amount, currency);

  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
  } catch {
    return `${value.toFixed(getCurrencyDecimals(currency))} ${currency}`;
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return 'Not set';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Not set';
  }

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

/** A calendar date such as a birthday: the same day in every time zone. */
export function formatCalendarDate(value: string | null | undefined): string {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime())
    ? 'Not set'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

export function formatInterval(interval: 'MONTH' | 'YEAR'): string {
  return interval === 'YEAR' ? 'Yearly' : 'Monthly';
}

export function formatProvider(provider: string): string {
  switch (provider) {
    case 'STRIPE':
      return 'Stripe';
    case 'APPLE':
      return 'Apple';
    case 'GOOGLE':
      return 'Google Play';
    case 'ADMIN':
      return 'Admin';
    default:
      return provider;
  }
}

export function maskPhoneNumber(value: string | null | undefined): string {
  if (!value) {
    return 'No phone number';
  }

  const normalized = value.replace(/\s+/g, '');
  if (normalized.length < 6) {
    return value;
  }

  return `${normalized.slice(0, 4)}...${normalized.slice(-2)}`;
}
