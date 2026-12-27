import { jest } from '@jest/globals';
import webhooksRoutes from '../../routes/webhooks';

// Mock all controller functions
jest.mock('../../controllers/webhooksController');

import * as webhooksController from '../../controllers/webhooksController';
import { Request, Response, NextFunction } from 'express';

const mockWebhooksController = webhooksController as jest.Mocked<typeof webhooksController>;

const findPostRoute = (path: string) => {
  return (webhooksRoutes as any).stack.find(
    (layer: any) => layer.route?.path === path && layer.route?.methods?.post
  )?.route;
};

const findPostHandler = (path: string) => {
  const route = findPostRoute(path);
  if (!route?.stack?.length) {
    return undefined;
  }

  return route.stack[route.stack.length - 1].handle as (
    req: Request,
    res: Response,
    next: NextFunction
  ) => void;
};

const createMockResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn(),
});

describe('Webhooks Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebhooksController.handleStripeWebhook.mockImplementation((req: Request, res: Response) => {
      res.status(200).json({ received: true });
    });
    mockWebhooksController.handleAppleWebhook.mockImplementation((req: Request, res: Response) => {
      res.status(200).json({ received: true });
    });
    mockWebhooksController.handleLiveKitWebhook.mockImplementation((req: Request, res: Response) => {
      res.status(200).json({ received: true });
    });
  });

  it('registers Stripe webhook route', () => {
    const route = findPostRoute('/stripe');
    expect(route).toBeDefined();
  });

  it('registers Apple webhook route', () => {
    const route = findPostRoute('/apple');
    expect(route).toBeDefined();
    expect(route.stack.length).toBeGreaterThan(0);
  });

  it('registers LiveKit webhook route', () => {
    const route = findPostRoute('/livekit');
    expect(route).toBeDefined();
    expect(route.stack.length).toBeGreaterThan(0);
  });

  it('calls Stripe webhook controller', () => {
    const handler = findPostHandler('/stripe');
    const req = {
      method: 'POST',
      url: '/stripe',
      headers: { 'stripe-signature': 'whsec_test_signature' },
      body: Buffer.from('{}'),
    } as Request;
    const res = createMockResponse() as unknown as Response;
    const next = jest.fn();

    handler?.(req, res, next);

    expect(mockWebhooksController.handleStripeWebhook).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
  });

  it('calls Apple webhook controller', () => {
    const handler = findPostHandler('/apple');
    const req = {
      method: 'POST',
      url: '/apple',
      body: {
        signedPayload: 'signed-payload',
        notificationType: 'SUBSCRIBED',
      },
    } as Request;
    const res = createMockResponse() as unknown as Response;
    const next = jest.fn();

    handler?.(req, res, next);

    expect(mockWebhooksController.handleAppleWebhook).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
  });

  it('calls LiveKit webhook controller', () => {
    const handler = findPostHandler('/livekit');
    const req = {
      method: 'POST',
      url: '/livekit',
      headers: { authorization: 'Bearer test' },
      body: Buffer.from('{}'),
    } as Request;
    const res = createMockResponse() as unknown as Response;
    const next = jest.fn();

    handler?.(req, res, next);

    expect(mockWebhooksController.handleLiveKitWebhook).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true });
  });
});
