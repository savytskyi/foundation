import prisma from '../../lib/database';
import { Prisma, type User } from '../../lib/prisma';
import { accountAttribution, newAccountConsent, saveConsent, scrubFinancialAttribution } from '../../services/consentService';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: { $transaction: jest.fn() },
}));

const attribution = { utmSource: 'search', gclid: 'click', unknownField: 'discard' };
const user = {
  id: 'alice', isDeleted: false, isActive: true, status: 'ACTIVE', tokenVersion: 4, attribution,
  analyticsConsent: true, marketingConsent: true,
} as User;
const tx = {
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  user: { findUnique: jest.fn(), update: jest.fn() },
};

beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((run) => run(tx));
  tx.user.findUnique.mockResolvedValue(user);
});

it('uses current account consent to filter incoming attribution', () => {
  expect(accountAttribution({ ...user, marketingConsent: false })).toEqual({ utmSource: 'search' });
  expect(accountAttribution(user, { utmMedium: 'email', gclid: 'another-click' })).toEqual({ utmMedium: 'email', gclid: 'another-click' });
  expect(accountAttribution({ ...user, isDeleted: true })).toBeUndefined();
  expect(accountAttribution(null)).toBeUndefined();
  expect(accountAttribution({ ...user, analyticsConsent: null, marketingConsent: null })).toBeUndefined();
});

it('records pre-signup consent and drops attribution without permission', () => {
  expect(newAccountConsent(undefined, attribution)).toEqual({});
  expect(newAccountConsent({ analytics: false, marketing: false }, attribution)).toEqual({
    analyticsConsent: false, marketingConsent: false, consentUpdatedAt: expect.any(Date), attribution: undefined,
  });
  expect(newAccountConsent({ analytics: false, marketing: true }, attribution)).toMatchObject({
    attribution: { gclid: 'click' },
  });
});

it.each([[null, 4], [{ ...user, isDeleted: true }, 4], [user, 3]] as const)(
  'avoids writing consent for an ended session',
  async (account, tokenVersion) => {
    tx.user.findUnique.mockResolvedValueOnce(account);
    await expect(saveConsent(user.id, { analytics: true, marketing: true }, tokenVersion)).rejects.toMatchObject({ statusCode: 401 });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  },
);

it('keeps the existing consent epoch and financial attribution when both choices are unchanged and enabled', async () => {
  const choice = { analytics: true, marketing: true };
  await expect(saveConsent(user.id, choice, 4)).resolves.toEqual(choice);
  expect(tx.user.update).toHaveBeenCalledWith({
    where: { id: user.id }, data: { attribution: { utmSource: 'search', gclid: 'click' } },
  });
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});

it.each([[true, false], [false, true], [false, false]])(
  'scrubs financial attribution for analytics=%s and marketing=%s under the account lock',
  async (analytics, marketing) => {
    const previousEpoch = new Date('2099-01-01');
    tx.user.findUnique.mockResolvedValueOnce({ ...user, consentUpdatedAt: previousEpoch });
    const choice = { analytics, marketing };
    await expect(saveConsent(user.id, choice)).resolves.toEqual(choice);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.user.update.mock.invocationCallOrder[0]);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: {
        analyticsConsent: analytics, marketingConsent: marketing, consentUpdatedAt: new Date(+previousEpoch + 1),
        attribution: analytics ? { utmSource: 'search' } : marketing ? { gclid: 'click' } : Prisma.DbNull,
      },
    });
    expect(tx.$executeRaw.mock.calls.map(([, table, ...args]) => [table.sql, ...args])).toEqual(
      ['Subscription', 'Transaction', 'OneTimePurchase'].map((table) => [`"${table}"`, analytics, marketing, user.id, analytics, marketing]),
    );
  },
);

it('scrubs both purposes across financial records when consent is unset', async () => {
  await scrubFinancialAttribution(tx as unknown as Prisma.TransactionClient, user.id, null);
  expect(tx.$executeRaw.mock.calls.map(([, , analytics, marketing, id]) => [analytics, marketing, id])).toEqual(
    Array.from({ length: 3 }, () => [false, false, user.id]),
  );
});
