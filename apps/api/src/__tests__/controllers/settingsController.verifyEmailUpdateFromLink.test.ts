import { Request, Response } from 'express';
import { verifyEmailUpdateFromLink } from '../../controllers/settingsController';

jest.mock('../../lib/database', () => ({
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  user: {
    findUnique: jest.fn().mockResolvedValue({ id: 'user123', isActive: true }),
    update: jest.fn(),
  },
  emailVerification: {
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
}));

import prisma from '../../lib/database';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;

describe('Settings Controller verifyEmailUpdateFromLink', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {
      query: {},
    };
    mockRes = {
      json: jest.fn(),
      send: jest.fn(),
    };

    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback: any) => callback(mockPrisma));
  });

  it('throws when token is missing or not a string', async () => {
    await expect(
      verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response)
    ).rejects.toThrow('Invalid verification token');

    mockReq.query = { token: ['bad-token'] } as any;

    await expect(
      verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response)
    ).rejects.toThrow('Invalid verification token');
  });

  it('returns HTML when accessed from a browser', async () => {
    const originalFrontendUrl = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://app.example.com';

    const verification = {
      id: 'verification123',
      userId: 'user123',
      email: 'newemail@example.com',
      token: 'valid-token',
      isUsed: false,
      expiresAt: new Date(Date.now() + 60000),
    };

    mockReq.query = { token: 'valid-token' };
    mockReq.accepts = jest.fn().mockReturnValue('html');
    mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
    mockPrisma.user.update.mockResolvedValue({
      id: 'user123',
      email: 'newemail@example.com',
    } as any);
    mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

    try {
      await verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response);

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user123' },
        data: {
          email: 'newemail@example.com',
          emailVerified: true,
          emailVerifiedAt: expect.any(Date),
        },
      });
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('https://app.example.com')
      );
    } finally {
      process.env.FRONTEND_URL = originalFrontendUrl;
    }
  });

  it('returns JSON when accessed from API client', async () => {
    const verification = {
      id: 'verification123',
      userId: 'user123',
      email: 'newemail@example.com',
      token: 'valid-token',
      isUsed: false,
      expiresAt: new Date(Date.now() + 60000),
    };

    mockReq.query = { token: 'valid-token' };
    mockReq.accepts = jest.fn().mockReturnValue('json');
    mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
    mockPrisma.user.update.mockResolvedValue({
      id: 'user123',
      email: 'newemail@example.com',
    } as any);
    mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 1 } as any);

    await verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response);

    expect(mockRes.json).toHaveBeenCalledWith({
      success: true,
      message: 'Email updated successfully',
      email: 'newemail@example.com',
    });
  });

  it('does not update email when verification token cannot be claimed', async () => {
    const verification = {
      id: 'verification123',
      userId: 'user123',
      email: 'newemail@example.com',
      token: 'valid-token',
      isUsed: false,
      expiresAt: new Date(Date.now() + 60000),
    };

    mockReq.query = { token: 'valid-token' };
    mockPrisma.emailVerification.findFirst.mockResolvedValue(verification as any);
    mockPrisma.emailVerification.updateMany.mockResolvedValue({ count: 0 } as any);

    await expect(
      verifyEmailUpdateFromLink(mockReq as Request, mockRes as Response)
    ).rejects.toThrow('Invalid or expired verification token');
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
    expect(mockRes.json).not.toHaveBeenCalled();
    expect(mockRes.send).not.toHaveBeenCalled();
  });
});
