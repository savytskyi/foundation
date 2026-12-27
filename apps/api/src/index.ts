import './config/checkAtStartup';
import type { Express } from 'express';
import type { Server } from 'node:http';
import { initializeSentry } from './lib/sentry';
import { logProviderConfiguration } from './config/providerConfiguration';
import { readApiFeatures } from './routes';
import { GooglePubSubService } from './services/webhookHandlers/googlePubSubService';
import { CallTimeoutService } from './services/callTimeoutService';
import { startSupportNotificationWorker } from './services/supportNotifications';
import prisma, { disconnectDatabases } from './lib/database';
import { logger } from './lib/logger';
import { closeRedisClient } from './lib/redis';
import { createApp } from './app';

export { createApp };
export const PORT = process.env.PORT || 3000;

initializeSentry();

const features = readApiFeatures();
const app = createApp(features);

const SHUTDOWN_TIMEOUT_MS = 25_000;
let httpServer: Server | null = null;
let pubsubService: GooglePubSubService | null = null;
let pubsubSubscription: { close: () => unknown } | null = null;
const callTimeoutService = features.calls && process.env.CALLS_ENABLED !== 'false'
  ? new CallTimeoutService()
  : null;
let stopSupportNotifications: (() => Promise<void>) | undefined;

export async function listenOnPort(port: string | number, appInstance: Express = app): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server: Server = appInstance.listen(port, (error?: Error) => {
      if (error) {
        reject(error);
        return;
      }
      const boundAddress = Number(port) === 0 ? server.address() : null;
      const boundPort = typeof boundAddress === 'object' && boundAddress ? boundAddress.port : port;
      logger.info(`Server running on port ${boundPort}`);
      resolve();
    });

    httpServer = server;
    server.on('error', reject);
  });
}

export async function startGooglePubSubListener(): Promise<void> {
  try {
    logger.info('Initializing Google Pub/Sub listener...');
    pubsubService = new GooglePubSubService();

    pubsubSubscription = await pubsubService.startListening((message) => {
      logger.info(`Processed Pub/Sub message: ${message.id}`);
    });

    if (pubsubSubscription) {
      logger.info('Google Pub/Sub listener started successfully');
    } else {
      logger.warn('Google Pub/Sub listener not configured - skipping');
    }
  } catch (error) {
    logger.error('Failed to start Google Pub/Sub listener:', error);
    // Don't crash the app if Pub/Sub fails to start
  }
}

/** Stops accepting connections and waits for requests in flight. */
async function closeHttpServer(): Promise<void> {
  const server = httpServer;
  if (!server) return;

  await new Promise<void>((resolve) => {
    const forceClose = setTimeout(() => {
      logger.warn('Requests still running at the shutdown deadline; closing connections');
      server.closeAllConnections();
    }, SHUTDOWN_TIMEOUT_MS);
    server.close(() => {
      clearTimeout(forceClose);
      resolve();
    });
  });
  httpServer = null;
}

async function closePubSub(): Promise<void> {
  if (pubsubSubscription) {
    logger.info('Closing Google Pub/Sub subscription...');
    await pubsubSubscription.close();
  }
  await pubsubService?.close();
}

export async function gracefulShutdown(): Promise<void> {
  logger.info('Received shutdown signal, closing connections...');
  callTimeoutService?.stop();
  // Something that never closes must not keep the process alive.
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS + 3_000).unref();

  await Promise.allSettled([closePubSub(), closeHttpServer(), stopSupportNotifications?.()]);
  await Promise.allSettled([closeRedisClient(), disconnectDatabases()]);
  process.exit(0);
}

export function registerShutdownHandlers(shutdownHandler: () => unknown = gracefulShutdown): void {
  process.once('SIGTERM', shutdownHandler);
  process.once('SIGINT', shutdownHandler);
}

export async function startServer(port: string | number = PORT, appInstance: Express = app): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    logProviderConfiguration();
    await listenOnPort(port, appInstance);
  } catch (error) {
    logger.error('Startup failed:', error instanceof Error ? error.message : error);
    process.exit(1);
    return;
  }

  stopSupportNotifications = startSupportNotificationWorker();
  if (features.billing && features.googlePubSub) await startGooglePubSubListener();
  callTimeoutService?.start();
}

export function startCli(
  isMain = require.main === module,
  start = startServer,
  registerSignals = registerShutdownHandlers,
): Promise<void> | undefined {
  if (!isMain) {
    return undefined;
  }

  registerSignals();
  return start();
}

void startCli();

export default app;
