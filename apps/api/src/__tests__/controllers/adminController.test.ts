import { Request, Response } from 'express';

const mockAdminService = {
  listUsers: jest.fn(),
  getUserDetail: jest.fn(),
  updateUser: jest.fn(),
  grantSubscription: jest.fn(),
  grantPurchase: jest.fn(),
  listSubscriptionPlans: jest.fn(),
  createSubscriptionPlan: jest.fn(),
  updateSubscriptionPlan: jest.fn(),
  listProducts: jest.fn(),
  createProduct: jest.fn(),
  updateProduct: jest.fn(),
};

jest.mock('../../services/adminService', () => ({
  AdminService: jest.fn().mockImplementation(() => mockAdminService),
}));

import {
  createProduct,
  createSubscriptionPlan,
  getUserDetail,
  grantUserPurchase,
  grantUserSubscription,
  listProducts,
  listSubscriptionPlans,
  listUsers,
  updateProduct,
  updateSubscriptionPlan,
  updateUser,
} from '../../controllers/adminController';

describe('Admin Controller', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;

  beforeEach(() => {
    req = {
      body: {},
      params: {},
      query: {},
      user: { id: 'admin-1' } as any,
      ip: '127.0.0.1',
      get: jest.fn().mockReturnValue('jest-agent'),
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    jest.clearAllMocks();
  });

  it('parses pagination safely when listing users', async () => {
    const result = { items: [], page: 1, pageSize: 100, total: 0 };
    req.query = {
      page: '0',
      pageSize: '999',
      search: ['ignored'],
    };
    mockAdminService.listUsers.mockResolvedValue(result);

    await listUsers(req as Request, res as Response);

    expect(mockAdminService.listUsers).toHaveBeenCalledWith({
      search: undefined,
      page: 1,
      pageSize: 100,
    });
    expect(res.json).toHaveBeenCalledWith(result);
  });

  it('uses pagination fallbacks when query values are absent', async () => {
    const result = { items: [], page: 1, pageSize: 20, total: 0 };
    req.query = {};
    mockAdminService.listUsers.mockResolvedValue(result);

    await listUsers(req as Request, res as Response);

    expect(mockAdminService.listUsers).toHaveBeenCalledWith({
      search: undefined,
      page: 1,
      pageSize: 20,
    });
    expect(res.json).toHaveBeenCalledWith(result);
  });

  it('passes valid list user query params through to the service', async () => {
    const result = { items: [{ id: 'user-1' }], page: 2, pageSize: 50, total: 1 };
    req.query = {
      page: '2',
      pageSize: '50',
      search: 'alice',
    };
    mockAdminService.listUsers.mockResolvedValue(result);

    await listUsers(req as Request, res as Response);

    expect(mockAdminService.listUsers).toHaveBeenCalledWith({
      search: 'alice',
      page: 2,
      pageSize: 50,
    });
    expect(res.json).toHaveBeenCalledWith(result);
  });

  it('returns a user detail payload', async () => {
    const user = { id: 'user-1' };
    req.params = { userId: 'user-1' };
    mockAdminService.getUserDetail.mockResolvedValue(user);

    await getUserDetail(req as Request, res as Response);

    expect(mockAdminService.getUserDetail).toHaveBeenCalledWith('user-1');
    expect(res.json).toHaveBeenCalledWith(user);
  });

  it('updates a user and returns the updated record', async () => {
    const user = { id: 'user-1', name: 'Updated User' };
    req.params = { userId: 'user-1' };
    req.body = { name: 'Updated User' };
    mockAdminService.updateUser.mockResolvedValue(user);

    await updateUser(req as Request, res as Response);

    expect(mockAdminService.updateUser).toHaveBeenCalledWith(
      'user-1',
      { name: 'Updated User' },
      expect.objectContaining({ actorUserId: 'admin-1' }),
    );
    expect(res.json).toHaveBeenCalledWith(user);
  });

  it('returns 201 when granting a subscription', async () => {
    const subscription = { id: 'sub-1' };
    req.params = { userId: 'user-1' };
    req.body = { planId: 'plan-1', hours: 24, requestId: 'request-1' };
    mockAdminService.grantSubscription.mockResolvedValue(subscription);

    await grantUserSubscription(req as Request, res as Response);

    expect(mockAdminService.grantSubscription).toHaveBeenCalledWith(
      'user-1',
      'plan-1',
      24,
      expect.objectContaining({ actorUserId: 'admin-1' }),
      'request-1',
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(subscription);
  });

  it('returns 201 with wrapped purchases when granting a purchase', async () => {
    const purchases = [{ id: 'purchase-1' }];
    req.params = { userId: 'user-1' };
    req.body = { productId: 'product-1', quantity: 2, requestId: 'request-1' };
    mockAdminService.grantPurchase.mockResolvedValue(purchases);

    await grantUserPurchase(req as Request, res as Response);

    expect(mockAdminService.grantPurchase).toHaveBeenCalledWith(
      'user-1',
      'product-1',
      2,
      expect.objectContaining({ actorUserId: 'admin-1' }),
      'request-1',
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ purchases });
  });

  it('lists subscription plans', async () => {
    const plans = [{ id: 'plan-1' }];
    mockAdminService.listSubscriptionPlans.mockResolvedValue(plans);

    await listSubscriptionPlans(req as Request, res as Response);

    expect(res.json).toHaveBeenCalledWith(plans);
  });

  it('creates a subscription plan with a 201 response', async () => {
    const plan = { id: 'plan-1' };
    req.body = { name: 'Pro', mfaCode: '123456' };
    mockAdminService.createSubscriptionPlan.mockResolvedValue(plan);

    await createSubscriptionPlan(req as Request, res as Response);

    expect(mockAdminService.createSubscriptionPlan).toHaveBeenCalledWith(
      { name: 'Pro' },
      expect.objectContaining({ actorUserId: 'admin-1' }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(plan);
  });

  it('updates a subscription plan', async () => {
    const plan = { id: 'plan-1', name: 'Updated Pro' };
    req.params = { planId: 'plan-1' };
    req.body = { name: 'Updated Pro', mfaCode: '123456' };
    mockAdminService.updateSubscriptionPlan.mockResolvedValue(plan);

    await updateSubscriptionPlan(req as Request, res as Response);

    expect(mockAdminService.updateSubscriptionPlan).toHaveBeenCalledWith(
      'plan-1', { name: 'Updated Pro' },
      expect.objectContaining({ actorUserId: 'admin-1' }),
    );
    expect(res.json).toHaveBeenCalledWith(plan);
  });

  it('lists products', async () => {
    const products = [{ id: 'product-1' }];
    mockAdminService.listProducts.mockResolvedValue(products);

    await listProducts(req as Request, res as Response);

    expect(res.json).toHaveBeenCalledWith(products);
  });

  it('creates a product with a 201 response', async () => {
    const product = { id: 'product-1' };
    req.body = { name: 'Credits', mfaCode: '123456' };
    mockAdminService.createProduct.mockResolvedValue(product);

    await createProduct(req as Request, res as Response);

    expect(mockAdminService.createProduct).toHaveBeenCalledWith(
      { name: 'Credits' },
      expect.objectContaining({ actorUserId: 'admin-1' }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(product);
  });

  it('updates a product', async () => {
    const product = { id: 'product-1', name: 'Updated Credits' };
    req.params = { productId: 'product-1' };
    req.body = { name: 'Updated Credits', mfaCode: '123456' };
    mockAdminService.updateProduct.mockResolvedValue(product);

    await updateProduct(req as Request, res as Response);

    expect(mockAdminService.updateProduct).toHaveBeenCalledWith(
      'product-1', { name: 'Updated Credits' },
      expect.objectContaining({ actorUserId: 'admin-1' }),
    );
    expect(res.json).toHaveBeenCalledWith(product);
  });
});
