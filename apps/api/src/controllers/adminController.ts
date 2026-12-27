import { Request, Response } from 'express';
import { AdminService } from '../services/adminService';
import { buildAdminAuditContext } from '../services/adminAuditService';
import { getRouteParam } from '../utils/requestParams';

const adminService = new AdminService();

function parsePositiveInt(value: unknown, fallback: number, max?: number): number {
  const parsedValue = Number.parseInt(String(value ?? ''), 10);

  if (!Number.isFinite(parsedValue) || parsedValue < 1) {
    return fallback;
  }

  if (max !== undefined) {
    return Math.min(parsedValue, max);
  }

  return parsedValue;
}

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const page = parsePositiveInt(req.query.page, 1);
  const pageSize = parsePositiveInt(req.query.pageSize, 20, 100);
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;

  const result = await adminService.listUsers({
    search,
    page,
    pageSize,
  });

  res.json(result);
};

export const getUserDetail = async (req: Request, res: Response): Promise<void> => {
  const user = await adminService.getUserDetail(getRouteParam(req, 'userId'));
  res.json(user);
};

export const updateUser = async (req: Request, res: Response): Promise<void> => {
  const { mfaCode: _mfaCode, ...input } = req.body;
  const user = await adminService.updateUser(
    getRouteParam(req, 'userId'),
    input,
    buildAdminAuditContext(req),
  );
  res.json(user);
};

export const grantUserSubscription = async (req: Request, res: Response): Promise<void> => {
  const subscription = await adminService.grantSubscription(
    getRouteParam(req, 'userId'),
    req.body.planId,
    req.body.hours,
    buildAdminAuditContext(req),
    req.body.requestId,
  );

  res.status(201).json(subscription);
};

export const grantUserPurchase = async (req: Request, res: Response): Promise<void> => {
  const purchases = await adminService.grantPurchase(
    getRouteParam(req, 'userId'),
    req.body.productId,
    req.body.quantity,
    buildAdminAuditContext(req),
    req.body.requestId,
  );

  res.status(201).json({ purchases });
};

export const listSubscriptionPlans = async (_req: Request, res: Response): Promise<void> => {
  const plans = await adminService.listSubscriptionPlans();
  res.json(plans);
};

export const createSubscriptionPlan = async (req: Request, res: Response): Promise<void> => {
  const { mfaCode: _mfaCode, ...input } = req.body;
  const plan = await adminService.createSubscriptionPlan(input, buildAdminAuditContext(req));
  res.status(201).json(plan);
};

export const updateSubscriptionPlan = async (req: Request, res: Response): Promise<void> => {
  const { mfaCode: _mfaCode, ...input } = req.body;
  const plan = await adminService.updateSubscriptionPlan(getRouteParam(req, 'planId'), input, buildAdminAuditContext(req));
  res.json(plan);
};

export const listProducts = async (_req: Request, res: Response): Promise<void> => {
  const products = await adminService.listProducts();
  res.json(products);
};

export const createProduct = async (req: Request, res: Response): Promise<void> => {
  const { mfaCode: _mfaCode, ...input } = req.body;
  const product = await adminService.createProduct(input, buildAdminAuditContext(req));
  res.status(201).json(product);
};

export const updateProduct = async (req: Request, res: Response): Promise<void> => {
  const { mfaCode: _mfaCode, ...input } = req.body;
  const product = await adminService.updateProduct(getRouteParam(req, 'productId'), input, buildAdminAuditContext(req));
  res.json(product);
};
