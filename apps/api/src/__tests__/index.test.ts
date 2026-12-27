import { once } from 'node:events';
import { createServer } from 'node:net';
import request from 'supertest';

type LoadedIndex = typeof import('../index');

// Shutdown and failed startups call process.exit, possibly after a test has ended.
// It is replaced for the whole file and never restored, so it cannot stop Jest.
// (Jest gives every test file its own `process` object.)
const exitMock = jest.fn();
process.exit = exitMock as unknown as typeof process.exit;

function createRouteModule(name: string) {
  const express = require('express') as typeof import('express');
  const router = express.Router();

  router.get('/ping', (_req, res) => {
    res.json({ route: name });
  });

  if (name === 'auth') {
    router.get('/boom', (_req, _res, next) => {
      next(new Error('route failed'));
    });
  }

  return { __esModule: true, default: router, webhookRoutes: () => router };
}

function loadIndex() {
  jest.resetModules();

  const loadOrder: string[] = [];
  const mockInitializeSentry = jest.fn();
  const mockSentryResponseTracker = jest.fn((_req, _res, next) => next());
  const mockCreateApiLimiter = jest.fn(() => (_req, _res, next) => next());
  const mockCreateChatLimiter = jest.fn(() => (_req, _res, next) => next());
  const mockCreateCorsOptions = jest.fn(() => ({ origin: true }));
  const mockRequestLogger = jest.fn((_req, _res, next) => next());
  const mockErrorHandler = jest.fn((err, _req, res, _next) => {
    res.status(500).json({ error: err.message });
  });
  const mockStartSupportWorker = jest.fn();
  const mockStopSupportWorker = jest.fn();
  const mockQueryRaw = jest.fn().mockResolvedValue([]);
  const mockDatabaseDisconnect = jest.fn().mockResolvedValue(undefined);
  const mockCloseRedisClient = jest.fn().mockResolvedValue(undefined);
  const mockStartListening = jest.fn().mockResolvedValue(null);
  const mockPubSubServiceClose = jest.fn();
  const mockGooglePubSubService = jest.fn().mockImplementation(() => ({
    startListening: mockStartListening,
    close: mockPubSubServiceClose,
  }));
  const mockCallTimeoutStart = jest.fn();
  const mockCallTimeoutStop = jest.fn();
  const mockCallTimeoutService = jest.fn().mockImplementation(() => ({
    start: mockCallTimeoutStart,
    stop: mockCallTimeoutStop,
  }));

  jest.doMock('../config/checkAtStartup', () => {
    loadOrder.push('configuration check');
    return {};
  });
  jest.doMock('../lib/sentry', () => ({
    initializeSentry: mockInitializeSentry,
    sentryResponseTracker: mockSentryResponseTracker,
  }));
  jest.doMock('../middleware/rateLimits', () => ({
    createApiLimiter: mockCreateApiLimiter,
    createChatLimiter: mockCreateChatLimiter,
  }));
  jest.doMock('../config/cors', () => ({ createCorsOptions: mockCreateCorsOptions }));
  jest.doMock('../middleware/logger', () => ({ requestLogger: mockRequestLogger }));
  jest.doMock('../middleware/errorHandler', () => ({
    errorHandler: mockErrorHandler,
    asyncHandler: (handler) => (req, res, next) => handler(req, res, next).catch(next),
  }));
  jest.doMock('../lib/database', () => ({
    __esModule: true,
    default: { $queryRaw: mockQueryRaw, $disconnect: mockDatabaseDisconnect },
    disconnectDatabases: mockDatabaseDisconnect,
  }));
  jest.doMock('../lib/redis', () => ({
    closeRedisClient: mockCloseRedisClient,
    getRedisClient: jest.fn(),
    isRedisConfigured: () => false,
  }));
  jest.doMock('../services/supportNotifications', () => ({
    startSupportNotificationWorker: mockStartSupportWorker.mockReturnValue(mockStopSupportWorker),
  }));
  jest.doMock('../services/webhookHandlers/googlePubSubService', () => ({
    GooglePubSubService: mockGooglePubSubService,
  }));
  jest.doMock('../services/callTimeoutService', () => ({
    CallTimeoutService: mockCallTimeoutService,
  }));

  for (const route of [
    'auth',
    'adminAuth',
    'admin',
    'user',
    'subscriptions',
    'product',
    'payments',
    'webhooks',
    'settings',
    'chat',
    'calls',
  ]) {
    jest.doMock(`../routes/${route}`, () => {
      loadOrder.push(route);
      return createRouteModule(route);
    });
  }

  const module = require('../index') as LoadedIndex;

  return {
    module,
    loadOrder,
    mockInitializeSentry,
    mockSentryResponseTracker,
    mockCreateApiLimiter,
    mockCreateChatLimiter,
    mockCreateCorsOptions,
    mockRequestLogger,
    mockErrorHandler,
    mockStartSupportWorker,
    mockStopSupportWorker,
    mockQueryRaw,
    mockDatabaseDisconnect,
    mockCloseRedisClient,
    mockStartListening,
    mockPubSubServiceClose,
    mockGooglePubSubService,
    mockCallTimeoutStart,
    mockCallTimeoutStop,
    mockCallTimeoutService,
  };
}

