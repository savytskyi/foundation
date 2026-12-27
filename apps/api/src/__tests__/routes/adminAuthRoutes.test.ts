import express from 'express';
import type { Server } from 'http';
import request from 'supertest';
import { errorHandler } from '../../middleware/errorHandler';
import { AUTH_LOGIN_RATE_LIMIT_MAX } from '../../middleware/rateLimits';

const mockAuthenticate = jest.fn((req: any, _res: any, next: any) => {
  req.user = {
    id: 'admin-1',
    isStaff: true,
    adminRole: 'SUPER_ADMIN',
    isActive: true,
    isDeleted: false,
    emailVerified: true,
    email: 'admin@example.com',
    name: 'Admin User',
  };
  next();
});
const mockRequireAdmin = jest.fn((_req: any, _res: any, next: any) => next());

jest.mock('../../middleware/auth', () => ({
  authenticate: (...args: any[]) => mockAuthenticate(...args),
}));

jest.mock('../../middleware/adminAuth', () => ({
  requireAdmin: (...args: any[]) => mockRequireAdmin(...args),
}));

jest.mock('../../controllers/adminAuthController', () => ({
  login: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ ok: true });
  }),
  refresh: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ ok: true });
  }),
  me: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ ok: true });
  }),
  setupMfa: jest.fn(async (_req: any, res: any) => {
    res.status(201).json({ secret: 'secret' });
  }),
  verifyMfaSetup: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ ok: true });
  }),
  logout: jest.fn(async (_req: any, res: any) => {
    res.status(204).send();
  }),
}));

import adminAuthRoutes from '../../routes/adminAuth';
import * as adminAuthController from '../../controllers/adminAuthController';

const mockAdminAuthController = adminAuthController as jest.Mocked<typeof adminAuthController>;

describe('Admin Auth Routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/auth', adminAuthRoutes);
  app.use(errorHandler);

  // Bound to 127.0.0.1: a wildcard port may already belong to another local program, which would then answer.
  let server: Server;
  beforeAll((done) => { server = app.listen(0, '127.0.0.1', () => done()); });
  afterAll((done) => { server.close(() => done()); });

  beforeEach(() => {
    jest.clearAllMocks();
    mockAdminAuthController.login.mockImplementation(async (_req: any, res: any) => {
      res.status(200).json({ ok: true });
    });
  });

  it('rejects invalid login payloads before the controller runs', async () => {
    const response = await request(server).post('/api/admin/auth/login').send({ email: 'admin@example.com' });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('password');
    expect(mockAdminAuthController.login).not.toHaveBeenCalled();
  });

  it('routes valid login requests to the controller', async () => {
    const response = await request(server)
      .post('/api/admin/auth/login')
      .send({ email: 'admin@example.com', password: 'password123' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(mockAdminAuthController.login).toHaveBeenCalledTimes(1);
  });

  it('limits failed login attempts per admin email', async () => {
    mockAdminAuthController.login.mockImplementation(async (_req: any, res: any) => {
      res.status(401).json({ error: 'Invalid credentials' });
    });

    for (let attempt = 0; attempt < AUTH_LOGIN_RATE_LIMIT_MAX; attempt += 1) {
      await request(server)
        .post('/api/admin/auth/login')
        .send({ email: 'LimitedAdmin@Example.com', password: 'wrong-password' })
        .expect(401);
    }

    await request(server)
      .post('/api/admin/auth/login')
      .send({ email: 'limitedadmin@example.com', password: 'wrong-password' })
      .expect(429);

    expect(mockAdminAuthController.login).toHaveBeenCalledTimes(AUTH_LOGIN_RATE_LIMIT_MAX);

    await request(server)
      .post('/api/admin/auth/login')
      .send({ email: 'other-admin@example.com', password: 'wrong-password' })
      .expect(401);
    expect(mockAdminAuthController.login).toHaveBeenCalledTimes(AUTH_LOGIN_RATE_LIMIT_MAX + 1);
  });

  it('routes refresh requests without auth middleware', async () => {
    const response = await request(server).post('/api/admin/auth/refresh').send({});

    expect(response.status).toBe(200);
    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(mockRequireAdmin).not.toHaveBeenCalled();
    expect(mockAdminAuthController.refresh).toHaveBeenCalledTimes(1);
  });

  it('protects the me endpoint with admin middleware', async () => {
    const response = await request(server).get('/api/admin/auth/me');

    expect(response.status).toBe(200);
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockRequireAdmin).toHaveBeenCalled();
    expect(mockAdminAuthController.me).toHaveBeenCalledTimes(1);
  });

  it('requires a password before routing MFA setup requests', async () => {
    const response = await request(server).post('/api/admin/auth/mfa/setup').send({});

    expect(response.status).toBe(400);
    expect(mockAdminAuthController.setupMfa).not.toHaveBeenCalled();
  });

  it('routes valid MFA setup requests to the controller', async () => {
    const response = await request(server)
      .post('/api/admin/auth/mfa/setup')
      .send({ password: 'password123' });

    expect(response.status).toBe(201);
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockRequireAdmin).toHaveBeenCalled();
    expect(mockAdminAuthController.setupMfa).toHaveBeenCalledTimes(1);
  });

  it('requires password re-auth before routing MFA verify requests', async () => {
    const response = await request(server)
      .post('/api/admin/auth/mfa/verify')
      .send({ mfaCode: '123456' });

    expect(response.status).toBe(400);
    expect(mockAdminAuthController.verifyMfaSetup).not.toHaveBeenCalled();
  });

  it('routes valid MFA verify requests to the controller', async () => {
    const response = await request(server)
      .post('/api/admin/auth/mfa/verify')
      .send({ mfaCode: '123456', password: 'password123' });

    expect(response.status).toBe(200);
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockRequireAdmin).toHaveBeenCalled();
    expect(mockAdminAuthController.verifyMfaSetup).toHaveBeenCalledTimes(1);
  });

  it('lets an admin log out without a valid access token', async () => {
    const response = await request(server).post('/api/admin/auth/logout');

    expect(response.status).toBe(204);
    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(mockRequireAdmin).not.toHaveBeenCalled();
    expect(mockAdminAuthController.logout).toHaveBeenCalledTimes(1);
  });
});
