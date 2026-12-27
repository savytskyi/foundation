import { lockAccount, requireCurrentSession } from './currentAccount';
import { hasSignInMethod } from './signInMethods';
import { isGrantableProduct, resolvePurchaseEffect } from './purchaseEffects';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../lib/prisma';
import prisma from '../lib/database';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors';
import { AdminAuditContext, createAdminAuditLog } from './adminAuditService';
import { FirebaseService, isManagedProfilePhoto } from './firebaseService';
import { StripeService } from './stripeService';
import { IapProductService } from './iapProductService';
import { withEntitlement } from './subscription/entitlement';

const activeSubscriptionStatuses = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'CANCELED'] as const;

type AdminRole = 'SUPPORT' | 'BILLING' | 'SUPER_ADMIN';

type ListUsersOptions = {
  search?: string;
  page: number;
  pageSize: number;
};

type UpdateUserInput = {
  name?: string;
  email?: string | null;
  phoneNumber?: string | null;
  bio?: string | null;
  birthdate?: Date | string | null;
  profilePhotoUrl?: string | null;
  credits?: number;
  expectedCredits?: number;
  status?: 'ACTIVE' | 'INACTIVE';
  isActive?: boolean;
  isStaff?: boolean;
  adminRole?: AdminRole | null;
  emailVerified?: boolean;
};

type UpsertSubscriptionPlanInput = {
  requestId?: string;
  name?: string;
  description?: string | null;
  priceCents?: number;
  currency?: string;
  interval?: 'MONTH' | 'YEAR';
  stripePriceId?: string | null;
  appleProductId?: string | null;
  googleProductId?: string | null;
};

type UpsertProductInput = {
  purchaseEffect?: { kind: 'credits' | 'premium_pack' | 'feature'; key?: string } | null;
  requestId?: string;
  name?: string;
  description?: string | null;
  priceCents?: number;
  currency?: string;
  isConsumable?: boolean;
  value?: number;
  metadata?: Prisma.InputJsonValue | null;
  stripeProductId?: string | null;
  appleProductId?: string | null;
  googleProductId?: string | null;
};

function normalizeNullableString(value: string | null | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeCurrency(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value.trim().toUpperCase();
}

function normalizeBirthdate(value: Date | string | null | undefined): Date | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === '') {
    return null;
  }

  return value instanceof Date ? value : new Date(value);
}

function normalizeMetadata(
  value: Prisma.InputJsonValue | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value === null ? Prisma.JsonNull : value;
}

function serializeAuditValue(value: unknown): unknown {
  if (value === Prisma.JsonNull) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function buildAuditChanges(
  existingValues: Record<string, unknown>,
  nextValues: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};

  for (const [field, nextValue] of Object.entries(nextValues)) {
    changes[field] = {
      from: serializeAuditValue(existingValues[field]),
      to: serializeAuditValue(nextValue),
    };
  }

  return changes;
}

function buildUserWhere(search?: string): Prisma.UserWhereInput {
  const normalizedSearch = search?.trim();

  if (!normalizedSearch) {
    return { isDeleted: false };
  }

  return {
    isDeleted: false,
    OR: [
      { id: { contains: normalizedSearch } },
      { name: { contains: normalizedSearch, mode: 'insensitive' } },
      { email: { contains: normalizedSearch, mode: 'insensitive' } },
      { phoneNumber: { contains: normalizedSearch, mode: 'insensitive' } },
    ],
  };
}

