import { IapProductService } from '../../services/iapProductService';
import { StripeService } from '../../services/stripeService';
import { IapSubscriptionService } from '../../services/iapSubscriptionService';
import prisma from '../../lib/database';
import { trackPurchaseCompleted } from '../../services/userAnalyticsService';
import { User, Product, OneTimePurchase } from '../../lib/prisma';

jest.mock('../../services/stripeService');
jest.mock('../../services/iapSubscriptionService');
jest.mock('crypto', () => {
  const actual = jest.requireActual<typeof import('crypto')>('crypto');
  return {
    ...actual,
    randomUUID: jest.fn(() => 'purchase123'),
  };
});
jest.mock('../../services/userAnalyticsService', () => ({
  buildAnalyticsInsertId: jest.fn((...parts: Array<string | number | null | undefined>) =>
    parts
      .map((part) => (part === null || part === undefined ? '' : String(part).trim()))
      .filter(Boolean)
      .join(':'),
  ),
  trackPurchaseCompleted: jest.fn(),
}));
jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    product: {
      findUnique: jest.fn(),
    },
    oneTimePurchase: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    stripeOneTimePurchaseRequest: {
      updateMany: jest.fn(),
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

const mockedPrisma = prisma as jest.Mocked<typeof prisma>;
const MockedStripeService = StripeService as jest.MockedClass<typeof StripeService>;
const MockedIapSubscriptionService = IapSubscriptionService as jest.MockedClass<typeof IapSubscriptionService>;
const mockTrackPurchaseCompleted = trackPurchaseCompleted as jest.MockedFunction<typeof trackPurchaseCompleted>;

describe('IapProductService', () => {
  let iapProductService: IapProductService;
  let mockStripeService: jest.Mocked<StripeService>;
  let mockIapSubscriptionService: jest.Mocked<IapSubscriptionService>;
  let consoleErrorSpy: jest.SpyInstance;
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  const mockUser: User = {
    id: 'user123',
    email: 'test@example.com',
    name: 'Test User',
    credits: 100,
    passwordHash: null,
    phoneNumber: null,
    emailVerified: true,
    phoneVerified: false,
    profilePhotoUrl: null,
    isActive: true,
    lastSeenAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    appleId: null,
    googleId: null,
    facebookId: null,
    refreshToken: null,
  };

  const mockProduct: Product = {
    id: 'product123',
    name: 'Test Product',
    description: 'A test product',
    priceCents: 999,
    currency: 'USD',
    value: 50,
    appleProductId: 'com.test.credits',
    googleProductId: 'credits',
    stripeProductId: 'stripe_product_123',
    isConsumable: true,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function withLockedAccount(tx: any) {
    return { $queryRaw: jest.fn(), ...tx, user: { findUnique: jest.fn().mockResolvedValue(mockUser), ...tx.user } };
  }

  beforeEach(() => {
    mockStripeService = {
      getOrCreateCustomer: jest.fn(),
      createPaymentIntent: jest.fn(),
      retrievePaymentIntent: jest.fn(),
    } as any;
    mockIapSubscriptionService = {
      finalizeGoogleProductPurchase: jest.fn(),
    } as any;

    MockedStripeService.mockImplementation(() => mockStripeService);
    MockedIapSubscriptionService.mockImplementation(() => mockIapSubscriptionService);

    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

    iapProductService = new IapProductService();

    jest.clearAllMocks();
    for (const model of [mockedPrisma.oneTimePurchase, mockedPrisma.stripeOneTimePurchaseRequest, mockedPrisma.user]) {
      for (const method of Object.values(model)) method.mockReset();
    }
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  describe('createStripePurchase', () => {
    const createMockRequest = (overrides: Record<string, unknown> = {}) => ({
      id: 'requestRecord123',
      userId: mockUser.id,
      requestId: 'request_123',
      productId: mockProduct.id,
      paymentMethodId: 'pm_123',
      amountCents: mockProduct.priceCents,
      currency: mockProduct.currency,
      productName: mockProduct.name,
      status: 'PROCESSING',
      stripePaymentIntentId: null,
      purchaseId: null,
      errorMessage: null,
      processedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    });

    const createMockPurchase = (overrides: Partial<OneTimePurchase> = {}): OneTimePurchase => ({
      id: 'purchase123',
      userId: mockUser.id,
      productId: mockProduct.id,
      amountCents: mockProduct.priceCents,
      currency: mockProduct.currency,
      status: 'PENDING',
      provider: 'STRIPE',
      stripePaymentIntentId: null,
      appleTransactionId: null,
      googleOrderId: null,
      iapReceiptData: null,
      attribution: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    });

    beforeEach(() => {
      mockedPrisma.stripeOneTimePurchaseRequest.updateMany.mockResolvedValue({ count: 0 } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.update.mockResolvedValue(createMockRequest() as any);
    });

    it('should create a Stripe purchase successfully', async () => {
      const paymentMethodId = 'pm_123';
      const requestId = 'request_123';
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_payment_method',
      };

      const mockRequest = createMockRequest();
      const mockPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
      const pendingPurchase = createMockPurchase();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(pendingPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue(mockPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        paymentMethodId,
        requestId,
      );

      expect(result).toEqual({ purchase: mockPurchase, paymentIntent: mockPaymentIntent });
      expect(mockStripeService.getOrCreateCustomer).toHaveBeenCalledWith(
        mockUser,
        'stripe_customer:user123',
      );
      expect(mockStripeService.createPaymentIntent).toHaveBeenCalledWith(
        'cus_123',
        mockProduct.priceCents,
        mockProduct.currency,
        `Purchase: ${mockProduct.name}`,
        paymentMethodId,
        {
          idempotencyKey: 'stripe_one_time_purchase_request:requestRecord123',
          metadata: {
            purchaseId: 'purchase123',
            userId: mockUser.id,
            productId: mockProduct.id,
            requestId: 'request_123',
            requestRecordId: 'requestRecord123',
            purchaseKind: 'one_time',
          },
        },
      );
      expect(mockTx.oneTimePurchase.create).toHaveBeenCalledWith({
        data: {
          id: 'purchase123',
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: mockProduct.priceCents,
          currency: mockProduct.currency,
          status: 'PENDING',
          provider: 'STRIPE',
          attribution: undefined,
        },
      });
      expect(mockTx.stripeOneTimePurchaseRequest.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'requestRecord123',
          purchaseId: null,
        },
        data: { purchaseId: 'purchase123' },
      });
      expect(mockTx.stripeOneTimePurchaseRequest.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        mockTx.oneTimePurchase.create.mock.invocationCallOrder[0],
      );
      expect(mockTx.oneTimePurchase.create.mock.invocationCallOrder[0]).toBeLessThan(
        mockStripeService.createPaymentIntent.mock.invocationCallOrder[0],
      );
      expect(mockedPrisma.oneTimePurchase.update).toHaveBeenCalledWith({
        where: { id: mockPurchase.id },
        data: { stripePaymentIntentId: 'pi_123' },
      });
      expect(mockedPrisma.stripeOneTimePurchaseRequest.update).toHaveBeenCalledWith({
        where: { id: 'requestRecord123' },
        data: { stripePaymentIntentId: 'pi_123' },
      });
      expect(mockedPrisma.stripeOneTimePurchaseRequest.update).toHaveBeenCalledWith({
        where: { id: 'requestRecord123' },
        data: expect.objectContaining({
          status: 'PROCESSED',
          purchaseId: 'purchase123',
          stripePaymentIntentId: 'pi_123',
        }),
      });
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should reuse a purchase assigned by a racing retry instead of creating another local purchase', async () => {
      const mockRequest = createMockRequest();
      const existingPurchase = createMockPurchase();
      const resultPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(existingPurchase),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          findUnique: jest.fn().mockResolvedValue({ purchaseId: existingPurchase.id }),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue(resultPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: resultPurchase, paymentIntent: mockPaymentIntent });
      expect(mockTx.oneTimePurchase.create).not.toHaveBeenCalled();
      expect(mockTx.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'purchase123',
          userId: mockUser.id,
          provider: 'STRIPE',
        },
      });
      expect(mockStripeService.createPaymentIntent).toHaveBeenCalledTimes(1);
    });

    it('should return an existing processed request without creating a new PaymentIntent', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSED',
        purchaseId: 'purchase123',
        stripePaymentIntentId: 'pi_123',
      });
      const existingPurchase = {
        ...createMockPurchase({ stripePaymentIntentId: 'pi_123' }),
        product: mockProduct,
      };
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: existingPurchase, paymentIntent: mockPaymentIntent });
      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockedPrisma.oneTimePurchase.update).not.toHaveBeenCalled();
    });

    it('should repair an existing request whose purchase is missing the PaymentIntent ID', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSING',
        purchaseId: 'purchase123',
        stripePaymentIntentId: 'pi_123',
      });
      const existingPurchase = {
        ...createMockPurchase({ stripePaymentIntentId: null }),
        product: mockProduct,
      };
      const repairedPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue(repairedPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: repairedPurchase, paymentIntent: mockPaymentIntent });
      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
      expect(mockedPrisma.oneTimePurchase.update).toHaveBeenCalledWith({
        where: { id: 'purchase123' },
        data: { stripePaymentIntentId: 'pi_123' },
      });
    });

    it('should return an existing processed request by Stripe PaymentIntent ID when purchaseId is missing', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSED',
        purchaseId: null,
        stripePaymentIntentId: 'pi_123',
      });
      const existingPurchase = {
        ...createMockPurchase({ stripePaymentIntentId: 'pi_123' }),
        product: mockProduct,
      };
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: existingPurchase, paymentIntent: mockPaymentIntent });
      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: {
          userId: mockUser.id,
          provider: 'STRIPE',
          stripePaymentIntentId: 'pi_123',
        },
        include: { product: true },
      });
    });

    it('should fail when an existing processed Stripe request has no saved IDs yet', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSED',
        purchaseId: null,
        stripePaymentIntentId: null,
      });

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is still being finalized');

      expect(mockedPrisma.oneTimePurchase.findFirst).not.toHaveBeenCalled();
      expect(mockStripeService.retrievePaymentIntent).not.toHaveBeenCalled();
    });

    it('should fulfill and track an existing processed request once Stripe reports success', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSED',
        purchaseId: 'purchase123',
        stripePaymentIntentId: 'pi_123',
      });
      const existingPurchase = {
        ...createMockPurchase({ stripePaymentIntentId: 'pi_123' }),
        product: mockProduct,
      };
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };
      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 1 });
      const updateUserMock = jest.fn();

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return await callback(withLockedAccount({
          oneTimePurchase: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...existingPurchase, status: 'SUCCEEDED', stripePaymentIntentId: 'pi_123' }),
            update: jest.fn(),
            updateMany: updatePurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        }));
      });

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({
        purchase: {
          ...existingPurchase,
          status: 'SUCCEEDED',
          awaitingFulfillment: false, grantedCredits: 50, grantedFeatureKey: null, grantedPremiumPack: false,
        },
        paymentIntent: mockPaymentIntent,
      });
      expect(updateUserMock).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: { credits: { increment: mockProduct.value } },
      });
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          insertId: 'purchase:one_time:stripe:pi_123',
          provider: 'stripe',
        }),
      );
    });

    it('should not track an existing processed request when another worker already fulfilled it', async () => {
      const existingRequest = createMockRequest({
        status: 'PROCESSED',
        purchaseId: 'purchase123',
        stripePaymentIntentId: 'pi_123',
      });
      const existingPurchase = {
        ...createMockPurchase({ stripePaymentIntentId: 'pi_123' }),
        product: mockProduct,
      };
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };
      const currentPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123', status: 'SUCCEEDED' });
      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 0 });
      const updateUserMock = jest.fn();

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        return await callback(withLockedAccount({
          oneTimePurchase: {
            update: jest.fn(),
            updateMany: updatePurchaseMock,
            findUniqueOrThrow: jest.fn().mockResolvedValue(currentPurchase),
          },
          user: {
            updateMany: updateUserMock,
          },
        }));
      });

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({
        purchase: currentPurchase,
        paymentIntent: mockPaymentIntent,
      });
      expect(updateUserMock).not.toHaveBeenCalled();
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should reject a reused request ID with different purchase parameters', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({ productId: 'other-product' }) as any,
      );

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Request ID was already used for different purchase parameters');

      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should rethrow non-unique errors while claiming a Stripe purchase request', async () => {
      const databaseError = new Error('database unavailable');
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue(databaseError);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow(databaseError);

      expect(mockedPrisma.stripeOneTimePurchaseRequest.findUnique).not.toHaveBeenCalled();
      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when a duplicate Stripe request record cannot be loaded', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(null);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request could not be loaded');

      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when a duplicate Stripe request is still processing', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({ status: 'PROCESSING' }) as any,
      );

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is already processing');

      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when a failed Stripe request is claimed by another worker first', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({ status: 'FAILED' }) as any,
      );
      mockedPrisma.stripeOneTimePurchaseRequest.updateMany.mockResolvedValue({ count: 0 } as any);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is already processing');

      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when an existing processed Stripe request has no purchase yet', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({
          status: 'PROCESSED',
          purchaseId: 'purchase123',
          stripePaymentIntentId: 'pi_123',
        }) as any,
      );
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is still being finalized');

      expect(mockStripeService.retrievePaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when an existing processed Stripe request has no PaymentIntent ID', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({
          status: 'PROCESSED',
          purchaseId: 'purchase123',
          stripePaymentIntentId: null,
        }) as any,
      );
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue({
        ...createMockPurchase({ stripePaymentIntentId: null }),
        product: mockProduct,
      } as any);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is still being finalized');

      expect(mockStripeService.retrievePaymentIntent).not.toHaveBeenCalled();
    });

    it('should fail when an existing succeeded Stripe request has no product to fulfill', async () => {
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(
        createMockRequest({
          status: 'PROCESSED',
          purchaseId: 'purchase123',
          stripePaymentIntentId: 'pi_123',
        }) as any,
      );
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue({
        ...createMockPurchase({ stripePaymentIntentId: 'pi_123' }),
        product: null,
      } as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue({
        id: 'pi_123',
        status: 'succeeded',
      } as any);

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Purchase product not found');
    });

    it('should fulfill purchase immediately when payment intent succeeds', async () => {
      const paymentMethodId = 'pm_123';
      const requestId = 'request_123';
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };

      const mockRequest = createMockRequest();
      const pendingPurchase = createMockPurchase();
      const mockPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });

      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);
      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue(mockPurchase as any);

      const mockTx = {
        oneTimePurchase: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockPurchase, status: 'SUCCEEDED', stripePaymentIntentId: 'pi_123' }),
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(pendingPurchase),
          findFirst: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
        user: {
          updateMany: jest.fn(),
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        paymentMethodId,
        requestId,
      );

      expect(mockedPrisma.oneTimePurchase.update).toHaveBeenCalledWith({
        where: { id: mockPurchase.id },
        data: { stripePaymentIntentId: 'pi_123' },
      });
      expect(mockTx.user.updateMany).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: {
          credits: {
            increment: mockProduct.value,
          },
        },
      });
      expect(mockTx.oneTimePurchase.updateMany).toHaveBeenCalledWith({
        where: {
          id: mockPurchase.id,
          // REFUNDED is missing on purpose: a late payment event must not bring it back.
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: { status: 'SUCCEEDED' },
      });
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'stripe',
          purchaseKind: 'one_time',
          productId: mockProduct.id,
          insertId: 'purchase:one_time:stripe:pi_123',
        }),
      );
    });

    it('should mark the pending purchase failed when Stripe creation fails', async () => {
      const paymentMethodId = 'pm_123';
      const stripeError = new Error('Payment failed');
      const mockRequest = createMockRequest();
      const mockPurchase = createMockPurchase();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockRejectedValue(stripeError);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        paymentMethodId,
        'request_123',
      )).rejects.toThrow('Payment failed');

      // Only while PENDING: a webhook may have completed it already.
      expect(mockedPrisma.oneTimePurchase.updateMany).toHaveBeenCalledWith({
        where: { id: mockPurchase.id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      expect(mockedPrisma.stripeOneTimePurchaseRequest.update).toHaveBeenCalledWith({
        where: { id: 'requestRecord123' },
        data: {
          status: 'FAILED',
          errorMessage: 'Payment failed',
        },
      });
    });

    it('should log when marking a failed Stripe purchase record fails after Stripe errors', async () => {
      const stripeError = new Error('Payment failed');
      const updateError = new Error('update failed');
      const mockRequest = createMockRequest();
      const mockPurchase = createMockPurchase();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.updateMany.mockRejectedValueOnce(updateError);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockRejectedValue(stripeError);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Payment failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to mark Stripe purchase purchase123 as failed:',
        updateError,
      );
      expect(mockedPrisma.stripeOneTimePurchaseRequest.update).toHaveBeenCalledWith({
        where: { id: 'requestRecord123' },
        data: {
          status: 'FAILED',
          errorMessage: 'Payment failed',
        },
      });
    });

    it('should log when marking the Stripe purchase request failed also fails', async () => {
      const stripeError = new Error('Payment failed');
      const markRequestError = new Error('request update failed');
      const mockRequest = createMockRequest();
      const mockPurchase = createMockPurchase();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue({ ...mockPurchase, status: 'FAILED' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.update.mockRejectedValue(markRequestError);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockRejectedValue(stripeError);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Payment failed');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to mark Stripe purchase request as failed:',
        markRequestError,
      );
    });

    it('should store non-Error Stripe failures as request error text', async () => {
      const mockRequest = createMockRequest();
      const mockPurchase = createMockPurchase();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue({ ...mockPurchase, status: 'FAILED' } as any);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockRejectedValue('stripe string failure');
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toBe('stripe string failure');

      expect(mockedPrisma.stripeOneTimePurchaseRequest.update).toHaveBeenCalledWith({
        where: { id: 'requestRecord123' },
        data: {
          status: 'FAILED',
          errorMessage: 'stripe string failure',
        },
      });
    });

    it('should reuse a failed local purchase by resetting it before creating a new PaymentIntent', async () => {
      const existingRequest = createMockRequest({
        status: 'FAILED',
        purchaseId: 'purchase123',
        stripePaymentIntentId: null,
      });
      const failedPurchase = createMockPurchase({ status: 'FAILED' });
      const pendingPurchase = createMockPurchase({ status: 'PENDING' });
      const resultPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.stripeOneTimePurchaseRequest.updateMany.mockResolvedValue({ count: 1 } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(failedPurchase as any);
      const mockTx = {
        $queryRaw: jest.fn(),
        oneTimePurchase: {
          update: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(pendingPurchase),
        },
      };
      mockedPrisma.$transaction.mockImplementation(async (callback) => await callback(withLockedAccount(mockTx)));
      mockedPrisma.oneTimePurchase.update.mockResolvedValueOnce(resultPurchase as any);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: resultPurchase, paymentIntent: mockPaymentIntent });
      expect(mockTx.oneTimePurchase.updateMany).toHaveBeenCalledWith({
        where: { id: 'purchase123', status: 'FAILED' },
        data: { status: 'PENDING' },
      });
      expect(mockStripeService.createPaymentIntent).toHaveBeenCalledTimes(1);
    });

    it('should retrieve an existing PaymentIntent when retrying a failed request that already has a Stripe ID', async () => {
      const existingRequest = createMockRequest({
        status: 'FAILED',
        purchaseId: null,
        stripePaymentIntentId: 'pi_123',
      });
      const pendingPurchase = createMockPurchase();
      const resultPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(pendingPurchase),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn(),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.stripeOneTimePurchaseRequest.updateMany.mockResolvedValue({ count: 1 } as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue(resultPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: resultPurchase, paymentIntent: mockPaymentIntent });
      expect(mockStripeService.retrievePaymentIntent).toHaveBeenCalledWith('pi_123');
      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('should not reset or rewrite a failed purchase that already has a Stripe PaymentIntent ID', async () => {
      const existingRequest = createMockRequest({
        status: 'FAILED',
        purchaseId: 'purchase123',
        stripePaymentIntentId: 'pi_123',
      });
      const failedPurchaseWithIntent = createMockPurchase({
        status: 'FAILED',
        stripePaymentIntentId: 'pi_123',
      });
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.stripeOneTimePurchaseRequest.findUnique.mockResolvedValue(existingRequest as any);
      mockedPrisma.stripeOneTimePurchaseRequest.updateMany.mockResolvedValue({ count: 1 } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(failedPurchaseWithIntent as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(mockPaymentIntent as any);

      const result = await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      );

      expect(result).toEqual({ purchase: failedPurchaseWithIntent, paymentIntent: mockPaymentIntent });
      expect(mockStripeService.retrievePaymentIntent).toHaveBeenCalledWith('pi_123');
      expect(mockStripeService.createPaymentIntent).not.toHaveBeenCalled();
      expect(mockedPrisma.oneTimePurchase.update).not.toHaveBeenCalled();
    });

    it('keeps an existing failed core purchase unchanged when it already has the retrieved Stripe ID', async () => {
      const failedPurchaseWithIntent = createMockPurchase({
        status: 'FAILED',
        stripePaymentIntentId: 'pi_123',
      });
      const paymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(failedPurchaseWithIntent as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(paymentIntent as any);

      const result = await (iapProductService as any).createStripePurchaseCore(
        mockUser,
        mockProduct,
        'pm_123',
        {
          requestId: 'request_123',
          requestRecordId: 'requestRecord123',
          purchaseId: 'purchase123',
          stripePaymentIntentId: 'pi_123',
          amountCents: mockProduct.priceCents,
          currency: mockProduct.currency,
          productName: mockProduct.name,
        },
      );

      expect(result).toEqual({
        purchase: failedPurchaseWithIntent,
        paymentIntent,
      });
      expect(mockedPrisma.oneTimePurchase.update).not.toHaveBeenCalled();
    });

    it('should fail when a racing retry reserved the request but its purchase is not visible yet', async () => {
      const mockRequest = createMockRequest();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          findUnique: jest.fn().mockResolvedValue({ purchaseId: 'purchase123' }),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is still being finalized');

      expect(mockTx.oneTimePurchase.create).not.toHaveBeenCalled();
    });

    it('should fail when a racing retry has not saved a purchase ID yet', async () => {
      const mockRequest = createMockRequest();
      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn(),
          findFirst: jest.fn(),
        },
        stripeOneTimePurchaseRequest: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          findUnique: jest.fn().mockResolvedValue(null),
        },
      };

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await expect(iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
      )).rejects.toThrow('Stripe purchase request is already processing');

      expect(mockTx.oneTimePurchase.create).not.toHaveBeenCalled();
    });

    it.each(['SUCCEEDED', 'REFUNDED'] as const)(
      'should return the stored purchase without fulfilling it when it became %s in the meantime',
      async (status) => {
        const mockRequest = createMockRequest();
        const pendingPurchase = createMockPurchase();
        const resultPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123' });
        const currentPurchase = createMockPurchase({ stripePaymentIntentId: 'pi_123', status });
        const mockPaymentIntent = {
          id: 'pi_123',
          status: 'succeeded',
        };
        const mockTx = {
          oneTimePurchase: {
            update: jest.fn(),
            create: jest.fn().mockResolvedValue(pendingPurchase),
            findFirst: jest.fn(),
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            findUniqueOrThrow: jest.fn().mockResolvedValue(currentPurchase),
          },
          stripeOneTimePurchaseRequest: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            findUnique: jest.fn(),
          },
          user: {
            updateMany: jest.fn(),
          },
        };

        mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
        mockedPrisma.oneTimePurchase.update.mockResolvedValue(resultPurchase as any);
        mockedPrisma.$transaction.mockImplementation(async (callback) => {
          return await callback(withLockedAccount(mockTx));
        });
        mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
        mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);

        const result = await iapProductService.createStripePurchase(
          mockUser,
          mockProduct,
          'pm_123',
          'request_123',
        );

        expect(result).toEqual({
          purchase: currentPurchase,
          paymentIntent: mockPaymentIntent,
        });
        expect(mockTx.user.updateMany).not.toHaveBeenCalled();
        expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
      },
    );

    it('should not fulfill twice when the webhook already marked the payment succeeded', async () => {
      const paymentMethodId = 'pm_123';
      const requestId = 'request_123';
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };
      const mockRequest = createMockRequest();
      const pendingPurchase = createMockPurchase();
      const mockPurchase = createMockPurchase({ stripePaymentIntentId: null });

      mockedPrisma.stripeOneTimePurchaseRequest.create.mockResolvedValue(mockRequest as any);
      mockedPrisma.oneTimePurchase.update.mockResolvedValue({
        ...mockPurchase,
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_123',
      } as any);
      mockStripeService.getOrCreateCustomer.mockResolvedValue('cus_123');
      mockStripeService.createPaymentIntent.mockResolvedValue(mockPaymentIntent as any);
      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount({
          oneTimePurchase: {
            update: jest.fn(),
            create: jest.fn().mockResolvedValue(pendingPurchase),
            findFirst: jest.fn(),
          },
          stripeOneTimePurchaseRequest: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            findUnique: jest.fn(),
          },
        }));
      });

      await iapProductService.createStripePurchase(
        mockUser,
        mockProduct,
        paymentMethodId,
        requestId,
      );

      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });
  });

  describe('processAppleOneTimePurchase', () => {
    it('should process Apple purchase successfully', async () => {
      const mockPurchase: OneTimePurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: 599,
        amountVerified: true,
        currency: 'EUR',
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_123',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
        },
        user: {
          updateMany: jest.fn(),
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await iapProductService.processAppleOneTimePurchase(
        mockUser,
        'com.test.credits',
        'txn_123',
        { amountCents: 599, currency: 'EUR' },
      );

      expect(mockedPrisma.product.findUnique).toHaveBeenCalledWith({
        where: { appleProductId: 'com.test.credits' },
      });
      expect(mockTx.oneTimePurchase.create).toHaveBeenCalledWith({
        data: {
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: 599,
          currency: 'EUR',
          amountVerified: true,
          acceptedOffer: expect.objectContaining({ effect: expect.objectContaining({ grantedCredits: mockProduct.value }) }),
          status: 'SUCCEEDED',
          provider: 'APPLE',
          appleTransactionId: 'txn_123',
          attribution: undefined,
        },
      });
      expect(consoleLogSpy).toHaveBeenCalledWith(
        `Processed Apple purchase: com.test.credits for user ${mockUser.id}`
      );
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'apple_iap',
          purchaseKind: 'one_time',
          productId: mockProduct.id,
          insertId: 'purchase:one_time:apple_iap:txn_123',
        }),
      );
    });

    it('should fail when Apple product is not configured', async () => {
      mockedPrisma.product.findUnique.mockResolvedValue(null);

      await expect(
        iapProductService.processAppleOneTimePurchase(
          mockUser,
          'invalid_product',
          'txn_123',
        )
      ).rejects.toThrow('No product found for Apple product ID: invalid_product');
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should return early when purchase already processed', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_123',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await iapProductService.processAppleOneTimePurchase(
        mockUser,
        'com.test.credits',
        'txn_123',
      );

      expect(consoleLogSpy).toHaveBeenCalledWith('Apple purchase already processed: txn_123');
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: {
          provider: 'APPLE',
          appleTransactionId: 'txn_123',
        },
      });
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should fail when a duplicate Apple purchase cannot be loaded', async () => {
      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      await expect(iapProductService.processAppleOneTimePurchase(
        mockUser,
        'com.test.credits',
        'txn_123',
      )).rejects.toThrow('Apple purchase txn_123 already exists but could not be loaded');

      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should fail when Apple purchase belongs to another user', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: 'other-user',
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_123',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await expect(
        iapProductService.processAppleOneTimePurchase(
          mockUser,
          'com.test.credits',
          'txn_123',
        )
      ).rejects.toThrow('Apple purchase txn_123 already linked to another user (other-user)');
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('should rethrow non-unique Apple processing errors', async () => {
      const databaseError = new Error('database unavailable');

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue(databaseError);

      await expect(
        iapProductService.processAppleOneTimePurchase(
          mockUser,
          'com.test.credits',
          'txn_123',
        ),
      ).rejects.toThrow('database unavailable');

      expect(mockedPrisma.oneTimePurchase.findFirst).not.toHaveBeenCalled();
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });
  });

  describe('processGoogleOneTimePurchase', () => {
    it('should process Google purchase successfully', async () => {
      const mockPurchase: OneTimePurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: 599,
        amountVerified: true,
        currency: 'EUR',
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: 'order_123',
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      const mockTx = {
        $queryRaw: jest.fn(),
        oneTimePurchase: {
          update: jest.fn(),
          findUniqueOrThrow: jest.fn().mockResolvedValue(mockPurchase),
          create: jest.fn().mockResolvedValue(mockPurchase),
        },
        user: {
          updateMany: jest.fn(),
          findUniqueOrThrow: jest.fn().mockResolvedValue(mockPurchase),
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token',
        'order_123',
        'com.example.app',
        { amountCents: 599, currency: 'EUR' },
      );

      expect(mockedPrisma.product.findUnique).toHaveBeenCalledWith({
        where: { googleProductId: 'credits' },
      });
      expect(mockTx.oneTimePurchase.create).toHaveBeenCalledWith({
        data: {
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: 599,
          currency: 'EUR',
          amountVerified: true,
          acceptedOffer: expect.objectContaining({ effect: expect.objectContaining({ grantedCredits: mockProduct.value }) }),
          status: 'SUCCEEDED',
          provider: 'GOOGLE',
          googleOrderId: 'order_123',
          iapReceiptData: 'purchase_token',
          attribution: undefined,
        },
      });
      expect(consoleLogSpy).toHaveBeenCalledWith(
        `Processed Google purchase: credits for user ${mockUser.id}`
      );
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'google_iap',
          purchaseKind: 'one_time',
          productId: mockProduct.id,
          insertId: 'purchase:one_time:google_iap:order_123',
        }),
      );
      expect(mockIapSubscriptionService.finalizeGoogleProductPurchase).toHaveBeenCalledWith(
        'com.example.app',
        'credits',
        'purchase_token',
        true,
      );
    });

    it('should fail when Google product is not configured', async () => {
      mockedPrisma.product.findUnique.mockResolvedValue(null);

      await expect(
        iapProductService.processGoogleOneTimePurchase(
          mockUser,
          'invalid_product',
          'purchase_token',
          'order_123'
        )
      ).rejects.toThrow('No product found for Google product ID: invalid_product');
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should create purchase with receipt data when orderId is empty', async () => {
      const mockPurchase: OneTimePurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);

      const mockTx = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockPurchase),
        },
        user: {
          updateMany: jest.fn(),
        },
      };

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount(mockTx));
      });

      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token',
        ''
      );

      expect(mockTx.oneTimePurchase.create).toHaveBeenCalledWith({
        data: {
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: 0,
          currency: mockProduct.currency,
          amountVerified: false,
          acceptedOffer: expect.objectContaining({ effect: expect.objectContaining({ grantedCredits: mockProduct.value }) }),
          status: 'SUCCEEDED',
          provider: 'GOOGLE',
          googleOrderId: undefined,
          iapReceiptData: 'purchase_token',
          attribution: undefined,
        },
      });
    });

    it('should return early when Google purchase already processed', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: 'order_123',
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValueOnce({ code: 'P2002' } as any)
        .mockImplementationOnce(async (callback) => callback(withLockedAccount({
          $queryRaw: jest.fn(),
          oneTimePurchase: { findUniqueOrThrow: jest.fn().mockResolvedValue(existingPurchase), update: jest.fn() },
        }) as any));
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token',
        'order_123',
        'com.example.app',
      );

      expect(consoleLogSpy).toHaveBeenCalledWith('Google purchase already processed: order_123');
      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: {
          provider: 'GOOGLE',
          OR: [
            { googleOrderId: 'order_123' },
            { iapReceiptData: 'purchase_token' },
          ],
        },
      });
      expect(mockIapSubscriptionService.finalizeGoogleProductPurchase).toHaveBeenCalledWith(
        'com.example.app',
        'credits',
        'purchase_token',
        true,
      );
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(2);
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should fail when Google purchase belongs to another user', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: 'other-user',
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: 'order_123',
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await expect(
        iapProductService.processGoogleOneTimePurchase(
          mockUser,
          'credits',
          'purchase_token',
          'order_123'
        )
      ).rejects.toThrow('Google purchase order_123 already linked to another user (other-user)');
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should fail using purchase token when orderId is missing and purchase belongs to another user', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: 'other-user',
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue({ code: 'P2002' } as any);
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await expect(
        iapProductService.processGoogleOneTimePurchase(
          mockUser,
          'credits',
          'purchase_token',
          ''
        )
      ).rejects.toThrow('Google purchase purchase_token already linked to another user (other-user)');
      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: {
          provider: 'GOOGLE',
          OR: [{ iapReceiptData: 'purchase_token' }],
        },
      });
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should log using purchase token when orderId is missing and purchase is already processed', async () => {
      const existingPurchase: OneTimePurchase = {
        id: 'existing123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: 'purchase_token',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValueOnce({ code: 'P2002' } as any)
        .mockImplementationOnce(async (callback) => callback(withLockedAccount({
          $queryRaw: jest.fn(),
          oneTimePurchase: { findUniqueOrThrow: jest.fn().mockResolvedValue(existingPurchase), update: jest.fn() },
        }) as any));
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(existingPurchase);

      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token',
        '',
        'com.example.app',
      );

      expect(consoleLogSpy).toHaveBeenCalledWith(
        'Google purchase already processed: purchase_token'
      );
      expect(mockIapSubscriptionService.finalizeGoogleProductPurchase).toHaveBeenCalledWith(
        'com.example.app',
        'credits',
        'purchase_token',
        true,
      );
      expect(mockedPrisma.$transaction).toHaveBeenCalledTimes(2);
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('should rethrow non-unique Google processing errors', async () => {
      const databaseError = new Error('database unavailable');

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockRejectedValue(databaseError);

      await expect(
        iapProductService.processGoogleOneTimePurchase(
          mockUser,
          'credits',
          'purchase_token',
          'order_123',
          'com.example.app',
        ),
      ).rejects.toThrow('database unavailable');

      expect(mockedPrisma.oneTimePurchase.findFirst).not.toHaveBeenCalled();
      expect(mockIapSubscriptionService.finalizeGoogleProductPurchase).not.toHaveBeenCalled();
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });

    it('reuses the lazy Google finalizer service across purchases', async () => {
      const createPurchase = (id: string, orderId: string): OneTimePurchase => ({
        id,
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'GOOGLE',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: orderId,
        iapReceiptData: `${orderId}_token`,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const mockTx = {
        $queryRaw: jest.fn(),
        oneTimePurchase: {
          update: jest.fn(),
          findUniqueOrThrow: jest.fn()
            .mockResolvedValueOnce(createPurchase('purchase-1', 'order_1'))
            .mockResolvedValueOnce(createPurchase('purchase-2', 'order_2')),
          create: jest.fn()
            .mockResolvedValueOnce(createPurchase('purchase-1', 'order_1'))
            .mockResolvedValueOnce(createPurchase('purchase-2', 'order_2')),
        },
        user: {
          updateMany: jest.fn(),
          findUniqueOrThrow: jest.fn()
            .mockResolvedValueOnce(createPurchase('purchase-1', 'order_1'))
            .mockResolvedValueOnce(createPurchase('purchase-2', 'order_2')),
        },
      };

      mockedPrisma.product.findUnique.mockResolvedValue(mockProduct);
      mockedPrisma.$transaction.mockImplementation(async (callback) => callback(withLockedAccount(mockTx)));

      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token_1',
        'order_1',
        'com.example.app',
      );
      await iapProductService.processGoogleOneTimePurchase(
        mockUser,
        'credits',
        'purchase_token_2',
        'order_2',
        'com.example.app',
      );

      expect(MockedIapSubscriptionService).toHaveBeenCalledTimes(1);
      expect(mockIapSubscriptionService.finalizeGoogleProductPurchase).toHaveBeenCalledTimes(2);
    });
  });

  describe('createAdminPurchases', () => {
    it('creates and fulfills one admin purchase per requested quantity', async () => {
      const firstPurchase: OneTimePurchase = {
        id: 'admin-purchase-1',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'ADMIN',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const secondPurchase: OneTimePurchase = {
        ...firstPurchase,
        id: 'admin-purchase-2',
      };

      const createPurchaseMock = jest
        .fn()
        .mockResolvedValueOnce(firstPurchase)
        .mockResolvedValueOnce(secondPurchase);
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount({
          oneTimePurchase: {
            update: jest.fn(),
            create: createPurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        }));
      });

      const result = await iapProductService.createAdminPurchases(
        mockUser.id,
        mockProduct,
        2,
      );

      expect(result).toEqual([firstPurchase, secondPurchase].map((row) => ({
        ...row, awaitingFulfillment: false, grantedCredits: 50, grantedFeatureKey: null, grantedPremiumPack: false,
      })));
      expect(createPurchaseMock).toHaveBeenCalledTimes(2);
      expect(createPurchaseMock).toHaveBeenNthCalledWith(1, {
        data: {
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: mockProduct.priceCents,
          amountVerified: false,
          acceptedOffer: expect.objectContaining({ priceCents: mockProduct.priceCents }),
          currency: mockProduct.currency,
          status: 'SUCCEEDED',
          provider: 'ADMIN',
          attribution: undefined,
        },
      });
      expect(createPurchaseMock).toHaveBeenNthCalledWith(2, {
        data: {
          userId: mockUser.id,
          productId: mockProduct.id,
          amountCents: mockProduct.priceCents,
          amountVerified: false,
          acceptedOffer: expect.objectContaining({ priceCents: mockProduct.priceCents }),
          currency: mockProduct.currency,
          status: 'SUCCEEDED',
          provider: 'ADMIN',
          attribution: undefined,
        },
      });
      expect(updateUserMock).toHaveBeenCalledTimes(2);
      expect(updateUserMock).toHaveBeenNthCalledWith(1, {
        where: { id: mockUser.id, isDeleted: false },
        data: {
          credits: {
            increment: mockProduct.value,
          },
        },
      });
      expect(updateUserMock).toHaveBeenNthCalledWith(2, {
        where: { id: mockUser.id, isDeleted: false },
        data: {
          credits: {
            increment: mockProduct.value,
          },
        },
      });
    });

    it('defaults to creating a single admin purchase', async () => {
      const purchase: OneTimePurchase = {
        id: 'admin-purchase-1',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'ADMIN',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const createPurchaseMock = jest.fn().mockResolvedValue(purchase);
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.$transaction.mockImplementation(async (callback) => {
        return await callback(withLockedAccount({
          oneTimePurchase: {
            update: jest.fn(),
            create: createPurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        }));
      });

      const result = await iapProductService.createAdminPurchases(
        mockUser.id,
        mockProduct,
      );

      expect(result).toEqual([{
        ...purchase, awaitingFulfillment: false, grantedCredits: 50, grantedFeatureKey: null, grantedPremiumPack: false,
      }]);
      expect(createPurchaseMock).toHaveBeenCalledTimes(1);
      expect(updateUserMock).toHaveBeenCalledTimes(1);
    });

    it('uses the provided transaction client instead of starting a new transaction', async () => {
      const purchase: OneTimePurchase = {
        id: 'admin-purchase-1',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'ADMIN',
        stripePaymentIntentId: null,
        appleTransactionId: null,
        googleOrderId: null,
        iapReceiptData: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const transactionClient = {
        oneTimePurchase: {
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(purchase),
        },
        user: {
          updateMany: jest.fn(),
        },
      };

      const result = await iapProductService.createAdminPurchases(
        mockUser.id,
        mockProduct,
        1,
        transactionClient,
      );

      expect(result).toEqual([{
        ...purchase, awaitingFulfillment: false, grantedCredits: 50, grantedFeatureKey: null, grantedPremiumPack: false,
      }]);
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
      expect(transactionClient.oneTimePurchase.create).toHaveBeenCalledTimes(1);
      expect(transactionClient.user.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('consumeCredits', () => {
    let balances: Record<string, number>;

    beforeEach(() => {
      balances = { user123: 100 };
      mockedPrisma.user.updateMany.mockImplementation((async ({ where, data }: any) => {
        if (!(balances[where.id] >= where.credits.gte)) return { count: 0 };
        balances[where.id] -= data.credits.decrement;
        return { count: 1 };
      }) as any);
    });

    it('should take the credits when the balance is sufficient', async () => {
      expect(await iapProductService.consumeCredits('user123', 60)).toBe(true);
      expect(balances.user123).toBe(40);
    });

    it('should allow spending the whole balance, and then nothing more', async () => {
      expect(await iapProductService.consumeCredits('user123', 100)).toBe(true);
      expect(await iapProductService.consumeCredits('user123', 1)).toBe(false);
      expect(balances.user123).toBe(0);
    });

    it('should change nothing when the balance is insufficient', async () => {
      expect(await iapProductService.consumeCredits('user123', 101)).toBe(false);
      expect(balances.user123).toBe(100);
    });

    it('should return false when the user does not exist', async () => {
      expect(await iapProductService.consumeCredits('unknown', 1)).toBe(false);
    });

    it.each([0, -5, 1.5, NaN])('should reject the amount %p', async (amount) => {
      await expect(iapProductService.consumeCredits('user123', amount)).rejects.toThrow('positive integer');
      expect(balances.user123).toBe(100);
    });
  });

  describe('fulfillPurchase', () => {
    it('should handle different product types', async () => {
      const mockTx = {
        oneTimePurchase: { update: jest.fn() },
        user: {
          updateMany: jest.fn(),
        },
      };

      const mockPurchase: OneTimePurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_123',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Test credits product
      const creditsProduct = {
        ...mockProduct,
        id: 'credits',
        appleProductId: 'credits',
        googleProductId: 'credits',
        stripeProductId: 'credits',
      };
      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, creditsProduct);
      expect(mockTx.user.updateMany).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: {
          credits: {
            increment: creditsProduct.value,
          },
        },
      });

      // Test premium pack
      const premiumPackProduct = {
        ...mockProduct,
        id: 'premium_pack',
        appleProductId: 'premium_pack',
        googleProductId: 'premium_pack',
        stripeProductId: 'premium_pack',
      };
      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, premiumPackProduct);

      // Test feature unlock
      const featureUnlockProduct = {
        ...mockProduct,
        id: 'feature_unlock',
        appleProductId: 'feature_unlock',
        googleProductId: 'feature_unlock',
        stripeProductId: 'feature_unlock',
      };
      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, featureUnlockProduct);
      expect(mockTx.oneTimePurchase.update).toHaveBeenLastCalledWith(expect.objectContaining({
        data: expect.objectContaining({ grantedCredits: 0, grantedFeatureKey: null }),
      }));

      // Test premium package
      const premiumPackageProduct = {
        ...mockProduct,
        metadata: { type: 'premium_package' },
      };
      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, premiumPackageProduct);

      // Test generic product
      const genericProduct = {
        ...mockProduct,
        id: 'other_product',
        appleProductId: 'other_product',
        googleProductId: 'other_product',
        stripeProductId: 'other_product',
      };
      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, genericProduct);
      expect(mockTx.oneTimePurchase.update).toHaveBeenLastCalledWith(expect.objectContaining({
        data: expect.objectContaining({ grantedCredits: 0, grantedPremiumPack: false }),
      }));
    });

    it('should normalize premium_package product type', async () => {
      const mockTx = {
        oneTimePurchase: { update: jest.fn() },
        user: {
          updateMany: jest.fn(),
        },
      };

      const mockPurchase: OneTimePurchase = {
        id: 'purchase456',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_456',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const premiumPackageProduct = {
        ...mockProduct,
        id: 'premium_package',
        appleProductId: 'premium_package',
        googleProductId: 'premium_package',
        stripeProductId: 'premium_package',
        metadata: { type: 'premium_package' },
      };

      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, premiumPackageProduct);

      expect(mockTx.user.updateMany).not.toHaveBeenCalled();
    });

    it('should fall back to empty type when no identifiers are present', async () => {
      const mockTx = {
        oneTimePurchase: { update: jest.fn() },
        user: {
          updateMany: jest.fn(),
        },
      };

      const mockPurchase: OneTimePurchase = {
        id: 'purchase789',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'SUCCEEDED',
        provider: 'APPLE',
        stripePaymentIntentId: null,
        appleTransactionId: 'txn_789',
        googleOrderId: null,
        iapReceiptData: 'receipt_data',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const emptyIdProduct = {
        ...mockProduct,
        id: '',
        appleProductId: '',
        googleProductId: '',
        stripeProductId: '',
        metadata: undefined,
      };

      await (iapProductService as any).fulfillPurchase(mockTx, mockPurchase, emptyIdProduct);

      expect(mockTx.user.updateMany).not.toHaveBeenCalled();
      expect(mockTx.oneTimePurchase.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ grantedCredits: 0, grantedFeatureKey: null }),
      }));
    });
  });

  describe('finalizeStripePurchase', () => {
    it('should retrieve Stripe status and fulfill a succeeded purchase', async () => {
      const pendingPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        productId: mockProduct.id,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: 'pi_123',
        attribution: undefined,
        product: {
          ...mockProduct,
          value: 25,
        },
      };
      const refreshedPurchase = {
        ...pendingPurchase,
        status: 'SUCCEEDED',
      };
      const paymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };
      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 1 });
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.oneTimePurchase.findFirst
        .mockResolvedValueOnce(pendingPurchase as any)
        .mockResolvedValueOnce(pendingPurchase as any)
        .mockResolvedValueOnce(refreshedPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(paymentIntent as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          oneTimePurchase: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...pendingPurchase, status: 'SUCCEEDED', stripePaymentIntentId: 'pi_123' }),
            update: jest.fn(),
            updateMany: updatePurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        };
        return await callback(withLockedAccount(tx));
      });

      const result = await iapProductService.finalizeStripePurchase(
        mockUser.id,
        'purchase123',
      );

      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenNthCalledWith(1, {
        where: {
          id: 'purchase123',
          userId: mockUser.id,
          provider: 'STRIPE',
        },
        include: { product: true },
      });
      expect(mockStripeService.retrievePaymentIntent).toHaveBeenCalledWith('pi_123');
      expect(updatePurchaseMock).toHaveBeenCalledWith({
        where: {
          id: 'purchase123',
          // REFUNDED is missing on purpose: a late payment event must not bring it back.
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: { status: 'SUCCEEDED' },
      });
      expect(updateUserMock).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: { credits: { increment: 25 } },
      });
      expect(result).toEqual({
        purchase: refreshedPurchase,
        paymentIntent,
      });
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          insertId: 'purchase:one_time:stripe:pi_123',
          provider: 'stripe',
          purchaseKind: 'one_time',
        }),
      );
    });

    it('should leave purchase pending when Stripe still requires action', async () => {
      const pendingPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: 'pi_123',
        product: mockProduct,
      };
      const paymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.oneTimePurchase.findFirst
        .mockResolvedValueOnce(pendingPurchase as any)
        .mockResolvedValueOnce(pendingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(paymentIntent as any);

      const result = await iapProductService.finalizeStripePurchase(
        mockUser.id,
        'purchase123',
      );

      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockedPrisma.oneTimePurchase.update).not.toHaveBeenCalled();
      expect(mockedPrisma.oneTimePurchase.updateMany).not.toHaveBeenCalled();
      expect(result).toEqual({
        purchase: pendingPurchase,
        paymentIntent,
      });
    });

    it('should mark purchase failed when Stripe requires a new payment method', async () => {
      const pendingPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: 'pi_123',
        product: mockProduct,
      };
      const failedPurchase = {
        ...pendingPurchase,
        status: 'FAILED',
      };
      const paymentIntent = {
        id: 'pi_123',
        status: 'requires_payment_method',
      };

      mockedPrisma.oneTimePurchase.findFirst
        .mockResolvedValueOnce(pendingPurchase as any)
        .mockResolvedValueOnce(failedPurchase as any);
      mockedPrisma.oneTimePurchase.updateMany.mockResolvedValue({ count: 1 });
      mockStripeService.retrievePaymentIntent.mockResolvedValue(paymentIntent as any);

      const result = await iapProductService.finalizeStripePurchase(
        mockUser.id,
        'purchase123',
      );

      // Only while it is PENDING: a webhook may have completed it in the meantime.
      expect(mockedPrisma.oneTimePurchase.updateMany).toHaveBeenCalledWith({
        where: { id: 'purchase123', status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
      expect(result).toEqual({
        purchase: failedPurchase,
        paymentIntent,
      });
    });

    it('should return the original purchase when the refreshed purchase is missing', async () => {
      const pendingPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: 'pi_123',
        product: mockProduct,
      };
      const paymentIntent = {
        id: 'pi_123',
        status: 'requires_action',
      };

      mockedPrisma.oneTimePurchase.findFirst
        .mockResolvedValueOnce(pendingPurchase as any)
        .mockResolvedValueOnce(null);
      mockStripeService.retrievePaymentIntent.mockResolvedValue(paymentIntent as any);

      const result = await iapProductService.finalizeStripePurchase(
        mockUser.id,
        'purchase123',
      );

      expect(result).toEqual({
        purchase: pendingPurchase,
        paymentIntent,
      });
    });

    it('should reject when purchase does not belong to user', async () => {
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      await expect(
        iapProductService.finalizeStripePurchase(mockUser.id, 'purchase123'),
      ).rejects.toMatchObject({ message: 'Purchase not found', statusCode: 404 });

      expect(mockStripeService.retrievePaymentIntent).not.toHaveBeenCalled();
    });

    it('should reject when a Stripe purchase has no PaymentIntent ID', async () => {
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue({
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: null,
        product: mockProduct,
      } as any);

      await expect(
        iapProductService.finalizeStripePurchase(mockUser.id, 'purchase123'),
      ).rejects.toMatchObject({ statusCode: 409, publicCode: 'REQUEST_IN_PROGRESS' });

      expect(mockStripeService.retrievePaymentIntent).not.toHaveBeenCalled();
    });

    it('should reject when a succeeded Stripe purchase has no product to fulfill', async () => {
      const pendingPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        provider: 'STRIPE',
        stripePaymentIntentId: 'pi_123',
        product: null,
      };

      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(pendingPurchase as any);
      mockStripeService.retrievePaymentIntent.mockResolvedValue({
        id: 'pi_123',
        status: 'succeeded',
      } as any);

      await expect(
        iapProductService.finalizeStripePurchase(mockUser.id, 'purchase123'),
      ).rejects.toThrow('Purchase product not found');

      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('fulfillStripePurchase', () => {
    it('should fulfill and mark purchase as succeeded', async () => {
      const mockPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        stripePaymentIntentId: 'pi_123',
        product: {
          ...mockProduct,
          value: 25,
        },
      };

      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 1 });
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(mockPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          oneTimePurchase: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockPurchase, status: 'SUCCEEDED', stripePaymentIntentId: 'pi_123' }),
            update: jest.fn(),
            updateMany: updatePurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        };
        return await callback(withLockedAccount(tx));
      });

      await iapProductService.fulfillStripePurchase('pi_123');

      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: { stripePaymentIntentId: 'pi_123' },
        include: { product: true },
      });
      expect(updateUserMock).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: { credits: { increment: 25 } },
      });
      expect(updatePurchaseMock).toHaveBeenCalledWith({
        where: {
          id: 'purchase123',
          // REFUNDED is missing on purpose: a late payment event must not bring it back.
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: { status: 'SUCCEEDED' },
      });
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'stripe',
          purchaseKind: 'one_time',
          productId: mockProduct.id,
          insertId: 'purchase:one_time:stripe:pi_123',
        }),
      );
    });

    it('should return early when purchase is missing', async () => {
      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      await iapProductService.fulfillStripePurchase('pi_missing');

      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('should fulfill by metadata purchase ID when the payment intent ID was not saved', async () => {
      const mockPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        stripePaymentIntentId: null,
        attribution: undefined,
        amountCents: mockProduct.priceCents,
        currency: mockProduct.currency,
        product: {
          ...mockProduct,
          value: 25,
        },
      };

      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 1 });
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.oneTimePurchase.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(mockPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          oneTimePurchase: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockPurchase, status: 'SUCCEEDED', stripePaymentIntentId: 'pi_123' }),
            update: jest.fn(),
            updateMany: updatePurchaseMock,
          },
          user: {
            updateMany: updateUserMock,
          },
        };
        return await callback(withLockedAccount(tx));
      });

      await iapProductService.fulfillStripePurchase('pi_123', 'purchase123');

      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenNthCalledWith(1, {
        where: { stripePaymentIntentId: 'pi_123' },
        include: { product: true },
      });
      expect(mockedPrisma.oneTimePurchase.findFirst).toHaveBeenNthCalledWith(2, {
        where: {
          id: 'purchase123',
          provider: 'STRIPE',
          stripePaymentIntentId: null,
        },
        include: { product: true },
      });
      expect(updatePurchaseMock).toHaveBeenCalledWith({
        where: {
          id: 'purchase123',
          // REFUNDED is missing on purpose: a late payment event must not bring it back.
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: {
          status: 'SUCCEEDED',
          stripePaymentIntentId: 'pi_123',
        },
      });
      expect(updateUserMock).toHaveBeenCalledWith({
        where: { id: mockUser.id, isDeleted: false },
        data: { credits: { increment: 25 } },
      });
      expect(mockTrackPurchaseCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          insertId: 'purchase:one_time:stripe:pi_123',
          provider: 'stripe',
        }),
      );
    });

    it('should not fulfill or track when another worker already marked the purchase succeeded', async () => {
      const mockPurchase = {
        id: 'purchase123',
        userId: mockUser.id,
        status: 'PENDING',
        stripePaymentIntentId: 'pi_123',
        product: {
          ...mockProduct,
          value: 25,
        },
      };

      const updatePurchaseMock = jest.fn().mockResolvedValue({ count: 0 });
      const updateUserMock = jest.fn().mockResolvedValue({});

      mockedPrisma.oneTimePurchase.findFirst.mockResolvedValue(mockPurchase as any);
      mockedPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          oneTimePurchase: {
            update: jest.fn(),
            updateMany: updatePurchaseMock,
            findUniqueOrThrow: jest.fn().mockResolvedValue({ ...mockPurchase, status: 'SUCCEEDED' }),
          },
          user: {
            updateMany: updateUserMock,
          },
        };
        return await callback(withLockedAccount(tx));
      });

      await iapProductService.fulfillStripePurchase('pi_123');

      expect(updatePurchaseMock).toHaveBeenCalled();
      expect(updateUserMock).not.toHaveBeenCalled();
      expect(mockTrackPurchaseCompleted).not.toHaveBeenCalled();
    });
  });
});
