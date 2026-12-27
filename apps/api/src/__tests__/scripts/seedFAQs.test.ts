import { seedFAQs } from '../../scripts/seedFAQs';
import prisma from '../../lib/database';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    fAQ: { count: jest.fn(), createMany: jest.fn() },
  },
}));

const faqTable = prisma.fAQ as unknown as { count: jest.Mock; createMany: jest.Mock };

describe('seedFAQs', () => {
  let rows: any[];

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation();
    rows = [];
    faqTable.count.mockReset().mockImplementation(async () => rows.length);
    faqTable.createMany.mockReset().mockImplementation(async ({ data }) => {
      rows.push(...data);
      return { count: data.length };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates complete, consecutively ordered questions in an empty table', async () => {
    await seedFAQs();

    expect(rows.map((faq) => faq.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rows.map((faq) => faq.category)).toEqual([
      'Account', 'Account', 'Account', 'Billing', 'Billing',
      'Billing', 'Privacy', 'Privacy', 'Support', 'Support',
    ]);
    for (const faq of rows) {
      expect(faq).toEqual({
        question: expect.stringMatching(/\S/),
        answer: expect.stringMatching(/\S/),
        category: expect.any(String),
        sortOrder: expect.any(Number),
      });
    }
    expect(new Set(rows.map((faq) => faq.question)).size).toBe(10);
  });

  it('adds nothing when it runs again', async () => {
    await seedFAQs();
    await seedFAQs();

    expect(rows).toHaveLength(10);
  });

  it('leaves existing questions alone, also when there are only a few', async () => {
    rows = [{ question: 'Our own question', answer: 'Our own answer' }];

    await seedFAQs();

    expect(rows).toEqual([{ question: 'Our own question', answer: 'Our own answer' }]);
  });

  it.each(['count', 'createMany'] as const)('rejects when %s fails', async (operation) => {
    faqTable[operation].mockRejectedValue(new Error('database down'));

    await expect(seedFAQs()).rejects.toThrow('database down');
  });
});
