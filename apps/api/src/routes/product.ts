import { requireCheckout } from '../middleware/billingAvailability';
import express from 'express';
import { productSchemas, validate } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as productController from '../controllers/productController';

const router = express.Router();

// Product endpoints
router.get('/', authenticate, asyncHandler(productController.getProducts));

// Purchase endpoints
router.post(
  '/purchase-with-stripe',
  authenticate,
  validate(productSchemas.purchaseWithStripe),
  requireCheckout('purchase'),
  asyncHandler(productController.purchaseWithStripe)
);
router.post(
  '/finalize-stripe-purchase',
  authenticate,
  validate(productSchemas.finalizeStripePurchase),
  asyncHandler(productController.finalizeStripePurchase)
);

export default router;