/** Lock in ID order so two admins editing each other cannot deadlock. */
async function authorizeMutation(tx: Prisma.TransactionClient, context: AdminAuditContext, targetId?: string) {
  const { actorUserId, actorTokenVersion, actorRole } = context;
  const ids = [...new Set([...(targetId ? [targetId] : []), ...(actorTokenVersion !== undefined ? [actorUserId] : [])])].sort();
  const accounts = new Map<string, Awaited<ReturnType<typeof lockAccount>>>();
  for (const id of ids) accounts.set(id, await lockAccount(tx, id));

  if (actorTokenVersion !== undefined) {
    const actor = requireCurrentSession(accounts.get(actorUserId) ?? null, actorTokenVersion);
    if (!actor.isStaff || !actor.emailVerified || !actor.adminMfaEnabled || actor.adminRole !== actorRole) {
      throw new ForbiddenError('Admin access required', 'ADMIN_ACCESS_REQUIRED');
    }
  }

  if (!targetId) return;
  const target = accounts.get(targetId);
  if (!target || target.isDeleted) throw new NotFoundError('User not found');
  if (target.isStaff && actorRole !== 'SUPER_ADMIN') {
    throw new ForbiddenError('Only a super admin can change a staff account');
  }
  return target;
}

export class AdminService {
  private iapProductService: IapProductService;

  constructor() {
    this.iapProductService = new IapProductService();
  }

