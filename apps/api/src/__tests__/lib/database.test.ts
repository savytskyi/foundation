import { jest } from '@jest/globals';

// Mock the PrismaClient as an extendable class
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockAdapterOptions = jest.fn();
const mockDotenvConfig = jest.fn();
const originalEnv = process.env;

class MockPrismaClient {
  static lastOptions: any;
  $connect = mockConnect;
  $disconnect = mockDisconnect;

  constructor(options?: any) {
    MockPrismaClient.lastOptions = options;
  }
}

class MockPrismaPg {
  constructor(options?: any) {
    mockAdapterOptions(options);
  }
}

jest.mock('../../lib/prisma', () => ({
  PrismaClient: MockPrismaClient,
}));

jest.mock('@prisma/adapter-pg', () => ({
  PrismaPg: MockPrismaPg,
}));

jest.mock('dotenv', () => ({
  __esModule: true,
  default: {
    config: mockDotenvConfig,
  },
}));

describe('Database Connection', () => {
  let originalExitListeners: ReturnType<typeof process.listeners>;

  beforeEach(() => {
    originalExitListeners = process.listeners('beforeExit');
    jest.clearAllMocks();
    jest.resetModules();
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://localhost:5433/unit_tests',
      NODE_ENV: 'test',
    };
  });

  afterEach(() => {
    for (const listener of process.listeners('beforeExit')) {
      if (!originalExitListeners.includes(listener)) process.off('beforeExit', listener);
    }
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should create a PrismaClient instance', async () => {
    const prisma = await import('../../lib/database');
    expect(prisma.default).toBeDefined();
  });

  it('should export the prisma client as default', async () => {
    const { default: prisma } = await import('../../lib/database');
    expect(prisma).toBeTruthy();
  });

  it('should have database connection capabilities', async () => {
    const { default: prisma } = await import('../../lib/database');

    // Verify that the prisma client has the expected methods
    expect(typeof prisma.$connect).toBe('function');
    expect(typeof prisma.$disconnect).toBe('function');
  });

  it('should configure logging for development', async () => {
    process.env.NODE_ENV = 'development';

    await import('../../lib/database');
    expect(MockPrismaClient.lastOptions).toEqual({
      adapter: expect.any(MockPrismaPg),
      log: ['info', 'warn', 'error'],
    });
  });

  it('should configure logging for non-development', async () => {
    process.env.NODE_ENV = 'production';

    await import('../../lib/database');
    expect(MockPrismaClient.lastOptions).toEqual({
      adapter: expect.any(MockPrismaPg),
      log: ['error'],
    });
  });

  it('should configure the PostgreSQL adapter from DATABASE_URL', async () => {
    process.env.DATABASE_URL = 'postgresql://localhost:5433/unit_tests';

    await import('../../lib/database');

    expect(mockAdapterOptions).toHaveBeenCalledWith(expect.objectContaining({
      connectionString: 'postgresql://localhost:5433/unit_tests',
    }));
  });

  it('never waits for ever for a connection or a query', async () => {
    await import('../../lib/database');

    expect(mockAdapterOptions).toHaveBeenCalledWith(expect.objectContaining({
      max: 10,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 30_000,
    }));
  });

  it('takes the pool limits from the environment and ignores unusable values', async () => {
    process.env.DATABASE_POOL_MAX = '25';
    process.env.DATABASE_CONNECTION_TIMEOUT_MS = 'soon';
    process.env.DATABASE_STATEMENT_TIMEOUT_MS = '-1';

    await import('../../lib/database');

    expect(mockAdapterOptions).toHaveBeenCalledWith(expect.objectContaining({
      max: 25,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 30_000,
    }));
  });

  it('caps the Stripe pool independently and disconnects both clients', async () => {
    process.env.DATABASE_POOL_MAX = '1';
    process.env.DATABASE_STRIPE_POOL_MAX = '3';
    const { disconnectDatabases } = await import('../../lib/database');

    expect(mockAdapterOptions).toHaveBeenNthCalledWith(1, expect.objectContaining({ max: 1 }));
    expect(mockAdapterOptions).toHaveBeenNthCalledWith(2, expect.objectContaining({
      max: 3, application_name: 'stripe-transactions',
    }));
    await disconnectDatabases();
    expect(mockDisconnect).toHaveBeenCalledTimes(2);
  });

  it('should fail fast when DATABASE_URL is missing', async () => {
    delete process.env.DATABASE_URL;

    await expect(import('../../lib/database')).rejects.toThrow(
      'DATABASE_URL is required to initialize Prisma',
    );
  });

  it('should not reload dotenv in test mode', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://localhost:5433/integration_test_1';

    await import('../../lib/database');

    expect(mockDotenvConfig).not.toHaveBeenCalled();
    expect(mockAdapterOptions).toHaveBeenCalledWith(expect.objectContaining({
      connectionString: 'postgresql://localhost:5433/integration_test_1',
    }));
  });

  it('opens only a test database in test mode', async () => {
    process.env.DATABASE_URL = 'postgresql://localhost:5432/template_app';

    await expect(import('../../lib/database')).rejects.toThrow('Refusing to use this database in tests');
    expect(mockAdapterOptions).not.toHaveBeenCalled();
  });

  it('should disconnect on beforeExit', async () => {
    await import('../../lib/database');

    process.emit('beforeExit');

    expect(mockDisconnect).toHaveBeenCalledTimes(2);
  });
});
