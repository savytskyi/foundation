import { NextFunction, Request, Response } from 'express';
import { verifyTurnstileToken } from '../services/turnstileService';

export const requireTurnstile = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    await verifyTurnstileToken(req.body?.turnstileToken, req.ip);
    next();
  } catch (error) {
    next(error);
  }
};
