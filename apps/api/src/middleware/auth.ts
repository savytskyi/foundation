import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/database';
import { JWTPayload } from '../types';
import { TokenService } from '../services/tokenService';
import { isUserEnabled } from '../utils/userStatus';
import { isAdminSessionExpired } from '../utils/adminSession';

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided' });
    return;
  }

  const token = authHeader.substring(7); // Remove 'Bearer ' prefix

  let decoded: JWTPayload;
  try {
    decoded = TokenService.verifyAccessToken(token) as JWTPayload;
  } catch (error) {
    if (error instanceof Error && error.message.includes('JWT_SECRET')) {
      res.status(500).json({ error: 'Internal server error' });
      return;
    }
    res.status(401).json({ error: 'Invalid token' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
    });

    if (!isUserEnabled(user)) {
      res.status(401).json({ error: 'User not found or inactive' });
      return;
    }

    if (decoded.tokenVersion === undefined || decoded.tokenVersion !== user.tokenVersion) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }

    req.user = user;
    req.adminMfaSession = decoded.adminMfa === true;
    req.adminSessionExpired = isAdminSessionExpired(decoded);
    next();
  } catch (error) {
    res.locals.failure = error;
    res.status(500).json({ error: 'Internal server error' });
  }
};
