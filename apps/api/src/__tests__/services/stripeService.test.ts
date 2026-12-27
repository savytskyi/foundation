import { jest } from '@jest/globals';
import { StripeService } from '../../services/stripeService';
import type { Prisma, User } from '../../lib/prisma';

// Mock Stripe
jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    customers: {
      create: jest.fn(),
      retrieve: jest.fn(),
      update: jest.fn(),
    },
    setupIntents: {
      create: jest.fn(),
    },
    paymentMethods: {
      attach: jest.fn(),
      retrieve: jest.fn(),
      detach: jest.fn(),
    },
    subscriptions: {
      create: jest.fn(),
      retrieve: jest.fn(),
      update: jest.fn(),
      cancel: jest.fn(),
    },
    webhooks: {
      constructEvent: jest.fn(),
    },
    paymentIntents: {
      create: jest.fn(),
      retrieve: jest.fn(),
    },
    products: {
      create: jest.fn(),
      retrieve: jest.fn(),
      update: jest.fn(),
    },
    prices: {
      create: jest.fn(),
      retrieve: jest.fn(),
      list: jest.fn(),
    },
    invoices: {
      list: jest.fn(),
    },
  }));
});

// Mock database
jest.mock('../../lib/database', () => {
  const database = {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    paymentMethod: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  return { __esModule: true, default: database, stripeDatabase: database };
});

import Stripe from 'stripe';
import prisma from '../../lib/database';

const mockStripe = Stripe as jest.MockedClass<typeof Stripe>;
const mockPrisma = prisma as jest.Mocked<typeof prisma>;

describe('StripeService', () => {
  let stripeService: StripeService;
  let mockStripeInstance: any;
  let consoleWarnSpy: jest.SpyInstance;

  const mockUser: User = {
    id: 'user123',
    email: 'test@example.com',
    name: 'Test User',
    stripeCustomerId: null,
    phoneNumber: null,
    passwordHash: null,
    profilePhotoUrl: null,
    appleId: null,
    googleId: null,
    facebookId: null,
    bio: null,
    birthdate: null,
    emailVerified: false,
    emailVerifiedAt: null,
    isActive: true,
    tokenVersion: 0,
    lastSeenAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';

    mockStripeInstance = {
      customers: {
        create: jest.fn(),
        retrieve: jest.fn(),
        update: jest.fn(),
      },
      setupIntents: {
        create: jest.fn(),
      },
      paymentMethods: {
        attach: jest.fn(),
        retrieve: jest.fn(),
        detach: jest.fn(),
      },
      subscriptions: {
        create: jest.fn(),
        retrieve: jest.fn(),
        update: jest.fn(),
        cancel: jest.fn(),
      },
      webhooks: {
        constructEvent: jest.fn(),
      },
      paymentIntents: {
        create: jest.fn(),
        retrieve: jest.fn(),
      },
      products: {
        create: jest.fn(),
        retrieve: jest.fn(),
        update: jest.fn(),
      },
      prices: {
        create: jest.fn(),
        retrieve: jest.fn(),
        list: jest.fn(),
      },
      invoices: {
        list: jest.fn(),
        listLineItems: jest.fn(),
      },
    };

    mockStripe.mockImplementation(() => mockStripeInstance);
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(
      async (run: (tx: Prisma.TransactionClient) => Promise<unknown>) => run(mockPrisma),
    );
    mockPrisma.paymentMethod.findUnique.mockResolvedValue(null as any);
    mockPrisma.user.findUnique.mockResolvedValue({ ...mockUser, stripeCustomerId: 'cus_123' });
    mockPrisma.$transaction.mockImplementation(async (work: any) => work(mockPrisma));

    stripeService = new StripeService();
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    delete process.env.STRIPE_SECRET_KEY;
  });

  describe('constructor', () => {
    it('should initialize Stripe with correct API version', () => {
      new StripeService();

      expect(mockStripe).toHaveBeenCalledWith('sk_test_123', {
        apiVersion: '2025-04-30.basil',
        timeout: 20_000,
      });
    });

    it('should report whether Stripe is configured', () => {
      expect(stripeService.isConfigured()).toBe(true);

      delete process.env.STRIPE_SECRET_KEY;
      const unconfiguredService = new StripeService();

      expect(unconfiguredService.isConfigured()).toBe(false);
    });

    it('should warn when STRIPE_SECRET_KEY is missing', () => {
      delete process.env.STRIPE_SECRET_KEY;
      mockStripe.mockClear();
      consoleWarnSpy.mockClear();

      new StripeService();

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        'Stripe secret key not configured. Stripe features are disabled.',
      );
      expect(mockStripe).not.toHaveBeenCalled();
    });
  });

  describe('getOrCreateCustomer', () => {
    beforeEach(() => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
    });

    it('should throw when Stripe is not configured', async () => {
      delete process.env.STRIPE_SECRET_KEY;
      const unconfiguredService = new StripeService();

      await expect(unconfiguredService.getOrCreateCustomer(mockUser))
        .rejects.toMatchObject({ name: 'NotConfiguredError', statusCode: 503 });
    });

    it('should return existing customer ID if valid', async () => {
      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });

      const customerId = await stripeService.getOrCreateCustomer(userWithCustomer);

      expect(mockStripeInstance.customers.retrieve).toHaveBeenCalledWith('cus_123');
      expect(customerId).toBe('cus_123');
      expect(mockStripeInstance.customers.create).not.toHaveBeenCalled();
    });

    it('should create new customer when user has no customer ID', async () => {
      const newCustomer = { id: 'cus_new123' };
      mockStripeInstance.customers.create.mockResolvedValue(newCustomer);
      mockPrisma.user.update.mockResolvedValue(mockUser as any);

      const customerId = await stripeService.getOrCreateCustomer(mockUser);

      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith({
        email: 'test@example.com',
        name: 'Test User',
        metadata: {
          userId: 'user123',
        },
      }, { idempotencyKey: 'stripe_customer:user123', maxNetworkRetries: 0 });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { stripeCustomerId: 'cus_new123' },
      });
      expect(customerId).toBe('cus_new123');
    });

    it('should create customer with an idempotency key when provided', async () => {
      const newCustomer = { id: 'cus_idempotent' };
      mockStripeInstance.customers.create.mockResolvedValue(newCustomer);
      mockPrisma.user.update.mockResolvedValue(mockUser as any);

      const customerId = await stripeService.getOrCreateCustomer(
        mockUser,
        'stripe_customer:user123',
      );

      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith({
        email: 'test@example.com',
        name: 'Test User',
        metadata: {
          userId: 'user123',
        },
      }, {
        idempotencyKey: 'stripe_customer:user123',
        maxNetworkRetries: 0,
      });
      expect(customerId).toBe('cus_idempotent');
    });

    it('should create new customer when existing customer ID is invalid', async () => {
      const userWithInvalidCustomer = { ...mockUser, stripeCustomerId: 'cus_invalid' };
      mockPrisma.user.findUnique.mockResolvedValue(userWithInvalidCustomer);
      mockStripeInstance.customers.retrieve.mockRejectedValue(
        Object.assign(new Error('No such customer: cus_invalid'), { code: 'resource_missing', statusCode: 404 }),
      );

      const newCustomer = { id: 'cus_new456' };
      mockStripeInstance.customers.create.mockResolvedValue(newCustomer);
      mockPrisma.user.update.mockResolvedValue(mockUser as any);

      const customerId = await stripeService.getOrCreateCustomer(userWithInvalidCustomer);

      expect(consoleWarnSpy).toHaveBeenCalledWith('Stripe customer cus_invalid not found, creating new one');
      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith(expect.any(Object), {
        idempotencyKey: 'stripe_customer:user123:replace:cus_invalid', maxNetworkRetries: 0,
      });
      expect(customerId).toBe('cus_new456');
    });

    it('should replace a customer that was deleted at Stripe', async () => {
      const current = { ...mockUser, stripeCustomerId: 'cus_deleted' };
      mockPrisma.user.findUnique.mockResolvedValue(current);
      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_deleted', deleted: true });
      mockStripeInstance.customers.create.mockResolvedValue({ id: 'cus_new456' });

      const customerId = await stripeService.getOrCreateCustomer(current);

      expect(customerId).toBe('cus_new456');
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: { stripeCustomerId: 'cus_new456' },
      });
    });

    it('should keep the existing customer when Stripe is down', async () => {
      const outage = Object.assign(new Error('Service unavailable'), { type: 'StripeAPIError', statusCode: 503 });
      mockStripeInstance.customers.retrieve.mockRejectedValue(outage);

      await expect(
        stripeService.getOrCreateCustomer({ ...mockUser, stripeCustomerId: 'cus_123' }),
      ).rejects.toBe(outage);

      expect(mockStripeInstance.customers.create).not.toHaveBeenCalled();
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should handle user with no email', async () => {
      const userWithoutEmail = { ...mockUser, email: null };
      mockPrisma.user.findUnique.mockResolvedValue(userWithoutEmail);
      const newCustomer = { id: 'cus_noemail' };
      mockStripeInstance.customers.create.mockResolvedValue(newCustomer);
      mockPrisma.user.update.mockResolvedValue(userWithoutEmail as any);

      await stripeService.getOrCreateCustomer(userWithoutEmail);

      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith({
        email: undefined,
        name: 'Test User',
        metadata: {
          userId: 'user123',
        },
      }, { idempotencyKey: 'stripe_customer:user123', maxNetworkRetries: 0 });
    });
  });

  describe('listInvoices', () => {
    it('should return invoice summaries for a Stripe customer', async () => {
      mockStripeInstance.invoices.list.mockResolvedValue({
        data: [
          {
            id: 'in_123',
            number: 'INV-0001',
            status: 'paid',
            currency: 'usd',
            total: 999,
            amount_paid: 999,
            created: 1705276800,
          hosted_invoice_url: 'https://stripe.test/invoices/in_123',
          invoice_pdf: 'https://stripe.test/invoices/in_123.pdf',
          },
          {
            id: 'in_456',
            number: null,
            status: 'open',
            currency: 'eur',
            total: 499,
            amount_paid: 0,
            created: 1705363200,
          },
        ],
      });

      await expect(stripeService.listInvoices('cus_123')).resolves.toEqual([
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
        {
          id: 'in_456',
          number: null,
          status: 'open',
          currency: 'EUR',
          totalCents: 499,
          amountPaidCents: 0,
          createdAt: '2024-01-16T00:00:00.000Z',
          hostedInvoiceUrl: null,
          invoicePdfUrl: null,
        },
      ]);
      expect(mockStripeInstance.invoices.list).toHaveBeenCalledWith({
        customer: 'cus_123',
        limit: 24,
      });
    });

    it('should return an empty array when Stripe customer no longer exists', async () => {
      mockStripeInstance.invoices.list.mockRejectedValue({
        code: 'resource_missing',
      });

      await expect(stripeService.listInvoices('cus_missing')).resolves.toEqual([]);
    });

    it('should rethrow non-recoverable Stripe invoice errors', async () => {
      mockStripeInstance.invoices.list.mockRejectedValue(new Error('Stripe timeout'));

      await expect(stripeService.listInvoices('cus_123')).rejects.toThrow('Stripe timeout');
    });
  });

  describe('createSetupIntent', () => {
    it('should create setup intent for customer', async () => {
      const setupIntent = {
        id: 'seti_123',
        client_secret: 'seti_123_secret',
        customer: 'cus_123',
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.setupIntents.create.mockResolvedValue(setupIntent);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.createSetupIntent(userWithCustomer);

      expect(mockStripeInstance.setupIntents.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        payment_method_types: ['card'],
        usage: 'off_session',
      });
      expect(result).toEqual(setupIntent);
    });

    it('should create customer and setup intent for new user', async () => {
      const newCustomer = { id: 'cus_new' };
      const setupIntent = {
        id: 'seti_456',
        client_secret: 'seti_456_secret',
        customer: 'cus_new',
      };

      mockStripeInstance.customers.create.mockResolvedValue(newCustomer);
      mockStripeInstance.setupIntents.create.mockResolvedValue(setupIntent);
      mockPrisma.user.update.mockResolvedValue(mockUser as any);
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await stripeService.createSetupIntent(mockUser);

      expect(result).toEqual(setupIntent);
    });
  });

  describe('attachPaymentMethod', () => {
    it('should attach payment method and save to database', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: {
          last4: '4242',
          exp_month: 12,
          exp_year: 2025,
          brand: 'visa',
        },
      };

      const dbPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'CARD',
        last4: '4242',
        brand: 'visa',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_123', false);

      expect(mockStripeInstance.paymentMethods.attach).toHaveBeenCalledWith('pm_123', {
        customer: 'cus_123',
      });
      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith({
        where: { stripePaymentMethodId: 'pm_123' },
        create: {
          userId: 'user123',
          type: 'CARD',
          provider: 'stripe',
          stripePaymentMethodId: 'pm_123',
          last4: '4242',
          expMonth: 12,
          expYear: 2025,
          brand: 'visa',
          isDefault: false,
        },
        update: {
          type: 'CARD',
          provider: 'stripe',
          last4: '4242',
          expMonth: 12,
          expYear: 2025,
          brand: 'visa',
        },
      });
      expect(result).toEqual(dbPaymentMethod);
    });

    it('should accept expanded Stripe customer objects on attached payment methods', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: { id: 'cus_123' },
        card: {
          last4: '4242',
          exp_month: 12,
          exp_year: 2025,
          brand: 'visa',
        },
      };

      const dbPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'CARD',
        last4: '4242',
        brand: 'visa',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_123', false);

      expect(result).toEqual(dbPaymentMethod);
    });

    it('should default makeDefault to false when not provided', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: {
          last4: '4242',
          exp_month: 12,
          exp_year: 2025,
          brand: 'visa',
        },
      };

      const dbPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        type: 'CARD',
        last4: '4242',
        brand: 'visa',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      await stripeService.attachPaymentMethod(userWithCustomer, 'pm_123');

      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          isDefault: false,
        }),
      }));
      expect(mockPrisma.paymentMethod.updateMany).not.toHaveBeenCalled();
    });

    it('should set payment method as default when requested', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      const createdPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        isDefault: false,
      };

      const dbPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        isDefault: true,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockStripeInstance.customers.update.mockResolvedValue(undefined);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(createdPaymentMethod as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(createdPaymentMethod as any);
      mockPrisma.paymentMethod.updateMany.mockResolvedValue({ count: 2 });
      mockPrisma.paymentMethod.update.mockResolvedValue(dbPaymentMethod as any);
      mockPrisma.paymentMethod.findUniqueOrThrow.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_123', true);

      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          isDefault: false,
        }),
      }));
      expect(mockStripeInstance.customers.update).toHaveBeenCalledWith('cus_123', {
        invoice_settings: {
          default_payment_method: 'pm_123',
        },
      }, { maxNetworkRetries: 0 });
      expect(mockPrisma.paymentMethod.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user123',
          isDefault: true,
          id: { not: 'db_pm_1' },
        },
        data: { isDefault: false },
      });
      expect(mockPrisma.paymentMethod.update).toHaveBeenCalledWith({
        where: { id: 'db_pm_1', userId: 'user123' },
        data: { isDefault: true },
      });
      expect(result).toEqual(dbPaymentMethod);
    });

    it('should not mark the database payment method default when Stripe default update fails', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      const createdPaymentMethod = {
        id: 'db_pm_1',
        userId: 'user123',
        stripePaymentMethodId: 'pm_123',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockStripeInstance.customers.update.mockRejectedValue(new Error('Stripe default failed'));
      mockPrisma.paymentMethod.upsert.mockResolvedValue(createdPaymentMethod as any);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(createdPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_123', true),
      ).rejects.toThrow('Stripe default failed');
      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          isDefault: false,
        }),
      }));
      expect(mockPrisma.paymentMethod.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.paymentMethod.update).not.toHaveBeenCalled();
    });

    it('should allow already attached methods only when owned by the customer', async () => {
      const paymentMethod = {
        id: 'pm_bank',
        type: 'bank_account',
        customer: 'cus_123',
      };

      const dbPaymentMethod = {
        id: 'db_pm_bank',
        userId: 'user123',
        stripePaymentMethodId: 'pm_bank',
        type: 'BANK_ACCOUNT',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockRejectedValue({
        code: 'resource_already_exists',
        message: 'Payment method already exists',
      });
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_bank', false);

      expect(mockStripeInstance.paymentMethods.attach).toHaveBeenCalledWith('pm_bank', {
        customer: 'cus_123',
      });
      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          type: 'BANK_ACCOUNT',
        }),
        update: expect.objectContaining({
          type: 'BANK_ACCOUNT',
        }),
      }));
      expect(result).toEqual(dbPaymentMethod);
    });

    it('should handle already-attached Stripe errors returned as strings', async () => {
      const paymentMethod = {
        id: 'pm_string',
        type: 'card',
        customer: 'cus_123',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };
      const dbPaymentMethod = {
        id: 'db_pm_string',
        userId: 'user123',
        stripePaymentMethodId: 'pm_string',
        type: 'CARD',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockRejectedValue(
        'The payment method has already been attached to a customer.',
      );
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_string', false);

      expect(result).toEqual(dbPaymentMethod);
      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalled();
    });

    it('should reject already attached payment methods owned by another customer', async () => {
      const paymentMethod = {
        id: 'pm_foreign',
        type: 'card',
        customer: 'cus_other',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockRejectedValue(
        new Error('The payment method has already been attached to a customer.'),
      );
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_foreign'),
      ).rejects.toThrow('Payment method is attached to a different Stripe customer');
      expect(mockPrisma.paymentMethod.upsert).not.toHaveBeenCalled();
    });

    it('should reject payment methods already saved for another local user', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.findUnique.mockResolvedValue({
        id: 'db_pm_other',
        userId: 'other_user',
      } as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_123'),
      ).rejects.toThrow('Payment method is already saved for a different user');
      expect(mockPrisma.paymentMethod.upsert).not.toHaveBeenCalled();
    });

    it('should reject when an upsert returns a payment method owned by another user', async () => {
      const paymentMethod = {
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.findUnique.mockResolvedValue(null as any);
      mockPrisma.paymentMethod.upsert.mockResolvedValue({
        id: 'db_pm_other',
        userId: 'other_user',
      } as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_123'),
      ).rejects.toThrow('Payment method is already saved for a different user');
    });


    it('should reject retrieved payment methods that are not attached to the customer', async () => {
      const paymentMethod = {
        id: 'pm_unattached',
        type: 'card',
        customer: null,
        card: { last4: '4242', exp_month: 12, exp_year: 2025, brand: 'visa' },
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_unattached'),
      ).rejects.toThrow('Payment method is not attached to the Stripe customer');
      expect(mockPrisma.paymentMethod.upsert).not.toHaveBeenCalled();
    });

    it('should rethrow when attach fails for unexpected reasons', async () => {
      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockRejectedValue(new Error('attach failed'));

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      await expect(
        stripeService.attachPaymentMethod(userWithCustomer, 'pm_123')
      ).rejects.toThrow('attach failed');
    });

    it('should map unknown payment method types to CARD', async () => {
      const paymentMethod = {
        id: 'pm_unknown',
        type: 'crypto' as Stripe.PaymentMethod.Type,
        customer: 'cus_123',
      };

      const dbPaymentMethod = {
        id: 'db_pm_unknown',
        userId: 'user123',
        stripePaymentMethodId: 'pm_unknown',
        type: 'CARD',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_unknown');

      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          type: 'CARD',
        }),
        update: expect.objectContaining({
          type: 'CARD',
        }),
      }));
      expect(result).toEqual(dbPaymentMethod);
    });

    it('should map us bank account types to BANK_ACCOUNT', async () => {
      const paymentMethod = {
        id: 'pm_us_bank',
        type: 'us_bank_account',
        customer: 'cus_123',
      };

      const dbPaymentMethod = {
        id: 'db_pm_us_bank',
        userId: 'user123',
        stripePaymentMethodId: 'pm_us_bank',
        type: 'BANK_ACCOUNT',
        isDefault: false,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.attach.mockResolvedValue(undefined);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue(paymentMethod);
      mockPrisma.paymentMethod.upsert.mockResolvedValue(dbPaymentMethod as any);

      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };
      const result = await stripeService.attachPaymentMethod(userWithCustomer, 'pm_us_bank');

      expect(mockPrisma.paymentMethod.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: expect.objectContaining({
          type: 'BANK_ACCOUNT',
        }),
        update: expect.objectContaining({
          type: 'BANK_ACCOUNT',
        }),
      }));
      expect(result).toEqual(dbPaymentMethod);
    });
  });

  describe('detachPaymentMethod', () => {
    it('should detach payment method from Stripe', async () => {
      mockStripeInstance.paymentMethods.detach.mockResolvedValue(undefined);

      await stripeService.detachPaymentMethod('pm_123');

      expect(mockStripeInstance.paymentMethods.detach).toHaveBeenCalledWith('pm_123');
    });

    it('accepts a failed detach when Stripe confirms the method is already detached', async () => {
      mockStripeInstance.paymentMethods.detach.mockRejectedValue(new Error('Connection interrupted'));
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({ id: 'pm_123', customer: null });

      await expect(stripeService.detachPaymentMethod('pm_123')).resolves.toBeUndefined();
      expect(mockStripeInstance.paymentMethods.retrieve).toHaveBeenCalledWith('pm_123');
    });

    it('propagates the detach failure when the method is still attached', async () => {
      const failure = new Error('Connection interrupted');
      mockStripeInstance.paymentMethods.detach.mockRejectedValue(failure);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({ id: 'pm_123', customer: 'cus_123' });

      await expect(stripeService.detachPaymentMethod('pm_123')).rejects.toBe(failure);
    });

    it('accepts a missing method when Stripe also fails to retrieve it', async () => {
      const missing = Object.assign(new Error('No such payment method'), { code: 'resource_missing' });
      mockStripeInstance.paymentMethods.detach.mockRejectedValue(missing);
      mockStripeInstance.paymentMethods.retrieve.mockRejectedValue(missing);

      await expect(stripeService.detachPaymentMethod('pm_123')).resolves.toBeUndefined();
    });
  });

  describe('setDefaultPaymentMethod', () => {
    it('should update Stripe customer default payment method', async () => {
      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_123',
        customer: 'cus_123',
      });
      mockStripeInstance.customers.update.mockResolvedValue(undefined);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);

      await stripeService.setDefaultPaymentMethod(userWithCustomer, 'pm_123');

      expect(mockPrisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user123',
          stripePaymentMethodId: 'pm_123',
        },
        select: { id: true },
      });
      expect(mockStripeInstance.paymentMethods.retrieve).toHaveBeenCalledWith('pm_123');

      expect(mockStripeInstance.customers.update).toHaveBeenCalledWith('cus_123', {
        invoice_settings: {
          default_payment_method: 'pm_123',
        },
      }, { maxNetworkRetries: 0 });
    });

    it('should reject default payment methods not attached to the Stripe customer', async () => {
      const userWithCustomer = { ...mockUser, stripeCustomerId: 'cus_123' };

      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_detached',
        customer: null,
      });

      await expect(
        stripeService.setDefaultPaymentMethod(userWithCustomer, 'pm_detached'),
      ).rejects.toThrow('Payment method is not attached to the Stripe customer');

      expect(mockStripeInstance.customers.update).not.toHaveBeenCalled();
    });

    it('does not change the default if the user loses access to the method before the locked write', async () => {
      const user = { ...mockUser, stripeCustomerId: 'cus_123' };
      mockStripeInstance.customers.retrieve.mockResolvedValue({ id: 'cus_123' });
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({ id: 'pm_123', customer: 'cus_123' });
      mockPrisma.paymentMethod.findFirst
        .mockResolvedValueOnce({ id: 'db_pm_1' } as any)
        .mockResolvedValueOnce(null);

      await expect(stripeService.setDefaultPaymentMethod(user, 'pm_123'))
        .rejects.toThrow('Payment method not found for user');
      expect(mockStripeInstance.customers.update).not.toHaveBeenCalled();
      expect(mockPrisma.paymentMethod.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('reconcileDefaultPaymentMethod', () => {
    const user = { ...mockUser, stripeCustomerId: 'cus_123', paymentDefaultRevision: 0 };

    beforeEach(() => {
      mockPrisma.$queryRaw.mockResolvedValue([{ id: user.id }]);
      mockPrisma.user.findUnique.mockResolvedValue(user);
    });

    it('projects an expanded Stripe default onto the matching payment method owned by the user', async () => {
      mockStripeInstance.customers.retrieve.mockResolvedValue({
        id: 'cus_123',
        invoice_settings: { default_payment_method: { id: 'pm_current' } },
      });
      mockPrisma.paymentMethod.findFirst.mockResolvedValueOnce({ id: 'db_current' } as any);

      await stripeService.reconcileDefaultPaymentMethod(user);

      expect(mockPrisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: { userId: user.id, stripePaymentMethodId: 'pm_current' }, select: { id: true },
      });
      expect(mockPrisma.paymentMethod.updateMany).toHaveBeenCalledWith({
        where: { userId: user.id, isDefault: true, id: { not: 'db_current' } },
        data: { isDefault: false },
      });
      expect(mockPrisma.paymentMethod.update).toHaveBeenCalledWith({
        where: { userId: user.id, id: 'db_current' }, data: { isDefault: true },
      });
    });

    it('clears only Stripe defaults when the Stripe customer no longer exists', async () => {
      mockStripeInstance.customers.retrieve.mockRejectedValue({ code: 'resource_missing' });

      await stripeService.reconcileDefaultPaymentMethod(user);

      expect(mockPrisma.paymentMethod.updateMany).toHaveBeenCalledWith({
        where: { userId: user.id, isDefault: true, stripePaymentMethodId: { not: null } },
        data: { isDefault: false },
      });
      expect(mockPrisma.paymentMethod.update).not.toHaveBeenCalled();
    });

    it('keeps the existing default when the Stripe customer read fails transiently', async () => {
      const failure = new Error('Stripe unavailable');
      mockStripeInstance.customers.retrieve.mockRejectedValue(failure);

      await expect(stripeService.reconcileDefaultPaymentMethod(user)).rejects.toBe(failure);
      expect(mockPrisma.paymentMethod.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.paymentMethod.update).not.toHaveBeenCalled();
    });
  });

  describe('createSubscription', () => {
    it('should create subscription with payment method', async () => {
      const subscription = {
        id: 'sub_123',
        customer: 'cus_123',
        status: 'active',
      };

      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_123',
        customer: 'cus_123',
      });
      mockStripeInstance.customers.update.mockResolvedValue(undefined);
      mockStripeInstance.subscriptions.create.mockResolvedValue(subscription);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);

      const result = await stripeService.createSubscription(
        'cus_123',
        'price_123',
        'pm_123',
        { userId: 'user123' },
      );

      expect(mockPrisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user123',
          stripePaymentMethodId: 'pm_123',
        },
        select: { id: true },
      });
      expect(mockStripeInstance.paymentMethods.retrieve).toHaveBeenCalledWith('pm_123');
      expect(mockStripeInstance.customers.update).toHaveBeenCalledWith('cus_123', {
        invoice_settings: {
          default_payment_method: 'pm_123',
        },
      }, { maxNetworkRetries: 0 });
      expect(mockStripeInstance.subscriptions.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        items: [{ price: 'price_123' }],
        payment_behavior: 'default_incomplete',
        default_payment_method: 'pm_123',
        payment_settings: {
          save_default_payment_method: 'on_subscription',
        },
        expand: ['latest_invoice.payments', 'latest_invoice.confirmation_secret'],
      });
      expect(result).toEqual(subscription);
    });

    it('should create subscription with metadata and idempotency key', async () => {
      const subscription = {
        id: 'sub_idempotent',
        customer: 'cus_123',
        status: 'incomplete',
      };

      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_123',
        customer: 'cus_123',
      });
      mockStripeInstance.customers.update.mockResolvedValue(undefined);
      mockStripeInstance.subscriptions.create.mockResolvedValue(subscription);
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);

      const result = await stripeService.createSubscription(
        'cus_123',
        'price_123',
        'pm_123',
        {
          userId: 'user123',
          idempotencyKey: 'stripe_subscription_request:req_123',
          metadata: {
            userId: 'user123',
            planId: 'plan123',
            requestId: 'request_123',
          },
        },
      );

      expect(mockStripeInstance.subscriptions.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        items: [{ price: 'price_123' }],
        payment_behavior: 'default_incomplete',
        default_payment_method: 'pm_123',
        payment_settings: {
          save_default_payment_method: 'on_subscription',
        },
        metadata: {
          userId: 'user123',
          planId: 'plan123',
          requestId: 'request_123',
        },
        expand: ['latest_invoice.payments', 'latest_invoice.confirmation_secret'],
      }, {
        idempotencyKey: 'stripe_subscription_request:req_123',
      });
      expect(result).toEqual(subscription);
    });

    it('should reject subscription payment methods not saved for the user', async () => {
      mockPrisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(
        stripeService.createSubscription('cus_123', 'price_123', 'pm_foreign', {
          userId: 'user123',
        }),
      ).rejects.toThrow('Payment method not found for user');

      expect(mockStripeInstance.paymentMethods.retrieve).not.toHaveBeenCalled();
      expect(mockStripeInstance.customers.update).not.toHaveBeenCalled();
      expect(mockStripeInstance.subscriptions.create).not.toHaveBeenCalled();
    });

    it('should reject subscription payment methods attached to another Stripe customer', async () => {
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_foreign',
        customer: 'cus_other',
      });

      await expect(
        stripeService.createSubscription('cus_123', 'price_123', 'pm_foreign', {
          userId: 'user123',
        }),
      ).rejects.toThrow('Payment method is attached to a different Stripe customer');

      expect(mockStripeInstance.customers.update).not.toHaveBeenCalled();
      expect(mockStripeInstance.subscriptions.create).not.toHaveBeenCalled();
    });

    it('should reject subscription payment methods detached in Stripe', async () => {
      mockPrisma.paymentMethod.findFirst.mockResolvedValue({ id: 'db_pm_1' } as any);
      mockStripeInstance.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_detached',
        customer: null,
      });

      await expect(
        stripeService.createSubscription('cus_123', 'price_123', 'pm_detached', {
          userId: 'user123',
        }),
      ).rejects.toThrow('Payment method is not attached to the Stripe customer');

      expect(mockStripeInstance.customers.update).not.toHaveBeenCalled();
      expect(mockStripeInstance.subscriptions.create).not.toHaveBeenCalled();
    });

    it('should retrieve subscription with expanded invoice payment state', async () => {
      const subscription = {
        id: 'sub_123',
        status: 'incomplete',
      };

      mockStripeInstance.subscriptions.retrieve.mockResolvedValue(subscription);

      const result = await stripeService.retrieveSubscription('sub_123');

      expect(mockStripeInstance.subscriptions.retrieve).toHaveBeenCalledWith(
        'sub_123',
        {
          expand: ['latest_invoice.payments', 'latest_invoice.confirmation_secret'],
        },
      );
      expect(result).toEqual(subscription);
    });
  });

  describe('findCurrentPaidInvoiceId', () => {
    const subscriptionItem = { id: 'si_current', current_period_start: 100, current_period_end: 200 };
    const fundedLine = {
      parent: { subscription_item_details: { subscription_item: 'si_current', proration: false } },
      period: { start: 100, end: 200 },
    };
    const prorationLine = {
      ...fundedLine,
      parent: { subscription_item_details: { subscription_item: 'si_current', proration: true } },
    };
    const previousPeriod = { ...fundedLine, period: { start: 50, end: 100 } };

    function subscriptionWithInvoice(latestInvoice: unknown) {
      return {
        id: 'sub_123',
        items: { data: [subscriptionItem] },
        latest_invoice: latestInvoice,
      } as Parameters<StripeService['findCurrentPaidInvoiceId']>[0];
    }

    it('uses the latest paid invoice when its line funds the current period', async () => {
      const subscription = subscriptionWithInvoice({
        id: 'in_latest',
        status: 'paid',
        lines: { data: [fundedLine] },
      });

      await expect(stripeService.findCurrentPaidInvoiceId(subscription)).resolves.toBe('in_latest');
      expect(mockStripeInstance.invoices.list).not.toHaveBeenCalled();
    });

    it('skips paid prorations and finds the funded period on a later page of invoice lines', async () => {
      const subscription = subscriptionWithInvoice({
        id: 'in_proration',
        status: 'paid',
        lines: { data: [prorationLine] },
      });
      mockStripeInstance.invoices.list.mockReturnValue((async function* () {
        yield { id: 'in_previous', lines: { data: [previousPeriod], has_more: false } };
        yield { id: 'in_current', lines: { data: [prorationLine], has_more: true } };
      })());
      mockStripeInstance.invoices.listLineItems.mockReturnValue((async function* () {
        yield prorationLine;
        yield fundedLine;
      })());

      await expect(stripeService.findCurrentPaidInvoiceId(subscription)).resolves.toBe('in_current');
      expect(mockStripeInstance.invoices.list).toHaveBeenCalledWith({
        subscription: 'sub_123', status: 'paid', limit: 100,
      });
      expect(mockStripeInstance.invoices.listLineItems).toHaveBeenCalledWith('in_current', { limit: 100 });
    });

    it('returns no invoice when the current invoice is unpaid and paid lines fund a different item or period', async () => {
      const subscription = subscriptionWithInvoice({
        id: 'in_open',
        status: 'open',
        lines: { data: [fundedLine] },
      });
      const differentItem = {
        ...fundedLine,
        parent: { subscription_item_details: { subscription_item: 'si_other', proration: false } },
      };
      const differentEndDate = { ...fundedLine, period: { start: 100, end: 150 } };
      mockStripeInstance.invoices.list.mockReturnValue((async function* () {
        yield { id: 'in_other', lines: { data: [differentItem, differentEndDate], has_more: false } };
      })());

      await expect(stripeService.findCurrentPaidInvoiceId(subscription)).resolves.toBeNull();
    });

    it('finds the paid invoice in the listing when the latest invoice was not expanded', async () => {
      const subscription = subscriptionWithInvoice('in_current');
      mockStripeInstance.invoices.list.mockReturnValue((async function* () {
        yield { id: 'in_current', lines: { data: [fundedLine], has_more: false } };
      })());

      await expect(stripeService.findCurrentPaidInvoiceId(subscription)).resolves.toBe('in_current');
      expect(mockStripeInstance.invoices.listLineItems).not.toHaveBeenCalled();
    });
  });

  describe('cancelSubscription', () => {
    it('should cancel subscription at period end', async () => {
      const canceledSubscription = {
        id: 'sub_123',
        cancel_at_period_end: true,
        status: 'active',
      };

      mockStripeInstance.subscriptions.update.mockResolvedValue(canceledSubscription);

      const result = await stripeService.cancelSubscription('sub_123');

      expect(mockStripeInstance.subscriptions.update).toHaveBeenCalledWith('sub_123', {
        cancel_at_period_end: true,
      });
      expect(result).toEqual(canceledSubscription);
    });

    it('should cancel subscription immediately', async () => {
      const canceledSubscription = {
        id: 'sub_123',
        status: 'canceled',
      };

      mockStripeInstance.subscriptions.cancel.mockResolvedValue(canceledSubscription);

      const result = await stripeService.cancelSubscriptionImmediately('sub_123');

      expect(mockStripeInstance.subscriptions.cancel).toHaveBeenCalledWith('sub_123');
      expect(result).toEqual(canceledSubscription);
    });

    it.each(['canceled', 'incomplete_expired'])('accepts an immediate cancellation retry for an already %s subscription', async (status) => {
      const ended = { id: 'sub_123', status };
      mockStripeInstance.subscriptions.cancel.mockRejectedValue(new Error('Subscription already ended'));
      mockStripeInstance.subscriptions.retrieve.mockResolvedValue(ended);

      await expect(stripeService.cancelSubscriptionImmediately('sub_123')).resolves.toEqual(ended);
      expect(mockStripeInstance.subscriptions.retrieve).toHaveBeenCalledWith('sub_123');
    });

    it('treats a missing subscription as already canceled', async () => {
      const missing = Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
      mockStripeInstance.subscriptions.cancel.mockRejectedValue(missing);
      mockStripeInstance.subscriptions.retrieve.mockRejectedValue(missing);

      await expect(stripeService.cancelSubscriptionImmediately('sub_123')).resolves.toBeNull();
    });

    it('propagates a cancellation failure when the subscription is still active', async () => {
      const failure = new Error('Connection interrupted');
      mockStripeInstance.subscriptions.cancel.mockRejectedValue(failure);
      mockStripeInstance.subscriptions.retrieve.mockResolvedValue({ id: 'sub_123', status: 'active' });

      await expect(stripeService.cancelSubscriptionImmediately('sub_123')).rejects.toBe(failure);
    });

    it('propagates a cancellation failure when the follow-up read also fails', async () => {
      const failure = new Error('Connection interrupted');
      mockStripeInstance.subscriptions.cancel.mockRejectedValue(failure);
      mockStripeInstance.subscriptions.retrieve.mockRejectedValue(new Error('Stripe unavailable'));

      await expect(stripeService.cancelSubscriptionImmediately('sub_123')).rejects.toBe(failure);
    });

    it('should reactivate a subscription before period end', async () => {
      const reactivatedSubscription = {
        id: 'sub_123',
        cancel_at_period_end: false,
        status: 'active',
      };

      mockStripeInstance.subscriptions.update.mockResolvedValue(reactivatedSubscription);

      const result = await stripeService.reactivateSubscription('sub_123');

      expect(mockStripeInstance.subscriptions.update).toHaveBeenCalledWith('sub_123', {
        cancel_at_period_end: false,
      });
      expect(result).toEqual(reactivatedSubscription);
    });
  });

  describe('constructWebhookEvent', () => {
    it('should construct webhook event', async () => {
      const mockEvent = { id: 'evt_123', type: 'payment_intent.succeeded' };
      mockStripeInstance.webhooks.constructEvent.mockReturnValue(mockEvent);

      const result = await stripeService.constructWebhookEvent(
        'payload',
        'signature',
        'webhook_secret'
      );

      expect(mockStripeInstance.webhooks.constructEvent).toHaveBeenCalledWith(
        'payload',
        'signature',
        'webhook_secret'
      );
      expect(result).toEqual(mockEvent);
    });
  });

  describe('createPaymentIntent', () => {
    it('should create payment intent with default currency', async () => {
      const paymentIntent = {
        id: 'pi_123',
        amount: 1000,
        currency: 'usd',
        customer: 'cus_123',
      };

      mockStripeInstance.paymentIntents.create.mockResolvedValue(paymentIntent);

      const result = await stripeService.createPaymentIntent('cus_123', 1000);

      expect(mockStripeInstance.paymentIntents.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        amount: 1000,
        currency: 'usd',
        description: undefined,
        payment_method_types: ['card'],
        confirmation_method: 'automatic',
      });
      expect(result).toEqual(paymentIntent);
    });

    it('should create payment intent with custom currency and description', async () => {
      const paymentIntent = {
        id: 'pi_456',
        amount: 2000,
        currency: 'eur',
        customer: 'cus_123',
      };

      mockStripeInstance.paymentIntents.create.mockResolvedValue(paymentIntent);

      const result = await stripeService.createPaymentIntent(
        'cus_123',
        2000,
        'EUR',
        'Test purchase'
      );

      expect(mockStripeInstance.paymentIntents.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        amount: 2000,
        currency: 'eur',
        description: 'Test purchase',
        payment_method_types: ['card'],
        confirmation_method: 'automatic',
      });
      expect(result).toEqual(paymentIntent);
    });

    it('should confirm payment intent when payment method is provided', async () => {
      const paymentIntent = {
        id: 'pi_789',
        amount: 3000,
        currency: 'usd',
        customer: 'cus_123',
      };

      mockStripeInstance.paymentIntents.create.mockResolvedValue(paymentIntent);

      const result = await stripeService.createPaymentIntent(
        'cus_123',
        3000,
        'USD',
        'Test purchase',
        'pm_123'
      );

      expect(mockStripeInstance.paymentIntents.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        amount: 3000,
        currency: 'usd',
        description: 'Test purchase',
        payment_method_types: ['card'],
        confirmation_method: 'automatic',
        payment_method: 'pm_123',
        confirm: true,
        use_stripe_sdk: true,
      });
      expect(result).toEqual(paymentIntent);
    });

    it('should create payment intent with metadata and idempotency key', async () => {
      const paymentIntent = {
        id: 'pi_idempotent',
        amount: 3000,
        currency: 'usd',
        customer: 'cus_123',
      };

      mockStripeInstance.paymentIntents.create.mockResolvedValue(paymentIntent);

      const result = await stripeService.createPaymentIntent(
        'cus_123',
        3000,
        'USD',
        'Test purchase',
        'pm_123',
        {
          idempotencyKey: 'one_time_purchase:purchase123',
          metadata: { purchaseId: 'purchase123' },
        },
      );

      expect(mockStripeInstance.paymentIntents.create).toHaveBeenCalledWith({
        customer: 'cus_123',
        amount: 3000,
        currency: 'usd',
        description: 'Test purchase',
        payment_method_types: ['card'],
        confirmation_method: 'automatic',
        metadata: { purchaseId: 'purchase123' },
        payment_method: 'pm_123',
        confirm: true,
        use_stripe_sdk: true,
      }, {
        idempotencyKey: 'one_time_purchase:purchase123',
      });
      expect(result).toEqual(paymentIntent);
    });
  });

  describe('retrievePaymentIntent', () => {
    it('should retrieve payment intent by ID', async () => {
      const paymentIntent = {
        id: 'pi_123',
        status: 'succeeded',
      };

      mockStripeInstance.paymentIntents.retrieve.mockResolvedValue(paymentIntent);

      const result = await stripeService.retrievePaymentIntent('pi_123');

      expect(mockStripeInstance.paymentIntents.retrieve).toHaveBeenCalledWith('pi_123');
      expect(result).toEqual(paymentIntent);
    });
  });

  describe('ensureProduct', () => {
    it('should reuse and update an existing product', async () => {
      const product = {
        id: 'prod_existing',
        name: 'Credits',
      };

      mockStripeInstance.products.retrieve.mockResolvedValue(product);
      mockStripeInstance.products.update.mockResolvedValue(product);

      const result = await stripeService.ensureProduct({
        currentId: 'prod_existing',
        desiredId: 'credits',
        name: 'Credits',
        description: '10 Credits',
        type: 'good',
        metadata: {
          appProductId: 'credits',
        },
      });

      expect(mockStripeInstance.products.retrieve).toHaveBeenCalledWith('prod_existing');
      expect(mockStripeInstance.products.update).toHaveBeenCalledWith('prod_existing', {
        active: true,
        name: 'Credits',
        description: '10 Credits',
        metadata: {
          appProductId: 'credits',
        },
      });
      expect(mockStripeInstance.products.create).not.toHaveBeenCalled();
      expect(result).toEqual(product);
    });

    it('should update an existing product without a description', async () => {
      const product = {
        id: 'prod_existing',
        name: 'Credits',
      };

      mockStripeInstance.products.retrieve.mockResolvedValue(product);
      mockStripeInstance.products.update.mockResolvedValue(product);

      const result = await stripeService.ensureProduct({
        currentId: 'prod_existing',
        desiredId: 'credits',
        name: 'Credits',
        description: null,
        type: 'good',
      });

      expect(mockStripeInstance.products.update).toHaveBeenCalledWith('prod_existing', {
        active: true,
        name: 'Credits',
        description: undefined,
        metadata: undefined,
      });
      expect(result).toEqual(product);
    });

    it('should create a product with the desired Stripe ID when missing', async () => {
      const product = {
        id: 'credits',
        name: 'Credits',
      };

      mockStripeInstance.products.retrieve.mockRejectedValue({ code: 'resource_missing' });
      mockStripeInstance.products.create.mockResolvedValue(product);

      const result = await stripeService.ensureProduct({
        desiredId: 'credits',
        name: 'Credits',
        description: '10 Credits',
        type: 'good',
        metadata: {
          appProductId: 'credits',
        },
      });

      expect(mockStripeInstance.products.create).toHaveBeenCalledWith({
        id: 'credits',
        active: true,
        name: 'Credits',
        description: '10 Credits',
        type: 'good',
        metadata: {
          appProductId: 'credits',
        },
      });
      expect(result).toEqual(product);
    });

    it('should recover and update the desired product when Stripe reports it already exists', async () => {
      const recoveredProduct = {
        id: 'credits',
        name: 'Credits',
      };

      const updatedProduct = {
        ...recoveredProduct,
        active: true,
      };

      mockStripeInstance.products.retrieve
        .mockRejectedValueOnce({ statusCode: 404 })
        .mockResolvedValueOnce(recoveredProduct);
      mockStripeInstance.products.create.mockRejectedValue({
        code: 'resource_already_exists',
      });
      mockStripeInstance.products.update.mockResolvedValue(updatedProduct);

      const result = await stripeService.ensureProduct({
        desiredId: 'credits',
        name: 'Credits',
        description: '10 Credits',
        type: 'good',
        metadata: {
          appProductId: 'credits',
        },
      });

      expect(mockStripeInstance.products.create).toHaveBeenCalledWith({
        id: 'credits',
        active: true,
        name: 'Credits',
        description: '10 Credits',
        type: 'good',
        metadata: {
          appProductId: 'credits',
        },
      });
      expect(mockStripeInstance.products.update).toHaveBeenCalledWith('credits', {
        active: true,
        name: 'Credits',
        description: '10 Credits',
        metadata: {
          appProductId: 'credits',
        },
      });
      expect(result).toEqual(updatedProduct);
    });

    it('should recover and update an existing product without a description', async () => {
      const recoveredProduct = {
        id: 'credits',
        name: 'Credits',
      };

      mockStripeInstance.products.retrieve
        .mockRejectedValueOnce({ statusCode: 404 })
        .mockResolvedValueOnce(recoveredProduct);
      mockStripeInstance.products.create.mockRejectedValue({
        message: 'Product already exists',
      });
      mockStripeInstance.products.update.mockResolvedValue(recoveredProduct);

      const result = await stripeService.ensureProduct({
        desiredId: 'credits',
        name: 'Credits',
        description: undefined,
        type: 'good',
      });

      expect(mockStripeInstance.products.update).toHaveBeenCalledWith('credits', {
        active: true,
        name: 'Credits',
        description: undefined,
        metadata: undefined,
      });
      expect(result).toEqual(recoveredProduct);
    });

    it('should treat deleted Stripe products as missing', async () => {
      const product = {
        id: 'credits',
        name: 'Credits',
      };

      mockStripeInstance.products.retrieve
        .mockResolvedValueOnce({ id: 'prod_deleted', deleted: true })
        .mockRejectedValueOnce({ code: 'resource_missing' });
      mockStripeInstance.products.create.mockResolvedValue(product);

      const result = await stripeService.ensureProduct({
        currentId: 'prod_deleted',
        desiredId: 'credits',
        name: 'Credits',
        type: 'good',
      });

      expect(mockStripeInstance.products.create).toHaveBeenCalledWith({
        id: 'credits',
        active: true,
        name: 'Credits',
        description: undefined,
        type: 'good',
        metadata: undefined,
      });
      expect(result).toEqual(product);
    });

    it('should rethrow unexpected product retrieval errors', async () => {
      mockStripeInstance.products.retrieve.mockRejectedValueOnce(new Error('Stripe timeout'));

      await expect(stripeService.ensureProduct({
        currentId: 'prod_existing',
        desiredId: 'credits',
        name: 'Credits',
        type: 'good',
      })).rejects.toThrow('Stripe timeout');
    });

    it('should rethrow unexpected product creation errors', async () => {
      mockStripeInstance.products.create.mockRejectedValueOnce(new Error('create failed'));

      await expect(stripeService.ensureProduct({
        name: 'Credits',
        type: 'good',
      })).rejects.toThrow('create failed');
    });

    it('should rethrow already-exists creation errors when the product cannot be recovered', async () => {
      mockStripeInstance.products.retrieve
        .mockRejectedValueOnce({ code: 'resource_missing' })
        .mockRejectedValueOnce({ code: 'resource_missing' });
      mockStripeInstance.products.create.mockRejectedValueOnce({
        code: 'resource_already_exists',
      });

      await expect(stripeService.ensureProduct({
        desiredId: 'credits',
        name: 'Credits',
        type: 'good',
      })).rejects.toMatchObject({
        code: 'resource_already_exists',
      });
    });
  });

  describe('ensureRecurringPrice', () => {
    it('should ignore malformed stored price IDs and fall back to lookup key', async () => {
      const price = {
        id: 'price_lookup',
        active: true,
        product: 'sub_plan_sub_monthly',
        unit_amount: 999,
        currency: 'usd',
        lookup_key: 'sub.monthly',
        recurring: {
          interval: 'month',
        },
      };

      mockStripeInstance.prices.list.mockResolvedValue({
        data: [price],
      });

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'sub.monthly',
        productId: 'sub_plan_sub_monthly',
        lookupKey: 'sub.monthly',
        amountCents: 999,
        currency: 'USD',
        interval: 'month',
      });

      expect(mockStripeInstance.prices.retrieve).not.toHaveBeenCalled();
      expect(mockStripeInstance.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['sub.monthly'],
        limit: 10,
      });
      expect(result).toEqual(price);
    });

    it('should reuse an existing price found by lookup key', async () => {
      const price = {
        id: 'price_lookup',
        active: true,
        product: 'sub_plan_sub_monthly',
        unit_amount: 999,
        currency: 'usd',
        lookup_key: 'sub.monthly',
        recurring: {
          interval: 'month',
        },
      };

      mockStripeInstance.prices.retrieve.mockRejectedValue({ code: 'resource_missing' });
      mockStripeInstance.prices.list.mockResolvedValue({
        data: [price],
      });

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'sub.monthly',
        productId: 'sub_plan_sub_monthly',
        lookupKey: 'sub.monthly',
        amountCents: 999,
        currency: 'USD',
        interval: 'month',
      });

      expect(mockStripeInstance.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['sub.monthly'],
        limit: 10,
      });
      expect(mockStripeInstance.prices.create).not.toHaveBeenCalled();
      expect(result).toEqual(price);
    });

    it('should reuse an existing price referenced by a valid current Stripe price ID', async () => {
      const price = {
        id: 'price_monthly_123',
        active: true,
        product: { id: 'sub_plan_sub_monthly' },
        unit_amount: 999,
        currency: 'usd',
        lookup_key: 'sub.monthly',
        recurring: {
          interval: 'month',
        },
      };

      mockStripeInstance.prices.retrieve.mockResolvedValue(price);

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'price_monthly_123',
        productId: 'sub_plan_sub_monthly',
        lookupKey: 'sub.monthly',
        amountCents: 999,
        currency: 'USD',
        interval: 'month',
      });

      expect(mockStripeInstance.prices.retrieve).toHaveBeenCalledWith('price_monthly_123');
      expect(mockStripeInstance.prices.list).not.toHaveBeenCalled();
      expect(mockStripeInstance.prices.create).not.toHaveBeenCalled();
      expect(result).toEqual(price);
    });

    it('should ignore a deleted stored recurring price and create a replacement', async () => {
      const newPrice = {
        id: 'price_new',
      };

      mockStripeInstance.prices.retrieve.mockResolvedValue({
        id: 'price_deleted_123',
        deleted: true,
      });
      mockStripeInstance.prices.list.mockResolvedValue({
        data: [],
      });
      mockStripeInstance.prices.create.mockResolvedValue(newPrice);

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'price_deleted_123',
        productId: 'sub_plan_sub_monthly',
        lookupKey: 'sub.monthly',
        amountCents: 999,
        currency: 'USD',
        interval: 'month',
      });

      expect(mockStripeInstance.prices.retrieve).toHaveBeenCalledWith('price_deleted_123');
      expect(mockStripeInstance.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['sub.monthly'],
        limit: 10,
      });
      expect(mockStripeInstance.prices.create).toHaveBeenCalledWith({
        active: true,
        product: 'sub_plan_sub_monthly',
        currency: 'usd',
        unit_amount: 999,
        recurring: {
          interval: 'month',
        },
        lookup_key: 'sub.monthly',
        transfer_lookup_key: true,
        nickname: undefined,
        metadata: undefined,
      });
      expect(result).toEqual(newPrice);
    });

    it('should fall back to the lookup key when the stored recurring price no longer exists', async () => {
      const price = {
        id: 'price_lookup',
        active: true,
        product: 'sub_plan_sub_monthly',
        unit_amount: 999,
        currency: 'usd',
        lookup_key: 'sub.monthly',
        recurring: {
          interval: 'month',
        },
      };

      mockStripeInstance.prices.retrieve.mockRejectedValue({ statusCode: 404 });
      mockStripeInstance.prices.list.mockResolvedValue({
        data: [price],
      });

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'price_missing_123',
        productId: 'sub_plan_sub_monthly',
        lookupKey: 'sub.monthly',
        amountCents: 999,
        currency: 'USD',
        interval: 'month',
      });

      expect(mockStripeInstance.prices.retrieve).toHaveBeenCalledWith('price_missing_123');
      expect(mockStripeInstance.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['sub.monthly'],
        limit: 10,
      });
      expect(mockStripeInstance.prices.create).not.toHaveBeenCalled();
      expect(result).toEqual(price);
    });

    it('should rethrow unexpected price retrieval errors while ensuring recurring prices', async () => {
      mockStripeInstance.prices.retrieve.mockRejectedValue(new Error('Stripe unavailable'));

      await expect(
        stripeService.ensureRecurringPrice({
          currentId: 'price_broken_123',
          productId: 'sub_plan_sub_monthly',
          lookupKey: 'sub.monthly',
          amountCents: 999,
          currency: 'USD',
          interval: 'month',
        })
      ).rejects.toThrow('Stripe unavailable');

      expect(mockStripeInstance.prices.list).not.toHaveBeenCalled();
      expect(mockStripeInstance.prices.create).not.toHaveBeenCalled();
    });

    it('should create a new recurring price when no matching price exists', async () => {
      const price = {
        id: 'price_new',
      };

      mockStripeInstance.prices.retrieve.mockRejectedValue({ code: 'resource_missing' });
      mockStripeInstance.prices.list.mockResolvedValue({
        data: [],
      });
      mockStripeInstance.prices.create.mockResolvedValue(price);

      const result = await stripeService.ensureRecurringPrice({
        currentId: 'sub.annual',
        productId: 'sub_plan_sub_annual',
        lookupKey: 'sub.annual',
        amountCents: 9999,
        currency: 'USD',
        interval: 'year',
        nickname: 'Annual',
        metadata: {
          appPlanId: 'sub.annual',
        },
      });

      expect(mockStripeInstance.prices.create).toHaveBeenCalledWith({
        active: true,
        product: 'sub_plan_sub_annual',
        currency: 'usd',
        unit_amount: 9999,
        recurring: {
          interval: 'year',
        },
        lookup_key: 'sub.annual',
        transfer_lookup_key: true,
        nickname: 'Annual',
        metadata: {
          appPlanId: 'sub.annual',
        },
      });
      expect(result).toEqual(price);
    });
  });

  describe('ensureProduct', () => {
    it('should ignore malformed stored product IDs and create with a safe desired ID', async () => {
      const product = {
        id: 'sub_plan_sub_monthly',
      };

      mockStripeInstance.products.retrieve.mockRejectedValue({ code: 'resource_missing' });
      mockStripeInstance.products.create.mockResolvedValue(product);

      const result = await stripeService.ensureProduct({
        currentId: 'sub.monthly',
        desiredId: 'sub_plan_sub_monthly',
        name: 'Monthly',
        description: 'Premium features with monthly billing',
        type: 'service',
      });

      expect(mockStripeInstance.products.retrieve).toHaveBeenCalledTimes(1);
      expect(mockStripeInstance.products.retrieve).toHaveBeenCalledWith('sub_plan_sub_monthly');
      expect(mockStripeInstance.products.create).toHaveBeenCalledWith({
        id: 'sub_plan_sub_monthly',
        active: true,
        name: 'Monthly',
        description: 'Premium features with monthly billing',
        type: 'service',
        metadata: undefined,
      });
      expect(result).toEqual(product);
    });
  });
});
