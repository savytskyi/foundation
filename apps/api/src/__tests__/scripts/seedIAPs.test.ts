import {
  iapProducts,
  seedIAPs,
  subscriptionPlans,
} from '../../scripts/seedIAPs';
import prisma from '../../lib/database';

/** Tables that keep their rows, so the tests can look at the resulting catalogue. */
jest.mock('../../lib/database', () => {
  const table = () => {
    const rows = new Map<string, any>();
    const state = { rows, broken: false, writes: 0 };
    const write = () => {
      if (state.broken) throw new Error('database down');
      state.writes += 1;
    };
    return Object.assign(state, {
      count: async ({ where }: any) => where.id.in.filter((id: string) => rows.has(id)).length,
      createMany: async ({ data, skipDuplicates }: any) => {
        write();
        for (const row of data) {
          if (!rows.has(row.id)) rows.set(row.id, { ...row });
          else if (!skipDuplicates) throw new Error(`duplicate ${row.id}`);
        }
      },
    });
  };
  return { __esModule: true, default: { product: table(), subscriptionPlan: table() } };
});

const { product, subscriptionPlan } = prisma as any;

describe('catalogue seeding', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation();
    for (const table of [product, subscriptionPlan]) {
      table.rows.clear();
      Object.assign(table, { broken: false, writes: 0 });
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('explicit demo seed', () => {
    const seed = seedIAPs;
    it('creates the default products and plans in an empty database', async () => {
      await seed();

      expect([...product.rows.values()]).toEqual(iapProducts);
      expect([...subscriptionPlan.rows.values()]).toEqual(subscriptionPlans);
      expect(subscriptionPlan.rows.get('sub.monthly')).toEqual({
        id: 'sub.monthly',
        name: 'Monthly',
        description: 'Premium features with monthly billing',
        interval: 'MONTH',
        priceCents: 999,
        currency: 'USD',
        stripePriceId: null,
        appleProductId: 'sub.monthly',
        googleProductId: 'sub.monthly',
      });
    });

    it('keeps other entries and the Stripe IDs of existing ones', async () => {
      product.rows.set('own', { id: 'own' });
      product.rows.set('credits', { ...iapProducts[0], stripeProductId: 'prod_live', priceCents: 150 });
      subscriptionPlan.rows.set('sub.monthly', { ...subscriptionPlans[0], stripePriceId: 'price_live', priceCents: 1500 });

      await seed();
      await seed();

      expect([...product.rows.keys()].sort()).toEqual(['credits', 'own', 'premium_package']);
      expect([...subscriptionPlan.rows.keys()].sort()).toEqual(['sub.annual', 'sub.monthly']);
      expect(product.rows.get('credits').stripeProductId).toBe('prod_live');
      expect(subscriptionPlan.rows.get('sub.monthly').stripePriceId).toBe('price_live');
      expect(product.rows.get('credits').priceCents).toBe(150);
      expect(subscriptionPlan.rows.get('sub.monthly').priceCents).toBe(1500);
    });

    it.each([
      ['products', product],
      ['plans', subscriptionPlan],
    ])('rejects when the %s cannot be written', async (_table, table) => {
      table.broken = true;

      await expect(seed()).rejects.toThrow('database down');
    });
  });

  it('seedIAPs preserves edited default entries', async () => {
    product.rows.set('credits', { ...iapProducts[0], priceCents: 1 });

    await seedIAPs();

    expect(product.rows.get('credits').priceCents).toBe(1);
  });

  it('seedIAPs keeps edited entries while it adds missing ones', async () => {
    product.rows.set('credits', { ...iapProducts[0], priceCents: 1 });

    await seedIAPs();

    expect(product.rows.get('credits').priceCents).toBe(1);
    expect(product.rows.has('premium_package')).toBe(true);
  });

});
