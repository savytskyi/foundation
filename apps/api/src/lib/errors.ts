/** Errors with a public meaning. The error middleware turns them into HTTP responses. */
export interface ApiError extends Error {
  statusCode?: number;
  status?: number;
  code?: string;
  publicCode?: PublicErrorCode;
}

/** Machine-readable codes clients may branch on. Listed in packages/contracts/client-contract.json. */
export type PublicErrorCode =
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PASSWORD'
  | 'ADMIN_MFA_ENROLLMENT_REQUIRED'
  | 'ADMIN_MFA_SESSION_REQUIRED'
  | 'ADMIN_MFA_INVALID_CODE'
  | 'ADMIN_ACCESS_REQUIRED'
  | 'REQUEST_IN_PROGRESS'
  | 'REQUEST_ENDED'
  | 'OFFER_CHANGED'
  | 'CREDITS_CHANGED'
  | 'RATE_LIMITED';

export class BadRequestError extends Error {
  statusCode = 400;

  constructor(message: string, readonly publicCode?: PublicErrorCode) {
    super(message);
    this.name = 'BadRequestError';
  }
}

export class UnauthorizedError extends Error {
  statusCode = 401;

  constructor(message: string = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  statusCode = 403;

  constructor(message: string = 'Forbidden', readonly publicCode?: PublicErrorCode) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends Error {
  statusCode = 404;

  constructor(message: string = 'Not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends Error {
  statusCode = 409;

  constructor(message: string, readonly publicCode?: PublicErrorCode) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** A dependency is down. The client may retry the same request. */
export class ServiceUnavailableError extends Error {
  statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'ServiceUnavailableError';
  }
}

/** An optional provider has no settings on this server. A choice of its owner, not an outage. */
export class NotConfiguredError extends ServiceUnavailableError {
  constructor(message: string) {
    super(message);
    this.name = 'NotConfiguredError';
  }
}
