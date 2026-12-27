import express from 'express';
import { paymentSchemas, validate, validateParams } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as paymentController from '../controllers/paymentController';

const router = express.Router();

// Payment method management
router.get('/payment-methods', authenticate, asyncHandler(paymentController.getPaymentMethods));
router.get('/invoices', authenticate, asyncHandler(paymentController.getInvoices));
router.post(
  '/create-setup-intent',
  authenticate,
  validate(paymentSchemas.emptyBody),
  asyncHandler(paymentController.createSetupIntent)
);
router.post(
  '/add-payment-method',
  authenticate,
  validate(paymentSchemas.addPaymentMethod),
  asyncHandler(paymentController.addPaymentMethod)
);
router.post(
  '/payment-methods/:paymentMethodId/set-default',
  authenticate,
  validateParams(paymentSchemas.paymentMethodParams),
  validate(paymentSchemas.emptyBody),
  asyncHandler(paymentController.setDefaultPaymentMethod)
);
router.delete(
  '/payment-methods/:paymentMethodId',
  authenticate,
  validateParams(paymentSchemas.paymentMethodParams),
  validate(paymentSchemas.emptyBody),
  asyncHandler(paymentController.removePaymentMethod)
);

export default router;
