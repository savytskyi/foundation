import type { Request } from 'express';
import {
  buildAdminAuditContext,
  createAdminAuditLog,
} from '../../services/adminAuditService';

describe('adminAuditService', () => {
  describe('buildAdminAuditContext', () => {
    it('builds audit context from authenticated admin request metadata', () => {
      const req = {
        user: { id: 'admin-123', adminRole: 'BILLING' },
        ip: '203.0.113.10',
        adminMfaVerified: true,
        get: jest.fn().mockReturnValue('Mozilla/5.0'),
      } as unknown as Request;

      expect(buildAdminAuditContext(req)).toEqual({
        actorUserId: 'admin-123',
        actorRole: 'BILLING',
        ipAddress: '203.0.113.10',
        userAgent: 'Mozilla/5.0',
        mfaVerified: true,
      });
      expect(req.get).toHaveBeenCalledWith('user-agent');
    });

    it('defaults optional request metadata when it is absent', () => {
      const req = {
        user: { id: 'admin-123' },
        get: jest.fn().mockReturnValue(undefined),
      } as unknown as Request;

      expect(buildAdminAuditContext(req)).toEqual({
        actorUserId: 'admin-123',
        actorRole: null,
        ipAddress: null,
        userAgent: null,
        mfaVerified: false,
      });
    });
  });

  describe('createAdminAuditLog', () => {
    it('normalizes details into JSON-safe audit data and drops undefined values', async () => {
      const client = {
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({}),
        },
      };
      const changedAt = new Date('2026-01-02T03:04:05.000Z');

      await createAdminAuditLog(
        client,
        {
          actorUserId: 'admin-123',
          ipAddress: '203.0.113.10',
          userAgent: 'Mozilla/5.0',
          mfaVerified: true,
        },
        {
          action: 'USER_UPDATED',
          requestId: 'request-1',
          targetUserId: 'user-456',
          details: {
            changedAt,
            removedField: undefined,
            nested: {
              kept: 'value',
              omitted: undefined,
            },
            values: [1, undefined, changedAt],
          },
        },
      );

      expect(client.adminAuditLog.create).toHaveBeenCalledWith({
        data: {
          actorUserId: 'admin-123',
          targetUserId: 'user-456',
          action: 'USER_UPDATED',
          requestId: 'request-1',
          details: {
            changedAt: '2026-01-02T03:04:05.000Z',
            nested: {
              kept: 'value',
            },
            values: [1, '2026-01-02T03:04:05.000Z'],
            mfaVerified: true,
          },
          ipAddress: '203.0.113.10',
          userAgent: 'Mozilla/5.0',
        },
      });
    });

    it('defaults optional audit fields to null and records mfaVerified false', async () => {
      const client = {
        adminAuditLog: {
          create: jest.fn().mockResolvedValue({}),
        },
      };

      await createAdminAuditLog(
        client,
        {
          actorUserId: 'admin-123',
        },
        {
          action: 'PLAN_CREATED',
        },
      );

      expect(client.adminAuditLog.create).toHaveBeenCalledWith({
        data: {
          actorUserId: 'admin-123',
          targetUserId: null,
          action: 'PLAN_CREATED',
          requestId: null,
          details: {
            mfaVerified: false,
          },
          ipAddress: null,
          userAgent: null,
        },
      });
    });
  });
});
