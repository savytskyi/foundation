import { requireBilling } from '../middleware/billingAvailability';
import express from 'express';
import { userSchemas, validate } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as userController from '../controllers/userController';
import * as productController from '../controllers/productController';

const router = express.Router();

// User profile endpoints
router.get('/me', authenticate, asyncHandler(userController.getProfile));
router.put('/profile', authenticate, validate(userSchemas.updateProfile), asyncHandler(userController.updateProfile));
router.post('/profile/photo', authenticate, asyncHandler(userController.uploadProfilePhoto));
router.put('/consent', authenticate, validate(userSchemas.consent), asyncHandler(userController.updateConsent));
router.post('/attribution', authenticate, validate(userSchemas.attribution), asyncHandler(userController.updateAttribution));

// Push notification endpoints
router.get('/push-tokens', authenticate, asyncHandler(userController.getPushTokens));
router.post('/push-tokens', authenticate, validate(userSchemas.pushToken), asyncHandler(userController.registerPushToken));
router.delete('/push-tokens/:tokenId', authenticate, asyncHandler(userController.deletePushToken));

router.get('/credits', requireBilling, authenticate, asyncHandler(productController.getUserCredits));
router.get('/premium-pack', requireBilling, authenticate, asyncHandler(productController.getUserPremiumPack));
router.get('/purchases', requireBilling, authenticate, asyncHandler(productController.getUserPurchases));

// Debug push notification (development only)
if (process.env.NODE_ENV === 'development') {
  router.post('/debug-push', authenticate, asyncHandler(userController.debugPushNotification));
  router.post('/debug-push-delayed', authenticate, asyncHandler(userController.debugPushNotificationDelayed));
}

export default router;
