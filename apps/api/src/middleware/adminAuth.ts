import { Request, Response, NextFunction } from 'express';
import { checkAdminTotp } from '../services/adminMfaService';
import type { PublicErrorCode } from '../lib/errors';
import { isUserEnabled } from '../utils/userStatus';

const adminRoles = ['SUPPORT', 'BILLING', 'SUPER_ADMIN'] as const;

type AdminRole = typeof adminRoles[number];

function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && adminRoles.includes(value as AdminRole);
}

// Fields that decide who can sign in, or what they can do afterwards.
// E-mail and phone are login identifiers: changing one hands the account over.
const accessFields = [
  'email',
  'phoneNumber',
  'isStaff',
  'adminRole',
  'status',
  'isActive',
  'emailVerified',
];

function hasAnyField(body: Record<string, unknown>, fields: string[]): boolean {
  return fields.some(field => Object.prototype.hasOwnProperty.call(body, field));
}

export const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.adminSessionExpired) {
    res.status(401).json({ error: 'Admin session expired. Sign in again.' });
    return;
  }
  const user = req.user;

  if (
    !user ||
    !user.isStaff ||
    !isAdminRole(user.adminRole) ||
    !isUserEnabled(user) ||
    !user.emailVerified
  ) {
    res.status(403).json({ error: 'Admin access required', code: 'ADMIN_ACCESS_REQUIRED' });
    return;
  }

  next();
};

export const requireAdminRole = (allowedRoles: AdminRole[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;

    if (!user || !isAdminRole(user.adminRole) || !allowedRoles.includes(user.adminRole)) {
      res.status(403).json({ error: 'Insufficient admin permissions' });
      return;
    }

    next();
  };
};

const denyMfa = (res: Response, error: string, code: PublicErrorCode): void => {
  res.locals.wrongCredential = code === 'ADMIN_MFA_INVALID_CODE';
  res.status(403).json({ error, code });
};

export const requireAdminMfa = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const user = req.user;

  if (!user?.adminMfaEnabled || !user.adminMfaSecret) {
    denyMfa(res, 'Admin MFA is required for this action', 'ADMIN_MFA_ENROLLMENT_REQUIRED');
    return;
  }

  let isValid: boolean;
  try {
    isValid = await checkAdminTotp(user, req.body?.mfaCode);
  } catch (error) {
    next(error);
    return;
  }
  if (!isValid) {
    denyMfa(res, 'Invalid admin MFA code', 'ADMIN_MFA_INVALID_CODE');
    return;
  }

  req.adminMfaVerified = true;
  next();
};

export const requireAdminMfaSession = (req: Request, res: Response, next: NextFunction) => {
  const user = req.user;

  if (!user?.adminMfaEnabled || !user.adminMfaSecret) {
    denyMfa(res, 'Admin MFA enrollment required', 'ADMIN_MFA_ENROLLMENT_REQUIRED');
    return;
  }

  // Being enrolled is not enough: this session must have passed the check.
  if (!req.adminMfaSession) {
    denyMfa(res, 'Admin MFA verification required', 'ADMIN_MFA_SESSION_REQUIRED');
    return;
  }

  next();
};

export const requireUserUpdateAuthorization = (req: Request, res: Response, next: NextFunction) => {
  const body = req.body as Record<string, unknown>;

  if (hasAnyField(body, accessFields)) {
    return requireAdminRole(['SUPER_ADMIN'])(req, res, () => requireAdminMfa(req, res, next));
  }

  if (hasAnyField(body, ['credits'])) {
    return requireAdminRole(['BILLING', 'SUPER_ADMIN'])(req, res, () => requireAdminMfa(req, res, next));
  }

  next();
};
