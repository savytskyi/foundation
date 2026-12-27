import { jest } from '@jest/globals';
import { Request, Response } from 'express';
import {
  getPaymentMethods,
  getInvoices,
  createSetupIntent,
  addPaymentMethod,
  setDefaultPaymentMethod,
  removePaymentMethod,
} from '../../controllers/paymentController';
import { BadRequestError, NotFoundError } from '../../lib/errors';

// Mock external services and dependencies
jest.mock('../../lib/database', () => ({
  paymentMethod: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../../services/stripeService');

import prisma from '../../lib/database';
import { StripeService } from '../../services/stripeService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockStripeService = StripeService as jest.MockedClass<typeof StripeService>;

describe('Payment Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockReq = {
      user: {
        id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
      },
      body: {},
      params: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };

    // Mock console methods to prevent output noise during tests
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe('getPaymentMethods', () => {
    it('should return user payment methods ordered by creation date', async () => {
      const mockPaymentMethods = [
        {
          id: 'pm1',
          userId: 'user123',
          stripePaymentMethodId: 'pm_123',
          type: 'card',
          last4: '4242',
          brand: 'visa',
          createdAt: new Date('2023-01-02'),
        },
        {
          id: 'pm2',
          userId: 'user123',
          stripePaymentMethodId: 'pm_456',
          type: 'card',
          last4: '1234',
          brand: 'mastercard',
          createdAt: new Date('2023-01-01'),
        },
      ];

      mockPrisma.paymentMethod.findMany.mockResolvedValue(mockPaymentMethods as any);

      await getPaymentMethods(mockReq as Request, mockRes as Response);

      expect(mockPrisma.paymentMethod.findMany).toHaveBeenCalledWith({
        where: { userId: 'user123' },
        orderBy: { createdAt: 'desc' },
      });
      expect(mockRes.json).toHaveBeenCalledWith(mockPaymentMethods);
    });

    it('should return empty array when no payment methods exist', async () => {
      mockPrisma.paymentMethod.findMany.mockResolvedValue([]);

      await getPaymentMethods(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith([]);
    });

    it('should handle database errors', async () => {
      mockPrisma.paymentMethod.findMany.mockRejectedValue(new Error('Database error'));

      await expect(getPaymentMethods(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Database error');
    });
  });

  describe('getInvoices', () => {
    let mockStripeServiceInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        listInvoices: jest.fn(),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);
    });

    it('should return an empty array when the user has no Stripe customer', async () => {
      mockReq.user = {
        ...mockReq.user,
        stripeCustomerId: null,
      };

      await getInvoices(mockReq as Request, mockRes as Response);

      expect(mockStripeService).not.toHaveBeenCalled();
      expect(mockRes.json).toHaveBeenCalledWith([]);
    });

    it('should return Stripe invoices for the authenticated customer', async () => {
      const mockInvoices = [
        {
          id: 'in_123',
          number: 'INV-0001',
          status: 'paid',
          currency: 'USD',
          totalCents: 999,
          amountPaidCents: 999,
          createdAt: '2024-01-15T00:00:00.000Z',
          hostedInvoiceUrl: 'https://stripe.test/invoices/in_123',
          invoicePdfUrl: 'https://stripe.test/invoices/in_123.pdf',
        },
      ];

      mockReq.user = {
        ...mockReq.user,
        stripeCustomerId: 'cus_123',
      };
      mockStripeServiceInstance.listInvoices.mockResolvedValue(mockInvoices);

      await getInvoices(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.listInvoices).toHaveBeenCalledWith('cus_123');
      expect(mockRes.json).toHaveBeenCalledWith(mockInvoices);
    });

    it('should pass on unexpected errors unchanged, so the client gets a 5xx', async () => {
      mockReq.user = {
        ...mockReq.user,
        stripeCustomerId: 'cus_123',
      };
      const error = new Error('Stripe invoices unavailable');
      mockStripeServiceInstance.listInvoices.mockRejectedValue(error);

      await expect(getInvoices(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error loading invoices:', expect.any(Error));
    });
  });

  describe('createSetupIntent', () => {
    let mockStripeServiceInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        createSetupIntent: jest.fn(),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);
    });

    it('should create setup intent successfully', async () => {
      const mockSetupIntent = {
        id: 'seti_123',
        client_secret: 'seti_123_secret_456',
        status: 'requires_payment_method',
      };

      mockStripeServiceInstance.createSetupIntent.mockResolvedValue(mockSetupIntent);

      await createSetupIntent(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.createSetupIntent).toHaveBeenCalledWith(mockReq.user);
      expect(mockRes.json).toHaveBeenCalledWith({
        clientSecret: 'seti_123_secret_456',
        setupIntentId: 'seti_123',
      });
    });

    it('should pass on unexpected errors unchanged, so the client gets a 5xx', async () => {
      const error = new Error('Stripe error');
      mockStripeServiceInstance.createSetupIntent.mockRejectedValue(error);

      await expect(createSetupIntent(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error creating setup intent:', expect.any(Error));
    });

    it('should handle undefined client_secret gracefully', async () => {
      const mockSetupIntent = {
        id: 'seti_123',
        client_secret: undefined,
        status: 'requires_payment_method',
      };

      mockStripeServiceInstance.createSetupIntent.mockResolvedValue(mockSetupIntent);

      await createSetupIntent(mockReq as Request, mockRes as Response);

      expect(mockRes.json).toHaveBeenCalledWith({
        clientSecret: undefined,
        setupIntentId: 'seti_123',
      });
    });
  });

  describe('addPaymentMethod', () => {
    let mockStripeServiceInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        attachPaymentMethod: jest.fn(),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);
    });

    it('should add payment method successfully', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'card',
        last4: '4242',
        brand: 'visa',
        isDefault: false,
      };

      mockReq.body = {
        paymentMethodId: 'pm_123',
        makeDefault: false,
      };

      mockStripeServiceInstance.attachPaymentMethod.mockResolvedValue(mockPaymentMethod);

      await addPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.attachPaymentMethod).toHaveBeenCalledWith(
        mockReq.user,
        'pm_123',
        false
      );
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(mockPaymentMethod);
    });

    it('should add payment method and make it default', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'card',
        last4: '4242',
        brand: 'visa',
        isDefault: true,
      };

      mockReq.body = {
        paymentMethodId: 'pm_123',
        makeDefault: true,
      };

      mockStripeServiceInstance.attachPaymentMethod.mockResolvedValue(mockPaymentMethod);

      await addPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.attachPaymentMethod).toHaveBeenCalledWith(
        mockReq.user,
        'pm_123',
        true
      );
      expect(mockRes.json).toHaveBeenCalledWith(mockPaymentMethod);
    });

    it('should use isDefault when makeDefault is not provided', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'card',
        last4: '4242',
        brand: 'visa',
        isDefault: true,
      };

      mockReq.body = {
        paymentMethodId: 'pm_123',
        isDefault: true,
      };

      mockStripeServiceInstance.attachPaymentMethod.mockResolvedValue(mockPaymentMethod);

      await addPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.attachPaymentMethod).toHaveBeenCalledWith(
        mockReq.user,
        'pm_123',
        true
      );
    });

    it('should use makeDefault=false when not specified', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'card',
        last4: '4242',
        brand: 'visa',
        isDefault: false,
      };

      mockReq.body = {
        paymentMethodId: 'pm_123',
        // makeDefault not specified, should default to false
      };

      mockStripeServiceInstance.attachPaymentMethod.mockResolvedValue(mockPaymentMethod);

      await addPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.attachPaymentMethod).toHaveBeenCalledWith(
        mockReq.user,
        'pm_123',
        false
      );
    });

    it('should throw BadRequestError when paymentMethodId is missing', async () => {
      mockReq.body = { makeDefault: true };

      await expect(addPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(addPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Payment method ID is required');

      expect(mockStripeServiceInstance.attachPaymentMethod).not.toHaveBeenCalled();
    });

    it('should throw BadRequestError when paymentMethodId is empty string', async () => {
      mockReq.body = { paymentMethodId: '', makeDefault: false };

      await expect(addPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow(BadRequestError);
      await expect(addPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Payment method ID is required');
    });

    it('should pass on unexpected errors unchanged, so the client gets a 5xx', async () => {
      mockReq.body = {
        paymentMethodId: 'pm_invalid',
        makeDefault: false,
      };

      const error = new Error('Database unavailable');
      mockStripeServiceInstance.attachPaymentMethod.mockRejectedValue(error);

      await expect(addPaymentMethod(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error adding payment method:', expect.any(Error));
    });
  });

  describe('removePaymentMethod', () => {
    let mockStripeServiceInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        detachPaymentMethod: jest.fn(),
        removePaymentMethod: jest.fn(function (this: any, user, id) {
          const { StripeService: actual } = jest.requireActual('../../services/stripeService');
          return actual.prototype.removePaymentMethod.call({
            withPaymentAccountLock: async (_user: unknown, run: any) => run({
              ...mockPrisma, user: { update: jest.fn() },
            }),
            detachPaymentMethod: this.detachPaymentMethod,
          }, user, id);
        }),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);
    });

    it('should remove payment method successfully', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'card',
        last4: '4242',
        brand: 'visa',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      mockPrisma.paymentMethod.delete.mockResolvedValue(mockPaymentMethod as any);

      await removePaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockPrisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'pm1',
          userId: 'user123',
        },
      });
      expect(mockStripeServiceInstance.detachPaymentMethod).toHaveBeenCalledWith('pm_123');
      expect(mockPrisma.paymentMethod.delete).toHaveBeenCalledWith({
        where: { id: 'pm1' },
      });
      expect(mockRes.status).toHaveBeenCalledWith(204);
      expect(mockRes.send).toHaveBeenCalled();
    });

    it('should remove payment method without Stripe ID', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: null, // No Stripe ID
        type: 'card',
        last4: '4242',
        brand: 'visa',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      mockPrisma.paymentMethod.delete.mockResolvedValue(mockPaymentMethod as any);

      await removePaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.detachPaymentMethod).not.toHaveBeenCalled();
      expect(mockPrisma.paymentMethod.delete).toHaveBeenCalledWith({
        where: { id: 'pm1' },
      });
      expect(mockRes.status).toHaveBeenCalledWith(204);
    });

    it('should throw NotFoundError when payment method not found', async () => {
      mockReq.params = { paymentMethodId: 'nonexistent' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(removePaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
      await expect(removePaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Payment method not found');

      expect(mockStripeServiceInstance.detachPaymentMethod).not.toHaveBeenCalled();
      expect(mockPrisma.paymentMethod.delete).not.toHaveBeenCalled();
    });

    it('should not remove payment method belonging to different user', async () => {
      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null); // Not found for this user

      await expect(removePaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
    });

    it('should keep the saved method when the Stripe detach fails unexpectedly', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      const error = new Error('Stripe detach failed');
      mockStripeServiceInstance.detachPaymentMethod.mockRejectedValue(error);

      await expect(removePaymentMethod(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error removing payment method:', expect.any(Error));
      expect(mockPrisma.paymentMethod.delete).not.toHaveBeenCalled();
    });

    it('should not hide a failed database delete as a client error', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      const error = new Error('Database delete failed');
      mockPrisma.paymentMethod.delete.mockRejectedValue(error);

      await expect(removePaymentMethod(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(mockStripeServiceInstance.detachPaymentMethod).toHaveBeenCalledWith('pm_123');
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error removing payment method:', expect.any(Error));
    });
  });

  describe('setDefaultPaymentMethod', () => {
    let mockStripeServiceInstance: any;

    beforeEach(() => {
      mockStripeServiceInstance = {
        selectDefaultPaymentMethod: jest.fn(),
      };
      mockStripeService.mockImplementation(() => mockStripeServiceInstance);
    });

    it('should set the default payment method at Stripe and locally', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      const updated = { ...mockPaymentMethod, isDefault: true };
      mockStripeServiceInstance.selectDefaultPaymentMethod.mockResolvedValue(updated);

      await setDefaultPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.selectDefaultPaymentMethod).toHaveBeenCalledWith(mockReq.user, mockPaymentMethod);
      expect(mockRes.json).toHaveBeenCalledWith(updated);
    });

    it('should set default without Stripe ID', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: null,
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      const updated = { ...mockPaymentMethod, isDefault: true };
      mockStripeServiceInstance.selectDefaultPaymentMethod.mockResolvedValue(updated);

      await setDefaultPaymentMethod(mockReq as Request, mockRes as Response);

      expect(mockStripeServiceInstance.selectDefaultPaymentMethod).toHaveBeenCalledWith(mockReq.user, mockPaymentMethod);
      expect(mockRes.json).toHaveBeenCalledWith(updated);
    });

    it('should throw NotFoundError when payment method not found', async () => {
      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(setDefaultPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow(NotFoundError);
      await expect(setDefaultPaymentMethod(mockReq as Request, mockRes as Response))
        .rejects.toThrow('Payment method not found');
    });

    it('should not change the default when the Stripe update fails unexpectedly', async () => {
      const mockPaymentMethod = {
        id: 'pm1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
      };

      mockReq.params = { paymentMethodId: 'pm1' };
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(mockPaymentMethod as any);
      const error = new Error('Stripe update failed');
      mockStripeServiceInstance.selectDefaultPaymentMethod.mockRejectedValue(error);

      await expect(setDefaultPaymentMethod(mockReq as Request, mockRes as Response)).rejects.toBe(error);

      expect(mockRes.json).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error setting default payment method:', expect.any(Error));
    });
  });

  describe('Stripe errors', () => {
    const stripeError = (type: string, message: string, statusCode?: number) =>
      Object.assign(new Error(message), { type, statusCode });

    it.each([
      ['a declined card as 402 with the reason', stripeError('StripeCardError', 'Your card was declined.', 402), 402, 'Your card was declined.'],
      ['an outage as 503', stripeError('StripeConnectionError', 'socket hang up'), 503, 'not available right now'],
      ['a rate limit as 503', stripeError('StripeRateLimitError', 'Too many requests', 429), 503, 'not available right now'],
      // Passing on 401 would log the customer out because of our own key.
      ['a wrong API key as 503', stripeError('StripeAuthenticationError', 'Invalid API Key provided', 401), 503, 'not available right now'],
    ])('should report %s', async (_name, error, statusCode, message) => {
      mockStripeService.mockImplementation(() => ({
        attachPaymentMethod: jest.fn<() => Promise<never>>().mockRejectedValue(error),
      }) as any);
      mockReq.body = { paymentMethodId: 'pm_123' };

      await expect(addPaymentMethod(mockReq as Request, mockRes as Response)).rejects.toMatchObject({
        statusCode,
        message: expect.stringContaining(message),
      });
      expect(mockRes.json).not.toHaveBeenCalled();
    });
  });
});
