import { Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    adminAuditLog: {
      create: jest.fn(),
    },
  },
}));

jest.mock('bcryptjs');

jest.mock('../../services/tokenService', () => ({
  TokenService: {
    generateTokens: jest.fn(),
    verifyRefreshToken: jest.fn(),
    verifyToken: jest.fn(),
  },
}));

jest.mock('../../utils/adminSession', () => ({
  ...jest.requireActual('../../utils/adminSession'),
  ADMIN_REFRESH_COOKIE: 'admin_refresh_token',
  clearAdminRefreshCookie: jest.fn(),
  getCookieValue: jest.fn(),
  setAdminRefreshCookie: jest.fn(),
}));

jest.mock('../../utils/totp', () => ({
  buildTotpAuthUrl: jest.fn(() => 'otpauth://totp/admin'),
  generateTotpSecret: jest.fn(() => 'JBSWY3DPEHPK3PXP'),
  findTotpStep: jest.fn(),
}));

import bcrypt from 'bcryptjs';
import {
  login,
  logout,
  me,
  refresh,
  setupMfa,
  verifyMfaSetup,
} from '../../controllers/adminAuthController';
import prisma from '../../lib/database';
import { TokenService } from '../../services/tokenService';
import {
  clearAdminRefreshCookie,
  getCookieValue,
  setAdminRefreshCookie,
} from '../../utils/adminSession';
import { buildTotpAuthUrl, findTotpStep } from '../../utils/totp';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const mockCompare = bcrypt.compare as jest.MockedFunction<typeof bcrypt.compare>;
const mockGenerateTokens = TokenService.generateTokens as jest.MockedFunction<
  typeof TokenService.generateTokens
>;
const mockVerifyRefreshToken = TokenService.verifyRefreshToken as jest.MockedFunction<
  typeof TokenService.verifyRefreshToken
>;
const mockClearAdminRefreshCookie = clearAdminRefreshCookie as jest.MockedFunction<
  typeof clearAdminRefreshCookie
>;
const mockGetCookieValue = getCookieValue as jest.MockedFunction<typeof getCookieValue>;
const mockSetAdminRefreshCookie = setAdminRefreshCookie as jest.MockedFunction<
  typeof setAdminRefreshCookie
>;
const mockFindTotpStep = findTotpStep as jest.MockedFunction<typeof findTotpStep>;
const mockVerifyToken = TokenService.verifyToken as jest.MockedFunction<typeof TokenService.verifyToken>;
const mockUpdateMany = prisma.user.updateMany as unknown as jest.Mock;
const mockBuildTotpAuthUrl = buildTotpAuthUrl as jest.MockedFunction<typeof buildTotpAuthUrl>;

const buildAdminUser = (overrides: Record<string, unknown> = {}) => ({
  id: 'admin-1',
  name: 'Admin User',
  email: 'admin@example.com',
  passwordHash: 'hashed-password',
  isStaff: true,
  adminRole: 'SUPER_ADMIN',
  adminMfaEnabled: false,
  adminMfaSecret: null,
  isActive: true,
  isDeleted: false,
  emailVerified: true,
  tokenVersion: 3,
  ...overrides,
});

