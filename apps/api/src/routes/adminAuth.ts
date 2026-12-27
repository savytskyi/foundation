import express from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import { requireAdmin } from '../middleware/adminAuth';
import { adminSchemas, validate } from '../middleware/validation';
import * as adminAuthController from '../controllers/adminAuthController';
import { createAdminMfaEnrollmentLimiter, createLoginLimiters } from '../middleware/rateLimits';

const router = express.Router();
const loginLimiters = createLoginLimiters();
const adminMfaEnrollmentLimiter = createAdminMfaEnrollmentLimiter();

router.post('/login', validate(adminSchemas.login), ...loginLimiters, asyncHandler(adminAuthController.login));
router.post('/refresh', asyncHandler(adminAuthController.refresh));
router.get('/me', authenticate, requireAdmin, asyncHandler(adminAuthController.me));
router.post(
  '/mfa/setup',
  authenticate,
  requireAdmin,
  validate(adminSchemas.setupAdminMfa),
  adminMfaEnrollmentLimiter,
  asyncHandler(adminAuthController.setupMfa),
);
router.post(
  '/mfa/verify',
  authenticate,
  requireAdmin,
  validate(adminSchemas.verifyAdminMfa),
  adminMfaEnrollmentLimiter,
  asyncHandler(adminAuthController.verifyMfaSetup),
);
router.post('/logout', asyncHandler(adminAuthController.logout));

export default router;
