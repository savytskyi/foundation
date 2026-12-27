import { Request } from 'express';
import { Prisma, type AdminRole } from '../lib/prisma';

export type AdminAuditContext = {
  actorUserId: string;
  actorTokenVersion?: number;
  actorRole?: AdminRole | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  mfaVerified?: boolean;
};

type AdminAuditInput = {
  action: string;
  targetUserId?: string | null;
  requestId?: string;
  details?: Record<string, unknown>;
};

type AdminAuditClient = any;

function toJsonValue(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(toJsonValue).filter(item => item !== undefined);
  }

  if (value && typeof value === 'object') {
    const jsonObject: Record<string, unknown> = {};

    for (const [key, childValue] of Object.entries(value)) {
      const normalizedValue = toJsonValue(childValue);
      if (normalizedValue !== undefined) {
        jsonObject[key] = normalizedValue;
      }
    }

    return jsonObject;
  }

  return value;
}

export function buildAdminAuditContext(req: Request): AdminAuditContext {
  return {
    actorUserId: req.user!.id,
    actorTokenVersion: req.user!.tokenVersion,
    actorRole: req.user!.adminRole ?? null,
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
    mfaVerified: req.adminMfaVerified === true,
  };
}

export async function createAdminAuditLog(
  client: AdminAuditClient,
  context: AdminAuditContext,
  input: AdminAuditInput,
): Promise<void> {
  const details = toJsonValue({
    ...(input.details ?? {}),
    mfaVerified: context.mfaVerified === true,
  }) as Prisma.InputJsonValue;

  await client.adminAuditLog.create({
    data: {
      actorUserId: context.actorUserId,
      targetUserId: input.targetUserId ?? null,
      action: input.action,
      requestId: input.requestId ?? null,
      details,
      ipAddress: context.ipAddress ?? null,
      userAgent: context.userAgent ?? null,
    },
  });
}