describe('Admin Auth Controller', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;

  beforeEach(() => {
    req = {
      body: {},
      headers: {},
      ip: '127.0.0.1',
      get: jest.fn().mockReturnValue('jest-agent'),
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };

    jest.clearAllMocks();
    mockPrisma.$transaction.mockReset();
    mockUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  describe('login', () => {
    it('logs in an eligible admin and sets the refresh cookie', async () => {
      const adminUser = buildAdminUser();
      req.body = {
        email: adminUser.email,
        password: 'password123',
      };

      mockPrisma.user.findUnique.mockResolvedValue(adminUser as any);
      mockCompare.mockResolvedValue(true as any);
      mockGenerateTokens.mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await login(req as Request, res as Response);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: adminUser.email },
      });
      expect(mockCompare).toHaveBeenCalledWith('password123', 'hashed-password');
      expect(mockSetAdminRefreshCookie).toHaveBeenCalledWith(res, 'refresh-token');
      // Without enrolled MFA the session must not open the admin API.
      expect(mockGenerateTokens).toHaveBeenCalledWith(adminUser, { adminMfa: false });
      expect(res.json).toHaveBeenCalledWith({
        accessToken: 'access-token',
        user: {
          id: 'admin-1',
          name: 'Admin User',
          email: 'admin@example.com',
          isStaff: true,
          adminRole: 'SUPER_ADMIN',
          adminMfaEnabled: false,
          isActive: true,
          emailVerified: true,
        },
      });
    });

    it.each([
      ['missing user', null],
      ['missing password hash', buildAdminUser({ passwordHash: null })],
      ['non-staff user', buildAdminUser({ isStaff: false })],
      ['inactive user', buildAdminUser({ isActive: false })],
      ['inactive status user', buildAdminUser({ status: 'INACTIVE' })],
      ['deleted user', buildAdminUser({ isDeleted: true })],
      ['unverified email', buildAdminUser({ emailVerified: false })],
    ])('rejects invalid credentials for %s', async (_label, user) => {
      req.body = {
        email: 'admin@example.com',
        password: 'password123',
      };
      mockPrisma.user.findUnique.mockResolvedValue(user as any);
      const promise = login(req as Request, res as Response);

      await expect(promise).rejects.toThrow(UnauthorizedError);
      await expect(promise).rejects.toThrow('Invalid credentials');
      expect(mockCompare).not.toHaveBeenCalled();
      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('rejects invalid credentials when the password does not match', async () => {
      req.body = {
        email: 'admin@example.com',
        password: 'wrong-password',
      };
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser() as any);
      mockCompare.mockResolvedValue(false as any);

      await expect(login(req as Request, res as Response)).rejects.toThrow('Invalid credentials');

      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('requires a valid MFA code when admin MFA is enabled', async () => {
      req.body = {
        email: 'admin@example.com',
        password: 'password123',
        mfaCode: '000000',
      };
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser({
        adminMfaEnabled: true,
        adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      }) as any);
      mockCompare.mockResolvedValue(true as any);
      mockFindTotpStep.mockReturnValue(null);

      await expect(login(req as Request, res as Response)).rejects.toThrow('Invalid credentials');

      expect(mockFindTotpStep).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP', '000000');
      expect(mockGenerateTokens).not.toHaveBeenCalled();
      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('treats a missing MFA code as invalid when admin MFA is enabled', async () => {
      req.body = {
        email: 'admin@example.com',
        password: 'password123',
      };
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser({
        adminMfaEnabled: true,
        adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      }) as any);
      mockCompare.mockResolvedValue(true as any);
      mockFindTotpStep.mockReturnValue(null);

      await expect(login(req as Request, res as Response)).rejects.toThrow('Invalid credentials');

      expect(mockFindTotpStep).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP', '');
      expect(mockGenerateTokens).not.toHaveBeenCalled();
      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('rejects MFA login before verification when the stored secret is missing', async () => {
      req.body = {
        email: 'admin@example.com',
        password: 'password123',
        mfaCode: '123456',
      };
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser({
        adminMfaEnabled: true,
        adminMfaSecret: null,
      }) as any);
      mockCompare.mockResolvedValue(true as any);

      await expect(login(req as Request, res as Response)).rejects.toThrow('Invalid credentials');

      expect(mockFindTotpStep).not.toHaveBeenCalled();
      expect(mockGenerateTokens).not.toHaveBeenCalled();
      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('logs in with password and MFA when admin MFA is enabled', async () => {
      req.body = {
        email: 'admin@example.com',
        password: 'password123',
        mfaCode: '123456',
      };
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser({
        adminMfaEnabled: true,
        adminMfaSecret: 'JBSWY3DPEHPK3PXP',
      }) as any);
      mockCompare.mockResolvedValue(true as any);
      mockFindTotpStep.mockReturnValue(100);
      mockGenerateTokens.mockReturnValue({
        access: 'access-token',
        refresh: 'refresh-token',
      });

      await login(req as Request, res as Response);

      expect(mockFindTotpStep).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP', '123456');
      expect(mockGenerateTokens).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), { adminMfa: true });
      expect(mockSetAdminRefreshCookie).toHaveBeenCalledWith(res, 'refresh-token');
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'access-token' }));
    });
  });

  describe('refresh', () => {
    it('clears the cookie and rejects when the refresh token is missing', async () => {
      mockGetCookieValue.mockReturnValue(null);

      await expect(refresh(req as Request, res as Response)).rejects.toThrow('Invalid refresh token');

      expect(mockClearAdminRefreshCookie).toHaveBeenCalledWith(res);
      expect(mockVerifyRefreshToken).not.toHaveBeenCalled();
    });

    it.each([
      [true, true],
      [undefined, false],
    ])('keeps the MFA state of the session (%s)', async (adminMfa, expected) => {
      mockGetCookieValue.mockReturnValue('refresh-token');
      mockVerifyRefreshToken.mockReturnValue({ userId: 'admin-1', tokenType: 'refresh', tokenVersion: 3, adminMfa } as any);
      mockPrisma.user.findUnique.mockResolvedValue(buildAdminUser({ adminMfaEnabled: true }) as any);
      mockGenerateTokens.mockReturnValue({ access: 'a', refresh: 'r' });

      await refresh(req as Request, res as Response);

      expect(mockGenerateTokens).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), { adminMfa: expected, adminAuthenticatedAt: null });
    });

    it('rotates tokens for a valid admin refresh token', async () => {
      const adminUser = buildAdminUser();
      mockGetCookieValue.mockReturnValue('refresh-token');
      mockVerifyRefreshToken.mockReturnValue({
        userId: adminUser.id,
        tokenType: 'refresh',
        tokenVersion: 3,
      });
      mockPrisma.user.findUnique.mockResolvedValue(adminUser as any);
      mockGenerateTokens.mockReturnValue({
        access: 'new-access-token',
        refresh: 'new-refresh-token',
      });

      await refresh(req as Request, res as Response);

      expect(mockSetAdminRefreshCookie).toHaveBeenCalledWith(res, 'new-refresh-token');
      expect(res.json).toHaveBeenCalledWith({
        accessToken: 'new-access-token',
        user: {
          id: 'admin-1',
          name: 'Admin User',
          email: 'admin@example.com',
          isStaff: true,
          adminRole: 'SUPER_ADMIN',
          adminMfaEnabled: false,
          isActive: true,
          emailVerified: true,
        },
      });
    });

    it.each([
      ['missing user', null, { userId: 'admin-1', tokenVersion: 3 }],
      ['non-staff user', buildAdminUser({ isStaff: false }), { userId: 'admin-1', tokenVersion: 3 }],
      ['inactive user', buildAdminUser({ isActive: false }), { userId: 'admin-1', tokenVersion: 3 }],
      ['inactive status user', buildAdminUser({ status: 'INACTIVE' }), { userId: 'admin-1', tokenVersion: 3 }],
      ['deleted user', buildAdminUser({ isDeleted: true }), { userId: 'admin-1', tokenVersion: 3 }],
      ['unverified email', buildAdminUser({ emailVerified: false }), { userId: 'admin-1', tokenVersion: 3 }],
      ['missing decoded token version', buildAdminUser(), { userId: 'admin-1' }],
      ['mismatched token version', buildAdminUser({ tokenVersion: 4 }), { userId: 'admin-1', tokenVersion: 3 }],
    ])('rejects invalid refresh tokens for %s', async (_label, user, decodedToken) => {
      mockGetCookieValue.mockReturnValue('refresh-token');
      mockVerifyRefreshToken.mockReturnValue(decodedToken as any);
      mockPrisma.user.findUnique.mockResolvedValue(user as any);

      await expect(refresh(req as Request, res as Response)).rejects.toThrow('Invalid refresh token');

      expect(mockClearAdminRefreshCookie).toHaveBeenCalledWith(res);
      expect(mockSetAdminRefreshCookie).not.toHaveBeenCalled();
    });

    it('clears the cookie when token verification throws', async () => {
      mockGetCookieValue.mockReturnValue('refresh-token');
      mockVerifyRefreshToken.mockImplementation(() => {
        throw new Error('bad token');
      });

      await expect(refresh(req as Request, res as Response)).rejects.toThrow('Invalid refresh token');

      expect(mockClearAdminRefreshCookie).toHaveBeenCalledWith(res);
    });
  });

  it('returns the serialized current admin user', async () => {
    req.user = buildAdminUser() as any;

    await me(req as Request, res as Response);

    expect(res.json).toHaveBeenCalledWith({
      user: {
        id: 'admin-1',
        name: 'Admin User',
        email: 'admin@example.com',
        isStaff: true,
        adminRole: 'SUPER_ADMIN',
        adminMfaEnabled: false,
        isActive: true,
        emailVerified: true,
      },
    });
  });

  describe('MFA setup', () => {
    it('stores a pending MFA secret and audit log atomically', async () => {
      req.user = buildAdminUser() as any;
      req.body = { password: 'password123' };
      mockCompare.mockResolvedValue(true as any);
      const mockTx = {
        user: {
          update: jest.fn().mockResolvedValue(buildAdminUser({ adminMfaSecret: 'JBSWY3DPEHPK3PXP' })),
        },
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockTx));

      await setupMfa(req as Request, res as Response);

      expect(mockCompare).toHaveBeenCalledWith('password123', 'hashed-password');
      expect(mockTx.user.update).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
        data: {
          adminMfaSecret: 'JBSWY3DPEHPK3PXP',
          adminMfaEnabled: false,
          adminMfaLastStep: null,
        },
      });
      expect(mockTx.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'admin-1',
          action: 'ADMIN_MFA_SETUP_STARTED',
        }),
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        secret: 'JBSWY3DPEHPK3PXP',
        otpauthUrl: 'otpauth://totp/admin',
      });
    });

    it('rejects MFA setup when already enabled', async () => {
      req.user = buildAdminUser({ adminMfaEnabled: true }) as any;

      await expect(setupMfa(req as Request, res as Response)).rejects.toThrow(
        'Admin MFA is already enabled',
      );

      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects MFA setup without a string password before comparing hashes', async () => {
      req.user = buildAdminUser() as any;
      req.body = {};

      await expect(setupMfa(req as Request, res as Response)).rejects.toMatchObject({
        statusCode: 400,
        publicCode: 'INVALID_PASSWORD',
      });

      expect(mockCompare).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects MFA setup when the admin has no password hash', async () => {
      req.user = buildAdminUser({ passwordHash: null }) as any;
      req.body = { password: 'password123' };

      await expect(setupMfa(req as Request, res as Response)).rejects.toMatchObject({
        statusCode: 400,
        publicCode: 'INVALID_PASSWORD',
      });

      expect(mockCompare).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects MFA setup when the password is invalid', async () => {
      req.user = buildAdminUser() as any;
      req.body = { password: 'wrong-password' };
      mockCompare.mockResolvedValue(false as any);

      await expect(setupMfa(req as Request, res as Response)).rejects.toMatchObject({
        statusCode: 400,
        publicCode: 'INVALID_PASSWORD',
      });

      expect(mockCompare).toHaveBeenCalledWith('wrong-password', 'hashed-password');
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('uses the admin id as the MFA account name when email is absent', async () => {
      req.user = buildAdminUser({ email: null }) as any;
      req.body = { password: 'password123' };
      mockCompare.mockResolvedValue(true as any);
      const mockTx = {
        user: {
          update: jest.fn().mockResolvedValue(buildAdminUser({
            email: null,
            adminMfaSecret: 'JBSWY3DPEHPK3PXP',
          })),
        },
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockTx));

      await setupMfa(req as Request, res as Response);

      expect(mockBuildTotpAuthUrl).toHaveBeenCalledWith({
        issuer: 'Template Admin',
        accountName: 'admin-1',
        secret: 'JBSWY3DPEHPK3PXP',
      });
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('enables MFA and writes an audit log after code verification', async () => {
      req.user = buildAdminUser({ adminMfaSecret: 'JBSWY3DPEHPK3PXP' }) as any;
      req.body = { mfaCode: '123456', password: 'password123' };
      mockCompare.mockResolvedValue(true as any);
      mockFindTotpStep.mockReturnValue(100);
      mockGenerateTokens.mockReturnValue({ access: 'mfa-access-token', refresh: 'mfa-refresh-token' });
      const enabledUser = buildAdminUser({ adminMfaEnabled: true, adminMfaSecret: 'JBSWY3DPEHPK3PXP' });
      const mockTx = {
        user: {
          update: jest.fn().mockResolvedValue(enabledUser),
        },
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        },
      };
      mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockTx));

      await verifyMfaSetup(req as Request, res as Response);

      expect(mockCompare).toHaveBeenCalledWith('password123', 'hashed-password');
      expect(mockFindTotpStep).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP', '123456');
      expect(mockTx.user.update).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
        data: { adminMfaEnabled: true },
      });
      expect(mockTx.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 'admin-1',
          targetUserId: 'admin-1',
          action: 'ADMIN_MFA_ENABLED',
        }),
      });
      expect(mockGenerateTokens).toHaveBeenCalledWith(enabledUser, { adminMfa: true });
      expect(mockSetAdminRefreshCookie).toHaveBeenCalledWith(res, 'mfa-refresh-token');
      expect(res.json).toHaveBeenCalledWith({
        accessToken: 'mfa-access-token',
        user: expect.objectContaining({
          id: 'admin-1',
          adminMfaEnabled: true,
        }),
      });
    });

    it('rejects MFA verification when setup has not started', async () => {
      req.user = buildAdminUser({ adminMfaSecret: null }) as any;
      req.body = { mfaCode: '123456' };

      await expect(verifyMfaSetup(req as Request, res as Response)).rejects.toThrow(
        'Admin MFA setup has not been started',
      );

      expect(mockFindTotpStep).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects MFA verification when the code is invalid after password re-auth', async () => {
      req.user = buildAdminUser({ adminMfaSecret: 'JBSWY3DPEHPK3PXP' }) as any;
      req.body = { mfaCode: '000000', password: 'password123' };
      mockCompare.mockResolvedValue(true as any);
      mockFindTotpStep.mockReturnValue(null);

      await expect(verifyMfaSetup(req as Request, res as Response)).rejects.toMatchObject({
        statusCode: 403,
        publicCode: 'ADMIN_MFA_INVALID_CODE',
      });

      expect(mockCompare).toHaveBeenCalledWith('password123', 'hashed-password');
      expect(mockFindTotpStep).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP', '000000');
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects MFA verification when the password is invalid', async () => {
      req.user = buildAdminUser({ adminMfaSecret: 'JBSWY3DPEHPK3PXP' }) as any;
      req.body = { mfaCode: '123456', password: 'wrong-password' };
      mockCompare.mockResolvedValue(false as any);

      await expect(verifyMfaSetup(req as Request, res as Response)).rejects.toMatchObject({
        statusCode: 400,
        publicCode: 'INVALID_PASSWORD',
      });

      expect(mockCompare).toHaveBeenCalledWith('wrong-password', 'hashed-password');
      expect(mockFindTotpStep).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    beforeEach(() => {
      mockPrisma.$transaction.mockImplementation(async (work: any) => work({
        user: { updateMany: mockUpdateMany }, devicePushToken: { updateMany: jest.fn() },
      }));
      mockGetCookieValue.mockReturnValue('refresh-token');
      mockVerifyToken.mockReturnValue({ userId: 'admin-1', tokenType: 'refresh', tokenVersion: 3 });
    });

    it('ends the sessions of the cookie owner without an access token, and clears the cookie', async () => {
      await logout(req as Request, res as Response);

      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: { id: 'admin-1', tokenVersion: 3 },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(mockClearAdminRefreshCookie).toHaveBeenCalledWith(res);
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.send).toHaveBeenCalled();
    });

    it('clears the cookie even when the database is down', async () => {
      mockUpdateMany.mockRejectedValue(new Error('database down'));

      await expect(logout(req as Request, res as Response)).rejects.toThrow('database down');

      expect(mockClearAdminRefreshCookie).toHaveBeenCalledWith(res);
    });
  });
});
