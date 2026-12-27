import Joi from 'joi';
import express from 'express';
import { emailSchema, settingsSchemas, validate } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import { createCredentialCheckLimiter } from '../middleware/rateLimits';
import * as settingsController from '../controllers/settingsController';

const router = express.Router();
const credentialCheckLimiter = createCredentialCheckLimiter();

// Profile management
router.put('/profile', authenticate, validate(settingsSchemas.updateProfile), asyncHandler(settingsController.updateUserProfile));

// Email update
router.post('/email/request-update', authenticate, validate(settingsSchemas.requestEmailUpdate), credentialCheckLimiter, asyncHandler(settingsController.requestEmailUpdate));
router.post('/email/verify-update', authenticate, validate(settingsSchemas.verifyEmailUpdate), asyncHandler(settingsController.verifyEmailUpdate));
router.get('/email/verify-update', asyncHandler(settingsController.verifyEmailUpdateFromLink));

// Social account connections
router.post('/social/connect', authenticate, validate(settingsSchemas.connectSocial), credentialCheckLimiter, asyncHandler(settingsController.connectSocialAccount));
router.delete('/social/:provider', authenticate, asyncHandler(settingsController.disconnectSocialAccount));

// Account deletion
router.delete('/account', authenticate, validate(settingsSchemas.deleteAccount), credentialCheckLimiter, asyncHandler(settingsController.deleteAccount));

// Legal pages
router.get('/privacy-policy', asyncHandler(settingsController.getPrivacyPolicy));
router.get('/terms-of-service', asyncHandler(settingsController.getTermsOfService));

// Support
// The support route owns its input contract. The validation middleware exposes it to OpenAPI.
export const supportRequestSchema = Joi.object({
  title: Joi.string().trim().min(1).max(200).required(),
  email: emailSchema.empty('').optional(),
  description: Joi.string().trim().min(10).max(5000).required(),
  isBugReport: Joi.boolean().optional(),
});
router.post('/support', authenticate, validate(supportRequestSchema), asyncHandler(settingsController.submitSupportRequest));

// FAQs
router.get('/faqs', authenticate, asyncHandler(settingsController.getFAQs));

export default router;
