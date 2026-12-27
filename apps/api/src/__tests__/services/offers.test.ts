import { storeMoney, validateOfferRevision } from '../../services/offers';

describe('store price evidence', () => {
  it.each([
    undefined,
    { currency: 'USD' },
    { amountCents: -1, currency: 'USD' },
    { amountCents: 2_147_483_648, currency: 'USD' },
    { amountCents: 9.99, currency: 'USD' },
    { amountCents: 499, currency: 'usd' },
    { amountCents: 499 },
  ])('does not present invalid store evidence as a verified amount (%j)', (evidence) => {
    expect(storeMoney(evidence, 'EUR')).toEqual({ amountCents: 0, currency: 'EUR', amountVerified: false });
  });

  it.each([0, 2_147_483_647])('reports valid evidence at the storage boundary (%i)', (amountCents) => {
    expect(storeMoney({ amountCents, currency: 'USD' }, 'EUR')).toEqual({ amountCents, currency: 'USD', amountVerified: true });
  });
});

it('allows old clients to accept revision one but asks them to review a changed offer', () => {
  expect(() => validateOfferRevision(1)).not.toThrow();
  expect(() => validateOfferRevision(2)).toThrow('This offer changed');
  expect(() => validateOfferRevision(2, 2)).not.toThrow();
});
