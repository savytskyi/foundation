import { jest } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { authenticate } from '../../middleware/auth';
import { testUtils } from '../helpers/testUtils';

jest.mock('../../lib/database', () => ({
  user: {
    findUnique: jest.fn(),
  },
}));

import prisma from '../../lib/database';
const mockPrisma = prisma as jest.Mocked<typeof prisma>;

describe('Auth Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;
  let consoleSpy: jest.SpiedFunction<typeof console.error>;

  beforeEach(() => {
    mockReq = {
      headers: {},
    };
    mockRes = {
      locals: {},
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();

    // Mock console.error to prevent noisy test output
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    consoleSpy.mockRestore();
  });

  describe('authenticate', () => {
    it('should authenticate valid token successfully', async () => {
      const userId = 'user123';
      const token = testUtils.generateJWT(userId, 'test@example.com');
      const mockUser = { id: userId, email: 'test@example.com', isActive: true, tokenVersion: 0 };

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
      });
      expect(mockReq.user).toEqual(mockUser);
      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should reject request without authorization header', async () => {
      mockReq.headers = {};

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'No token provided' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request with invalid authorization format', async () => {
      mockReq.headers = { authorization: 'InvalidFormat token123' };

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'No token provided' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request with invalid JWT token', async () => {
      mockReq.headers = { authorization: 'Bearer invalid-token' };

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Invalid token' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when JWT_SECRET is not configured', async () => {
      delete process.env.JWT_SECRET;
      const token = 'any-token';
      mockReq.headers = { authorization: `Bearer ${token}` };

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Internal server error' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when user is not found', async () => {
      const userId = 'user123';
      const token = testUtils.generateJWT(userId, 'test@example.com');

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'User not found or inactive' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when user is inactive', async () => {
      const userId = 'user123';
      const token = testUtils.generateJWT(userId, 'test@example.com');
      const mockUser = { id: userId, email: 'test@example.com', isActive: false, tokenVersion: 0 };

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'User not found or inactive' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when user status is inactive', async () => {
      const userId = 'user123';
      const token = testUtils.generateJWT(userId, 'test@example.com');
      const mockUser = { id: userId, email: 'test@example.com', isActive: true, status: 'INACTIVE', tokenVersion: 0 };

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser as any);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'User not found or inactive' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when token version is stale', async () => {
      const userId = 'user123';
      const token = jwt.sign(
        { userId, email: 'test@example.com', tokenType: 'access', tokenVersion: 0 },
        'test-secret',
      );
      const mockUser = { id: userId, email: 'test@example.com', isActive: true, tokenVersion: 1 };

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Invalid token' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request when token version is missing', async () => {
      const userId = 'user123';
      const token = jwt.sign(
        { userId, email: 'test@example.com', tokenType: 'access' },
        'test-secret',
      );
      const mockUser = { id: userId, email: 'test@example.com', isActive: true, tokenVersion: 0 };

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Invalid token' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should handle database errors gracefully', async () => {
      const userId = 'user123';
      const token = testUtils.generateJWT(userId, 'test@example.com');

      mockReq.headers = { authorization: `Bearer ${token}` };
      mockPrisma.user.findUnique.mockRejectedValue(new Error('Database error'));

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Internal server error' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should handle expired token', async () => {
      const expiredToken = jwt.sign(
        { userId: 'user123', email: 'test@example.com', tokenType: 'access', tokenVersion: 0 },
        'test-secret',
        { expiresIn: '-1h' }
      );

      mockReq.headers = { authorization: `Bearer ${expiredToken}` };

      await authenticate(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Invalid token' });
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

});
