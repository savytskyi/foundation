import express from 'express';
import cors from 'cors';
import type { Server } from 'http';
import request from 'supertest';
import { createCorsOptions } from '../../config/cors';
import { errorHandler } from '../../middleware/errorHandler';

type TestCorsEnvironment = Parameters<typeof createCorsOptions>[0];

const servers: Server[] = [];

async function createTestApp(env?: TestCorsEnvironment): Promise<Server> {
  const app = express();

  app.use(cors(createCorsOptions(env)));
  app.get('/ok', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);

  // Bound to 127.0.0.1: a wildcard port may already belong to another local program, which would then answer.
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    servers.push(server);
  });
}

describe('CORS configuration', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
    servers.splice(0).forEach((server) => server.close());
  });

  it('allows configured frontend origins outside development', async () => {
    const app = await createTestApp({
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://app.example.com',
      ADMIN_FRONTEND_URL: 'https://admin.example.com',
    });

    const frontendResponse = await request(app)
      .get('/ok')
      .set('Origin', 'https://app.example.com');
    const adminResponse = await request(app)
      .get('/ok')
      .set('Origin', 'https://admin.example.com');

    expect(frontendResponse.status).toBe(200);
    expect(frontendResponse.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(frontendResponse.headers['access-control-allow-credentials']).toBe('true');
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.headers['access-control-allow-origin']).toBe('https://admin.example.com');
  });

  it('allows Apple sign-in origin in production', async () => {
    const app = await createTestApp({ NODE_ENV: 'production' });

    const response = await request(app)
      .get('/ok')
      .set('Origin', 'https://appleid.apple.com');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('https://appleid.apple.com');
  });

  it('allows requests without an Origin header', async () => {
    const app = await createTestApp({ NODE_ENV: 'production' });

    const response = await request(app).get('/ok');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each([
    ['production'],
    ['staging'],
    ['test'],
    [undefined],
  ])('rejects unconfigured localhost origins when NODE_ENV is %s', async (nodeEnv) => {
    const app = await createTestApp({ NODE_ENV: nodeEnv });

    const response = await request(app)
      .get('/ok')
      .set('Origin', 'http://localhost:5173');

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('Not allowed by CORS');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each([
    ['http://localhost:5173'],
    ['http://127.0.0.1:3001'],
  ])('allows localhost origin %s in development', async (origin) => {
    const app = await createTestApp({ NODE_ENV: 'development' });

    const response = await request(app).get('/ok').set('Origin', origin);

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
  });

  it.each([
    ['https://localhost.evil.example'],
    ['not-a-valid-origin'],
  ])('rejects non-localhost origin %s in development', async (origin) => {
    const app = await createTestApp({ NODE_ENV: 'development' });

    const response = await request(app).get('/ok').set('Origin', origin);

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('Not allowed by CORS');
  });

  it('handles allowed preflight requests with credentials', async () => {
    const app = await createTestApp({
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://app.example.com',
    });

    const response = await request(app)
      .options('/ok')
      .set('Origin', 'https://app.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-headers']).toBe('authorization,content-type');
  });

  it('uses process.env when no environment override is provided', async () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://env.example.com',
      ADMIN_FRONTEND_URL: '',
    };
    const app = await createTestApp();

    const response = await request(app)
      .get('/ok')
      .set('Origin', 'https://env.example.com');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('https://env.example.com');
  });
});
