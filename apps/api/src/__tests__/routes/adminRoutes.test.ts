import express from 'express';
import type { Server } from 'http';
import request from 'supertest';
import { errorHandler } from '../../middleware/errorHandler';

const mockAuthenticate = jest.fn((req: any, _res: any, next: any) => {
  req.user = {
    id: 'admin-1',
    isStaff: true,
    adminRole: 'SUPER_ADMIN',
    isActive: true,
    isDeleted: false,
  };
  next();
});
const mockRequireAdmin = jest.fn((_req: any, _res: any, next: any) => next());
const mockRequireAdminMfaSession = jest.fn((_req: any, _res: any, next: any) => next());
const mockRoleMiddleware = jest.fn((_req: any, _res: any, next: any) => next());
const mockRequireAdminRole = jest.fn(() => mockRoleMiddleware);
const mockRequireAdminMfa = jest.fn((_req: any, _res: any, next: any) => next());
const mockRequireUserUpdateAuthorization = jest.fn((_req: any, _res: any, next: any) => next());

jest.mock('../../middleware/auth', () => ({
  authenticate: (...args: any[]) => mockAuthenticate(...args),
}));

jest.mock('../../middleware/adminAuth', () => ({
  requireAdmin: (...args: any[]) => mockRequireAdmin(...args),
  requireAdminMfaSession: (...args: any[]) => mockRequireAdminMfaSession(...args),
  requireAdminRole: (...args: any[]) => mockRequireAdminRole(...args),
  requireAdminMfa: (...args: any[]) => mockRequireAdminMfa(...args),
  requireUserUpdateAuthorization: (...args: any[]) => mockRequireUserUpdateAuthorization(...args),
}));

jest.mock('../../controllers/adminController', () => ({
  listUsers: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ items: [] });
  }),
  getUserDetail: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ id: 'user-1' });
  }),
  updateUser: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ id: 'user-1', updated: true });
  }),
  grantUserSubscription: jest.fn(async (_req: any, res: any) => {
    res.status(201).json({ id: 'sub-1' });
  }),
  grantUserPurchase: jest.fn(async (_req: any, res: any) => {
    res.status(201).json({ purchases: [] });
  }),
  listSubscriptionPlans: jest.fn(async (_req: any, res: any) => {
    res.status(200).json([]);
  }),
  createSubscriptionPlan: jest.fn(async (_req: any, res: any) => {
    res.status(201).json({ id: 'plan-1' });
  }),
  updateSubscriptionPlan: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ id: 'plan-1', updated: true });
  }),
  listProducts: jest.fn(async (_req: any, res: any) => {
    res.status(200).json([]);
  }),
  createProduct: jest.fn(async (_req: any, res: any) => {
    res.status(201).json({ id: 'product-1' });
  }),
  updateProduct: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ id: 'product-1', updated: true });
  }),
}));

import adminRoutes from '../../routes/admin';
import * as adminController from '../../controllers/adminController';

const mockAdminController = adminController as jest.Mocked<typeof adminController>;

