// Creating a formatter is slow, and long tables format thousands of values.
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const currencyFormats = new Map<string, Intl.NumberFormat>();

function getCurrencyFormat(currency: string): Intl.NumberFormat {
  let format = currencyFormats.get(currency);

  if (!format) {
    format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    currencyFormats.set(currency, format);
  }

  return format;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return 'Not set';
  }

  return dateTimeFormat.format(new Date(value));
}

export function formatDateInput(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  return new Date(value).toISOString().slice(0, 10);
}

/** `amount` is in the smallest unit of the currency: cents for USD, whole yen for JPY. */
export function formatMoney(amount: number, currency: string): string {
  try {
    const formatter = getCurrencyFormat(currency);
    const decimals = formatter.resolvedOptions().maximumFractionDigits!;

    return formatter.format(amount / 10 ** decimals);
  } catch {
    // An unknown currency code must not take the whole page down.
    return `${amount} ${currency}`;
  }
}

export function formatMaybe(value: string | null | undefined): string {
  return value && value.trim() ? value : 'Not set';
}

export function stringifyMetadata(value: Record<string, unknown> | null | undefined): string {
  if (!value) {
    return '';
  }

  return JSON.stringify(value, null, 2);
}
