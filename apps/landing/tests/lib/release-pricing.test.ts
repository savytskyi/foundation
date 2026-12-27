import { describe, expect, it } from 'vitest';
import { checkPricing } from '../../scripts/check-pricing.mjs';

const catalog = {
  plans: [{ id: 'monthly', interval: 'MONTH', priceCents: 500, currency: 'EUR' }],
  products: [{ id: 'credits', priceCents: 1900, currency: 'EUR' }],
};

const contact = { name: 'Enterprise', href: '/contact' };
const variablePlan = { name: 'Flexible plan', planId: 'monthly', variablePrice: true };
const variableProduct = { name: 'Flexible credits', productId: 'credits', variablePrice: true };

describe('release pricing', () => {
  it('checks both types of variable offering ID against an explicit snapshot', () => {
    const content = { plans: [variablePlan, variableProduct, contact] };
    expect(checkPricing(content, 'de-DE', catalog, { production: true })).toEqual([]);
    expect(checkPricing(content, 'de-DE', { plans: [], products: [] })).toEqual([
      expect.stringContaining(variablePlan.name), expect.stringContaining(variableProduct.name),
    ]);
    expect(checkPricing(content, 'de-DE', null, { production: true })).toEqual([]);
  });

  it('checks a formatted price and localized interval while requiring a snapshot in production', () => {
    const offer = {
      name: 'Monatlich', planId: 'monthly', price: new Intl.NumberFormat('de-DE', {
        style: 'currency', currency: 'EUR',
      }).format(5),
      priceNote: 'pro Monat', fixedPrice: { amountMinor: 500, currency: 'EUR', interval: 'MONTH' },
    };
    const content = { plans: [offer], intervalLabels: { MONTH: 'pro Monat' } };
    expect(checkPricing(content, 'de-DE', catalog, { production: true })).toEqual([]);
    expect(checkPricing({ ...content, plans: [{ ...offer, priceNote: 'pro Jahr' }] }, 'de-DE', catalog))
      .toEqual([expect.stringContaining('MONTH')]);
    expect(checkPricing(content, 'de-DE', null, { production: true }))
      .toEqual([expect.stringContaining('LANDING_CATALOG_FILE')]);
  });
});
