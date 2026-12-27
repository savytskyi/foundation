import { logger } from '../lib/logger';
import { Request, Response } from 'express';
import prisma from '../lib/database';
import { getRedisClient, isRedisConfigured } from '../lib/redis';

const CHECK_TIMEOUT_MS = 2_000;

type CheckResult = 'ok' | 'failed' | 'not_configured';

async function runCheck(name: string, check: () => Promise<unknown>): Promise<CheckResult> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS);
  });

  try {
    await Promise.race([check(), timeout]);
    return 'ok';
  } catch (error) {
    logger.error(`Health check failed (${name}):`, error instanceof Error ? error.message : error);
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

/** The process answers. For restart decisions: a database outage is not fixed by a restart. */
export const getLiveness = (_req: Request, res: Response): void => {
  res.json({ status: 'OK' });
};

/** The API can do its work. For load balancers, deployments and monitoring. */
export const getHealth = async (_req: Request, res: Response): Promise<void> => {
  const [database, redis] = await Promise.all([
    runCheck('database', () => prisma.$queryRaw`SELECT 1`),
    isRedisConfigured()
      ? runCheck('redis', async () => (await getRedisClient()).ping())
      : Promise.resolve<CheckResult>('not_configured'),
  ]);
  // Without Redis only sign-in is refused, so the instance stays in rotation.
  const status = database === 'failed' ? 'UNAVAILABLE' : redis === 'failed' ? 'DEGRADED' : 'OK';

  res.status(database === 'failed' ? 503 : 200).json({
    status,
    checks: { database, redis },
    timestamp: new Date().toISOString(),
  });
};
