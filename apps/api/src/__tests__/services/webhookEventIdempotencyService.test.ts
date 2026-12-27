import prisma from '../../lib/database';
import {
  buildWebhookEventHash,
  isUniqueConstraintError,
  WebhookEventIdempotencyService,
} from '../../services/webhookEventIdempotencyService';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    processedWebhookEvent: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

const mockedPrisma = prisma as jest.Mocked<typeof prisma>;

function uniqueConstraintError(): Error & { code: string } {
  return Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
}

describe('WebhookEventIdempotencyService', () => {
  const descriptor = {
    provider: 'STRIPE' as const,
    eventId: 'evt_123',
    eventType: 'invoice.paid',
  };

  let service: WebhookEventIdempotencyService;
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    service = new WebhookEventIdempotencyService();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    jest.clearAllMocks();
    mockedPrisma.processedWebhookEvent.create.mockResolvedValue({} as any);
    mockedPrisma.processedWebhookEvent.update.mockResolvedValue({} as any);
    mockedPrisma.processedWebhookEvent.updateMany.mockResolvedValue({ count: 1 } as any);
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  it('builds stable hashes for JSON payloads and primitive values', () => {
    expect(buildWebhookEventHash({ event: 'evt_123', amount: 100 })).toBe(
      buildWebhookEventHash({ event: 'evt_123', amount: 100 }),
    );
    expect(buildWebhookEventHash(undefined)).toHaveLength(64);
  });

  it('detects Prisma unique constraint errors defensively', () => {
    expect(isUniqueConstraintError(uniqueConstraintError())).toBe(true);
    expect(isUniqueConstraintError(Object.assign(new Error('Other'), { code: 'P2003' }))).toBe(false);
    expect(isUniqueConstraintError(null)).toBe(false);
    expect(isUniqueConstraintError('P2002')).toBe(false);
  });

  it('claims and marks a new event as processed', async () => {
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.processedWebhookEvent.create).toHaveBeenCalledWith({
      data: {
        ...descriptor,
        status: 'PROCESSING',
        claimToken: expect.any(String),
      },
    });
    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        claimToken: expect.any(String),
      },
      data: expect.objectContaining({
        eventType: descriptor.eventType,
        status: 'PROCESSED',
        errorMessage: null,
      }),
    });
  });

  it('skips an event that was already processed', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique.mockResolvedValue({
      status: 'PROCESSED',
      updatedAt: new Date(),
    } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(true);
    expect(handler).not.toHaveBeenCalled();
    expect(mockedPrisma.processedWebhookEvent.updateMany).not.toHaveBeenCalled();
  });

  it('retries a previously failed event', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique.mockResolvedValue({
      status: 'FAILED',
      updatedAt: new Date(),
    } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'FAILED',
      },
      data: {
        eventType: descriptor.eventType,
        status: 'PROCESSING',
        errorMessage: null,
        processedAt: null,
        claimToken: expect.any(String),
      },
    });
  });

  it('does not acknowledge an event that is already being processed', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique.mockResolvedValue({
      status: 'PROCESSING',
      updatedAt: new Date(),
    } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(mockedPrisma.processedWebhookEvent.updateMany).not.toHaveBeenCalled();
  });

  it('does not acknowledge an event when the duplicate record is not visible yet', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique.mockResolvedValue(null);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('rethrows non-unique claim failures without invoking the handler', async () => {
    const createError = new Error('Database unavailable');
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(createError);
    const handler = jest.fn().mockResolvedValue(true);

    await expect(service.processOnce(descriptor, handler)).rejects.toThrow(createError);

    expect(handler).not.toHaveBeenCalled();
  });

  it('does not acknowledge a stale processing event when another worker claims it first', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique
      .mockResolvedValueOnce({
        status: 'PROCESSING',
        updatedAt: new Date(Date.now() - 16 * 60 * 1000),
      } as any)
      .mockResolvedValueOnce({
        status: 'PROCESSING',
        updatedAt: new Date(),
      } as any);
    mockedPrisma.processedWebhookEvent.updateMany.mockResolvedValue({ count: 0 } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('acknowledges a stale processing event when another worker already processed it', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique
      .mockResolvedValueOnce({
        status: 'PROCESSING',
        updatedAt: new Date(Date.now() - 16 * 60 * 1000),
      } as any)
      .mockResolvedValueOnce({
        status: 'PROCESSED',
        updatedAt: new Date(),
      } as any);
    mockedPrisma.processedWebhookEvent.updateMany.mockResolvedValue({ count: 0 } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(true);
    expect(handler).not.toHaveBeenCalled();
  });

  it('retries a stale processing event', async () => {
    mockedPrisma.processedWebhookEvent.create.mockRejectedValue(uniqueConstraintError());
    mockedPrisma.processedWebhookEvent.findUnique.mockResolvedValue({
      status: 'PROCESSING',
      updatedAt: new Date(Date.now() - 16 * 60 * 1000),
    } as any);
    const handler = jest.fn().mockResolvedValue(true);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        updatedAt: { lt: expect.any(Date) },
      },
      data: {
        eventType: descriptor.eventType,
        status: 'PROCESSING',
        errorMessage: null,
        processedAt: null,
        claimToken: expect.any(String),
      },
    });
  });

  it('marks a claimed event as failed when the handler fails', async () => {
    const handler = jest.fn().mockResolvedValue(false);

    const result = await service.processOnce(descriptor, handler);

    expect(result).toBe(false);
    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        claimToken: expect.any(String),
      },
      data: expect.objectContaining({
        eventType: descriptor.eventType,
        status: 'FAILED',
        processedAt: null,
      }),
    });
  });

  it('marks a claimed event as failed when the handler throws', async () => {
    const handlerError = new Error('Handler crashed');
    const handler = jest.fn().mockRejectedValue(handlerError);

    await expect(service.processOnce(descriptor, handler)).rejects.toThrow(handlerError);

    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        claimToken: expect.any(String),
      },
      data: expect.objectContaining({
        eventType: descriptor.eventType,
        status: 'FAILED',
        processedAt: null,
        errorMessage: handlerError.message,
      }),
    });
  });

  it('normalizes non-Error handler failures before storing them', async () => {
    const handler = jest.fn().mockRejectedValue('string failure');

    await expect(service.processOnce(descriptor, handler)).rejects.toBe('string failure');

    expect(mockedPrisma.processedWebhookEvent.updateMany).toHaveBeenCalledWith({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        claimToken: expect.any(String),
      },
      data: expect.objectContaining({
        status: 'FAILED',
        errorMessage: 'string failure',
      }),
    });
  });
});
