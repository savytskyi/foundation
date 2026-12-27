import express from "express";
import { authSchemas, validate } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import { requireTurnstile } from '../middleware/turnstile';
import * as authController from '../controllers/authController';
import { renderTurnstilePage } from '../controllers/turnstilePageController';
import {
  createCredentialCheckLimiter,
  createLoginLimiters,
  createPasswordResetConfirmLimiter,
  createPasswordResetRequestLimiter,
  createPhoneVerificationLimiter,
  createSmsIpLimiter,
  createSmsRequestLimiter,
} from '../middleware/rateLimits';

const router = express.Router();
const loginLimiters = createLoginLimiters();
const credentialCheckLimiter = createCredentialCheckLimiter();
const smsIpLimiter = createSmsIpLimiter();
const smsRequestLimiter = createSmsRequestLimiter();
const phoneVerificationLimiter = createPhoneVerificationLimiter();
const passwordResetRequestLimiter = createPasswordResetRequestLimiter();
const passwordResetConfirmLimiter = createPasswordResetConfirmLimiter();

// Basic authentication
router.post('/register', validate(authSchemas.register), asyncHandler(authController.register));
router.post('/login', validate(authSchemas.login), ...loginLimiters, asyncHandler(authController.login));
router.post('/refresh', asyncHandler(authController.refreshToken));
router.post('/logout', asyncHandler(authController.logout));

// Email verification
router.get('/verify-email', asyncHandler(authController.verifyEmail));
router.post('/resend-verification', authenticate, asyncHandler(authController.resendVerificationEmail));
router.get('/email-verification-status', authenticate, asyncHandler(authController.checkEmailVerificationStatus));

// Phone authentication
router.get('/turnstile', renderTurnstilePage);
router.post('/phone/request', validate(authSchemas.phoneLoginRequest), smsIpLimiter, requireTurnstile, ...smsRequestLimiter, asyncHandler(authController.phoneLoginRequest));
router.post('/phone/verify', validate(authSchemas.phoneLoginVerify), ...phoneVerificationLimiter, asyncHandler(authController.phoneLoginVerify));
router.post('/phone/update', authenticate, validate(authSchemas.phoneLoginRequest), smsIpLimiter, ...smsRequestLimiter, asyncHandler(authController.phoneUpdateRequest));
router.post('/phone/update/verify', authenticate, validate(authSchemas.phoneUpdateVerify), credentialCheckLimiter, ...phoneVerificationLimiter, asyncHandler(authController.phoneUpdateVerify));

// Social authentication
router.post('/google', validate(authSchemas.socialAuth), asyncHandler(authController.googleAuth));
router.get('/apple', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    native: Boolean(process.env.APPLE_APP_ID?.trim()),
    web: Boolean(process.env.APPLE_CLIENT_ID?.trim()),
  });
});
router.post('/apple', validate(authSchemas.socialAuth), asyncHandler(authController.appleAuth));
router.post('/apple/callback', asyncHandler(authController.appleWebCallback));
router.post('/facebook', validate(authSchemas.socialAuth), asyncHandler(authController.facebookAuth));

// Password reset
router.post('/password-reset', validate(authSchemas.passwordResetRequest), ...passwordResetRequestLimiter, asyncHandler(authController.passwordResetRequest));
router.post('/password-reset/confirm/:uidb64/:token', validate(authSchemas.passwordResetConfirm), passwordResetConfirmLimiter, asyncHandler(authController.passwordResetConfirm));


export default router;
