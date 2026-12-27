import { BadRequestError } from '../../lib/errors';
import { resolvePurchaseEffect } from '../../services/purchaseEffects';

describe('resolvePurchaseEffect', () => {
  const product = { metadata: null, value: 25, isConsumable: false, legacyPurchaseEffect: false };
  const noGrant = { grantedCredits: 0, grantedPremiumPack: false, grantedFeatureKey: null };

  it('grants the configured credits for a consumable product', () => {
    expect(resolvePurchaseEffect({
      ...product,
      isConsumable: true,
      metadata: { purchaseEffect: { kind: 'credits' } },
    })).toEqual({ ...noGrant, grantedCredits: 25 });
  });

  it('grants a premium pack for an explicitly configured durable product', () => {
    expect(resolvePurchaseEffect({
      ...product,
      metadata: { purchaseEffect: { kind: 'premium_pack' } },
    })).toEqual({ ...noGrant, grantedPremiumPack: true });
  });

  it('grants only the named feature when explicit configuration overrides a legacy product ID', () => {
    expect(resolvePurchaseEffect({
      ...product,
      id: 'legacy_credits',
      legacyPurchaseEffect: true,
      metadata: { purchaseEffect: { kind: 'feature', key: 'report_exports' } },
    })).toEqual({ ...noGrant, grantedFeatureKey: 'report_exports' });
  });

  it.each([
    { isConsumable: false, value: 25 },
    { isConsumable: true, value: 0 },
    { isConsumable: true, value: 2.5 },
  ])('rejects invalid credit products with configuration %o', (configuration) => {
    expect(() => resolvePurchaseEffect({
      ...product,
      ...configuration,
      metadata: { purchaseEffect: { kind: 'credits' } },
    })).toThrow(BadRequestError);
  });

  it.each(['premium_pack', 'feature'])('rejects a durable %s grant on a consumable product', (kind) => {
    expect(() => resolvePurchaseEffect({
      ...product,
      isConsumable: true,
      metadata: { purchaseEffect: { kind, key: 'report_exports' } },
    })).toThrow('Unsupported or incomplete product purchase effect');
  });

  it.each([undefined, 'Report Exports'])('rejects an invalid feature key (%s)', (key) => {
    const purchaseEffect = key === undefined ? { kind: 'feature' } : { kind: 'feature', key };
    expect(() => resolvePurchaseEffect({
      ...product,
      metadata: { purchaseEffect },
    })).toThrow('Unsupported or incomplete product purchase effect');
  });

  it('rejects malformed explicit configuration even on a legacy credit product', () => {
    expect(() => resolvePurchaseEffect({
      ...product,
      id: 'legacy_credits',
      legacyPurchaseEffect: true,
      metadata: { purchaseEffect: null },
    })).toThrow('Unsupported or incomplete product purchase effect');
  });

  it('requires an explicit effect for a new product even when its ID matches a legacy rule', () => {
    expect(() => resolvePurchaseEffect({ ...product, id: 'premium_pack' }))
      .toThrow('A purchase effect is required for this product');
  });

  it('preserves grants for existing catalogs that have only store product IDs', () => {
    expect(resolvePurchaseEffect({
      ...product,
      legacyPurchaseEffect: true,
      isConsumable: true,
      googleProductId: 'credits_25',
    })).toEqual({ ...noGrant, grantedCredits: 25 });
    expect(resolvePurchaseEffect({
      ...product,
      legacyPurchaseEffect: true,
      appleProductId: 'premium_package',
    })).toEqual({ ...noGrant, grantedPremiumPack: true });
  });
});
