import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createApiLimiter, createChatLimiter } from './middleware/rateLimits';
import { sentryResponseTracker } from './lib/sentry';
import { createCorsOptions } from './config/cors';

// Import middleware
import { asyncHandler, errorHandler } from './middleware/errorHandler';
import { getHealth, getLiveness } from './controllers/healthController';
import { requestLogger } from './middleware/logger';
import { requestId } from './middleware/requestId';
import { apiRoutes, readApiFeatures, type ApiFeatures } from './routes';
import { rejectNullBytes } from './middleware/rejectNullBytes';

const DEFAULT_BODY_LIMIT = '1mb';
const PROFILE_PHOTO_BODY_LIMIT = '3mb';

const parseTrustProxy = (value: string): boolean | number | string => {
  const normalized = value.trim().toLowerCase();

  if (normalized === 'true') {
    return true;
  }

  if (normalized === 'false') {
    return false;
  }

  const numericValue = Number(value);
  return Number.isInteger(numericValue) ? numericValue : value;
};

export function createApp(features: ApiFeatures = readApiFeatures()): Express {
  const app = express();
  app.locals.features = features;
  const trustProxy = process.env.TRUST_PROXY?.trim();

  if (trustProxy) {
    app.set('trust proxy', parseTrustProxy(trustProxy));
  }

  app.use(requestId);
  app.use(helmet());

  const apiLimiter = createApiLimiter();

  // CORS first, so browsers can read rate-limit responses too.
  app.use(cors(createCorsOptions()));
  if (features.chat) app.use('/api/chat', createChatLimiter());
  if (features.calls) app.use('/api/calls', createChatLimiter());
  app.use('/api/', apiLimiter);
  app.use(requestLogger);

  app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));
  app.use(
    '/api/webhooks/livekit',
    express.raw({ type: ['application/json', 'application/webhook+json'] }),
  );
  app.use('/api/users/profile/photo', express.json({ limit: PROFILE_PHOTO_BODY_LIMIT }));
  app.use(express.json({ limit: DEFAULT_BODY_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: DEFAULT_BODY_LIMIT }));
  app.use(sentryResponseTracker);
  app.use(rejectNullBytes);

  for (const [prefix, router] of apiRoutes(features)) {
    app.use(prefix, router);
  }

  app.get('/', (_req, res) => {
    res.json({
      message: 'Backend is up and running',
      status: 'OK',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/health/live', getLiveness);
  app.get('/health', asyncHandler(getHealth));

  app.use(errorHandler);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  return app;
}
