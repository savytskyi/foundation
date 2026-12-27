import { serializeProduct, serializePurchase } from '../services/serializeBilling';
import { isGrantableProduct } from '../services/purchaseEffects';
import { logger } from '../lib/logger';
import {Request, Response} from 'express';
import { throwPaymentError } from '../utils/paymentError';
import prisma from '../lib/database';
import { BadRequestError, NotFoundError } from '../lib/errors';
import {IapProductService, PREMIUM_PACK_IDS} from "../services/iapProductService";
import { saveUserAttribution } from '../services/userAttributionService';

export const getProducts = async (req: Request, res: Response): Promise<void> => {
  const [products, grants] = await Promise.all([
    prisma.product.findMany({ orderBy: { priceCents: 'asc' } }),
    prisma.oneTimePurchase.findMany({
      where: {
        userId: req.user!.id, status: 'SUCCEEDED', paymentAccessRevoked: false,
        awaitingFulfillment: false, product: { isConsumable: false },
      },
      select: { productId: true },
      distinct: ['productId'],
    }),
  ]);
  const owned = new Set(grants.map(({ productId }) => productId));
  res.json(products.filter(isGrantableProduct).map((product) => ({
    ...serializeProduct(product), isOwned: owned.has(product.id),
  })));
};

export const getUserCredits = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;

  const user = await prisma.user.findUnique({
    where: {id: userId},
    select: {credits: true},
  });

  res.json({
    credits: user?.credits || 0,
  });
};

export const getUserPremiumPack = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;

  // Check if user has purchased premium pack
  const premiumPackPurchase = await prisma.oneTimePurchase.findFirst({
    where: {
      userId,
      status: 'SUCCEEDED',
      paymentAccessRevoked: false,
      OR: [
        { grantedPremiumPack: true },
        {
          // Existing records used the catalog to determine pack eligibility.
          grantedPremiumPack: null,
          product: {
            OR: [
              { metadata: { path: ['type'], equals: 'premium_pack' } },
              { id: { in: PREMIUM_PACK_IDS } },
              { appleProductId: { in: PREMIUM_PACK_IDS } },
              { googleProductId: { in: PREMIUM_PACK_IDS } },
              { stripeProductId: { in: PREMIUM_PACK_IDS } },
            ],
          },
        },
      ],
    },
    include: {
      product: true,
    },
  });

  res.json({
    hasPremiumPack: !!premiumPackPurchase,
  });
};

export const purchaseWithStripe = async (req: Request, res: Response): Promise<void> => {
  let user = req.user!;
  const productId = typeof req.body.productId === 'string'
    ? req.body.productId.trim()
    : '';
  const stripeProductId = typeof req.body.stripeProductId === 'string'
    ? req.body.stripeProductId.trim()
    : '';
  const paymentMethodId = typeof req.body.paymentMethodId === 'string'
    ? req.body.paymentMethodId.trim()
    : '';
  const requestId = typeof req.body.requestId === 'string'
    ? req.body.requestId.trim()
    : '';
  const { attribution } = req.body;

  if (!productId || !requestId) {
    throw new BadRequestError('Product ID and request ID are required');
  }

  const product = await prisma.product.findUnique({
    where: {id: productId},
  });

  if (!product) {
    throw new NotFoundError('Product not found');
  }

  let effectivePaymentMethodId: string | null = null;

  if (paymentMethodId) {
    const paymentMethod = await prisma.paymentMethod.findFirst({
      where: {
        userId: user.id,
        stripePaymentMethodId: paymentMethodId,
      },
    });

    if (!paymentMethod?.stripePaymentMethodId) {
      throw new BadRequestError('Payment method not found for user');
    }

    effectivePaymentMethodId = paymentMethod.stripePaymentMethodId;
  } else {
    const defaultPaymentMethod = await prisma.paymentMethod.findFirst({
      where: {
        userId: user.id,
        isDefault: true,
        stripePaymentMethodId: { not: null },
      },
    });

    if (!defaultPaymentMethod?.stripePaymentMethodId) {
      throw new BadRequestError('No default payment method configured');
    }

    effectivePaymentMethodId = defaultPaymentMethod.stripePaymentMethodId;
  }

  const storeService = new IapProductService();

  user = await saveUserAttribution(user, attribution);

  try {
    const { purchase, paymentIntent } = await storeService.createStripePurchase(
      user,
      product,
      effectivePaymentMethodId,
      requestId,
      { revision: req.body.offerRevision, stripeProductId },
    );
    res.status(201).json({
      purchase: serializePurchase(purchase, product),
      paymentIntentClientSecret: paymentIntent?.client_secret,
      paymentIntentStatus: paymentIntent?.status,
    });
  } catch (error) {
    logger.error('Error creating Stripe purchase:', error);
    throwPaymentError(error);
  }
};

export const finalizeStripePurchase = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const purchaseId = typeof req.body.purchaseId === 'string'
    ? req.body.purchaseId.trim()
    : '';

  if (!purchaseId) {
    throw new BadRequestError('Purchase ID is required');
  }

  const storeService = new IapProductService();

  try {
    const { purchase, paymentIntent } = await storeService.finalizeStripePurchase(
      userId,
      purchaseId,
    );

    res.json({
      purchase: serializePurchase(purchase, purchase.product),
      paymentIntentStatus: paymentIntent.status,
    });
  } catch (error) {
    logger.error('Error finalizing Stripe purchase:', error);
    throwPaymentError(error);
  }
};

export const getUserPurchases = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const rawLimit = req.query.limit;
  const limit = rawLimit === undefined ? undefined : Number(rawLimit);
  if (limit !== undefined && (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)) {
    throw new BadRequestError('Purchase history limit must be an integer from 1 to 100.');
  }

  const purchases = await prisma.oneTimePurchase.findMany({
    where: {userId},
    include: {
      product: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });

  res.json(purchases.map((purchase) => serializePurchase(purchase, purchase.product)));
};
