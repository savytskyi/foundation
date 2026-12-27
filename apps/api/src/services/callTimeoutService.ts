import { logger } from '../lib/logger';
import prisma from '../lib/database';
import { CallService } from './callService';

import { ringCutoff } from './callDeadline';

const DEFAULT_TIMEOUT_CHECK_INTERVAL_MS = 5000;

export class CallTimeoutService {
  private intervalId: NodeJS.Timeout | null = null;

  private checking = false;

  start() {
    if (this.intervalId) return;
    const configured = Number.parseInt(process.env.CALL_TIMEOUT_CHECK_INTERVAL_MS || '', 10);
    const checkIntervalMs = configured > 0 ? configured : DEFAULT_TIMEOUT_CHECK_INTERVAL_MS;
    this.intervalId = setInterval(() => {
      if (this.checking) return;
      this.checking = true;
      void this.checkTimeouts()
        .catch((error) => logger.warn('Call timeout check failed:', error))
        .finally(() => { this.checking = false; });
    }, checkIntervalMs);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private async checkTimeouts() {
    const cutoff = ringCutoff();

    const expiredCalls = await prisma.callSession.findMany({
      where: {
        status: 'RINGING',
        createdAt: { lte: cutoff },
      },
      select: { id: true },
      take: 100,
    });

    if (expiredCalls.length === 0) {
      return;
    }

    const now = new Date();
    const missedCalls = await prisma.$transaction(async (tx) => {
      const claimed = await tx.callSession.updateManyAndReturn({
        where: {
          id: { in: expiredCalls.map(({ id }) => id) },
          status: 'RINGING',
          createdAt: { lte: cutoff },
        },
        data: { status: 'MISSED', endedAt: now },
        select: { id: true },
      });
      if (claimed.length === 0) return claimed;
      const callId = { in: claimed.map(({ id }) => id) };
      await tx.callParticipant.updateMany({
        where: { callId, status: 'INVITED' },
        data: { status: 'MISSED', leftAt: now },
      });
      await tx.callParticipant.updateMany({
        where: { callId, status: 'ACCEPTED' },
        data: { status: 'LEFT', leftAt: now },
      });
      return claimed;
    });

    const callService = new CallService();
    for (const { id } of missedCalls) {
      try {
        await callService.notifyCallEnded(id);
      } catch (error) {
        logger.warn('Call timeout notification failed:', { callId: id, error });
      }
    }
  }
}
