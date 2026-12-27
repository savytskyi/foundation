import prisma from '../../lib/database';
import { NotConfiguredError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { EmailService } from '../../services/emailService';
import { deliverSupportNotification, retrySupportNotifications, startSupportNotificationWorker } from '../../services/supportNotifications';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    supportRequest: { updateManyAndReturn: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
    user: { findUniqueOrThrow: jest.fn() },
  },
}));

const now = new Date('2026-01-01');
const ticket = { id: 'ticket-1', userId: 'alice', title: 'Help with my account', notificationAttempts: 2 };
const user = { id: 'alice', email: 'alice@example.test' };
const lease = { id: ticket.id, notificationLeaseUntil: new Date(+now + 60_000), notificationAttempts: 2 };
const db = prisma.supportRequest;
let send: jest.SpiedFunction<EmailService['sendSupportRequestEmail']>;

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers({ now });
  jest.replaceProperty(process, 'env', {
    ...process.env, ADMIN_EMAIL: 'support@example.test', MAILGUN_API_KEY: 'test', MAILGUN_DOMAIN: 'example.test',
  });
  send = jest.spyOn(EmailService.prototype, 'sendSupportRequestEmail').mockResolvedValue(undefined);
  jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  (db.updateManyAndReturn as jest.Mock).mockResolvedValue([ticket]);
  (db.findMany as jest.Mock).mockResolvedValue([]);
  (prisma.user.findUniqueOrThrow as jest.Mock).mockResolvedValue(user);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('claims only a due ticket and completes the same lease after sending', async () => {
  await deliverSupportNotification(ticket.id);
  expect(db.updateManyAndReturn).toHaveBeenCalledWith({
    where: {
      id: ticket.id, notificationSentAt: null, notificationFailedAt: null,
      OR: [{ notificationLeaseUntil: null }, { notificationLeaseUntil: { lte: now } }],
      notificationAttempts: { lt: 8 }, nextNotificationAt: { lte: now },
    },
    data: { notificationLeaseUntil: lease.notificationLeaseUntil, notificationAttempts: { increment: 1 } },
  });
  expect(send).toHaveBeenCalledWith(ticket, user);
  expect(db.updateMany).toHaveBeenCalledWith({
    where: lease, data: { notificationSentAt: now, nextNotificationAt: null, notificationLeaseUntil: null },
  });
});

it('does not send if another worker owns the delivery lease', async () => {
  (db.updateManyAndReturn as jest.Mock).mockResolvedValueOnce([]);
  await deliverSupportNotification(ticket.id);
  expect(send).not.toHaveBeenCalled();
  expect(db.updateMany).not.toHaveBeenCalled();
});

it('does not consume an attempt when sending becomes unconfigured', async () => {
  send.mockRejectedValueOnce(new NotConfiguredError('Mail unavailable'));
  await deliverSupportNotification(ticket.id);
  expect(db.updateMany).toHaveBeenCalledWith({
    where: lease, data: { notificationLeaseUntil: null, notificationAttempts: { decrement: 1 } },
  });
});

it.each([[2, null, new Date(+now + 60_000)], [8, now, null]])(
  'backs off or stops following a failure on attempt %s',
  async (attempt, failure, next) => {
    (db.updateManyAndReturn as jest.Mock).mockResolvedValueOnce([{ ...ticket, notificationAttempts: attempt }]);
    send.mockRejectedValueOnce(new Error('Provider failed'));
    await deliverSupportNotification(ticket.id);
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { ...lease, notificationAttempts: attempt },
      data: { notificationLeaseUntil: null, notificationFailedAt: failure, nextNotificationAt: next },
    });
  },
);

it('expires final leases and keeps polling when a single due ticket cannot be claimed', async () => {
  (db.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'blocked' }, { id: ticket.id }]);
  (db.updateManyAndReturn as jest.Mock)
    .mockResolvedValueOnce([{ id: 'expired' }]).mockRejectedValueOnce(new Error('Claim failed'));
  await retrySupportNotifications();

  expect(db.updateManyAndReturn).toHaveBeenNthCalledWith(1, {
    where: {
      notificationSentAt: null, notificationFailedAt: null,
      notificationAttempts: { gte: 8 }, notificationLeaseUntil: { lte: now },
    },
    data: { notificationFailedAt: now, nextNotificationAt: null, notificationLeaseUntil: null },
    select: { id: true },
  });
  expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('final attempt'), { id: 'expired' });
  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('retry failed'), expect.objectContaining({ id: 'blocked' }));
  expect(send.mock.calls).toEqual([[ticket, user]]);
});

it('skips polling and sending when notifications are disabled', async () => {
  delete process.env.ADMIN_EMAIL;
  const stop = startSupportNotificationWorker();
  await stop();
  await deliverSupportNotification(ticket.id);
  await retrySupportNotifications();
  expect(db.updateManyAndReturn).not.toHaveBeenCalled();
});

it('does no work when aborted before polling', async () => {
  await retrySupportNotifications(AbortSignal.abort());
  expect(db.updateManyAndReturn).not.toHaveBeenCalled();
});

it('waits for the running poll on shutdown and leaves the remaining tickets for the next worker', async () => {
  let finish!: (value: undefined) => void;
  send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  (db.findMany as jest.Mock).mockResolvedValueOnce([{ id: ticket.id }, { id: 'later' }]);
  (db.updateManyAndReturn as jest.Mock).mockResolvedValueOnce([]);
  const stop = startSupportNotificationWorker();
  await jest.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenCalledTimes(1);

  const stopped = stop();
  finish(undefined);
  await stopped;
  await jest.advanceTimersByTimeAsync(30_000);
  expect(db.findMany).toHaveBeenCalledTimes(1);
  expect(db.updateManyAndReturn).toHaveBeenCalledTimes(2);
});

it('polls again after a failed batch lookup and stops scheduling after shutdown', async () => {
  (db.updateManyAndReturn as jest.Mock).mockRejectedValueOnce(new Error('Database unavailable')).mockResolvedValue([]);
  const stop = startSupportNotificationWorker();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('polling failed'), expect.any(Error));
  expect(db.findMany).toHaveBeenCalledTimes(1);
  await stop();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(db.findMany).toHaveBeenCalledTimes(1);
});