  async listUsers(options: ListUsersOptions) {
    const where = buildUserWhere(options.search);
    const skip = (options.page - 1) * options.pageSize;

    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: options.pageSize,
        select: {
          id: true,
          name: true,
          email: true,
          phoneNumber: true,
          isStaff: true,
          adminRole: true,
          adminMfaEnabled: true,
          isActive: true,
          status: true,
          emailVerified: true,
          credits: true,
          createdAt: true,
          updatedAt: true,
          lastSeenAt: true,
          _count: {
            select: {
              subscriptions: true,
              oneTimePurchases: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      items,
      page: options.page,
      pageSize: options.pageSize,
      total,
    };
  }

  async getUserDetail(userId: string) {
    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phoneNumber: true,
        bio: true,
        birthdate: true,
        profilePhotoUrl: true,
        emailVerified: true,
        emailVerifiedAt: true,
        credits: true,
        status: true,
        isActive: true,
        isStaff: true,
        adminRole: true,
        adminMfaEnabled: true,
        attribution: true,
        createdAt: true,
        updatedAt: true,
        lastSeenAt: true,
        subscriptions: {
          orderBy: [{ currentPeriodEnd: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            status: true,
            provider: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            canceledAt: true,
            createdAt: true,
            updatedAt: true,
            stripeSubscriptionId: true,
            appleOriginalTransactionId: true,
            googlePurchaseToken: true,
            plan: {
              select: {
                id: true,
                name: true,
                description: true,
                priceCents: true,
                currency: true,
                interval: true,
                stripePriceId: true,
                appleProductId: true,
                googleProductId: true,
              },
            },
          },
        },
        oneTimePurchases: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            amountCents: true,
            refundedAmountCents: true,
            amountVerified: true,
            acceptedOffer: true,
            paymentAccessRevoked: true,
            currency: true,
            status: true,
            provider: true,
            createdAt: true,
            updatedAt: true,
            stripePaymentIntentId: true,
            appleTransactionId: true,
            googleOrderId: true,
            product: {
              select: {
                id: true,
                name: true,
                description: true,
                priceCents: true,
                currency: true,
                isConsumable: true,
                value: true,
                metadata: true,
                stripeProductId: true,
                appleProductId: true,
                googleProductId: true,
              },
            },
          },
        },
        _count: {
          select: {
            subscriptions: true,
            oneTimePurchases: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundError('User not found');
    }

    return { ...user, subscriptions: user.subscriptions.map(withEntitlement) };
  }

  async updateUser(userId: string, input: UpdateUserInput, auditContext: AdminAuditContext) {
    const previousPhoto = await prisma.$transaction(async (tx) => {
      const existingUser = (await authorizeMutation(tx, auditContext, userId))!;
      const nextEmail = normalizeNullableString(input.email)?.toLowerCase() ?? (input.email === undefined ? undefined : null);
      if (nextEmail !== undefined && nextEmail !== existingUser.email) {
        if (nextEmail) {
          const emailOwner = await tx.user.findFirst({
            where: {
              email: nextEmail,
              NOT: { id: userId },
            },
            select: { id: true },
          });

          if (emailOwner) {
            throw new BadRequestError('A user with this email already exists');
          }
        }
      }

      const nextPhoneNumber = normalizeNullableString(input.phoneNumber);
      if (nextPhoneNumber !== undefined && nextPhoneNumber !== existingUser.phoneNumber) {
        if (nextPhoneNumber) {
          const phoneOwner = await tx.user.findFirst({
            where: {
              phoneNumber: nextPhoneNumber,
              NOT: { id: userId },
            },
            select: { id: true },
          });

          if (phoneOwner) {
            throw new BadRequestError('A user with this phone number already exists');
          }
        }
      }

      if (!(nextEmail === undefined ? existingUser.email : nextEmail)?.trim() && input.emailVerified === true) {
        throw new BadRequestError('Cannot verify an email when the user has no email address');
      }

      if (
        auditContext.actorUserId === userId &&
        (input.isStaff === false ||
          input.isActive === false ||
          input.status === 'INACTIVE' ||
          (input.adminRole !== undefined && input.adminRole !== 'SUPER_ADMIN'))
      ) {
        throw new BadRequestError('Cannot remove your own super admin access');
      }

      if (input.adminRole === null && input.isStaff !== false) {
        throw new BadRequestError('Admin role can only be cleared by removing staff access');
      }

      if (input.adminRole && input.isStaff === false) {
        throw new BadRequestError('Admin role requires staff access');
      }

      if (input.adminRole && !existingUser.isStaff && input.isStaff !== true) {
        throw new BadRequestError('Admin role requires staff access');
      }

      const data: Prisma.UserUpdateInput = {};

      if (input.name !== undefined) {
        data.name = input.name.trim();
      }

      if (nextEmail !== undefined) {
        data.email = nextEmail;

        if (nextEmail === null) {
          data.emailVerified = false;
          data.emailVerifiedAt = null;
        } else if (nextEmail !== existingUser.email && input.emailVerified === undefined) {
          data.emailVerified = false;
          data.emailVerifiedAt = null;
        }
      }

      if (nextPhoneNumber !== undefined) {
        data.phoneNumber = nextPhoneNumber;
      }

      if (input.bio !== undefined) {
        data.bio = normalizeNullableString(input.bio);
      }

      const nextPhoto = normalizeNullableString(input.profilePhotoUrl);
      const photoChanged = nextPhoto !== undefined && nextPhoto !== existingUser.profilePhotoUrl;
      if (nextPhoto !== undefined) {
        if (photoChanged && isManagedProfilePhoto(nextPhoto)) {
          throw new BadRequestError('Use the profile photo upload endpoint for managed photos');
        }
        data.profilePhotoUrl = nextPhoto;
      }

      const birthdate = normalizeBirthdate(input.birthdate);
      if (birthdate !== undefined) {
        data.birthdate = birthdate;
      }

      if (input.credits !== undefined) {
        data.credits = input.credits;
      }

      if (input.status !== undefined && input.isActive !== undefined) {
        const isActiveFromStatus = input.status === 'ACTIVE';
        if (input.isActive !== isActiveFromStatus) {
          throw new BadRequestError('status and isActive must match');
        }
      }

      if (input.status !== undefined) {
        data.status = input.status;
        data.isActive = input.status === 'ACTIVE';
      }

      if (input.status === undefined && input.isActive !== undefined) {
        data.isActive = input.isActive;
        data.status = input.isActive ? 'ACTIVE' : 'INACTIVE';
      }

      if (input.isStaff !== undefined) {
        data.isStaff = input.isStaff;

        if (!input.isStaff) {
          data.adminRole = null;
          data.adminMfaEnabled = false;
          data.adminMfaSecret = null;
          data.adminMfaLastStep = null;
        } else if (input.adminRole === undefined) {
          data.adminRole = existingUser.adminRole ?? 'SUPPORT';
        }
      }

      if (input.adminRole !== undefined && input.adminRole !== null) {
        data.adminRole = input.adminRole;
      }

      if (input.emailVerified !== undefined) {
        data.emailVerified = input.emailVerified;
        data.emailVerifiedAt = input.emailVerified
          ? (nextEmail === undefined || nextEmail === existingUser.email ? existingUser.emailVerifiedAt : null) ?? new Date()
          : null;
      }

      if (Object.keys(data).length === 0) {
        throw new BadRequestError('No user fields were provided');
      }

      const auditData = { ...data } as Record<string, unknown>;

      // A changed identity, role or status must not leave old sessions or mailed links working.
      const accessChanged = (['email', 'phoneNumber', 'isStaff', 'adminRole', 'isActive', 'status'] as const)
        .some((field) => field in auditData && auditData[field] !== existingUser[field])
        || (existingUser.emailVerified && data.emailVerified === false);
      if (accessChanged) {
        data.tokenVersion = { increment: 1 };
      }

      if ((nextEmail === null || nextPhoneNumber === null) && hasSignInMethod(existingUser) && !hasSignInMethod({
        ...existingUser,
        email: nextEmail === undefined ? existingUser.email : nextEmail,
        phoneNumber: nextPhoneNumber === undefined ? existingUser.phoneNumber : nextPhoneNumber,
      })) {
        throw new BadRequestError('Cannot remove the only authentication method');
      }

      if (input.credits !== undefined && input.expectedCredits !== undefined && input.expectedCredits !== existingUser.credits) {
        throw new ConflictError('The credits of this user have changed. Reload and try again.', 'CREDITS_CHANGED');
      }
      await tx.user.update({ where: { id: userId }, data });

      if (accessChanged) {
        await tx.emailVerification.deleteMany({ where: { userId, isUsed: false } });
      }

      await createAdminAuditLog(tx, auditContext, {
        action: 'USER_UPDATED',
        targetUserId: userId,
        details: {
          changedFields: Object.keys(auditData),
          changes: buildAuditChanges(existingUser as Record<string, unknown>, auditData),
        },
      });
      return photoChanged ? existingUser.profilePhotoUrl : null;
    });
    if (previousPhoto) await FirebaseService.deleteProfilePhoto(userId, previousPhoto);
    return this.getUserDetail(userId);
  }

  async grantSubscription(
    userId: string,
    planId: string,
    hours: number,
    auditContext: AdminAuditContext,
    requestId?: string,
  ) {
    const extensionMs = hours * 60 * 60 * 1000;

    const subscription = await this.auditedMutationOnce({
      requestId,
      auditContext,
      action: 'USER_SUBSCRIPTION_GRANTED',
      targetUserId: userId,
      parameters: { planId, hours },
      loadGranted: ({ subscriptionId }) => prisma.subscription.findUniqueOrThrow({
        where: { id: String(subscriptionId) },
        include: { plan: true },
      }),
    }, async (tx) => {
      const plan = await tx.subscriptionPlan.findUnique({ where: { id: planId } });
      if (!plan) throw new NotFoundError('Subscription plan not found');
      const now = new Date();
      const existingSubscription = await tx.subscription.findFirst({
        where: {
          userId,
          planId,
          // Only extend our own grants. A store period is overwritten by the next
          // renewal, and un-cancelling it here would not change anything at the store.
          provider: 'ADMIN',
          status: { in: [...activeSubscriptionStatuses] },
          currentPeriodEnd: { gt: now },
        },
        orderBy: [{ currentPeriodEnd: 'desc' }, { createdAt: 'desc' }],
      });

      if (existingSubscription) {
        const baseEnd = existingSubscription.currentPeriodEnd ?? now;
        const nextPeriodEnd = new Date(baseEnd.getTime() + extensionMs);

        const updatedSubscription = await tx.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            status: 'ACTIVE',
            canceledAt: null,
            currentPeriodStart: existingSubscription.currentPeriodStart ?? now,
            currentPeriodEnd: nextPeriodEnd,
          },
          include: { plan: true },
        });

        await createAdminAuditLog(tx, auditContext, {
          action: 'USER_SUBSCRIPTION_GRANTED',
          requestId,
          targetUserId: userId,
          details: {
            subscriptionId: updatedSubscription.id,
            planId,
            hours,
            grantType: 'extension',
          },
        });

        return updatedSubscription;
      }

      const createdSubscription = await tx.subscription.create({
        data: {
          userId,
          planId,
          status: 'ACTIVE',
          provider: 'ADMIN',
          currentPeriodStart: now,
          currentPeriodEnd: new Date(now.getTime() + extensionMs),
        },
        include: { plan: true },
      });

      await createAdminAuditLog(tx, auditContext, {
        action: 'USER_SUBSCRIPTION_GRANTED',
        requestId,
        targetUserId: userId,
        details: {
          subscriptionId: createdSubscription.id,
          planId,
          hours,
          grantType: 'new',
        },
      });

      return createdSubscription;
    });

