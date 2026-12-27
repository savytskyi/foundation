import prisma from '../lib/database';
import type { RequestHandler } from 'express';

export const requireBilling: RequestHandler = (req, res, next) => {
  if (req.app.locals.features?.billing === false) {
    res.status(404).json({ error: 'Route not found' });
    return;
  }
  next();
};

export function requireCheckout(kind: 'subscription' | 'purchase'): RequestHandler {
  return async (req, res, next) => {
    if (req.app.locals.features?.checkout !== false) {
      next();
      return;
    }
    const where = { userId: req.user!.id, requestId: req.body.requestId as string };
    const existing = kind === 'subscription'
      ? await prisma.stripeSubscriptionRequest.findUnique({ where: { userId_requestId: where }, select: { id: true } })
      : await prisma.stripeOneTimePurchaseRequest.findUnique({ where: { userId_requestId: where }, select: { id: true } });
    if (existing) {
      next();
      return;
    }
    res.status(503).json({ error: 'New checkout is temporarily paused. Please try again later.' });
  };
}
