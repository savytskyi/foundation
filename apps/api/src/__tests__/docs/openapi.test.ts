import http from 'http';
import fs from 'fs';
import request from 'supertest';
import { buildOpenApiDocument, listApiRoutes } from '../../docs/openapi';
import { operations } from '../../docs/operations';
import app from '../../index';

const documented = JSON.parse(fs.readFileSync(require.resolve('@saas-template/contracts/openapi.json'), 'utf8'));
const routes = listApiRoutes();
const keyOf = ({ method, path: routePath }: { method: string; path: string }) => `${method} ${routePath}`;

describe('API documentation', () => {
  it('is up to date (otherwise run `npm run docs:api`)', () => {
    expect(JSON.parse(JSON.stringify(buildOpenApiDocument()))).toEqual(documented);
  });

  it('describes every route once and nothing else', () => {
    expect(Object.keys(operations).sort()).toEqual(routes.map(keyOf).sort());
  });

  // Reviewed list: a new route without a session has to be added here on purpose.
  it('lists the routes that need no session', () => {
    const open = Object.entries<any>(documented.paths).flatMap(([route, methods]) => Object.entries<any>(methods)
      .filter(([, operation]) => !operation.security).map(([method]) => `${method.toUpperCase()} ${route}`));

    expect(open.sort()).toEqual([
      'GET /api/auth/apple', 'GET /api/auth/turnstile', 'GET /api/auth/verify-email', 'GET /api/settings/email/verify-update',
      'GET /api/settings/privacy-policy', 'GET /api/settings/terms-of-service', 'GET /health', 'GET /health/live',
      'POST /api/admin/auth/login', 'POST /api/admin/auth/logout', 'POST /api/admin/auth/refresh',
      'POST /api/auth/apple', 'POST /api/auth/apple/callback', 'POST /api/auth/facebook', 'POST /api/auth/google',
      'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/auth/password-reset',
      'POST /api/auth/password-reset/confirm/{uidb64}/{token}', 'POST /api/auth/phone/request',
      'POST /api/auth/phone/verify', 'POST /api/auth/refresh', 'POST /api/auth/register',
      'POST /api/webhooks/apple', 'POST /api/webhooks/livekit', 'POST /api/webhooks/stripe',
    ].sort());
  });

  it('is right about sessions: every other route answers 401 without one', async () => {
    const closed = routes.filter(({ method, path: route }) => documented.paths[route][method.toLowerCase()].security);
    expect(closed.length).toBeGreaterThan(50);

    // One server on 127.0.0.1. Otherwise supertest opens a port on all addresses for every request, and
    // now and then another program holds that port on 127.0.0.1 and receives the request.
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    for (const route of closed) {
      const verb = route.method.toLowerCase() as 'get';
      const response = await request(server)[verb](route.path.replace(/\{\w+\}/g, 'some-id'));
      expect([keyOf(route), response.status]).toEqual([keyOf(route), 401]);
    }
    await new Promise((resolve) => server.close(resolve));
  });
});
