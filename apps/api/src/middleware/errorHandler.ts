import { Request, Response, NextFunction } from 'express';
import type { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import { Prisma } from '../lib/prisma';
import { captureRequestException } from '../lib/sentry';

/**
 * HTTP clients put the status of the provider's answer on their errors. Passed on, a wrong API key of ours would
 * reach the user as a 401 and end their session.
 */
function isRefusalByProvider(err: ApiError): boolean {
  const { type } = err as { type?: unknown };
  const isStripe = typeof type === 'string' && type.startsWith('Stripe');
  return 'response' in err || 'config' in err || (isStripe && (err.statusCode === 401 || err.statusCode === 403));
}

export const errorHandler = (
  err: ApiError,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';

  if (isRefusalByProvider(err)) {
    statusCode = 503;
    message = 'A service this feature depends on is not available right now. Please try again later.';
  }

  // Handle Prisma errors
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        statusCode = 409;
        message = 'A record with this data already exists';
        break;
      case 'P2025':
        statusCode = 404;
        message = 'Record not found';
        break;
      case 'P2003':
        statusCode = 400;
        message = 'Invalid reference to related record';
        break;
      case 'P2000': // Value too long
      case 'P2020': // Value out of range
      case 'P2023': // Malformed ID
        statusCode = 400;
        message = 'Invalid data provided';
        break;
      case 'P2024': // Connection pool timeout
      case 'P2028': // Transaction timeout
      case 'P2034': // Deadlock or write conflict
        statusCode = 503;
        message = 'The service is busy. Please try again.';
        break;
      default: // Our fault, not the client's: a 4xx would make it give up on a payment.
        statusCode = 500;
        message = 'Internal server error';
    }
  }

  // Handle Prisma validation errors
  if (err instanceof Prisma.PrismaClientValidationError) {
    statusCode = 400;
    message = 'Invalid data provided';
  }

  if (process.env.NODE_ENV === 'development') {
    logger.error('Error:', err);
  } else if (statusCode >= 500) {
    res.locals.failure = err; // requestLogger writes it together with the request
  }

  // Don't expose internal errors in production
  if (statusCode === 500 && process.env.NODE_ENV === 'production') {
    message = 'Internal server error';
  }

  const errorCode = typeof err.code === 'string' ? err.code : undefined;
  res.locals.wrongCredential = err.publicCode === 'INVALID_PASSWORD' || err.publicCode === 'ADMIN_MFA_INVALID_CODE';
  res.locals.sentryErrorCode = errorCode;
  captureRequestException(req, statusCode, message, err, errorCode);
  res.locals.sentryCaptured = true;

  res.status(statusCode).json({
    error: message,
    ...(err.publicCode && { code: err.publicCode }),
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

// Async error wrapper
export const asyncHandler = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
