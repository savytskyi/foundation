import { ensureStripeCatalog } from '../../bootstrap/ensureStripeCatalog';
import prisma from '../../lib/database';
import { StripeService } from '../../services/stripeService';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    product: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    subscriptionPlan: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

jest.mock('../../services/stripeService');

const mockedPrisma = prisma as jest.Mocked<typeof prisma>;
const MockedStripeService = StripeService as jest.MockedClass<typeof StripeService>;

describe('ensureStripeCatalog', () => {
  let consoleLogSpy: jest.SpyInstance;
  let mockStripeService: jest.Mocked<StripeService>;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    jest.clearAllMocks();

    mockStripeService = {
      isConfigured: jest.fn(),
      ensureProduct: jest.fn(),
      ensureRecurringPrice: jest.fn(),
    } as any;

    MockedStripeService.mockImplementation(() => mockStripeService);
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  it('skips Stripe sync when Stripe is not configured', async () => {
    mockStripeService.isConfigured.mockReturnValue(false);

    await ensureStripeCatalog();

    expect(mockedPrisma.product.findMany).not.toHaveBeenCalled();
    expect(mockedPrisma.subscriptionPlan.findMany).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith('Stripe not configured - skipping Stripe catalog sync');
  });

  it('ensures Stripe products and prices and saves updated IDs', async () => {
    mockStripeService.isConfigured.mockReturnValue(true);
    (mockedPrisma.product.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'credits',
        name: 'Credits',
        description: '10 Credits',
        stripeProductId: 'credits',
      },
      {
        id: 'premium_package',
        name: 'Premium Pack',
        description: 'Unlock premium features',
        stripeProductId: null,
      },
    ] as any);
    (mockedPrisma.subscriptionPlan.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'sub.monthly',
        name: 'Monthly',
        description: 'Premium features with monthly billing',
        interval: 'MONTH',
        priceCents: 999,
        currency: 'USD',
        stripePriceId: null,
      },
      {
        id: 'sub.annual',
        name: 'Annual',
        description: 'Premium features with yearly billing',
        interval: 'YEAR',
        priceCents: 9999,
        currency: 'USD',
        stripePriceId: 'price_existing',
      },
    ] as any);

    mockStripeService.ensureProduct
      .mockResolvedValueOnce({ id: 'credits' } as any)
      .mockResolvedValueOnce({ id: 'premium_package' } as any)
      .mockResolvedValueOnce({ id: 'sub_plan_sub_monthly' } as any)
      .mockResolvedValueOnce({ id: 'sub_plan_sub_annual' } as any);
    mockStripeService.ensureRecurringPrice
      .mockResolvedValueOnce({ id: 'price_monthly' } as any)
      .mockResolvedValueOnce({ id: 'price_existing' } as any);

    await ensureStripeCatalog();

    expect(mockStripeService.ensureProduct).toHaveBeenCalledTimes(3);
    expect(mockStripeService.ensureProduct).toHaveBeenNthCalledWith(3, expect.objectContaining({
      currentId: 'sub_plan_sub_monthly',
      desiredId: 'sub_plan_sub_monthly',
    }));
    expect(mockStripeService.ensureRecurringPrice).toHaveBeenNthCalledWith(1, expect.objectContaining({
      lookupKey: 'sub.monthly',
      interval: 'month',
      productId: 'sub_plan_sub_monthly',
    }));
    expect(mockStripeService.ensureRecurringPrice).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.product.update).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'premium_package' },
      data: { stripeProductId: 'premium_package' },
    });
    expect(mockedPrisma.subscriptionPlan.updateMany).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.subscriptionPlan.updateMany).toHaveBeenCalledWith({
      where: { id: 'sub.monthly', stripePriceId: null, priceCents: 999, currency: 'USD', interval: 'MONTH' },
      data: { stripePriceId: 'price_monthly' },
    });
    expect(consoleLogSpy).toHaveBeenCalledWith('Stripe catalog ready');
  });

  it('fails when a required local product is missing before syncing Stripe', async () => {
    mockStripeService.isConfigured.mockReturnValue(true);
    (mockedPrisma.product.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'credits',
        name: 'Credits',
        description: '10 Credits',
        stripeProductId: 'credits',
      },
    ] as any);
    (mockedPrisma.subscriptionPlan.findMany as jest.Mock).mockResolvedValue([] as any);
    mockStripeService.ensureProduct.mockResolvedValueOnce({ id: 'credits' } as any);

    await expect(ensureStripeCatalog()).rejects.toThrow(
      'Missing required product in database: premium_package',
    );
    expect(mockStripeService.ensureProduct).toHaveBeenCalledTimes(1);
    expect(mockStripeService.ensureRecurringPrice).not.toHaveBeenCalled();
  });

  it('fails when a required local subscription plan is missing before creating prices', async () => {
    mockStripeService.isConfigured.mockReturnValue(true);
    (mockedPrisma.product.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'credits',
        name: 'Credits',
        description: '10 Credits',
        stripeProductId: 'credits',
      },
      {
        id: 'premium_package',
        name: 'Premium Pack',
        description: 'Unlock premium features',
        stripeProductId: 'premium_package',
      },
    ] as any);
    (mockedPrisma.subscriptionPlan.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'sub.monthly',
        name: 'Monthly',
        description: 'Premium features with monthly billing',
        interval: 'MONTH',
        priceCents: 999,
        currency: 'USD',
        stripePriceId: null,
      },
    ] as any);

    mockStripeService.ensureProduct
      .mockResolvedValueOnce({ id: 'credits' } as any)
      .mockResolvedValueOnce({ id: 'premium_package' } as any)
      .mockResolvedValueOnce({ id: 'sub_plan_sub_monthly' } as any);
    mockStripeService.ensureRecurringPrice.mockResolvedValueOnce({ id: 'price_monthly' } as any);

    await expect(ensureStripeCatalog()).rejects.toThrow(
      'Missing required subscription plan in database: sub.annual',
    );
    expect(mockStripeService.ensureRecurringPrice).toHaveBeenCalledTimes(1);
  });
});
