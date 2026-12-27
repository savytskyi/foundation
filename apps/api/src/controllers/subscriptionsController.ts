import { logger } from '../lib/logger';
import { Request, Response } from 'express';
import { throwPaymentError } from '../utils/paymentError';
import prisma from '../lib/database';
import { BadRequestError, NotFoundError } from '../lib/errors';
import { SubscriptionService } from '../services/subscriptionService';
import { serializePlan, serializeSubscription } from '../services/serializeBilling';
import { syncStorePurchases } from '../services/iapSyncService';
import { saveUserAttribution } from '../services/userAttributionService';
import { getRouteParam } from '../utils/requestParams';
import { acceptNativeCheckout } from '../services/nativeCheckout';

export const getSubscriptionPlans = async (_req: Request, res: Response): Promise<void> => {
  const plans = await prisma.subscriptionPlan.findMany({
    orderBy: { priceCents: 'asc' },
  });

  res.json(plans.map(serializePlan));
};

export const getUserSubscriptions = async (req: Request, res: Response): Promise<void> => {
  const service = new SubscriptionService();
  if (req.query?.includeManageable === 'true') {
    res.json((await service.listBillingSubscriptions(req.user!.id)).map((row) => serializeSubscription(row, true)));
    return;
  }
  res.json((await service.listEntitledSubscriptions(req.user!.id)).map((row) => serializeSubscription(row)));
};

export const getSubscriptionDetail = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const subscriptionId = getRouteParam(req, 'subscriptionId');

  const subscription = await prisma.subscription.findFirst({
    where: {
      id: subscriptionId,
      userId,
    },
    include: {
      plan: true,
    },
  });

  if (!subscription) {
    throw new NotFoundError('Subscription not found');
  }

  res.json(serializeSubscription(subscription));
};

export const createStripeSubscription = async (req: Request, res: Response): Promise<void> => {
  let user = req.user!;
  const { planId, requestId, attribution } = req.body;
  const paymentMethodId = typeof req.body.paymentMethodId === 'string'
    ? req.body.paymentMethodId.trim()
    : '';

  if (!paymentMethodId) {
    throw new BadRequestError('Payment method ID is required');
  }

  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
  });

  if (!plan) {
    throw new NotFoundError('Subscription plan not found');
  }

  const paymentMethod = await prisma.paymentMethod.findFirst({
    where: {
      userId: user.id,
      stripePaymentMethodId: paymentMethodId,
    },
  });

  if (!paymentMethod?.stripePaymentMethodId) {
    throw new BadRequestError('Payment method not found for user');
  }

  const subscriptionService = new SubscriptionService();

  user = await saveUserAttribution(user, attribution);

  try {
    const {
      subscription,
      paymentIntentClientSecret,
      paymentIntentStatus,
      subscriptionAction,
      paidInvoiceAmount,
    } = await subscriptionService.createStripeSubscription(
      user,
      plan,
      paymentMethod.stripePaymentMethodId,
      requestId,
      { revision: req.body.offerRevision },
    );

    const result = await prisma.subscription.findUnique({
      where: { id: subscription.id },
      include: { plan: true },
    });

    res.status(201).json({
      subscription: result && serializeSubscription(result),
      paymentIntentClientSecret,
      paymentIntentStatus,
      subscriptionAction,
      paidInvoiceAmount,
    });
  } catch (error) {
    logger.error('Error creating Stripe subscription:', error);
    throwPaymentError(error);
  }
};

export const cancelSubscription = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { subscriptionId } = req.body;

  const subscription = await prisma.subscription.findFirst({
    where: {
      id: subscriptionId,
      userId,
      status: {
        in: ['ACTIVE', 'TRIALING', 'PAST_DUE'],
      },
    },
  });

  if (!subscription) {
    throw new NotFoundError('Cancelable subscription not found');
  }

  // Check if this is an IAP subscription
  if (subscription.provider === 'APPLE' || subscription.provider === 'GOOGLE') {
    throw new BadRequestError(
      `This subscription was purchased through ${subscription.provider} and must be canceled through the ${subscription.provider} store.`
    );
  }

  const subscriptionService = new SubscriptionService();

  try {
    const canceledSubscription = await subscriptionService.cancelSubscription(subscription);

    const result = await prisma.subscription.findUnique({
      where: { id: canceledSubscription.id },
      include: { plan: true },
    });

    res.json(result && serializeSubscription(result));
  } catch (error) {
    logger.error('Error canceling subscription:', error);
    throwPaymentError(error);
  }
};

export const acceptIapOffer = async (req: Request, res: Response): Promise<void> => {
  if (req.app.locals.features?.checkout === false) {
    res.status(503).json({ error: 'New checkout is temporarily paused. Please try again later.' });
    return;
  }
  res.status(201).json({ attemptId: await acceptNativeCheckout(req.user!, req.body) });
};

export const syncIAPSubscriptions = async (req: Request, res: Response): Promise<void> => {
  // Saved first, so that new purchases carry it.
  const user = await saveUserAttribution(req.user!, req.body.attribution);
  const iapSync = await syncStorePurchases(user, req.body);
  const subscriptions = await new SubscriptionService().listEntitledSubscriptions(user.id);

  res.json({
    subscriptions: subscriptions.map((row) => serializeSubscription(row)),
    iapSync,
  });
};
