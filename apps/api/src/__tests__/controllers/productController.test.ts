import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import {
  getProducts,
  getUserCredits,
  getUserPremiumPack,
  purchaseWithStripe,
  finalizeStripePurchase,
  getUserPurchases,
} from '../../controllers/productController';
import { BadRequestError, NotFoundError } from '../../lib/errors';

// Mock external services and dependencies
jest.mock('../../lib/database', () => ({
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  product: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
  },
  paymentMethod: {
    findFirst: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  oneTimePurchase: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
}));

jest.mock('../../services/iapProductService');

import prisma from '../../lib/database';
import { IapProductService } from '../../services/iapProductService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockIapProductService = IapProductService as jest.MockedClass<typeof IapProductService>;

describe('Product Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let consoleErrorSpy: jest.SpyInstance;

  const mockUser = {
    id: 'user123',
    email: 'test@example.com',
    name: 'Test User',
    credits: 100,
  };

  beforeEach(() => {
    mockReq = {
      user: mockUser,
      body: {},
      params: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    // Mock console methods to prevent output noise during tests
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();
    mockPrisma.oneTimePurchase.findMany.mockResolvedValue([]);
    mockPrisma.$transaction.mockImplementation(async (run: any) => run(mockPrisma));
    mockPrisma.user.findUnique.mockImplementation(async () => mockReq.user as any);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe('getProducts', () => {
    it('should return all products ordered by price', async () => {
      const mockProducts = [
        {
          id: 'product1',
          name: 'Basic Pack',
          description: 'Basic credit pack',
          priceCents: 999,
          value: 100,
        },
        {
          id: 'product2',
          name: 'Premium Pack',
          description: 'Premium credit pack',
          priceCents: 1999,
          value: 250,
        },
      ];

      mockPrisma.product.findMany.mockResolvedValue(mockProducts as any);

      await getProducts(mockReq as Request, mockRes as Response);

      expect(mockPrisma.product.findMany).toHaveBeenCalledWith({
        orderBy: { priceCents: 'asc' },
      });
      expect(mockRes.json).toHaveBeenCalledWith(mockProducts.map((product) => expect.objectContaining({ ...product, isOwned: false })));
    });

    it('should return empty array when no products exist', async () => {
      mockPrisma.product.findMany.mockResolvedValue([]);

      await getProducts(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith([]);
    });

    it('should handle database errors', async () => {
      mockPrisma.product.findMany.mockRejectedValue(new Error('Database error'));

      await expect(getProducts(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');
    });
  });

  describe('getUserCredits', () => {
    it('should return user credits', async () => {
      const mockUserData = {
        credits: 150,
      };

      mockPrisma.user.findUnique.mockResolvedValue(mockUserData as any);

      await getUserCredits(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user123' },
        select: { credits: true },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        credits: 150,
      });
    });

    it('should return 0 credits when user not found', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await getUserCredits(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        credits: 0,
      });
    });

    it('should return 0 credits when user has no credits field', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({} as any);

      await getUserCredits(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        credits: 0,
      });
    });

    it('should handle database errors', async () => {
      mockPrisma.user.findUnique.mockRejectedValue(new Error('Database error'));

      await expect(getUserCredits(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');
    });
  });

  describe('getUserPremiumPack', () => {
    it('should return true when user has premium pack', async () => {
      const mockPremiumPurchase = {
        id: 'purchase123',
        userId: 'user123',
        status: 'SUCCEEDED',
        product: {
          id: 'product1',
          name: 'Premium Pack',
          metadata: { type: 'premium_pack' },
        },
      };

      mockPrisma.oneTimePurchase.findFirst.mockResolvedValue(mockPremiumPurchase as any);

      await getUserPremiumPack(mockReq as Request, mockRes as Response);

      expect(mockPrisma.oneTimePurchase.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user123',
          status: 'SUCCEEDED',
          OR: [
            { grantedPremiumPack: true },
            { grantedPremiumPack: null, product: { OR: expect.any(Array) } },
          ],
        }),
        include: {
          product: true,
        },
      });
      expect(mockRes.json).toHaveBeenCalledWith({
        hasPremiumPack: true,
      });
    });

    it('should return false when user has no premium pack', async () => {
      mockPrisma.oneTimePurchase.findFirst.mockResolvedValue(null);

      await getUserPremiumPack(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        hasPremiumPack: false,
      });
    });

    it('should handle database errors', async () => {
      mockPrisma.oneTimePurchase.findFirst.mockRejectedValue(new Error('Database error'));

      await expect(getUserPremiumPack(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');
    });
  });

  describe('purchaseWithStripe', () => {
    let mockIapProductServiceInstance: any;

    beforeEach(() => {
      mockIapProductServiceInstance = {
        createStripePurchase: jest.fn(),
      };
      mockIapProductService.mockImplementation(() => mockIapProductServiceInstance);
    });

    it('should create Stripe purchase successfully', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };

      const mockPurchase = {
        id: 'purchase123',
        userId: 'user123',
        productId: 'product1',
        status: 'PENDING',
        stripePaymentIntentId: 'pi_123',
      };

      const mockPaymentIntent = {
        id: 'pi_123',
        client_secret: 'pi_secret_123',
        status: 'requires_action',
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      mockIapProductServiceInstance.createStripePurchase.mockResolvedValue({
        purchase: mockPurchase,
        paymentIntent: mockPaymentIntent,
      });

      await purchaseWithStripe(mockReq as Request, mockRes as Response);

      expect(mockPrisma.product.findUnique).toHaveBeenCalledWith({
        where: { id: 'product1' },
      });
      expect(mockIapProductServiceInstance.createStripePurchase).toHaveBeenCalledWith(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
        { revision: undefined, stripeProductId: 'prod_stripe123' },
      );
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        purchase: expect.objectContaining(mockPurchase),
        paymentIntentClientSecret: 'pi_secret_123',
        paymentIntentStatus: 'requires_action',
      });
    });

    it('should create Stripe purchase using provided payment method ID', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };

      const mockPurchase = {
        id: 'purchase123',
        userId: 'user123',
        productId: 'product1',
        status: 'PENDING',
        stripePaymentIntentId: 'pi_123',
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        paymentMethodId: 'pm_123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      mockIapProductServiceInstance.createStripePurchase.mockResolvedValue({
        purchase: mockPurchase,
        paymentIntent: null,
      });

      await purchaseWithStripe(mockReq as Request, mockRes as Response);

      expect(mockIapProductServiceInstance.createStripePurchase).toHaveBeenCalledWith(
        mockUser,
        mockProduct,
        'pm_123',
        'request_123',
        { revision: undefined, stripeProductId: 'prod_stripe123' },
      );
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        purchase: expect.objectContaining(mockPurchase),
        paymentIntentClientSecret: undefined,
        paymentIntentStatus: undefined,
      });
    });

    it('should persist attribution before creating a Stripe purchase', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };
      const consent = { analyticsConsent: true, marketingConsent: false };
      const updatedUser = {
        ...mockUser,
        ...consent,
        attribution: { utmSource: 'newsletter' },
      };

      mockReq.user = { ...mockUser, ...consent, attribution: null } as any;
      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        paymentMethodId: 'pm_123',
        requestId: 'request_123',
        attribution: { utmSource: 'newsletter' },
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      mockPrisma.user.update.mockResolvedValue(updatedUser as any);
      mockIapProductServiceInstance.createStripePurchase.mockResolvedValue({
        purchase: { id: 'purchase123' },
        paymentIntent: null,
      });

      await purchaseWithStripe(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { attribution: { utmSource: 'newsletter' } },
      });
      expect(mockIapProductServiceInstance.createStripePurchase).toHaveBeenCalledWith(
        updatedUser,
        mockProduct,
        'pm_123',
        'request_123',
        { revision: undefined, stripeProductId: 'prod_stripe123' },
      );
    });

    it('should throw BadRequestError when productId is missing', async () => {
      mockReq.body = {
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Product ID and request ID are required');

      expect(mockPrisma.product.findUnique).not.toHaveBeenCalled();
    });

    it('lets the service resolve an existing request without a current Stripe mapping', async () => {
      const product = { id: 'product1', stripeProductId: null };
      const purchase = { id: 'purchase123', status: 'PENDING' };
      mockReq.body = { productId: 'product1', requestId: 'request_123' };
      mockPrisma.product.findUnique.mockResolvedValue(product as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ stripePaymentMethodId: 'pm_123' } as any);
      const create = jest.fn<IapProductService['createStripePurchase']>()
        .mockResolvedValue({ purchase, paymentIntent: { status: 'processing' } } as any);
      mockIapProductService.mockImplementationOnce(() => ({ createStripePurchase: create }) as unknown as IapProductService);

      await purchaseWithStripe(mockReq as Request, mockRes as Response);
      expect(create).toHaveBeenCalledWith(mockUser, product, 'pm_123', 'request_123', { stripeProductId: '', revision: undefined });
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        purchase: expect.objectContaining(purchase), paymentIntentStatus: 'processing', paymentIntentClientSecret: undefined,
      });
    });

    it('should throw BadRequestError when requestId is missing', async () => {
      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
      };

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Product ID and request ID are required');
    });

    it('should throw NotFoundError when product not found', async () => {
      mockReq.body = {
        productId: 'nonexistent',
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(null);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Product not found');
    });

    it('should throw BadRequestError when Stripe product ID mismatch', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_different123',
        priceCents: 999,
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_wrong123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);

      const create = jest.fn<IapProductService['createStripePurchase']>()
        .mockRejectedValue(new BadRequestError('Invalid Stripe product ID for this product'));
      mockIapProductService.mockImplementation(() => ({ createStripePurchase: create }) as unknown as IapProductService);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Invalid Stripe product ID for this product');
    });

    it('should throw BadRequestError when payment method is not found for user', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        paymentMethodId: 'pm_missing',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Payment method not found for user');

      expect(mockIapProductServiceInstance.createStripePurchase).not.toHaveBeenCalled();
    });

    it('should throw BadRequestError when no default payment method is configured', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toThrow('No default payment method configured');

      expect(mockIapProductServiceInstance.createStripePurchase).not.toHaveBeenCalled();
    });

    it('should pass on unexpected errors unchanged, so the client gets a 5xx and retries the same request', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      const error = new Error('connection lost');
      mockIapProductServiceInstance.createStripePurchase.mockRejectedValue(error);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error creating Stripe purchase:', expect.any(Error));
    });

    it.each([
      ['StripeCardError', 402],
      ['StripeAPIError', 503],
    ])('should answer a %s with %i', async (type, statusCode) => {
      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        requestId: 'request_123',
      };
      mockPrisma.product.findUnique.mockResolvedValue({
        id: 'product1',
        stripeProductId: 'prod_stripe123',
      } as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      mockIapProductServiceInstance.createStripePurchase.mockRejectedValue(
        Object.assign(new Error('from Stripe'), { type }),
      );

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toMatchObject({ statusCode });
    });

    it('should preserve service errors that already carry an HTTP status', async () => {
      const mockProduct = {
        id: 'product1',
        name: 'Credit Pack',
        stripeProductId: 'prod_stripe123',
        priceCents: 999,
      };
      const serviceError = Object.assign(new Error('Conflict'), { statusCode: 409 });

      mockReq.body = {
        productId: 'product1',
        stripeProductId: 'prod_stripe123',
        paymentMethodId: 'pm_123',
        requestId: 'request_123',
      };

      mockPrisma.product.findUnique.mockResolvedValue(mockProduct as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({
        stripePaymentMethodId: 'pm_123',
      } as any);
      mockIapProductServiceInstance.createStripePurchase.mockRejectedValue(serviceError);

      await expect(purchaseWithStripe(mockReq as Request, mockRes as Response))
        .rejects.toBe(serviceError);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error creating Stripe purchase:', serviceError);
    });
  });

  describe('finalizeStripePurchase', () => {
    let mockIapProductServiceInstance: any;

    beforeEach(() => {
      mockIapProductServiceInstance = {
        finalizeStripePurchase: jest.fn(),
      };
      mockIapProductService.mockImplementation(() => mockIapProductServiceInstance);
    });

    it('should finalize a Stripe purchase successfully', async () => {
      const mockPurchase = {
        id: 'purchase123',
        userId: 'user123',
        status: 'SUCCEEDED',
        stripePaymentIntentId: 'pi_123',
      };
      const mockPaymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };

      mockReq.body = { purchaseId: ' purchase123 ' };
      mockIapProductServiceInstance.finalizeStripePurchase.mockResolvedValue({
        purchase: mockPurchase,
        paymentIntent: mockPaymentIntent,
      });

      await finalizeStripePurchase(mockReq as Request, mockRes as Response);

      expect(mockIapProductServiceInstance.finalizeStripePurchase).toHaveBeenCalledWith(
        'user123',
        'purchase123',
      );
      expect(mockRes.json).toHaveBeenCalledWith({
        purchase: expect.objectContaining(mockPurchase),
        paymentIntentStatus: 'succeeded',
      });
    });

    it('should throw BadRequestError when purchaseId is missing', async () => {
      mockReq.body = {};

      await expect(finalizeStripePurchase(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(finalizeStripePurchase(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Purchase ID is required');

      expect(mockIapProductServiceInstance.finalizeStripePurchase).not.toHaveBeenCalled();
    });

    it('should throw BadRequestError when purchaseId is blank', async () => {
      mockReq.body = { purchaseId: '   ' };

      await expect(finalizeStripePurchase(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(finalizeStripePurchase(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Purchase ID is required');

      expect(mockIapProductServiceInstance.finalizeStripePurchase).not.toHaveBeenCalled();
    });

    it('should pass on unexpected finalization errors unchanged, so the client gets a 5xx', async () => {
      mockReq.body = { purchaseId: 'purchase123' };
      const error = new Error('connection lost');
      mockIapProductServiceInstance.finalizeStripePurchase.mockRejectedValue(error);

      await expect(finalizeStripePurchase(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Error finalizing Stripe purchase:',
        expect.any(Error),
      );
    });
  });

  describe('getUserPurchases', () => {
    beforeEach(() => {
      mockReq.query = {};
    });
    it('should return user purchases ordered by creation date', async () => {
      const mockPurchases = [
        {
          id: 'purchase1',
          userId: 'user123',
          status: 'SUCCEEDED',
          createdAt: new Date('2023-01-02'),
          product: {
            id: 'product1',
            name: 'Credit Pack 1',
            priceCents: 999,
          },
        },
        {
          id: 'purchase2',
          userId: 'user123',
          status: 'SUCCEEDED',
          createdAt: new Date('2023-01-01'),
          product: {
            id: 'product2',
            name: 'Credit Pack 2',
            priceCents: 1999,
          },
        },
      ];

      mockPrisma.oneTimePurchase.findMany.mockResolvedValue(mockPurchases as any);

      await getUserPurchases(mockReq as Request, mockRes as Response);

      expect(mockPrisma.oneTimePurchase.findMany).toHaveBeenCalledWith({
        where: { userId: 'user123' },
        include: {
          product: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: undefined,
      });
      expect(mockRes.json).toHaveBeenCalledWith(mockPurchases.map(({ product, ...purchase }) =>
        expect.objectContaining({ ...purchase, product: expect.objectContaining(product) })));
    });

    it('should return empty array when user has no purchases', async () => {
      mockPrisma.oneTimePurchase.findMany.mockResolvedValue([]);

      await getUserPurchases(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith([]);
    });

    it('should handle database errors', async () => {
      mockPrisma.oneTimePurchase.findMany.mockRejectedValue(new Error('Database error'));

      await expect(getUserPurchases(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');
    });
  });
});
