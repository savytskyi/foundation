import type { Router } from 'express';
import adminRoutes from './admin';
import adminAuthRoutes from './adminAuth';
import authRoutes from './auth';
import callRoutes from './calls';
import chatRoutes from './chat';
import paymentRoutes from './payments';
import productRoutes from './product';
import settingsRoutes from './settings';
import subscriptionRoutes from './subscriptions';
import userRoutes from './user';
import { webhookRoutes } from './webhooks';

export type ApiFeatures = {
  billing: boolean;
  checkout?: boolean;
  chat: boolean;
  calls: boolean;
  googlePubSub: boolean;
};

export function readApiFeatures(): ApiFeatures {
  return {
    billing: process.env.API_BILLING_ENABLED !== 'false',
    checkout: process.env.API_CHECKOUT_ENABLED !== 'false',
    chat: process.env.API_CHAT_ENABLED !== 'false',
    calls: process.env.API_CALLS_ENABLED !== 'false',
    googlePubSub: process.env.API_GOOGLE_PUBSUB_ENABLED !== 'false',
  };
}

/** Admin authentication must precede the protected admin router. */
export function apiRoutes(features: ApiFeatures): Array<readonly [string, Router]> {
  return [
    ['/api/auth', authRoutes],
    ['/api/admin/auth', adminAuthRoutes],
    ['/api/admin', adminRoutes],
    ['/api/users', userRoutes],
    ...(features.billing ? [
      ['/api/subscriptions', subscriptionRoutes],
      ['/api/products', productRoutes],
      ['/api/payments', paymentRoutes],
    ] as const : []),
    ...(features.billing || features.calls ? [
      ['/api/webhooks', webhookRoutes(features)],
    ] as const : []),
    ['/api/settings', settingsRoutes],
    ...(features.chat ? [['/api/chat', chatRoutes]] as const : []),
    ...(features.calls ? [['/api/calls', callRoutes]] as const : []),
  ];
}