describe('Admin Routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);

  // Bound to 127.0.0.1: a wildcard port may already belong to another local program, which would then answer.
  let server: Server;
  beforeAll((done) => { server = app.listen(0, '127.0.0.1', () => done()); });
  afterAll((done) => { server.close(() => done()); });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('protects admin list users requests with auth middleware', async () => {
    const response = await request(server).get('/api/admin/users?page=2&pageSize=50&search=alice');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [] });
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockRequireAdmin).toHaveBeenCalled();
    expect(mockRequireAdminMfaSession).toHaveBeenCalled();
    expect(mockAdminController.listUsers).toHaveBeenCalledTimes(1);
  });

  it('protects admin user detail requests with MFA session middleware', async () => {
    const response = await request(server).get('/api/admin/users/user-1');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 'user-1' });
    expect(mockRequireAdminMfaSession).toHaveBeenCalled();
    expect(mockAdminController.getUserDetail).toHaveBeenCalledTimes(1);
  });

  it('does not reach any controller when the session did not pass MFA', async () => {
    mockRequireAdminMfaSession.mockImplementation((_req: any, res: any) => res.status(403).json({ code: 'ADMIN_MFA_SESSION_REQUIRED' }));

    try {
      await request(server).get('/api/admin/users').expect(403);
      await request(server).patch('/api/admin/users/user-1').send({ name: 'Zed' }).expect(403);
    } finally {
      mockRequireAdminMfaSession.mockImplementation((_req: any, _res: any, next: any) => next());
    }

    expect(mockAdminController.listUsers).not.toHaveBeenCalled();
    expect(mockAdminController.updateUser).not.toHaveBeenCalled();
  });

  it('rejects invalid update user payloads before the controller runs', async () => {
    const response = await request(server).patch('/api/admin/users/user-1').send({});

    expect(response.status).toBe(400);
    expect(mockAdminController.updateUser).not.toHaveBeenCalled();
  });

  it('routes valid update user payloads to the controller', async () => {
    const response = await request(server)
      .patch('/api/admin/users/user-1')
      .send({ name: 'Updated Admin User' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 'user-1', updated: true });
    expect(mockAdminController.updateUser).toHaveBeenCalledTimes(1);
  });

  it('rejects credits outside the supported integer range before the controller runs', async () => {
    const response = await request(server)
      .patch('/api/admin/users/user-1')
      .send({ credits: 2147483648 });

    expect(response.status).toBe(400);
    expect(mockAdminController.updateUser).not.toHaveBeenCalled();
  });

  it('rejects invalid subscription grant payloads before the controller runs', async () => {
    const response = await request(server)
      .post('/api/admin/users/user-1/subscriptions')
      .send({ planId: 'not-a-uuid', hours: 0 });

    expect(response.status).toBe(400);
    expect(mockAdminController.grantUserSubscription).not.toHaveBeenCalled();
  });

  it.each([
    [
      'subscription plan creation',
      () => request(server).post('/api/admin/subscription-plans').send({
        name: 'Pro',
        description: '',
        priceCents: 999,
        currency: 'USD',
        interval: 'MONTH',
        mfaCode: '123456',
      }),
      mockAdminController.createSubscriptionPlan,
      { id: 'plan-1' },
    ],
    [
      'subscription plan update',
      () => request(server).patch('/api/admin/subscription-plans/plan-1').send({
        name: 'Pro Plus',
        mfaCode: '123456',
      }),
      mockAdminController.updateSubscriptionPlan,
      { id: 'plan-1', updated: true },
    ],
    [
      'product creation',
      () => request(server).post('/api/admin/products').send({
        name: 'Credits',
        description: '',
        priceCents: 499,
        currency: 'USD',
        isConsumable: true,
        value: 100,
        mfaCode: '123456',
      }),
      mockAdminController.createProduct,
      { id: 'product-1' },
    ],
    [
      'product update',
      () => request(server).patch('/api/admin/products/product-1').send({
        priceCents: 599,
        mfaCode: '123456',
      }),
      mockAdminController.updateProduct,
      { id: 'product-1', updated: true },
    ],
  ])('requires role and MFA middleware for valid %s', async (_name, makeRequest, controller, responseBody) => {
    const response = await makeRequest();

    expect(response.body).toEqual(responseBody);
    expect(mockRoleMiddleware).toHaveBeenCalledTimes(1);
    expect(mockRequireAdminMfa).toHaveBeenCalledTimes(1);
    expect(controller).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'subscription plan creation',
      () => request(server).post('/api/admin/subscription-plans').send({
        name: 'Pro',
        description: '',
        priceCents: 999,
        currency: 'USD',
        interval: 'MONTH',
      }),
      mockAdminController.createSubscriptionPlan,
    ],
    [
      'subscription plan update',
      () => request(server).patch('/api/admin/subscription-plans/plan-1').send({
        name: 'Pro Plus',
      }),
      mockAdminController.updateSubscriptionPlan,
    ],
    [
      'product creation',
      () => request(server).post('/api/admin/products').send({
        name: 'Credits',
        description: '',
        priceCents: 499,
        currency: 'USD',
        isConsumable: true,
        value: 100,
      }),
      mockAdminController.createProduct,
    ],
    [
      'product update',
      () => request(server).patch('/api/admin/products/product-1').send({
        priceCents: 599,
      }),
      mockAdminController.updateProduct,
    ],
  ])('rejects %s without an MFA code before the controller runs', async (_name, makeRequest, controller) => {
    const response = await makeRequest();

    expect(response.status).toBe(400);
    expect(mockRoleMiddleware).not.toHaveBeenCalled();
    expect(mockRequireAdminMfa).not.toHaveBeenCalled();
    expect(controller).not.toHaveBeenCalled();
  });

  it.each([
    [
      'subscription plan update',
      () => request(server).patch('/api/admin/subscription-plans/plan-1').send({ mfaCode: '123456' }),
      mockAdminController.updateSubscriptionPlan,
    ],
    [
      'product update',
      () => request(server).patch('/api/admin/products/product-1').send({ mfaCode: '123456' }),
      mockAdminController.updateProduct,
    ],
  ])('rejects %s with only an MFA code before the controller runs', async (_name, makeRequest, controller) => {
    const response = await makeRequest();

    expect(response.status).toBe(400);
    expect(mockRoleMiddleware).not.toHaveBeenCalled();
    expect(mockRequireAdminMfa).not.toHaveBeenCalled();
    expect(controller).not.toHaveBeenCalled();
  });
});
