import { AsyncResource } from 'node:async_hooks';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../lib/logger';
import { redactUrl } from '../utils/redactUrl';

export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  const path = redactUrl(req.path);

  // Log request
  logger.info(`${req.method} ${path} - ${req.ip}`);

  // Log response when it finishes. Bound, so that the line still has the request ID.
  res.on('finish', AsyncResource.bind(() => {
    const duration = Date.now() - start;
    logger.info(
      `${req.method} ${path} - ${res.statusCode} - ${duration}ms`
    );
    // Set by errorHandler and authenticate. Without this line a 5xx leaves no trace when Sentry is off.
    if (res.locals?.failure) {
      logger.error(`${req.method} ${path} failed:`, res.locals.failure);
    }
  }));

  next();
};