    return withEntitlement(subscription);
  }

  async grantPurchase(
    userId: string,
    productId: string,
    quantity: number,
    auditContext: AdminAuditContext,
    requestId?: string,
  ) {
    return this.auditedMutationOnce({
      requestId,
      auditContext,
      action: 'USER_PURCHASE_GRANTED',
      targetUserId: userId,
      parameters: { productId, quantity },
      loadGranted: ({ purchaseIds }) => prisma.oneTimePurchase.findMany({
        where: { id: { in: purchaseIds as string[] } },
      }),
    }, async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) throw new NotFoundError('Product not found');
      const purchases = await this.iapProductService.createAdminPurchases(userId, product, quantity, tx);

      await createAdminAuditLog(tx, auditContext, {
        action: 'USER_PURCHASE_GRANTED',
        requestId,
        targetUserId: userId,
        details: {
          productId,
          quantity,
          purchaseIds: purchases.map(purchase => purchase.id),
        },
      });

      return purchases;
    });
  }

  /**
   * The audit entry is written in the same transaction as the grant and is
   * unique per actor and request ID, so a repeated request returns the first result.
   */
  private async auditedMutationOnce<T>(
    request: {
      requestId?: string;
      auditContext: AdminAuditContext;
      action: string;
      targetUserId?: string;
      parameters: Record<string, unknown>;
      loadGranted: (details: Record<string, unknown>) => Promise<T>;
    },
    grant: (tx: Prisma.TransactionClient) => Promise<T>,
    prepare?: () => Promise<void>,
  ): Promise<T> {
    const { requestId, auditContext, action, targetUserId, parameters, loadGranted } = request;
    const { actorUserId } = auditContext;
    const loadPrevious = async (): Promise<T | null> => {
      const entry = requestId && await prisma.adminAuditLog.findUnique({
        where: { actorUserId_requestId: { actorUserId, requestId } },
      });
      if (!entry) {
        return null;
      }

      const details = entry.details as Record<string, unknown>;
      const isSameRequest = entry.action === action && entry.targetUserId === (targetUserId ?? null)
        && Object.entries(parameters).every(([name, value]) => isDeepStrictEqual(details[name], value));
      if (!isSameRequest) {
        throw new ConflictError('Request ID was already used for a different operation', 'REQUEST_ENDED');
      }
      await prisma.$transaction((tx) => authorizeMutation(tx, auditContext, targetUserId));
      return loadGranted(details);
    };

    const previous = await loadPrevious();
    if (previous) {
      return previous;
    }

    await prepare?.();
    try {
      return await prisma.$transaction(async (tx) => {
        await authorizeMutation(tx, auditContext, targetUserId);
        return grant(tx);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const granted = await loadPrevious();
        if (granted) {
          return granted;
        }
      }
      throw error;
    }
  }

  async listSubscriptionPlans() {
    return prisma.subscriptionPlan.findMany({
      orderBy: [{ priceCents: 'asc' }, { createdAt: 'desc' }],
    });
  }

  private async validateStripePlan(plan: {
    stripePriceId: string | null;
    priceCents: number;
    currency: string;
    interval: 'MONTH' | 'YEAR';
  }): Promise<void> {
    if (!plan.stripePriceId) return;
    const stripe = new StripeService();
    if (!stripe.isConfigured()) {
      throw new BadRequestError('Configure Stripe before assigning or editing a Stripe Price ID.');
    }
    const price = await stripe.retrievePriceIfExists(plan.stripePriceId);
    if (!price?.active) {
      throw new BadRequestError(`Stripe Price ${plan.stripePriceId} must exist and be active.`);
    }
    const interval = price.recurring?.interval;
    if (price.unit_amount !== plan.priceCents || price.currency.toUpperCase() !== plan.currency
      || interval !== plan.interval.toLowerCase() || price.recurring?.interval_count !== 1
      || price.recurring?.usage_type === 'metered') {
      throw new BadRequestError(
        `Plan terms must match Stripe Price ${price.id} (${price.unit_amount ?? 'variable'} ${price.currency.toUpperCase()} minor units, ${price.recurring?.interval_count ?? ''} ${interval ?? 'one-time'}). Use an active fixed recurring price billed every month or year.`,
      );
    }
  }

  async createSubscriptionPlan(input: UpsertSubscriptionPlanInput, auditContext: AdminAuditContext) {
    const data = {
      name: input.name!.trim(),
      description: normalizeNullableString(input.description) ?? null,
      priceCents: input.priceCents!,
      currency: normalizeCurrency(input.currency) || 'USD',
      interval: input.interval!,
      stripePriceId: normalizeNullableString(input.stripePriceId) ?? null,
      appleProductId: normalizeNullableString(input.appleProductId) ?? null,
      googleProductId: normalizeNullableString(input.googleProductId) ?? null,
    };
    const action = 'SUBSCRIPTION_PLAN_CREATED';
    return this.auditedMutationOnce({
      requestId: input.requestId,
      auditContext,
      action,
      parameters: { parameters: data },
      loadGranted: (details) => prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: details.planId as string } }),
    }, async (tx) => {
      const created = await tx.subscriptionPlan.create({ data });
      await createAdminAuditLog(tx, auditContext, {
        action,
        requestId: input.requestId,
        details: { planId: created.id, values: created, parameters: data },
      });
      return created;
    }, () => this.validateStripePlan(data));
  }

  async updateSubscriptionPlan(planId: string, input: UpsertSubscriptionPlanInput, auditContext: AdminAuditContext) {
    const data: Prisma.SubscriptionPlanUpdateInput = {};

    if (input.name !== undefined) {
      data.name = input.name.trim();
    }

    if (input.description !== undefined) {
      data.description = normalizeNullableString(input.description);
    }

    if (input.priceCents !== undefined) {
      data.priceCents = input.priceCents;
    }

    if (input.currency !== undefined) {
      data.currency = normalizeCurrency(input.currency) || 'USD';
    }

    if (input.interval !== undefined) {
      data.interval = input.interval;
    }

    if (input.stripePriceId !== undefined) {
      data.stripePriceId = normalizeNullableString(input.stripePriceId);
    }

    if (input.appleProductId !== undefined) {
      data.appleProductId = normalizeNullableString(input.appleProductId);
    }

    if (input.googleProductId !== undefined) {
      data.googleProductId = normalizeNullableString(input.googleProductId);
    }

    const changesTerms = [input.stripePriceId, input.priceCents, input.currency, input.interval]
      .some((value) => value !== undefined);
    const readTerms = (plan: { stripePriceId: string | null; priceCents: number; currency: string; interval: 'MONTH' | 'YEAR' }) => ({
      stripePriceId: plan.stripePriceId, priceCents: plan.priceCents, currency: plan.currency, interval: plan.interval,
    });
    const proposedTerms = (plan: Parameters<typeof readTerms>[0]) => ({
      stripePriceId: input.stripePriceId === undefined ? plan.stripePriceId : normalizeNullableString(input.stripePriceId) ?? null,
      priceCents: input.priceCents ?? plan.priceCents,
      currency: input.currency === undefined ? plan.currency : normalizeCurrency(input.currency) || 'USD',
      interval: input.interval ?? plan.interval,
    });
    const snapshot = changesTerms ? await prisma.subscriptionPlan.findUnique({ where: { id: planId } }) : null;
    if (changesTerms && !snapshot) throw new NotFoundError('Subscription plan not found');
    if (snapshot && !isDeepStrictEqual(readTerms(snapshot), proposedTerms(snapshot))) {
      await this.validateStripePlan(proposedTerms(snapshot));
    }

    return prisma.$transaction(async (tx) => {
      await authorizeMutation(tx, auditContext);
      await tx.$queryRaw`SELECT 1 FROM "SubscriptionPlan" WHERE "id" = ${planId} FOR UPDATE`;
      const existingPlan = await tx.subscriptionPlan.findUnique({ where: { id: planId } });
      if (!existingPlan) throw new NotFoundError('Subscription plan not found');
      if (snapshot && !isDeepStrictEqual(readTerms(snapshot), readTerms(existingPlan))) {
        throw new ConflictError('Plan terms changed during validation. Reload and try again.');
      }

      const proposed = proposedTerms(existingPlan);
      if (!isDeepStrictEqual(readTerms(existingPlan), proposed) && (proposed.stripePriceId || existingPlan.stripePriceId)) {
        if (await tx.subscription.count({ where: { planId, provider: 'STRIPE' } })) {
          throw new ConflictError('This plan has Stripe subscriptions. Create a replacement plan to preserve their terms.');
        }
      }
      if ((existingPlan.appleProductId && input.appleProductId !== undefined
          && normalizeNullableString(input.appleProductId) !== existingPlan.appleProductId)
        || (existingPlan.googleProductId && input.googleProductId !== undefined
          && normalizeNullableString(input.googleProductId) !== existingPlan.googleProductId)
        || ((existingPlan.appleProductId || existingPlan.googleProductId) && proposed.interval !== existingPlan.interval)) {
        throw new ConflictError('Keep store subscription identifiers and intervals for existing purchases. Use a replacement plan for new store terms.');
      }
      const updated = await tx.subscriptionPlan.update({ where: { id: planId }, data });
      await createAdminAuditLog(tx, auditContext, {
        action: 'SUBSCRIPTION_PLAN_UPDATED',
        details: { planId, changes: buildAuditChanges(existingPlan, data as Record<string, unknown>) },
      });
      return updated;
    });
  }

  async listProducts() {
    const products = await prisma.product.findMany({
      orderBy: [{ priceCents: 'asc' }, { createdAt: 'desc' }],
    });
    return products.map((product) => ({ ...product, isGrantable: isGrantableProduct(product) }));
  }

  async createProduct(input: UpsertProductInput, auditContext: AdminAuditContext) {
    const metadata = input.purchaseEffect !== undefined
      ? this.mergePurchaseEffect(input.metadata, input.purchaseEffect) : input.metadata;
    const data = {
      name: input.name!.trim(),
      description: normalizeNullableString(input.description) ?? null,
      priceCents: input.priceCents!,
      currency: normalizeCurrency(input.currency) || 'USD',
      isConsumable: input.isConsumable ?? true,
      value: input.value ?? 0,
      ...(metadata !== undefined ? { metadata: normalizeMetadata(metadata) } : {}),
      stripeProductId: normalizeNullableString(input.stripeProductId) ?? null,
      appleProductId: normalizeNullableString(input.appleProductId) ?? null,
      googleProductId: normalizeNullableString(input.googleProductId) ?? null,
    };
    const parameters = { ...data, metadata: metadata ?? null };
    const action = 'PRODUCT_CREATED';
    return this.auditedMutationOnce({
      requestId: input.requestId,
      auditContext,
      action,
      parameters: { parameters },
      loadGranted: (details) => prisma.product.findUniqueOrThrow({ where: { id: details.productId as string } }),
    }, async (tx) => {
      if (data.stripeProductId || data.appleProductId || data.googleProductId || (metadata && typeof metadata === 'object' && 'purchaseEffect' in metadata)) {
        resolvePurchaseEffect({ ...data, legacyPurchaseEffect: false, metadata: (metadata ?? null) as Prisma.JsonValue });
      }
      const created = await tx.product.create({ data });
      await createAdminAuditLog(tx, auditContext, {
        action,
        requestId: input.requestId,
        details: { productId: created.id, values: created, parameters },
      });
      return created;
    });
  }

  private mergePurchaseEffect(metadata: unknown, effect: UpsertProductInput['purchaseEffect']): Prisma.InputJsonObject {
    const merged = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...metadata } as Prisma.InputJsonObject : {};
    if (effect) return { ...merged, purchaseEffect: effect };
    return Object.fromEntries(Object.entries(merged).filter(([key]) => key !== 'purchaseEffect'));
  }

  async updateProduct(productId: string, input: UpsertProductInput, auditContext: AdminAuditContext) {
    const data: Prisma.ProductUpdateInput = {};

    if (input.name !== undefined) {
      data.name = input.name.trim();
    }

    if (input.description !== undefined) {
      data.description = normalizeNullableString(input.description);
    }

    if (input.priceCents !== undefined) {
      data.priceCents = input.priceCents;
    }

    if (input.currency !== undefined) {
      data.currency = normalizeCurrency(input.currency) || 'USD';
    }

    if (input.isConsumable !== undefined) {
      data.isConsumable = input.isConsumable;
    }

    if (input.value !== undefined) {
      data.value = input.value;
    }

    if (input.metadata !== undefined) {
      data.metadata = normalizeMetadata(input.metadata);
    }

    if (input.stripeProductId !== undefined) {
      data.stripeProductId = normalizeNullableString(input.stripeProductId);
    }

    if (input.appleProductId !== undefined) {
      data.appleProductId = normalizeNullableString(input.appleProductId);
    }

    if (input.googleProductId !== undefined) {
      data.googleProductId = normalizeNullableString(input.googleProductId);
    }

    return prisma.$transaction(async (tx) => {
      await authorizeMutation(tx, auditContext);
      await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
      const existingProduct = await tx.product.findUnique({
        where: { id: productId },
      });

      if (!existingProduct) {
        throw new NotFoundError('Product not found');
      }

      if (input.purchaseEffect !== undefined) {
        data.metadata = normalizeMetadata(this.mergePurchaseEffect(
          input.metadata === undefined ? existingProduct.metadata : input.metadata, input.purchaseEffect,
        ));
      }
      const updated = await tx.product.update({ where: { id: productId }, data });
      // A store may deliver a receipt for its SKU long after it was bought.
      if ((existingProduct.appleProductId || existingProduct.googleProductId)
        && (['appleProductId', 'googleProductId'] as const).some((field) => existingProduct[field] && existingProduct[field] !== updated[field])) {
        throw new ConflictError('Keep existing store identifiers for receipt recovery. Create a replacement product for a new SKU.');
      }
      if ((existingProduct.appleProductId || existingProduct.googleProductId)
        && (existingProduct.isConsumable !== updated.isConsumable
          || JSON.stringify(resolvePurchaseEffect(existingProduct)) !== JSON.stringify(resolvePurchaseEffect(updated)))) {
        throw new ConflictError('A store SKU keeps its purchase effect. Create a replacement product for new terms.');
      }
      if (updated.stripeProductId || updated.appleProductId || updated.googleProductId || (updated.metadata && typeof updated.metadata === 'object' && 'purchaseEffect' in updated.metadata)) {
        resolvePurchaseEffect(updated);
      }
      await createAdminAuditLog(tx, auditContext, {
        action: 'PRODUCT_UPDATED',
        details: { productId, changes: buildAuditChanges(existingProduct, data as Record<string, unknown>) },
      });
      return updated;
    });
  }
}
