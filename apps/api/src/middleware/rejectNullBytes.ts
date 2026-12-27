import type { NextFunction, Request, Response } from 'express';

const NULL_BYTE = '\u0000';

function containsNullByte(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes(NULL_BYTE);
  }
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) {
    return false;
  }
  return Object.entries(value).some(([key, entry]) => key.includes(NULL_BYTE) || containsNullByte(entry));
}

/** PostgreSQL cannot store it, so without this every text field could cause a 500. */
export function rejectNullBytes(req: Request, res: Response, next: NextFunction): void {
  if (/%00/.test(req.url) || containsNullByte(req.body)) {
    res.status(400).json({ error: 'Invalid characters in the request' });
    return;
  }
  next();
}
