import { seedDatabase } from '../../scripts/seed';
import { seedFAQs } from '../../scripts/seedFAQs';
import { seedIAPs } from '../../scripts/seedIAPs';

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: { $disconnect: jest.fn() },
}));
jest.mock('../../scripts/seedFAQs');
jest.mock('../../scripts/seedIAPs');

const mockedSeedFAQs = jest.mocked(seedFAQs);
const mockedSeedIAPs = jest.mocked(seedIAPs);

describe('seedDatabase', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('seeds the FAQs and the catalogue', async () => {
    await seedDatabase();

    expect(mockedSeedFAQs).toHaveBeenCalledTimes(1);
    expect(mockedSeedIAPs).toHaveBeenCalledTimes(1);
  });

  it('rejects when the FAQs cannot be seeded, and does not continue', async () => {
    mockedSeedFAQs.mockRejectedValue(new Error('FAQ seeding failed'));

    await expect(seedDatabase()).rejects.toThrow('FAQ seeding failed');
    expect(mockedSeedIAPs).not.toHaveBeenCalled();
  });

  it('rejects when the catalogue cannot be seeded', async () => {
    mockedSeedIAPs.mockRejectedValue(new Error('IAP seeding failed'));

    await expect(seedDatabase()).rejects.toThrow('IAP seeding failed');
  });
});
