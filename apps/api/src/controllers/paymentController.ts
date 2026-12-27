import { serializePaymentMethod } from '../services/serializeBilling';
import { logger } from '../lib/logger';
import { Request, Response } from 'express';
import { throwPaymentError } from '../utils/paymentError';
import prisma from '../lib/database';
import { StripeService } from '../services/stripeService';
import { BadRequestError, NotFoundError } from '../lib/errors';
import { getRouteParam } from '../utils/requestParams';

export const getPaymentMethods = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  if (user.stripeCustomerId) await new StripeService().reconcileDefaultPaymentMethod(user);

  const paymentMethods = await prisma.paymentMethod.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
  });

  res.json(paymentMethods.map(serializePaymentMethod));
};

export const getInvoices = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;

  if (!user.stripeCustomerId) {
    res.json([]);
    return;
  }

  try {
    const stripeService = new StripeService();
    const invoices = await stripeService.listInvoices(user.stripeCustomerId);

    res.json(invoices);
  } catch (error) {
    logger.error('Error loading invoices:', error);
    throwPaymentError(error);
  }
};

export const createSetupIntent = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;

  try {
    const stripeService = new StripeService();
    const setupIntent = await stripeService.createSetupIntent(user);

    res.json({
      clientSecret: setupIntent.client_secret,
      setupIntentId: setupIntent.id,
    });
  } catch (error) {
    logger.error('Error creating setup intent:', error);
    throwPaymentError(error);
  }
};

export const addPaymentMethod = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const paymentMethodId = typeof req.body.paymentMethodId === 'string'
    ? req.body.paymentMethodId.trim()
    : '';
  const makeDefault = typeof req.body.makeDefault === 'boolean'
    ? req.body.makeDefault
    : undefined;
  const isDefault = typeof req.body.isDefault === 'boolean'
    ? req.body.isDefault
    : undefined;
  const shouldMakeDefault = makeDefault ?? isDefault ?? false;

  if (!paymentMethodId) {
    throw new BadRequestError('Payment method ID is required');
  }

  try {
    const stripeService = new StripeService();
    const paymentMethod = await stripeService.attachPaymentMethod(
      user,
      paymentMethodId,
      shouldMakeDefault
    );

    res.status(201).json(serializePaymentMethod(paymentMethod));
  } catch (error) {
    logger.error('Error adding payment method:', error);
    throwPaymentError(error);
  }
};

export const setDefaultPaymentMethod = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const paymentMethodId = getRouteParam(req, 'paymentMethodId');

  const paymentMethod = await prisma.paymentMethod.findFirst({
    where: {
      id: paymentMethodId,
      userId: user.id,
    },
  });

  if (!paymentMethod) {
    throw new NotFoundError('Payment method not found');
  }

  try {
    const stripeService = new StripeService();

    res.json(serializePaymentMethod(await stripeService.selectDefaultPaymentMethod(user, paymentMethod)));
  } catch (error) {
    logger.error('Error setting default payment method:', error);
    throwPaymentError(error);
  }
};

export const removePaymentMethod = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const paymentMethodId = getRouteParam(req, 'paymentMethodId');

  const paymentMethod = await prisma.paymentMethod.findFirst({
    where: {
      id: paymentMethodId,
      userId,
    },
  });

  if (!paymentMethod) {
    throw new NotFoundError('Payment method not found');
  }

  try {
    const stripeService = new StripeService();

    await stripeService.removePaymentMethod(req.user!, paymentMethodId);

    res.status(204).send();
  } catch (error) {
    logger.error('Error removing payment method:', error);
    throwPaymentError(error);
  }
};
