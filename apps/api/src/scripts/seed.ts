import { ensureStripeCatalog } from '../bootstrap/ensureStripeCatalog';
import prisma from '../lib/database';
import { seedFAQs } from './seedFAQs';
import { seedIAPs } from './seedIAPs';

/** Safe to repeat, also on a database with purchases. */
export async function seedDatabase({ linkStripe = false } = {}): Promise<void> {
  await seedFAQs();
  await seedIAPs();
  if (linkStripe) await ensureStripeCatalog();
}

if (require.main === module) {
  seedDatabase({ linkStripe: process.argv.includes('--stripe') })
    .catch((error) => {
      console.error('Seeding failed:', error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
