import type { CorsOptions } from 'cors';
import { ForbiddenError } from '../lib/errors';
import { REQUEST_ID_HEADER } from '../lib/requestContext';

type CorsEnvironment = {
  NODE_ENV?: string;
  FRONTEND_URL?: string;
  ADMIN_FRONTEND_URL?: string;
};

const APPLE_SIGN_IN_ORIGIN = 'https://appleid.apple.com';
const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1']);

function isLocalhostOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return LOCALHOST_HOSTNAMES.has(url.hostname);
  } catch {
    return false;
  }
}

export function createCorsOptions(env: CorsEnvironment = process.env): CorsOptions {
  const allowLocalhostCors = env.NODE_ENV === 'development';
  const configuredOrigins = [
    env.FRONTEND_URL,
    env.ADMIN_FRONTEND_URL,
    APPLE_SIGN_IN_ORIGIN,
  ];

  const allowedOrigins = new Set(
    configuredOrigins.filter((origin): origin is string => Boolean(origin)),
  );

  return {
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.has(origin) ||
        (allowLocalhostCors && isLocalhostOrigin(origin))
      ) {
        callback(null, true);
        return;
      }

      callback(new ForbiddenError('Not allowed by CORS'));
    },
    credentials: true,
    // Lets the web apps show the ID of a failed request, and wait as long as a limit asks for.
    exposedHeaders: [REQUEST_ID_HEADER, 'Retry-After', 'RateLimit-Reset'],
  };
}
