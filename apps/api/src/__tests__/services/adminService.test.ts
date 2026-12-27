import { Prisma } from '../../lib/prisma';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';

const mockCreateAdminPurchases = jest.fn();

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    user: {
      findMany: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    emailVerification: {
      deleteMany: jest.fn(),
    },
    subscription: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    subscriptionPlan: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    product: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    adminAuditLog: {
      create: jest.fn(),
    },
  },
}));

jest.mock('../../services/iapProductService', () => ({
  IapProductService: jest.fn().mockImplementation(() => ({
    createAdminPurchases: mockCreateAdminPurchases,
  })),
}));

import prisma from '../../lib/database';
import { AdminService } from '../../services/adminService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const auditContext = {
  actorUserId: 'admin-1',
  actorRole: 'SUPER_ADMIN' as const,
  ipAddress: '127.0.0.1',
  userAgent: 'jest-agent',
  mfaVerified: true,
};

describe('AdminService', () => {
  let adminService: AdminService;

  beforeEach(() => {
    adminService = new AdminService();
    jest.clearAllMocks();
    mockPrisma.$transaction.mockReset();
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
    mockPrisma.user.findUnique.mockReset();
    (mockPrisma.$queryRaw as jest.Mock).mockResolvedValue([{ googleId: 'linked-google' }]);
  });

  describe('listUsers', () => {
    it('uses the default non-deleted filter when search is blank', async () => {
      const items = [{ id: 'user-1' }];

      mockPrisma.user.findMany.mockReturnValue('find-users-query' as any);
      mockPrisma.user.count.mockReturnValue('count-users-query' as any);
      mockPrisma.$transaction.mockResolvedValue([items, 1] as any);

      const result = await adminService.listUsers({ search: '   ', page: 1, pageSize: 20 });

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isDeleted: false },
          skip: 0,
          take: 20,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
      expect(mockPrisma.user.count).toHaveBeenCalledWith({ where: { isDeleted: false } });
      expect(result).toEqual({
        items,
        page: 1,
        pageSize: 20,
        total: 1,
      });
    });

    it('builds a case-insensitive search filter across user identifiers', async () => {
      mockPrisma.user.findMany.mockReturnValue('find-users-query' as any);
      mockPrisma.user.count.mockReturnValue('count-users-query' as any);
      mockPrisma.$transaction.mockResolvedValue([[], 0] as any);

      await adminService.listUsers({ search: '  Alice  ', page: 2, pageSize: 25 });

      const expectedWhere = {
        isDeleted: false,
        OR: [
          { id: { contains: 'Alice' } },
          { name: { contains: 'Alice', mode: 'insensitive' } },
          { email: { contains: 'Alice', mode: 'insensitive' } },
          { phoneNumber: { contains: 'Alice', mode: 'insensitive' } },
        ],
      };

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expectedWhere,
          skip: 25,
          take: 25,
        }),
      );
      expect(mockPrisma.user.count).toHaveBeenCalledWith({ where: expectedWhere });
    });
  });

  it('throws NotFoundError when user detail is missing', async () => {
    mockPrisma.user.findFirst.mockResolvedValue(null);
    const promise = adminService.getUserDetail('user-1');

    await expect(promise).rejects.toThrow(NotFoundError);
    await expect(promise).rejects.toThrow('User not found');
  });

  it('includes attribution in the user detail query', async () => {
    mockPrisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      attribution: {
        utmSource: 'google',
        utmCampaign: 'spring-launch',
      },
      subscriptions: [],
    } as any);

    const result = await adminService.getUserDetail('user-1');

    expect(mockPrisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          attribution: true,
        }),
      }),
    );
    expect(result).toEqual({
      id: 'user-1',
      attribution: {
        utmSource: 'google',
        utmCampaign: 'spring-launch',
      },
      subscriptions: [],
    });
  });

  describe('updateUser', () => {
    const verifiedAt = new Date('2024-01-01T00:00:00.000Z');
    const existing = (overrides: Record<string, unknown> = {}) => ({
      id: 'user-1',
      name: 'User',
      email: 'old@example.com',
      phoneNumber: '+10000000000',
      passwordHash: 'password-hash',
      credits: 0,
      status: 'ACTIVE',
      isActive: true,
      isStaff: false,
      adminRole: null,
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
      ...overrides,
    });
    const superAdmin = existing({ id: 'admin-1', isStaff: true, adminRole: 'SUPER_ADMIN' });
    const staff = existing({ isStaff: true, adminRole: 'SUPPORT' });
    const updatedDetail = { id: 'user-1', name: 'After', subscriptions: [] };

    /** The user lookups in order: the account, then owners of the new e-mail or phone, then the reloaded detail. */
    const mockAccount = (user: unknown, identityOwner: unknown = null) => {
      mockPrisma.user.findUnique.mockResolvedValue(user as any);
      mockPrisma.user.findFirst.mockImplementation((async ({ where }: any) => where.NOT ? identityOwner : updatedDetail) as any);
    };
    const written = () => (mockPrisma.user.update as jest.Mock).mock.calls[0][0].data;
    const auditDetails = () => (mockPrisma.adminAuditLog.create as jest.Mock).mock.calls[0][0].data.details;

    it('throws NotFoundError when the user to update is missing', async () => {
      mockAccount(null);

      await expect(
        adminService.updateUser('user-1', { name: 'Updated' }, auditContext),
      ).rejects.toThrow('User not found');

      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['email', { email: 'Taken@example.com' }, 'A user with this email already exists'],
      ['phone number', { phoneNumber: ' +19998887777 ' }, 'A user with this phone number already exists'],
    ])('rejects a duplicate %s owned by a different user', async (_label, input, message) => {
      mockAccount(existing(), { id: 'user-2' });
      const promise = adminService.updateUser('user-1', input, auditContext);

      await expect(promise).rejects.toThrow(BadRequestError);
      await expect(promise).rejects.toThrow(message);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['an unknown role', undefined],
      ['SUPPORT', 'SUPPORT' as const],
      ['BILLING', 'BILLING' as const],
    ])('does not let %s change a staff account, not even its name', async (_label, actorRole) => {
      mockAccount(staff);
      const promise = adminService.updateUser('user-1', { name: 'New' }, { ...auditContext, actorRole });

      await expect(promise).rejects.toThrow(ForbiddenError);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['deactivating', { isActive: false }],
      ['setting inactive', { status: 'INACTIVE' as const }],
      ['removing staff access from', { isStaff: false }],
      ['downgrading the admin role of', { adminRole: 'SUPPORT' as const }],
    ])('rejects %s the current super admin account', async (_label, input) => {
      mockAccount(superAdmin);

      await expect(
        adminService.updateUser('admin-1', input, auditContext),
      ).rejects.toThrow('Cannot remove your own super admin access');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['verifying an email that is being cleared', { email: '', emailVerified: true }, 'Cannot verify an email when the user has no email address'],
      ['clearing adminRole without removing staff access', { adminRole: null }, 'Admin role can only be cleared by removing staff access'],
      ['setting adminRole while removing staff access', { adminRole: 'BILLING' as const, isStaff: false }, 'Admin role requires staff access'],
      ['setting adminRole on a non-staff user without enabling staff access', { adminRole: 'SUPPORT' as const }, 'Admin role requires staff access'],
      ['conflicting status and isActive values', { status: 'INACTIVE' as const, isActive: true }, 'status and isActive must match'],
      ['an empty payload', {}, 'No user fields were provided'],
    ])('rejects %s', async (_label, input, message) => {
      mockAccount(existing());

      await expect(adminService.updateUser('user-1', input, auditContext)).rejects.toThrow(message);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('normalizes editable user fields and resets verification when the email changes', async () => {
      mockAccount(existing());

      const result = await adminService.updateUser('user-1', {
        name: '  Updated User  ',
        email: ' New@example.com ',
        phoneNumber: ' +19998887777 ',
        bio: '   ',
        birthdate: '2024-02-03T10:00:00.000Z',
        profilePhotoUrl: ' https://example.com/avatar.png ',
        credits: 42,
        status: 'INACTIVE',
        isActive: false,
        isStaff: true,
      }, auditContext);

      expect(written()).toEqual({
        name: 'Updated User',
        email: 'new@example.com',
        emailVerified: false,
        emailVerifiedAt: null,
        phoneNumber: '+19998887777',
        bio: null,
        profilePhotoUrl: 'https://example.com/avatar.png',
        birthdate: new Date('2024-02-03T10:00:00.000Z'),
        credits: 42,
        status: 'INACTIVE',
        isActive: false,
        isStaff: true,
        adminRole: 'SUPPORT',
        tokenVersion: { increment: 1 },
      });
      expect(mockPrisma.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'user-1',
          action: 'USER_UPDATED',
        }),
      });
      expect(auditDetails().changes).toMatchObject({
        email: { from: 'old@example.com', to: 'new@example.com' },
        credits: { from: 0, to: 42 },
      });
      expect(result).toEqual(updatedDetail);
    });

    it('clears nullable user fields, and the role and MFA enrolment when staff access is removed', async () => {
      mockAccount(staff);

      await adminService.updateUser('user-1', {
        email: null,
        birthdate: '',
        isStaff: false,
        adminRole: null,
      }, auditContext);

      expect(written()).toEqual({
        email: null,
        emailVerified: false,
        emailVerifiedAt: null,
        birthdate: null,
        isStaff: false,
        adminRole: null,
        adminMfaEnabled: false,
        adminMfaSecret: null,
        adminMfaLastStep: null,
        tokenVersion: { increment: 1 },
      });
    });

    it.each([
      ['the role of a staff user', staff, { adminRole: 'BILLING' as const }, { adminRole: 'BILLING' }],
      ['a non-staff user to staff', existing(), { isStaff: true, adminRole: 'BILLING' as const }, { isStaff: true, adminRole: 'BILLING' }],
      ['isActive from status', existing(), { status: 'INACTIVE' as const }, { status: 'INACTIVE', isActive: false }],
      ['status from isActive', existing(), { isActive: false }, { status: 'INACTIVE', isActive: false }],
      ['the phone number', existing(), { phoneNumber: '   ' }, { phoneNumber: null }],
      ['the email to unverified', existing(), { emailVerified: false }, { emailVerified: false, emailVerifiedAt: null }],
    ])('changes %s, ends the sessions and voids pending e-mail links', async (_label, user, input, data) => {
      mockAccount(user);

      await adminService.updateUser('user-1', input, auditContext);

      expect(written()).toEqual({ ...data, tokenVersion: { increment: 1 } });
      expect(mockPrisma.emailVerification.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1', isUsed: false } });
    });

    it('keeps the sessions when access does not change', async () => {
      mockAccount(existing());

      await adminService.updateUser('user-1', { name: 'New', email: 'old@example.com', credits: 5 }, auditContext);

      expect(written()).toEqual({ name: 'New', email: 'old@example.com', credits: 5 });
      expect(mockPrisma.emailVerification.deleteMany).not.toHaveBeenCalled();
    });

    it('sets a fresh verification date for a replacement email and accepts a Date as birthdate', async () => {
      const birthdate = new Date('1991-04-05T00:00:00.000Z');
      mockAccount(existing({ emailVerified: false }));

      await adminService.updateUser('user-1', { email: ' new@example.com ', birthdate, emailVerified: true }, auditContext);

      expect(written()).toMatchObject({
        email: 'new@example.com',
        birthdate,
        emailVerified: true,
        emailVerifiedAt: expect.any(Date),
      });
    });

    it('sets emailVerifiedAt when explicitly verifying an existing email without a timestamp', async () => {
      mockAccount(existing({ emailVerified: false, emailVerifiedAt: null }));
      const before = Date.now();

      await adminService.updateUser('user-1', { emailVerified: true }, auditContext);

      expect(written()).toEqual({ emailVerified: true, emailVerifiedAt: expect.any(Date) });
      expect(written().emailVerifiedAt.getTime()).toBeGreaterThanOrEqual(before);
    });
  });

  it.each(['SUPPORT', 'BILLING'] as const)('does not let %s grant anything to a staff account', async (actorRole) => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'admin-1', isStaff: true } as any);
    mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);
    const context = { ...auditContext, actorRole };

    await expect(adminService.grantSubscription('admin-1', 'plan-1', 2, context)).rejects.toThrow(ForbiddenError);
    await expect(adminService.grantPurchase('admin-1', 'product-1', 1, context)).rejects.toThrow(ForbiddenError);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  describe('grantSubscription', () => {
    it('throws NotFoundError when the user does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);

      await expect(adminService.grantSubscription('user-1', 'plan-1', 2, auditContext)).rejects.toThrow(
        'User not found',
      );
    });

    it('throws NotFoundError when the subscription plan does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' } as any);
      mockPrisma.subscriptionPlan.findUnique.mockResolvedValue(null);

      await expect(adminService.grantSubscription('user-1', 'plan-1', 2, auditContext)).rejects.toThrow(
        'Subscription plan not found',
      );
    });

    it('extends an existing active subscription instead of creating a new one', async () => {
      const currentPeriodStart = new Date('2024-01-01T00:00:00.000Z');
      const currentPeriodEnd = new Date('2024-01-02T00:00:00.000Z');
      const updatedSubscription = { id: 'sub-1', status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 3600_000) };
      const mockTx = {
        subscription: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'sub-1',
            currentPeriodStart,
            currentPeriodEnd,
          }),
          update: jest.fn().mockResolvedValue(updatedSubscription),
          create: jest.fn(),
        },
        $queryRaw: jest.fn(),
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' } as any);
      mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(Object.assign(mockTx, { user: mockPrisma.user, subscriptionPlan: mockPrisma.subscriptionPlan, product: mockPrisma.product })));

      const result = await adminService.grantSubscription('user-1', 'plan-1', 2, auditContext);

      expect(mockTx.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
        data: {
          status: 'ACTIVE',
          canceledAt: null,
          currentPeriodStart,
          currentPeriodEnd: new Date('2024-01-02T02:00:00.000Z'),
        },
        include: { plan: true },
      });
      expect(mockTx.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'user-1',
          action: 'USER_SUBSCRIPTION_GRANTED',
        }),
      });
      expect(mockTx.subscription.create).not.toHaveBeenCalled();
      // A store subscription must never be extended: its next renewal would overwrite the grant.
      expect(mockTx.subscription.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1', planId: 'plan-1', provider: 'ADMIN' }),
      }));
      expect(result).toEqual({ ...updatedSubscription, isEntitled: true });
    });

    it('creates a new admin subscription when no active subscription exists', async () => {
      const createdSubscription = { id: 'sub-2', status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 3600_000) };
      const mockTx = {
        subscription: {
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(createdSubscription),
        },
        $queryRaw: jest.fn(),
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' } as any);
      mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(Object.assign(mockTx, { user: mockPrisma.user, subscriptionPlan: mockPrisma.subscriptionPlan, product: mockPrisma.product })));

      const result = await adminService.grantSubscription('user-1', 'plan-1', 4, auditContext);

      expect(mockTx.subscription.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          planId: 'plan-1',
          status: 'ACTIVE',
          provider: 'ADMIN',
          currentPeriodStart: expect.any(Date),
          currentPeriodEnd: expect.any(Date),
        }),
        include: { plan: true },
      });
      expect(mockTx.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'user-1',
          action: 'USER_SUBSCRIPTION_GRANTED',
        }),
      });
      expect(result).toEqual({ ...createdSubscription, isEntitled: true });
    });
  });

  describe('grantPurchase', () => {
    it('throws NotFoundError when the user does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);

      await expect(adminService.grantPurchase('user-1', 'product-1', 1, auditContext)).rejects.toThrow(
        'User not found',
      );

      expect(mockCreateAdminPurchases).not.toHaveBeenCalled();
    });

    it('throws NotFoundError when the product does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' } as any);
      mockPrisma.product.findUnique.mockResolvedValue(null);

      await expect(adminService.grantPurchase('user-1', 'product-1', 1, auditContext)).rejects.toThrow(
        'Product not found',
      );

      expect(mockCreateAdminPurchases).not.toHaveBeenCalled();
    });

    it('delegates valid admin purchases to IapProductService', async () => {
      const product = { id: 'product-1', priceCents: 499, currency: 'USD' };
      const purchases = [{ id: 'purchase-1' }];

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' } as any);
      mockPrisma.product.findUnique.mockResolvedValue(product as any);
      mockCreateAdminPurchases.mockResolvedValue(purchases);
      const mockTx = {
        $queryRaw: jest.fn(),
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(Object.assign(mockTx, { user: mockPrisma.user, subscriptionPlan: mockPrisma.subscriptionPlan, product: mockPrisma.product })));

      const result = await adminService.grantPurchase('user-1', 'product-1', 2, auditContext);

      expect(mockCreateAdminPurchases).toHaveBeenCalledWith('user-1', product, 2, mockTx);
      expect(mockTx.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'user-1',
          action: 'USER_PURCHASE_GRANTED',
        }),
      });
      expect(result).toBe(purchases);
    });
  });

  it('lists subscription plans in ascending price order', async () => {
    const plans = [{ id: 'plan-1' }];
    mockPrisma.subscriptionPlan.findMany.mockResolvedValue(plans as any);

    await expect(adminService.listSubscriptionPlans()).resolves.toBe(plans);
    expect(mockPrisma.subscriptionPlan.findMany).toHaveBeenCalledWith({
      orderBy: [{ priceCents: 'asc' }, { createdAt: 'desc' }],
    });
  });

  it('normalizes nullable identifiers and currency when creating subscription plans', async () => {
    mockPrisma.subscriptionPlan.create.mockResolvedValue({ id: 'plan-1' } as any);

    await adminService.createSubscriptionPlan({
      name: '  Premium  ',
      description: '',
      priceCents: 999,
      currency: ' usd ',
      interval: 'MONTH',
      stripePriceId: '  ',
      appleProductId: ' apple.premium ',
      googleProductId: '',
    }, auditContext);

    expect(mockPrisma.subscriptionPlan.create).toHaveBeenCalledWith({
      data: {
        name: 'Premium',
        description: null,
        priceCents: 999,
        currency: 'USD',
        interval: 'MONTH',
        stripePriceId: null,
        appleProductId: 'apple.premium',
        googleProductId: null,
      },
    });
    expect(mockPrisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'SUBSCRIPTION_PLAN_CREATED', actorUserId: 'admin-1' }),
    });
  });

  it('defaults blank subscription plan currency and missing optional identifiers when creating plans', async () => {
    mockPrisma.subscriptionPlan.create.mockResolvedValue({ id: 'plan-blank' } as any);

    await adminService.createSubscriptionPlan({
      name: '  Starter  ',
      description: undefined,
      priceCents: 499,
      currency: '   ',
      interval: 'MONTH',
      stripePriceId: undefined,
      appleProductId: undefined,
      googleProductId: undefined,
    }, auditContext);

    expect(mockPrisma.subscriptionPlan.create).toHaveBeenCalledWith({
      data: {
        name: 'Starter',
        description: null,
        priceCents: 499,
        currency: 'USD',
        interval: 'MONTH',
        stripePriceId: null,
        appleProductId: null,
        googleProductId: null,
      },
    });
  });

  it('rejects updates for missing subscription plans', async () => {
    mockPrisma.subscriptionPlan.findUnique.mockResolvedValue(null);

    await expect(
      adminService.updateSubscriptionPlan('plan-1', { name: 'Updated plan' }, auditContext),
    ).rejects.toThrow('Subscription plan not found');
  });

  it('normalizes editable subscription plan fields on update', async () => {
    mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
    mockPrisma.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);

    await adminService.updateSubscriptionPlan('plan-1', {
      name: '  Premium Plus  ',
      description: '   ',
      priceCents: 1499,
      currency: ' cad ',
      interval: 'YEAR',
      stripePriceId: ' ',
      appleProductId: ' apple.yearly ',
      googleProductId: ' google.yearly ',
    }, auditContext);

    expect(mockPrisma.subscriptionPlan.update).toHaveBeenCalledWith({
      where: { id: 'plan-1' },
      data: {
        name: 'Premium Plus',
        description: null,
        priceCents: 1499,
        currency: 'CAD',
        interval: 'YEAR',
        stripePriceId: null,
        appleProductId: 'apple.yearly',
        googleProductId: 'google.yearly',
      },
    });
  });

  it('allows empty subscription plan updates', async () => {
    mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
    mockPrisma.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);

    await adminService.updateSubscriptionPlan('plan-1', {}, auditContext);

    expect(mockPrisma.subscriptionPlan.update).toHaveBeenCalledWith({
      where: { id: 'plan-1' },
      data: {},
    });
  });

  it('defaults blank subscription plan currency on update', async () => {
    mockPrisma.subscriptionPlan.findUnique.mockResolvedValue({ id: 'plan-1' } as any);
    mockPrisma.subscriptionPlan.update.mockResolvedValue({ id: 'plan-1' } as any);

    await adminService.updateSubscriptionPlan('plan-1', {
      currency: '   ',
    }, auditContext);

    expect(mockPrisma.subscriptionPlan.update).toHaveBeenCalledWith({
      where: { id: 'plan-1' },
      data: { currency: 'USD' },
    });
  });

  it('lists products in ascending price order', async () => {
    const products = [{ id: 'product-1' }];
    mockPrisma.product.findMany.mockResolvedValue(products as any);

    await expect(adminService.listProducts()).resolves.toEqual(products.map((product) => ({ ...product, isGrantable: true })));
    expect(mockPrisma.product.findMany).toHaveBeenCalledWith({
      orderBy: [{ priceCents: 'asc' }, { createdAt: 'desc' }],
    });
  });

  it('stores Prisma.JsonNull when creating products with null metadata', async () => {
    mockPrisma.product.create.mockResolvedValue({ id: 'product-1' } as any);

    await adminService.createProduct({
      name: '  Credits  ',
      description: '',
      priceCents: 499,
      currency: ' eur ',
      metadata: null,
      stripeProductId: null,
      appleProductId: ' ',
      googleProductId: null,
    }, auditContext);

    expect(mockPrisma.product.create).toHaveBeenCalledWith({
      data: {
        name: 'Credits',
        description: null,
        priceCents: 499,
        currency: 'EUR',
        isConsumable: true,
        value: 0,
        metadata: Prisma.JsonNull,
        stripeProductId: null,
        appleProductId: null,
        googleProductId: null,
      },
    });
  });

  it('stores object metadata when creating products with metadata content', async () => {
    mockPrisma.product.create.mockResolvedValue({ id: 'product-json' } as any);

    await adminService.createProduct({
      name: '  Bundle  ',
      description: null,
      priceCents: 1299,
      currency: '   ',
      isConsumable: false,
      value: 5,
      metadata: { tier: 'gold' },
      stripeProductId: null,
      appleProductId: undefined,
      googleProductId: undefined,
    }, auditContext);

    expect(mockPrisma.product.create).toHaveBeenCalledWith({
      data: {
        name: 'Bundle',
        description: null,
        priceCents: 1299,
        currency: 'USD',
        isConsumable: false,
        value: 5,
        metadata: { tier: 'gold' },
        stripeProductId: null,
        appleProductId: null,
        googleProductId: null,
      },
    });
  });

  it('defaults product flags and omits metadata when none is provided', async () => {
    mockPrisma.product.create.mockResolvedValue({ id: 'product-2' } as any);

    await adminService.createProduct({
      name: '  Boost  ',
      description: ' extra credits ',
      priceCents: 199,
      currency: undefined,
      stripeProductId: undefined,
      appleProductId: undefined,
      googleProductId: undefined,
    }, auditContext);

    expect(mockPrisma.product.create).toHaveBeenCalledWith({
      data: {
        name: 'Boost',
        description: 'extra credits',
        priceCents: 199,
        currency: 'USD',
        isConsumable: true,
        value: 0,
        stripeProductId: null,
        appleProductId: null,
        googleProductId: null,
      },
    });
  });

  it('rejects updates for missing products', async () => {
    mockPrisma.product.findUnique.mockResolvedValue(null);

    await expect(
      adminService.updateProduct('product-1', { name: 'Updated Credits' }, auditContext),
    ).rejects.toThrow('Product not found');
  });

  it('normalizes optional product fields when updating a product', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);
    mockPrisma.product.update.mockResolvedValue({ id: 'product-1' } as any);

    await adminService.updateProduct('product-1', {
      name: '  Updated Credits  ',
      description: '   ',
      priceCents: 799,
      currency: ' cad ',
      metadata: null,
      stripeProductId: ' ',
      appleProductId: ' apple.credits ',
    }, auditContext);

    expect(mockPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: {
        name: 'Updated Credits',
        description: null,
        priceCents: 799,
        currency: 'CAD',
        metadata: Prisma.JsonNull,
        stripeProductId: null,
        appleProductId: 'apple.credits',
      },
    });
  });

  it('allows empty product updates', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);
    mockPrisma.product.update.mockResolvedValue({ id: 'product-1' } as any);

    await adminService.updateProduct('product-1', {}, auditContext);

    expect(mockPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: {},
    });
  });

  it('defaults blank product currency on update', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);
    mockPrisma.product.update.mockResolvedValue({ id: 'product-1' } as any);

    await adminService.updateProduct('product-1', {
      currency: '   ',
    }, auditContext);

    expect(mockPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: { currency: 'USD' },
    });
  });

  it('updates product consumable flags, value, and Google product IDs', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ id: 'product-1' } as any);
    mockPrisma.product.update.mockResolvedValue({ id: 'product-1' } as any);

    await adminService.updateProduct('product-1', {
      isConsumable: false,
      value: 250,
      googleProductId: ' google.credits ',
    }, auditContext);

    expect(mockPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: {
        isConsumable: false,
        value: 250,
        googleProductId: 'google.credits',
      },
    });
  });
});
