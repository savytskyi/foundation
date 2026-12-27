import type { JWTPayload } from '../types';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../lib/database';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../lib/errors';
import { TokenService } from '../services/tokenService';
import { buildAdminAuditContext, createAdminAuditLog } from '../services/adminAuditService';
import { buildTotpAuthUrl, generateTotpSecret } from '../utils/totp';
import {
  ADMIN_REFRESH_COOKIE,
  clearAdminRefreshCookie,
  getCookieValue,
  isAdminSessionExpired,
  setAdminRefreshCookie,
} from '../utils/adminSession';
import { isUserEnabled } from '../utils/userStatus';
import { endSessions } from '../services/endSessions';
import { getBearerToken } from '../utils/bearerToken';
import { checkAdminTotp, encryptAdminSecret } from '../services/adminMfaService';

function serializeAdminUser(user: NonNullable<Request['user']>) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    isStaff: user.isStaff,
    adminRole: user.adminRole,
    adminMfaEnabled: user.adminMfaEnabled,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
  };
}

async function requireAdminPassword(user: NonNullable<Request['user']>, password: unknown): Promise<void> {
  // Not 401: the session is fine, and clients would refresh it and send the wrong password again.
  if (typeof password !== 'string' || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new BadRequestError('Invalid password', 'INVALID_PASSWORD');
  }
}

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (
    !user ||
    !user.passwordHash ||
    !user.isStaff ||
    !user.adminRole ||
    !isUserEnabled(user) ||
    !user.emailVerified
  ) {
    throw new UnauthorizedError('Invalid credentials');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw new UnauthorizedError('Invalid credentials');
  }

  if (user.adminMfaEnabled) {
    const mfaCode = typeof req.body.mfaCode === 'string' ? req.body.mfaCode : '';
    if (!(await checkAdminTotp(user, mfaCode, { signIn: true }))) {
      throw new UnauthorizedError('Invalid credentials');
    }
  }

  // Without enrolled MFA the session can only be used to enroll.
  const tokens = TokenService.generateTokens(user, { adminMfa: user.adminMfaEnabled });
  setAdminRefreshCookie(res, tokens.refresh);

  res.json({
    accessToken: tokens.access,
    user: serializeAdminUser(user),
  });
};

export const refresh = async (req: Request, res: Response): Promise<void> => {
  const refreshToken = getCookieValue(req, ADMIN_REFRESH_COOKIE);

  if (!refreshToken) {
    clearAdminRefreshCookie(res);
    throw new UnauthorizedError('Invalid refresh token');
  }

  let decoded: JWTPayload;
  try {
    decoded = TokenService.verifyRefreshToken(refreshToken);
  } catch {
    clearAdminRefreshCookie(res);
    throw new UnauthorizedError('Invalid refresh token');
  }

  // Outside the try: a database outage must not sign admins out.
  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
  });

  if (
    !user ||
    !user.isStaff ||
    !user.adminRole ||
    !isUserEnabled(user) ||
    !user.emailVerified ||
    decoded.tokenVersion === undefined ||
    decoded.tokenVersion !== user.tokenVersion ||
    isAdminSessionExpired(decoded)
  ) {
    clearAdminRefreshCookie(res);
    throw new UnauthorizedError('Invalid refresh token');
  }

  const tokens = TokenService.generateTokens(user, {
    adminMfa: decoded.adminMfa === true,
    adminAuthenticatedAt: decoded.adminAuthenticatedAt ?? null,
  });
  setAdminRefreshCookie(res, tokens.refresh);

  res.json({
    accessToken: tokens.access,
    user: serializeAdminUser(user),
  });
};

export const me = async (req: Request, res: Response): Promise<void> => {
  res.json({
    user: serializeAdminUser(req.user!),
  });
};

export const setupMfa = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;

  if (user.adminMfaEnabled) {
    throw new BadRequestError('Admin MFA is already enabled');
  }

  await requireAdminPassword(user, req.body.password);

  const secret = generateTotpSecret();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        adminMfaSecret: encryptAdminSecret(secret),
        adminMfaEnabled: false,
        adminMfaLastStep: null,
      },
    });

    await createAdminAuditLog(tx, buildAdminAuditContext(req), {
      action: 'ADMIN_MFA_SETUP_STARTED',
      targetUserId: user.id,
    });
  });

  res.status(201).json({
    secret,
    otpauthUrl: buildTotpAuthUrl({
      issuer: process.env.ADMIN_MFA_ISSUER || 'Template Admin',
      accountName: user.email ?? user.id,
      secret,
    }),
  });
};

export const verifyMfaSetup = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const mfaCode = req.body.mfaCode;

  if (!user.adminMfaSecret) {
    throw new BadRequestError('Admin MFA setup has not been started');
  }

  await requireAdminPassword(user, req.body.password);

  if (!(await checkAdminTotp(user, mfaCode, { signIn: true }))) {
    throw new ForbiddenError('Invalid MFA code', 'ADMIN_MFA_INVALID_CODE');
  }

  req.adminMfaVerified = true;
  const updatedUser = await prisma.$transaction(async (tx) => {
    const nextUser = await tx.user.update({
      where: { id: user.id },
      data: {
        adminMfaEnabled: true,
      },
    });

    await createAdminAuditLog(tx, buildAdminAuditContext(req), {
      action: 'ADMIN_MFA_ENABLED',
      targetUserId: user.id,
    });

    return nextUser;
  });

  // The code was just checked, so this session now counts as an MFA session.
  const tokens = TokenService.generateTokens(updatedUser, { adminMfa: true });
  setAdminRefreshCookie(res, tokens.refresh);

  res.json({
    accessToken: tokens.access,
    user: serializeAdminUser(updatedUser),
  });
};

export const logout = async (req: Request, res: Response): Promise<void> => {
  // Cleared first, so the browser forgets the session even if the database is down.
  clearAdminRefreshCookie(res);
  await endSessions(getBearerToken(req), getCookieValue(req, ADMIN_REFRESH_COOKIE));
  res.status(204).send();
};
