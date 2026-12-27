import express from 'express';
import request from 'supertest';
import { createCorsOptions } from '../../config/cors';
import cors from 'cors';
import { UnauthorizedError } from '../../lib/errors';
import { getRequestId } from '../../lib/requestContext';
import { errorHandler } from '../../middleware/errorHandler';
import { requestLogger } from '../../middleware/logger';
import { requestId } from '../../middleware/requestId';

const createTestApp = () => {
  const app = express();
  app.use(requestId, cors(createCorsOptions({ FRONTEND_URL: 'https://app.example.com' })), requestLogger, express.json());
  app.post('/echo', async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    res.json({ requestId: getRequestId() });
  });
  app.get('/broken', () => { throw new Error('database password is hunter2'); });
  app.get('/denied', () => { throw new UnauthorizedError(); });
  app.use(errorHandler);
  return app;
};

describe('request ID', () => {
  const originalEnv = { ...process.env };
  let lines: any[];

  beforeEach(() => {
    lines = [];
    process.env.NODE_ENV = 'production';
    for (const method of ['log', 'warn', 'error'] as const) {
      jest.spyOn(console, method).mockImplementation((line) => { lines.push(JSON.parse(line)); });
    }
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('is the same in the answer, in the code after the body was read, and in every log line', async () => {
    const response = await request(createTestApp()).post('/echo').send({ a: 1 });
    const id = response.headers['x-request-id'];

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.body.requestId).toBe(id);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.requestId === id)).toBe(true);
  });

  it('continues the ID of a caller, but only a harmless one', async () => {
    const app = createTestApp();
    const accepted = await request(app).post('/echo').set('X-Request-Id', 'trace-12345678');
    const refused = await request(app).post('/echo').set('X-Request-Id', 'bad id {"level":"error"}');

    expect(accepted.headers['x-request-id']).toBe('trace-12345678');
    expect(refused.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('records why a request failed, while the client learns only the ID', async () => {
    const response = await request(createTestApp()).get('/broken');

    expect([response.status, response.body]).toEqual([500, { error: 'Internal server error' }]);
    expect(lines.filter((line) => line.level === 'error')).toEqual([expect.objectContaining({
      requestId: response.headers['x-request-id'],
      message: 'GET /broken failed:',
      details: expect.objectContaining({ message: 'database password is hunter2' }),
    })]);
  });

  it('does not report refused requests as failures', async () => {
    await request(createTestApp()).get('/denied');
    expect(lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('can be read by the web apps, like the waiting time of a rate limit', async () => {
    const response = await request(createTestApp()).post('/echo').set('Origin', 'https://app.example.com');
    const exposed = response.headers['access-control-expose-headers'];
    expect(exposed).toContain('X-Request-Id');
    expect(exposed).toContain('Retry-After');
  });
});
