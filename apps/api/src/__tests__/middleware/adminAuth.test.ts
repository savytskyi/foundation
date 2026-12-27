import { NextFunction, Request, Response } from 'express';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: { user: { updateMany: jest.fn() } },
}));

import prisma from '../../lib/database';
import {
  requireAdmin,
  requireAdminMfaSession,
  requireAdminMfa,
  requireAdminRole,
  requireUserUpdateAuthorization,
} from '../../middleware/adminAuth';

const mockUpdateMany = prisma.user.updateMany as unknown as jest.Mock;
const VALID_TEST_TOTP_CODE = '432690';

describe('adminAuth middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  /** Runs a middleware until it either calls next or answers. */
  const run = (middleware: (...args: [Request, Response, NextFunction]) => unknown) => new Promise<void>((resolve) => {
    next = jest.fn(() => resolve());
    res.json = jest.fn(() => { resolve(); return res as Response; });
    middleware(req as Request, res as Response, next);
  });

  beforeEach(() => {
    req = {};
    res = {
      locals: {} as any,
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    next = jest.fn();
    mockUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  it('allows active staff users that are not deleted', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPPORT',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;

    requireAdmin(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ['missing user', undefined],
    ['non-staff user', { id: 'user-1', isStaff: false, isActive: true, isDeleted: false, emailVerified: true }],
    ['missing admin role', { id: 'admin-1', isStaff: true, adminRole: null, isActive: true, isDeleted: false, emailVerified: true }],
    ['inactive user', { id: 'admin-1', isStaff: true, adminRole: 'SUPPORT', isActive: false, isDeleted: false, emailVerified: true }],
    ['inactive status user', { id: 'admin-1', isStaff: true, adminRole: 'SUPPORT', isActive: true, status: 'INACTIVE', isDeleted: false, emailVerified: true }],
    ['deleted user', { id: 'admin-1', isStaff: true, adminRole: 'SUPPORT', isActive: true, isDeleted: true, emailVerified: true }],
    ['unverified email', { id: 'admin-1', isStaff: true, adminRole: 'SUPPORT', isActive: true, isDeleted: false, emailVerified: false }],
  ])('returns 403 for %s', (_label, user) => {
    req.user = user as any;

    requireAdmin(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Admin access required', code: 'ADMIN_ACCESS_REQUIRED' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows only explicitly permitted admin roles', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'BILLING',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;

    requireAdminRole(['BILLING', 'SUPER_ADMIN'])(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects admin roles outside the allowed list', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPPORT',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;

    requireAdminRole(['BILLING', 'SUPER_ADMIN'])(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Insufficient admin permissions' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows non-sensitive user updates without MFA escalation', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPPORT',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { name: 'Updated User' };

    requireUserUpdateAuthorization(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects credit updates from support admins before MFA verification', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPPORT',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { credits: 25, mfaCode: '123456' };

    requireUserUpdateAuthorization(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Insufficient admin permissions' });
    expect(next).not.toHaveBeenCalled();
  });

  it('requires enabled MFA for sensitive user updates even for super admins', async () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: false,
      adminMfaSecret: null,
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { isStaff: true, mfaCode: '123456' };

    await run(requireUserUpdateAuthorization);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Admin MFA is required for this action',
      code: 'ADMIN_MFA_ENROLLMENT_REQUIRED',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects invalid MFA codes', async () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { mfaCode: '000000' };

    await run(requireAdminMfa);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid admin MFA code', code: 'ADMIN_MFA_INVALID_CODE' });
    expect(next).not.toHaveBeenCalled();
  });

  it('treats missing MFA codes as invalid', async () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = {};

    await run(requireAdminMfa);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid admin MFA code', code: 'ADMIN_MFA_INVALID_CODE' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows valid MFA codes and marks the request as verified', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-01-01T00:00:00.000Z'));

    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { mfaCode: VALID_TEST_TOTP_CODE };

    await run(requireAdminMfa);

    expect((req as any).adminMfaVerified).toBe(true);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('allows super admins with MFA to update admin access fields', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-01-01T00:00:00.000Z'));

    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { isStaff: true, mfaCode: VALID_TEST_TOTP_CODE };

    await run(requireUserUpdateAuthorization);

    expect((req as any).adminMfaVerified).toBe(true);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('allows billing admins with MFA to update credits', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-01-01T00:00:00.000Z'));

    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'BILLING',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;
    req.body = { credits: 25, mfaCode: VALID_TEST_TOTP_CODE };

    await run(requireUserUpdateAuthorization);

    expect((req as any).adminMfaVerified).toBe(true);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('allows admin routes in a session that passed MFA', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: true,
      adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;

    req.adminMfaSession = true;

    requireAdminMfaSession(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects admin routes when admin MFA is not enrolled', () => {
    req.user = {
      id: 'admin-1',
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
      adminMfaEnabled: false,
      adminMfaSecret: null,
      isActive: true,
      isDeleted: false,
      emailVerified: true,
    } as any;

    requireAdminMfaSession(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Admin MFA enrollment required',
      code: 'ADMIN_MFA_ENROLLMENT_REQUIRED',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects an enrolled admin whose session did not pass MFA', () => {
    req.user = { id: 'admin-1', adminMfaEnabled: true, adminMfaSecret: 'JBSWY3DPEHPK3PXP' } as any;

    requireAdminMfaSession(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ADMIN_MFA_SESSION_REQUIRED' }));
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    ['SUPPORT', 'email'], ['SUPPORT', 'phoneNumber'], ['BILLING', 'email'], ['BILLING', 'phoneNumber'],
    ['BILLING', 'isStaff'], ['BILLING', 'adminRole'], ['BILLING', 'status'], ['BILLING', 'isActive'],
    ['BILLING', 'emailVerified'],
  ])('does not let %s change %s', async (adminRole, field) => {
    req.user = { id: 'admin-1', isStaff: true, adminRole, adminMfaEnabled: true, adminMfaSecret: 'JBSWY3DPEHPK3PXP' } as any;
    req.body = { [field]: null, mfaCode: VALID_TEST_TOTP_CODE };

    await run(requireUserUpdateAuthorization);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
