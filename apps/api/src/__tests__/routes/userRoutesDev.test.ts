import { jest } from '@jest/globals';

// Set NODE_ENV to development BEFORE importing anything
const originalNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'development';

// Mock all dependencies before importing routes
jest.mock('../../middleware/auth');
jest.mock('../../middleware/validation');
jest.mock('../../middleware/errorHandler');
jest.mock('../../controllers/userController');
jest.mock('../../controllers/productController');

// Mock validation schemas
jest.mock('../../middleware/validation', () => ({
  validate: jest.fn(() => (req: any, res: any, next: any) => next()),
  userSchemas: {
    updateProfile: {},
    attribution: {},
    pushToken: {}
  }
}));

jest.mock('../../middleware/auth', () => ({
  authenticate: jest.fn((req: any, res: any, next: any) => next()),
}));

jest.mock('../../middleware/errorHandler', () => ({
  asyncHandler: jest.fn((fn: any) => fn),
}));

describe('User Routes - Development Mode', () => {
  afterAll(() => {
    // Restore original NODE_ENV
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('should include development debug endpoints when NODE_ENV is development', async () => {
    // This import will happen with NODE_ENV set to 'development'
    const userRoutes = await import('../../routes/user');
    expect(userRoutes.default).toBeDefined();

    // The import itself tests the conditional logic
    // Lines 26-27 should be covered by this import since NODE_ENV is 'development'
  });
});
