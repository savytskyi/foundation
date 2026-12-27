import { jest } from '@jest/globals';

let mockCallServiceInstance: any;

jest.mock('../../services/callService', () => ({
  CallService: jest.fn(() => mockCallServiceInstance),
}));

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn((work: any) => work(prisma)),
    callSession: {
      findMany: jest.fn(),
      updateManyAndReturn: jest.fn(),
    },
    callParticipant: {
      updateMany: jest.fn(),
    },
  },
}));

import prisma from '../../lib/database';
import { CallTimeoutService } from '../../services/callTimeoutService';

const mockPrisma = prisma as jest.Mocked<typeof prisma>;
const originalEnv = { ...process.env };

const loadCallTimeoutService = async (envOverrides: Record<string, string | undefined> = {}) => {
  process.env = { ...originalEnv };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  jest.resetModules();

  const [{ CallTimeoutService }, prismaModule] = await Promise.all([
    import('../../services/callTimeoutService'),
    import('../../lib/database'),
  ]);

  return {
    CallTimeoutService,
    prisma: prismaModule.default as jest.Mocked<typeof prismaModule.default>,
  };
};

describe('CallTimeoutService', () => {
  beforeEach(() => {
    mockCallServiceInstance = {
      notifyCallEnded: jest.fn(),
    };
    jest.clearAllMocks();
  });

  it('starts and stops the timeout interval safely', () => {
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const service = new CallTimeoutService();
    service.start();
    service.start(); // should not create another interval
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    service.stop();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
    jest.useRealTimers();
  });

  it('does nothing when stopping without a running interval', () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    const service = new CallTimeoutService();

    service.stop();

    expect(clearIntervalSpy).not.toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });

  it('does not overlap timeout checks while a poll is still running', async () => {
    jest.useFakeTimers();
    const service = new CallTimeoutService();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const check = jest.spyOn(service as any, 'checkTimeouts').mockReturnValueOnce(pending).mockResolvedValue(undefined);
    try {
      service.start();
      await jest.advanceTimersByTimeAsync(15_000);
      expect(check).toHaveBeenCalledTimes(1);
      finish();
      await jest.advanceTimersByTimeAsync(5_000);
      expect(check).toHaveBeenCalledTimes(2);
    } finally {
      service.stop();
      jest.useRealTimers();
    }
  });

  it('logs warnings when interval check fails', async () => {
    jest.useFakeTimers();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const service = new CallTimeoutService();
    const checkSpy = jest
      .spyOn(service as any, 'checkTimeouts')
      .mockRejectedValue(new Error('boom'));

    service.start();
    jest.runOnlyPendingTimers();
    await Promise.resolve();

    expect(warnSpy).toHaveBeenCalledWith('Call timeout check failed:', expect.any(Error));

    service.stop();
    checkSpy.mockRestore();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('does nothing when there are no expired calls', async () => {
    mockPrisma.callSession.findMany.mockResolvedValue([] as any);

    const service = new CallTimeoutService();
    await (service as any).checkTimeouts();

    expect(mockPrisma.callSession.updateManyAndReturn).not.toHaveBeenCalled();
    expect(mockPrisma.callParticipant.updateMany).not.toHaveBeenCalled();
    expect(mockCallServiceInstance.notifyCallEnded).not.toHaveBeenCalled();
  });

  it('marks expired calls and notifies participants', async () => {
    mockPrisma.callSession.findMany
      .mockResolvedValueOnce([
        { id: 'call-1' },
        { id: 'call-2' },
      ] as any);
    mockPrisma.callSession.updateManyAndReturn.mockResolvedValue([{ id: 'call-1' }, { id: 'call-2' }] as any);
    mockPrisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallTimeoutService();
    await (service as any).checkTimeouts();

    expect(mockPrisma.callSession.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: { in: ['call-1', 'call-2'] }, status: 'RINGING', createdAt: { lte: expect.any(Date) } },
      select: { id: true },
      data: expect.objectContaining({ status: 'MISSED' }),
    });
    expect(mockPrisma.callParticipant.updateMany).toHaveBeenCalledTimes(2);
    expect(mockCallServiceInstance.notifyCallEnded).toHaveBeenCalledWith('call-1');
    expect(mockCallServiceInstance.notifyCallEnded).toHaveBeenCalledWith('call-2');
  });

  it('does not notify participants when no calls remain missed after the update', async () => {
    mockPrisma.callSession.findMany
      .mockResolvedValueOnce([
        { id: 'call-1' },
      ] as any);
    mockPrisma.callSession.updateManyAndReturn.mockResolvedValue([]);

    const service = new CallTimeoutService();
    await (service as any).checkTimeouts();

    expect(mockPrisma.callSession.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: { in: ['call-1'] }, status: 'RINGING', createdAt: { lte: expect.any(Date) } },
      select: { id: true },
      data: expect.objectContaining({ status: 'MISSED' }),
    });
    expect(mockPrisma.callParticipant.updateMany).not.toHaveBeenCalled();
    expect(mockCallServiceInstance.notifyCallEnded).not.toHaveBeenCalled();
  });

  it('uses configured timeout and interval values when valid', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
    const setIntervalSpy = jest.spyOn(global, 'setInterval');

    const { CallTimeoutService, prisma } = await loadCallTimeoutService({
      CALL_RING_TIMEOUT_SECONDS: '45',
      CALL_TIMEOUT_CHECK_INTERVAL_MS: '2000',
    });

    const service = new CallTimeoutService();
    prisma.callSession.findMany.mockResolvedValue([] as any);

    service.start();
    await (service as any).checkTimeouts();

    const findManyArgs = prisma.callSession.findMany.mock.calls[0][0];
    const cutoff = findManyArgs.where.createdAt.lte as Date;

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 2000);
    expect(cutoff.getTime()).toBe(Date.now() - 45 * 1000);

    service.stop();
    setIntervalSpy.mockRestore();
    jest.useRealTimers();
    process.env = { ...originalEnv };
  });
});
