import { requireBilling } from '../middleware/billingAvailability';
import express from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import { createCredentialCheckLimiter } from '../middleware/rateLimits';
import {
  requireAdmin,
  requireAdminMfaSession,
  requireAdminMfa,
  requireAdminRole,
  requireUserUpdateAuthorization,
} from '../middleware/adminAuth';
import { adminSchemas, validate } from '../middleware/validation';
import * as adminController from '../controllers/adminController';

const router = express.Router();

router.use(authenticate, requireAdmin, requireAdminMfaSession, createCredentialCheckLimiter());

router.get('/users', asyncHandler(adminController.listUsers));
router.get('/users/:userId', asyncHandler(adminController.getUserDetail));
router.patch(
  '/users/:userId',
  validate(adminSchemas.updateUser),
  (req, res, next) => 'credits' in req.body ? requireBilling(req, res, next) : next(),
  requireUserUpdateAuthorization,
  asyncHandler(adminController.updateUser),
);
router.post(
  '/users/:userId/subscriptions',
  requireBilling,
  validate(adminSchemas.grantSubscription),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.grantUserSubscription),
);
router.post(
  '/users/:userId/purchases',
  requireBilling,
  validate(adminSchemas.grantPurchase),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.grantUserPurchase),
);

router.get('/subscription-plans', requireBilling, asyncHandler(adminController.listSubscriptionPlans));
router.post(
  '/subscription-plans',
  requireBilling,
  validate(adminSchemas.createSubscriptionPlan),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.createSubscriptionPlan),
);
router.patch(
  '/subscription-plans/:planId',
  requireBilling,
  validate(adminSchemas.updateSubscriptionPlan),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.updateSubscriptionPlan),
);

router.get('/products', requireBilling, asyncHandler(adminController.listProducts));
router.post(
  '/products',
  requireBilling,
  validate(adminSchemas.createProduct),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.createProduct),
);
router.patch(
  '/products/:productId',
  requireBilling,
  validate(adminSchemas.updateProduct),
  requireAdminRole(['BILLING', 'SUPER_ADMIN']),
  requireAdminMfa,
  asyncHandler(adminController.updateProduct),
);

export default router;
