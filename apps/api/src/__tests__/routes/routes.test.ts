import { jest } from '@jest/globals';

// Mock all dependencies before importing routes
jest.mock('../../middleware/auth');
jest.mock('../../middleware/validation');
jest.mock('../../middleware/errorHandler');
jest.mock('../../controllers/authController');
jest.mock('../../controllers/subscriptionsController');
jest.mock('../../controllers/paymentController');
jest.mock('../../controllers/userController');
jest.mock('../../controllers/settingsController');
jest.mock('../../controllers/productController');
jest.mock('../../controllers/webhooksController');
jest.mock('../../controllers/chatController');
jest.mock('../../controllers/callController');

// Mock validation schemas
jest.mock('../../middleware/validation', () => ({
  emailSchema: jest.requireActual('../../middleware/validation').emailSchema,
  validate: jest.fn(() => (req: any, res: any, next: any) => next()),
  validateParams: jest.fn(() => (req: any, res: any, next: any) => next()),
  authSchemas: {
    register: {},
    login: {},
    phoneLoginRequest: {},
    phoneLoginVerify: {},
    phoneUpdateVerify: {},
    socialAuth: {},
    passwordResetRequest: {},
    passwordResetConfirm: {}
  },
  subscriptionSchemas: {
    createStripeSubscription: {},
    cancelSubscription: {},
    syncIAP: {}
  },
  settingsSchemas: {
    updateProfile: {},
    requestEmailUpdate: {},
    verifyEmailUpdate: {},
    connectSocialAccount: {},
    deleteAccount: {},
    submitSupportRequest: {}
  },
  userSchemas: {
    updateProfile: {},
    attribution: {},
    pushToken: {}
  },
  paymentSchemas: {
    emptyBody: {},
    addPaymentMethod: {},
    paymentMethodParams: {}
  },
  productSchemas: {
    purchaseWithStripe: {},
    finalizeStripePurchase: {}
  },
  chatSchemas: {
    createRoom: {},
    sendMessage: {}
  },
  callsSchemas: {
    createCall: {}
  }
}));

jest.mock('../../middleware/auth', () => ({
  authenticate: jest.fn((req: any, res: any, next: any) => next()),
}));

jest.mock('../../middleware/errorHandler', () => ({
  asyncHandler: jest.fn((fn: any) => fn),
}));

describe('Routes Module Imports', () => {
  it('should import auth routes without errors', async () => {
    const authRoutes = await import('../../routes/auth');
    expect(authRoutes.default).toBeDefined();
  });

  it('should import subscription routes without errors', async () => {
    const subscriptionRoutes = await import('../../routes/subscriptions');
    expect(subscriptionRoutes.default).toBeDefined();
  });

  it('should import payment routes without errors', async () => {
    const paymentRoutes = await import('../../routes/payments');
    expect(paymentRoutes.default).toBeDefined();
  });

  it('should import user routes without errors', async () => {
    const userRoutes = await import('../../routes/user');
    expect(userRoutes.default).toBeDefined();
  });

  it('should import settings routes without errors', async () => {
    const settingsRoutes = await import('../../routes/settings');
    expect(settingsRoutes.default).toBeDefined();
  });

  it('should import product routes without errors', async () => {
    const productRoutes = await import('../../routes/product');
    expect(productRoutes.default).toBeDefined();
  });

  it('should import webhook routes without errors', async () => {
    const webhookRoutes = await import('../../routes/webhooks');
    expect(webhookRoutes.default).toBeDefined();
  });

  it('should import chat routes without errors', async () => {
    const chatRoutes = await import('../../routes/chat');
    expect(chatRoutes.default).toBeDefined();
  });

  it('should import call routes without errors', async () => {
    const callRoutes = await import('../../routes/calls');
    expect(callRoutes.default).toBeDefined();
  });

});
