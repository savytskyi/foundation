import type { Config } from 'jest';
import { connectToTestServer, getWorkerDatabase, migrate, recreateDatabase, TEMPLATE_DATABASE } from './testDatabase';

/** Migrates one database from scratch and copies it for every worker. */
export default async function globalSetup(config: Config): Promise<void> {
  const admin = await connectToTestServer();

  try {
    await recreateDatabase(admin, TEMPLATE_DATABASE);
    migrate(TEMPLATE_DATABASE);

    for (let worker = 1; worker <= Number(config.maxWorkers ?? 1); worker += 1) {
      await recreateDatabase(admin, getWorkerDatabase(worker), TEMPLATE_DATABASE);
    }
  } finally {
    await admin.end();
  }
}
