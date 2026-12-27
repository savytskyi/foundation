import { parseRequiredInteger } from './number';

// Prices and values are 32-bit integer columns in the backend database.
const MAX_DATABASE_INTEGER = 2_147_483_647;

/** Checks the fields plans and products share, with the backend's own limits. */
export function parseCatalogFields(form: {
  name: string;
  description: string;
  currency: string;
  priceCents: string;
  appleProductId: string;
  googleProductId: string;
}) {
  const name = form.name.trim();
  const currency = form.currency.trim();

  if (!name || name.length > 150) {
    throw new Error('Name must be between 1 and 150 characters.');
  }

  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error('Currency must be a 3-letter code such as USD.');
  }

  return {
    name,
    description: form.description || null,
    currency,
    priceCents: parseCatalogInteger(form.priceCents, 'Price'),
    appleProductId: form.appleProductId || null,
    googleProductId: form.googleProductId || null,
  };
}

export function parseCatalogInteger(value: string, label: string): number {
  return parseRequiredInteger(value, label, 0, MAX_DATABASE_INTEGER);
}
