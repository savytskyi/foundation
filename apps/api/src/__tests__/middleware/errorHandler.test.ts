import { jest } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import { Prisma } from '../../lib/prisma';
import { errorHandler, asyncHandler } from '../../middleware/errorHandler';
import { BadRequestError, UnauthorizedError, ForbiddenError, NotFoundError, ConflictError, ApiError } from '../../lib/errors';

describe('Error Handler Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {
      method: 'GET',
      originalUrl: '/test',
    };
    mockRes = {
      locals: {},
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();

    jest.clearAllMocks();

    // Clear NODE_ENV
    delete process.env.NODE_ENV;
  });

  describe('Custom Error Classes', () => {
    it('should create BadRequestError with correct properties', () => {
      const error = new BadRequestError('Bad request message');
      expect(error.name).toBe('BadRequestError');
      expect(error.message).toBe('Bad request message');
      expect(error.statusCode).toBe(400);
    });

    it('should create UnauthorizedError with default message', () => {
      const error = new UnauthorizedError();
      expect(error.name).toBe('UnauthorizedError');
      expect(error.message).toBe('Unauthorized');
      expect(error.statusCode).toBe(401);
    });

    it('should create UnauthorizedError with custom message', () => {
      const error = new UnauthorizedError('Custom unauthorized message');
      expect(error.name).toBe('UnauthorizedError');
      expect(error.message).toBe('Custom unauthorized message');
      expect(error.statusCode).toBe(401);
    });

    it('should create ForbiddenError with default message', () => {
      const error = new ForbiddenError();
      expect(error.name).toBe('ForbiddenError');
      expect(error.message).toBe('Forbidden');
      expect(error.statusCode).toBe(403);
    });

    it('should create ForbiddenError with custom message', () => {
      const error = new ForbiddenError('Custom forbidden message');
      expect(error.name).toBe('ForbiddenError');
      expect(error.message).toBe('Custom forbidden message');
      expect(error.statusCode).toBe(403);
    });

    it('should create NotFoundError with default message', () => {
      const error = new NotFoundError();
      expect(error.name).toBe('NotFoundError');
      expect(error.message).toBe('Not found');
      expect(error.statusCode).toBe(404);
    });

    it('should create NotFoundError with custom message', () => {
      const error = new NotFoundError('Resource not found');
      expect(error.name).toBe('NotFoundError');
      expect(error.message).toBe('Resource not found');
      expect(error.statusCode).toBe(404);
    });

    it('should create ConflictError with correct properties', () => {
      const error = new ConflictError('Conflict message');
      expect(error.name).toBe('ConflictError');
      expect(error.message).toBe('Conflict message');
      expect(error.statusCode).toBe(409);
    });
  });

  describe('errorHandler', () => {
    it('should handle custom API errors', () => {
      const error = new BadRequestError('Invalid input');

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'Invalid input',
      });
    });

    it('should handle generic errors with default 500 status', () => {
      const error = new Error('Generic error') as ApiError;

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'Generic error',
      });
    });

    it('should handle parser errors that expose status instead of statusCode', () => {
      const error = new Error('request entity too large') as ApiError;
      error.status = 413;

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(413);
      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'request entity too large',
      });
    });

    it.each([
      ['an axios error', { status: 401, config: {}, response: {} }],
      ['a Stripe error', { statusCode: 401, type: 'StripeAuthenticationError' }],
    ])('should not pass on that a provider refused our key: %s', (_name, fields) => {
      const error = Object.assign(new Error('Invalid API Key: sk_x'), fields) as unknown as ApiError;

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(503);
      expect(mockRes.json).toHaveBeenCalledWith({ error: expect.not.stringContaining('sk_x') });
    });

    it('should handle errors without message with default message', () => {
      const error = new Error('') as ApiError;
      error.message = '';

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });
    });

    it('should include stack trace in development mode', () => {
      process.env.NODE_ENV = 'development';
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('Test error') as ApiError;
      error.stack = 'Test stack trace';

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'Test error',
        stack: 'Test stack trace',
      });

      consoleSpy.mockRestore();
    });

    it('should not include stack trace in production mode', () => {
      process.env.NODE_ENV = 'production';
      const error = new Error('Test error') as ApiError;
      error.stack = 'Test stack trace';

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.json).toHaveBeenCalledWith({
        error: 'Internal server error',
      });
    });

    describe('Prisma Error Handling', () => {
      it('should handle P2002 (unique constraint) error', () => {
        const error = new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed',
          {
            code: 'P2002',
            clientVersion: '5.0.0',
          }
        ) as ApiError;

        errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(409);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'A record with this data already exists',
        });
      });

      it('should handle P2025 (record not found) error', () => {
        const error = new Prisma.PrismaClientKnownRequestError(
          'Record not found',
          {
            code: 'P2025',
            clientVersion: '5.0.0',
          }
        ) as ApiError;

        errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(404);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Record not found',
        });
      });

      it('should handle P2003 (foreign key constraint) error', () => {
        const error = new Prisma.PrismaClientKnownRequestError(
          'Foreign key constraint failed',
          {
            code: 'P2003',
            clientVersion: '5.0.0',
          }
        ) as ApiError;

        errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Invalid reference to related record',
        });
      });

      it('should answer 500 for unknown Prisma request errors', () => {
        const error = new Prisma.PrismaClientKnownRequestError(
          'Unknown Prisma error',
          {
            code: 'P9999',
            clientVersion: '5.0.0',
          }
        ) as ApiError;

        errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(500);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Internal server error',
        });
      });

      it('should handle Prisma validation errors', () => {
        const error = new Prisma.PrismaClientValidationError(
          'Validation failed',
          '5.0.0'
        ) as ApiError;

        errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Invalid data provided',
        });
      });
    });

    it('should log errors in development mode', () => {
      process.env.NODE_ENV = 'development';
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('Test error') as ApiError;

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(consoleSpy).toHaveBeenCalledWith('Error:', error);

      consoleSpy.mockRestore();
    });

    it('should not log errors in production mode', () => {
      process.env.NODE_ENV = 'production';
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('Test error') as ApiError;

      errorHandler(error, mockReq as Request, mockRes as Response, mockNext);

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('asyncHandler', () => {
    it('should handle successful async function', async () => {
      const asyncFn = jest.fn().mockResolvedValue(undefined);
      const wrappedFn = asyncHandler(asyncFn);

      await wrappedFn(mockReq as Request, mockRes as Response, mockNext);

      expect(asyncFn).toHaveBeenCalledWith(mockReq, mockRes, mockNext);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should catch and forward async function errors', async () => {
      const error = new Error('Async error');
      const asyncFn = jest.fn().mockRejectedValue(error);
      const wrappedFn = asyncHandler(asyncFn);

      await wrappedFn(mockReq as Request, mockRes as Response, mockNext);

      expect(asyncFn).toHaveBeenCalledWith(mockReq, mockRes, mockNext);
      expect(mockNext).toHaveBeenCalledWith(error);
    });


    it('should work with functions that return non-promise values', async () => {
      const asyncFn = jest.fn().mockReturnValue('non-promise value');
      const wrappedFn = asyncHandler(asyncFn);

      await wrappedFn(mockReq as Request, mockRes as Response, mockNext);

      expect(asyncFn).toHaveBeenCalledWith(mockReq, mockRes, mockNext);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });
});
