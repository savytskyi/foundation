import { defineMiddleware } from 'astro:middleware';
import {
  captureLandingResponseFailure,
  captureLandingServerException,
  initializeLandingServerSentry,
} from './lib/sentry/server';

initializeLandingServerSentry();

export const onRequest = defineMiddleware(async (context, next) => {
  try {
    const response = await next();

    if (
      context.url.pathname.startsWith('/api/') &&
      response.status >= 500
    ) {
      await captureLandingResponseFailure(
        context.request,
        context.url.pathname,
        response,
      );
    }

    return response;
  } catch (error) {
    await captureLandingServerException(context.request, context.url.pathname, error);
    throw error;
  }
});
