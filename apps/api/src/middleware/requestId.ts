import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { REQUEST_ID_HEADER, runWithRequestId } from '../lib/requestContext';

// A caller may continue its own trace, but not write arbitrary text into the logs.
const ACCEPTED_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** Gives every request an ID that is in the answer, in each log line and in Sentry. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const received = req.get(REQUEST_ID_HEADER);
  const id = received && ACCEPTED_ID.test(received) ? received : randomUUID();

  res.setHeader(REQUEST_ID_HEADER, id);
  runWithRequestId(id, next);
}
