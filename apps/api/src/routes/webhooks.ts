import express from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import * as webhookController from '../controllers/webhooksController';

export function webhookRoutes({ billing, calls }: { billing: boolean; calls: boolean }) {
  const router = express.Router();
  if (billing) {
    router.post('/stripe', asyncHandler(webhookController.handleStripeWebhook));
    router.post('/apple', express.json(), asyncHandler(webhookController.handleAppleWebhook));
  }
  if (calls) router.post('/livekit', asyncHandler(webhookController.handleLiveKitWebhook));
  return router;
}

export default webhookRoutes({ billing: true, calls: true });