/** An app whose listen() succeeds at once with the given server. */
const listeningApp = (server: object) => ({
  listen: jest.fn((_port, callback) => {
    callback();
    return server;
  }),
});

describe('index app and runtime bootstrap', () => {
  const originalPort = process.env.PORT;
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    delete process.env.PORT;
    exitMock.mockReset();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
  });

  afterEach(() => {
    if (originalPort === undefined) {
      delete process.env.PORT;
    } else {
      process.env.PORT = originalPort;
    }

    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    jest.restoreAllMocks();
  });

  it('checks the configuration before loading any route, initializes Sentry, and uses the default port when PORT is unset', () => {
    const { module, loadOrder, mockInitializeSentry, mockCallTimeoutService } = loadIndex();

    expect(module.PORT).toBe(3000);
    expect(loadOrder[0]).toBe('configuration check');
    expect(loadOrder).toContain('auth');
    expect(mockInitializeSentry).toHaveBeenCalledTimes(1);
    expect(mockCallTimeoutService).toHaveBeenCalledTimes(1);
  });

  it('keeps account routes available when optional features are disabled', async () => {
    const { module } = loadIndex();
    const app = module.createApp({ billing: false, chat: false, calls: false, googlePubSub: false });
    expect((await request(app).get('/api/auth/ping')).status).toBe(200);
    for (const prefix of ['chat', 'calls', 'payments', 'subscriptions', 'products', 'webhooks']) {
      expect((await request(app).get(`/api/${prefix}/ping`)).status).toBe(404);
    }
  });

  it('starts the account-only process without the optional listeners and workers', async () => {
    const original = process.env;
    process.env = { ...original, API_BILLING_ENABLED: 'false', API_CHAT_ENABLED: 'false', API_CALLS_ENABLED: 'false' };
    try {
      const { module, mockQueryRaw, mockStartListening, mockCallTimeoutService } = loadIndex();
      await module.startServer(9876, listeningApp({ on: jest.fn() }) as any);
      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
      expect(mockStartListening).not.toHaveBeenCalled();
      expect(mockCallTimeoutService).not.toHaveBeenCalled();
    } finally {
      process.env = original;
    }
  });

  it('uses the configured PORT environment value', () => {
    process.env.PORT = '4321';

    const { module } = loadIndex();

    expect(module.PORT).toBe('4321');
  });

  it('wires middleware, routes, health checks, not-found, and error handling', async () => {
    const {
      module,
      mockCreateApiLimiter,
      mockCreateChatLimiter,
      mockCreateCorsOptions,
      mockRequestLogger,
      mockSentryResponseTracker,
      mockErrorHandler,
    } = loadIndex();

    const rootResponse = await request(module.default).get('/');
    const healthResponse = await request(module.default).get('/health');
    const routeResponse = await request(module.default).get('/api/auth/ping');
    const errorResponse = await request(module.default).get('/api/auth/boom');
    const notFoundResponse = await request(module.default).get('/missing');

    expect(rootResponse.status).toBe(200);
    expect(rootResponse.body).toEqual({
      message: 'Backend is up and running',
      status: 'OK',
      timestamp: expect.any(String),
    });
    expect(healthResponse.status).toBe(200);
    expect(healthResponse.body).toEqual({
      status: 'OK',
      checks: { database: 'ok', redis: 'not_configured' },
      timestamp: expect.any(String),
    });
    expect(routeResponse.status).toBe(200);
    expect(routeResponse.body).toEqual({ route: 'auth' });
    expect(errorResponse.status).toBe(500);
    expect(errorResponse.body).toEqual({ error: 'route failed' });
    expect(notFoundResponse.status).toBe(404);
    expect(notFoundResponse.body).toEqual({ error: 'Route not found' });
    expect(mockCreateApiLimiter).toHaveBeenCalledTimes(1);
    expect(mockCreateChatLimiter).toHaveBeenCalledTimes(2); // chat and calls are counted separately
    expect(mockCreateCorsOptions).toHaveBeenCalledTimes(1);
    expect(mockRequestLogger).toHaveBeenCalled();
    expect(mockSentryResponseTracker).toHaveBeenCalled();
    expect(mockErrorHandler).toHaveBeenCalled();
  });

  it('reports an unreachable database on /health, while /health/live stays up', async () => {
    const { module, mockQueryRaw } = loadIndex();
    mockQueryRaw.mockRejectedValue(new Error('database down'));

    const healthResponse = await request(module.default).get('/health');
    const livenessResponse = await request(module.default).get('/health/live');

    expect(healthResponse.status).toBe(503);
    expect(healthResponse.body).toMatchObject({ status: 'UNAVAILABLE', checks: { database: 'failed' } });
    expect(livenessResponse.status).toBe(200);
  });

  it('resolves after listening on the requested port', async () => {
    const { module } = loadIndex();
    const server = { on: jest.fn() };
    const app = {
      listen: jest.fn((_port, callback) => {
        callback();
        return server;
      }),
    };

    await module.listenOnPort(9876, app as any);

    expect(app.listen).toHaveBeenCalledWith(9876, expect.any(Function));
    expect(server.on).toHaveBeenCalledWith('error', expect.any(Function));
    expect(consoleLogSpy).toHaveBeenCalledWith('Server running on port 9876');
  });

  it('listens with the default app when no app override is provided', async () => {
    const { module } = loadIndex();
    const server = { on: jest.fn() };
    const listenSpy = jest.spyOn(module.default, 'listen').mockImplementation(((_port, callback) => {
      callback();
      return server;
    }) as any);

    await module.listenOnPort(6789);

    expect(listenSpy).toHaveBeenCalledWith(6789, expect.any(Function));
    expect(server.on).toHaveBeenCalledWith('error', expect.any(Function));
  });

  it('rejects when the HTTP server emits a listen error', async () => {
    const { module } = loadIndex();
    const listenError = new Error('listen failed');
    const server = {
      on: jest.fn((_event, handler) => {
        handler(listenError);
        return server;
      }),
    };
    const app = {
      listen: jest.fn(() => server),
    };

    await expect(module.listenOnPort(9876, app as any)).rejects.toThrow('listen failed');
  });

  it('fails startup without starting workers when Express cannot bind the port', async () => {
    const { module, mockStartSupportWorker, mockStartListening, mockCallTimeoutStart } = loadIndex();
    const blocker = createServer().listen(0);
    try {
      await once(blocker, 'listening');
      const address = blocker.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP test port');

      await module.startServer(address.port);

      expect(exitMock).toHaveBeenCalledWith(1);
      const startupError = consoleErrorSpy.mock.calls.find(([message]) => message === 'Startup failed:');
      expect(String(startupError?.[1])).toContain('EADDRINUSE');
      expect(consoleLogSpy).not.toHaveBeenCalledWith(`Server running on port ${address.port}`);
      expect(mockStartSupportWorker).not.toHaveBeenCalled();
      expect(mockStartListening).not.toHaveBeenCalled();
      expect(mockCallTimeoutStart).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it('starts Google Pub/Sub and logs processed messages', async () => {
    const { module, mockStartListening } = loadIndex();
    const subscription = { close: jest.fn() };
    mockStartListening.mockImplementationOnce(async (handler) => {
      handler({ id: 'message123' });
      return subscription;
    });

    await module.startGooglePubSubListener();

    expect(mockStartListening).toHaveBeenCalledWith(expect.any(Function));
    expect(consoleLogSpy).toHaveBeenCalledWith('Processed Pub/Sub message: message123');
    expect(consoleLogSpy).toHaveBeenCalledWith('Google Pub/Sub listener started successfully');
  });

  it('warns when Google Pub/Sub is not configured', async () => {
    const { module, mockStartListening } = loadIndex();
    mockStartListening.mockResolvedValueOnce(null);

    await module.startGooglePubSubListener();

    expect(consoleWarnSpy).toHaveBeenCalledWith('Google Pub/Sub listener not configured - skipping');
  });

  it('logs and continues when Google Pub/Sub startup fails', async () => {
    const { module, mockStartListening } = loadIndex();
    const startupError = new Error('pubsub failed');
    mockStartListening.mockRejectedValueOnce(startupError);

    await module.startGooglePubSubListener();

    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to start Google Pub/Sub listener:', startupError);
  });

  it('stops background work during graceful shutdown', async () => {
    const {
      module,
      mockStartListening,
      mockPubSubServiceClose,
      mockCallTimeoutStop,
      mockStopSupportWorker,
    } = loadIndex();
    const subscription = { close: jest.fn() };
    mockStartListening.mockResolvedValueOnce(subscription);

    await module.startGooglePubSubListener();
    await module.gracefulShutdown();

    expect(subscription.close).toHaveBeenCalledTimes(1);
    expect(mockPubSubServiceClose).toHaveBeenCalledTimes(1);
    expect(mockCallTimeoutStop).toHaveBeenCalledTimes(1);
    expect(mockStopSupportWorker).not.toHaveBeenCalled();
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it('handles graceful shutdown when nothing was started', async () => {
    const { module, mockPubSubServiceClose, mockCallTimeoutStop } = loadIndex();

    await module.gracefulShutdown();

    expect(mockPubSubServiceClose).not.toHaveBeenCalled();
    expect(mockCallTimeoutStop).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it('keeps the database and Redis open until running requests have finished', async () => {
    const { module, mockDatabaseDisconnect, mockCloseRedisClient } = loadIndex();
    let finishRequests: () => void = () => undefined;
    const server = {
      on: jest.fn(),
      close: jest.fn((callback) => { finishRequests = callback; }),
    };
    await module.listenOnPort(9876, listeningApp(server) as any);

    const shutdown = module.gracefulShutdown();
    await new Promise((resolve) => setImmediate(resolve));
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(mockDatabaseDisconnect).not.toHaveBeenCalled();
    expect(mockCloseRedisClient).not.toHaveBeenCalled();
    expect(exitMock).not.toHaveBeenCalled();

    finishRequests();
    await shutdown;
    expect(mockDatabaseDisconnect).toHaveBeenCalledTimes(1);
    expect(mockCloseRedisClient).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it('closes connections that are still busy at the shutdown deadline', async () => {
    const { module } = loadIndex();
    let finishRequests: () => void = () => undefined;
    const server = {
      on: jest.fn(),
      close: jest.fn((callback) => { finishRequests = callback; }),
      closeAllConnections: jest.fn(() => finishRequests()),
    };
    await module.listenOnPort(9876, listeningApp(server) as any);

    jest.useFakeTimers();
    try {
      const shutdown = module.gracefulShutdown();
      await jest.advanceTimersByTimeAsync(24_999);
      expect(server.closeAllConnections).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await shutdown;
    } finally {
      jest.useRealTimers();
    }

    expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it('exits even when Redis and the database cannot be closed cleanly', async () => {
    const { module, mockDatabaseDisconnect, mockCloseRedisClient } = loadIndex();
    mockDatabaseDisconnect.mockRejectedValue(new Error('already gone'));
    mockCloseRedisClient.mockRejectedValue(new Error('already gone'));

    await module.gracefulShutdown();

    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it('registers shutdown handlers for termination signals', () => {
    const { module } = loadIndex();
    const processOnceSpy = jest.spyOn(process, 'once').mockImplementation(() => process);
    const shutdownHandler = jest.fn();

    module.registerShutdownHandlers(shutdownHandler);

    expect(processOnceSpy).toHaveBeenCalledWith('SIGTERM', shutdownHandler);
    expect(processOnceSpy).toHaveBeenCalledWith('SIGINT', shutdownHandler);
  });

  it('registers the default graceful shutdown handler when no override is provided', () => {
    const { module } = loadIndex();
    const processOnceSpy = jest.spyOn(process, 'once').mockImplementation(() => process);

    module.registerShutdownHandlers();

    expect(processOnceSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
    expect(processOnceSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
  });

  it('seeds data, listens, starts Pub/Sub, and starts call timeouts when the server starts', async () => {
    const {
      module,
        mockQueryRaw,
      mockStartSupportWorker,
      mockStartListening,
      mockCallTimeoutStart,
    } = loadIndex();
    const server = { on: jest.fn() };
    const app = {
      listen: jest.fn((_port, callback) => {
        callback();
        return server;
      }),
    };
    mockStartListening.mockResolvedValueOnce(null);

    await module.startServer('5555', app as any);

    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    expect(mockStartSupportWorker).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledWith('5555', expect.any(Function));
    expect(mockStartListening).toHaveBeenCalledTimes(1);
    expect(mockCallTimeoutStart).toHaveBeenCalledTimes(1);
  });

  it('starts the server with the default port and app when no overrides are provided', async () => {
    const {
      module,
      mockQueryRaw,
      mockStartListening,
      mockCallTimeoutStart,
    } = loadIndex();
    const server = { on: jest.fn() };
    const listenSpy = jest.spyOn(module.default, 'listen').mockImplementation(((_port, callback) => {
      callback();
      return server;
    }) as any);
    mockStartListening.mockResolvedValueOnce(null);

    await module.startServer();

    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    expect(listenSpy).toHaveBeenCalledWith(3000, expect.any(Function));
    expect(mockStartListening).toHaveBeenCalledTimes(1);
    expect(mockCallTimeoutStart).toHaveBeenCalledTimes(1);
  });

  it('exits without listening when the checks the database cannot be written', async () => {
    const { module, mockQueryRaw, mockStartSupportWorker, mockCallTimeoutStart } = loadIndex();
    const app = { listen: jest.fn() };
    mockQueryRaw.mockRejectedValueOnce(new Error('database unavailable'));

    await module.startServer('5555', app as any);

    expect(consoleErrorSpy).toHaveBeenCalledWith('Startup failed:', 'database unavailable');
    expect(exitMock).toHaveBeenCalledWith(1);
    expect(app.listen).not.toHaveBeenCalled();
    expect(mockStartSupportWorker).not.toHaveBeenCalled();
    expect(mockCallTimeoutStart).not.toHaveBeenCalled();
  });

  it('does not run CLI startup when imported as a module', () => {
    const { module } = loadIndex();

    expect(module.startCli(false)).toBeUndefined();
  });

  it('registers signals and starts the server when run as the main module', async () => {
    const { module } = loadIndex();
    const start = jest.fn().mockResolvedValue(undefined);
    const registerSignals = jest.fn();

    await module.startCli(true, start, registerSignals);

    expect(registerSignals).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
