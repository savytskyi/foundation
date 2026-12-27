import { logger } from '../lib/logger';
import { Request, Response } from 'express';
import { StripeService } from '../services/stripeService';
import { BadRequestError, ServiceUnavailableError } from '../lib/errors';
import { StripeWebhookHandler } from '../services/webhookHandlers/stripeWebhookHandlers';
import { AppleWebhookHandler } from '../services/webhookHandlers/appleWebhookHandlers';
import { CallService } from '../services/callService';
import { WebhookReceiver } from 'livekit-server-sdk';

// Every provider repeats a delivery until it gets a 2xx. The status is for us: 400
// means the delivery was refused, 503 that a genuine one could not be processed.

export const handleStripeWebhook = async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['stripe-signature'] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    throw new BadRequestError('Stripe webhook secret not configured');
  }

  if (!signature) {
    throw new BadRequestError('Missing Stripe signature');
  }

  let event;
  try {
    event = await new StripeService().constructWebhookEvent(
      req.body,
      signature,
      webhookSecret
    );
  } catch (error) {
    logger.error('Stripe webhook error:', error);
    throw new BadRequestError((error as Error).message.includes('signature')
      ? 'Invalid Stripe signature'
      : 'Stripe webhook processing failed');
  }

  logger.info(`Received Stripe webhook: ${event.type}`);

  if (!await new StripeWebhookHandler().handleEvent(event)) {
    throw new ServiceUnavailableError('Webhook handling failed');
  }
  res.status(200).json({ received: true });
};

export const handleAppleWebhook = async (req: Request, res: Response): Promise<void> => {
  const payload = req.body;

  if (!payload?.signedPayload) {
    const error = new BadRequestError('Apple webhook processing failed');
    logger.error('Apple webhook error:', error);
    throw error;
  }

  logger.info('Received Apple App Store notification');

  let isAccepted: boolean;
  try {
    isAccepted = await new AppleWebhookHandler().handleNotification(payload);
  } catch (error) {
    logger.error('Apple webhook error:', error);
    throw new ServiceUnavailableError('Apple webhook processing failed');
  }

  if (!isAccepted) {
    throw new BadRequestError('Apple webhook handling failed');
  }
  res.status(200).json({ received: true });
};

export const handleLiveKitWebhook = async (req: Request, res: Response): Promise<void> => {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const authHeader = req.headers.authorization;

  if (!apiKey || !apiSecret) {
    throw new BadRequestError('LiveKit not configured');
  }

  if (!authHeader) {
    throw new BadRequestError('Missing LiveKit authorization');
  }

  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString('utf8')
    : JSON.stringify(req.body ?? {});

  let event;
  try {
    event = await new WebhookReceiver(apiKey, apiSecret).receive(rawBody, authHeader);
  } catch (error) {
    logger.error('LiveKit webhook error:', error);
    throw new BadRequestError('LiveKit webhook processing failed');
  }

  logger.info(`Received LiveKit webhook: ${event.event}`);

  try {
    await new CallService().handleLiveKitWebhook(event);
  } catch (error) {
    logger.error('LiveKit webhook error:', error);
    throw new ServiceUnavailableError('LiveKit webhook processing failed');
  }
  res.status(200).json({ received: true });
};
