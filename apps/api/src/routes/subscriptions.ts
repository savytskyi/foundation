import { requireCheckout } from '../middleware/billingAvailability';
import express from 'express';
import { subscriptionSchemas, validate } from '../middleware/validation';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as subscriptionController from '../controllers/subscriptionsController';

const router = express.Router();

// Subscription plan endpoints
router.get('/plans', authenticate, asyncHandler(subscriptionController.getSubscriptionPlans));

// User subscription endpoints
router.get('/user-subscriptions', authenticate, asyncHandler(subscriptionController.getUserSubscriptions));
router.get('/:subscriptionId', authenticate, asyncHandler(subscriptionController.getSubscriptionDetail));

// Stripe subscription management
router.post('/create-stripe-subscription', authenticate, validate(subscriptionSchemas.createStripeSubscription), requireCheckout('subscription'), asyncHandler(subscriptionController.createStripeSubscription));
router.post('/cancel-subscription', authenticate, validate(subscriptionSchemas.cancelSubscription), asyncHandler(subscriptionController.cancelSubscription));

// IAP (In-App Purchase) subscription management
router.post('/accept-iap-offer', authenticate, validate(subscriptionSchemas.acceptIapOffer), asyncHandler(subscriptionController.acceptIapOffer));
router.post('/sync-iap-subscriptions', authenticate, validate(subscriptionSchemas.syncIAP), asyncHandler(subscriptionController.syncIAPSubscriptions));

export default router;
