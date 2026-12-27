import {
  createUser,
  mockStripeEvent,
  mockAppleReceipt,
  mockGoogleReceipt,
} from '../helpers/testUtils';
import prisma from '../../lib/database';

// Mock the database
jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    user: {
      create: jest.fn(),
    },
  },
}));

const mockedPrisma = prisma as jest.Mocked<typeof prisma>;

describe('testUtils', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createUser', () => {
    const defaultUserData = {
      id: 'test-user-id',
      email: 'test@example.com',
      name: 'Test User',
      emailVerified: true,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      googleId: null,
      appleId: null,
      facebookId: null,
      profilePhotoUrl: null,
    };

    beforeEach(() => {
      mockedPrisma.user.create.mockResolvedValue(defaultUserData as any);
    });

    it('should create a user with default values', async () => {
      const user = await createUser();

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
        },
      });
      expect(user).toEqual(defaultUserData);
    });

    it('should create a user with custom email', async () => {
      const customEmail = 'custom@example.com';
      await createUser({ email: customEmail });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: customEmail,
          name: 'Test User',
          emailVerified: true,
          isActive: true,
        },
      });
    });

    it('should create a user with custom name', async () => {
      const customName = 'Custom User';
      await createUser({ name: customName });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: customName,
          emailVerified: true,
          isActive: true,
        },
      });
    });

    it('should create a user with emailVerified false', async () => {
      await createUser({ emailVerified: false });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: false,
          isActive: true,
        },
      });
    });

    it('should create an inactive user', async () => {
      await createUser({ isActive: false });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: false,
        },
      });
    });

    it('should create a user with Google ID', async () => {
      await createUser({ googleId: 'google-123' });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
          googleId: 'google-123',
        },
      });
    });

    it('should create a user with Apple ID', async () => {
      await createUser({ appleId: 'apple-123' });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
          appleId: 'apple-123',
        },
      });
    });

    it('should create a user with Facebook ID', async () => {
      await createUser({ facebookId: 'facebook-123' });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
          facebookId: 'facebook-123',
        },
      });
    });

    it('should create a user with profile photo URL', async () => {
      const photoUrl = 'https://example.com/photo.jpg';
      await createUser({ profilePhotoUrl: photoUrl });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
          profilePhotoUrl: photoUrl,
        },
      });
    });

    it('should create a user with multiple custom fields', async () => {
      const userData = {
        email: 'multi@example.com',
        name: 'Multi User',
        googleId: 'google-456',
        profilePhotoUrl: 'https://example.com/multi.jpg',
        emailVerified: false,
        isActive: false,
      };

      await createUser(userData);

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: userData,
      });
    });

    it('should handle database errors', async () => {
      const dbError = new Error('Database connection failed');
      mockedPrisma.user.create.mockRejectedValue(dbError);

      await expect(createUser()).rejects.toThrow('Database connection failed');
    });

    it('should return the created user object', async () => {
      const customUser = {
        ...defaultUserData,
        email: 'returned@example.com',
      };
      mockedPrisma.user.create.mockResolvedValue(customUser as any);

      const result = await createUser({ email: 'returned@example.com' });

      expect(result).toEqual(customUser);
    });

    it('should handle undefined and null values correctly', async () => {
      await createUser({
        googleId: undefined,
        appleId: null,
        profilePhotoUrl: undefined,
      });

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
          // undefined values should not be included
          appleId: null, // explicit null should be included
        },
      });
    });
  });

  describe('mockStripeEvent', () => {
    it('should create a basic Stripe event with default values', () => {
      const event = mockStripeEvent();

      expect(event).toMatchObject({
        id: expect.stringMatching(/^evt_test_/),
        object: 'event',
        api_version: '2020-08-27',
        created: expect.any(Number),
        livemode: false,
        pending_webhooks: 1,
        request: { id: null, idempotency_key: null },
        type: 'invoice.payment_succeeded',
      });
      expect(event.data).toBeDefined();
      expect(event.data.object).toBeDefined();
    });

    it('should create event with custom type', () => {
      const customType = 'customer.subscription.created';
      const event = mockStripeEvent({ type: customType });

      expect(event.type).toBe(customType);
    });

    it('should create event with custom customer ID', () => {
      const customerId = 'cus_test_123';
      const event = mockStripeEvent({ customerId });

      expect(event.data.object.customer).toBe(customerId);
    });

    it('should create event with custom subscription ID', () => {
      const subscriptionId = 'sub_test_456';
      const event = mockStripeEvent({ subscriptionId });

      expect(event.data.object.subscription).toBe(subscriptionId);
    });

    it('should create event with all custom properties', () => {
      const customProps = {
        type: 'customer.subscription.deleted' as const,
        customerId: 'cus_custom_123',
        subscriptionId: 'sub_custom_456',
      };

      const event = mockStripeEvent(customProps);

      expect(event.type).toBe(customProps.type);
      expect(event.data.object.customer).toBe(customProps.customerId);
      expect(event.data.object.subscription).toBe(customProps.subscriptionId);
    });

    it('should generate unique event IDs', () => {
      const event1 = mockStripeEvent();
      const event2 = mockStripeEvent();

      expect(event1.id).not.toBe(event2.id);
      expect(event1.id).toMatch(/^evt_test_/);
      expect(event2.id).toMatch(/^evt_test_/);
    });

    it('should create realistic timestamps', () => {
      const before = Math.floor(Date.now() / 1000);
      const event = mockStripeEvent();
      const after = Math.floor(Date.now() / 1000);

      expect(event.created).toBeGreaterThanOrEqual(before);
      expect(event.created).toBeLessThanOrEqual(after);
    });

    it('should handle invoice payment succeeded event structure', () => {
      const event = mockStripeEvent({ type: 'invoice.payment_succeeded' });

      expect(event.data.object).toMatchObject({
        id: expect.stringMatching(/^in_test_/),
        object: 'invoice',
        customer: expect.stringMatching(/^cus_test_/),
        subscription: expect.stringMatching(/^sub_test_/),
        status: 'paid',
      });
    });

    it('should handle subscription creation event structure', () => {
      const event = mockStripeEvent({ type: 'customer.subscription.created' });

      expect(event.data.object).toMatchObject({
        id: expect.stringMatching(/^sub_test_/),
        object: 'subscription',
        customer: expect.stringMatching(/^cus_test_/),
        status: 'active',
      });
    });
  });

  describe('mockAppleReceipt', () => {
    it('should create a basic Apple receipt with default values', () => {
      const receipt = mockAppleReceipt();

      expect(receipt).toMatchObject({
        receiptData: expect.any(String),
        password: 'test-shared-secret',
      });
      expect(receipt.receiptData.length).toBeGreaterThan(0);
    });

    it('should create receipt with custom password', () => {
      const customPassword = 'custom-secret-123';
      const receipt = mockAppleReceipt({ password: customPassword });

      expect(receipt.password).toBe(customPassword);
    });

    it('should create receipt with custom receipt data', () => {
      const customReceiptData = 'custom-base64-data';
      const receipt = mockAppleReceipt({ receiptData: customReceiptData });

      expect(receipt.receiptData).toBe(customReceiptData);
    });

    it('should create receipt with both custom fields', () => {
      const customData = {
        receiptData: 'custom-receipt-123',
        password: 'custom-password-456',
      };

      const receipt = mockAppleReceipt(customData);

      expect(receipt.receiptData).toBe(customData.receiptData);
      expect(receipt.password).toBe(customData.password);
    });

    it('should generate different receipt data for different calls', () => {
      const receipt1 = mockAppleReceipt();
      const receipt2 = mockAppleReceipt();

      expect(receipt1.receiptData).not.toBe(receipt2.receiptData);
    });

    it('should handle undefined password', () => {
      const receipt = mockAppleReceipt({ password: undefined });

      expect(receipt.password).toBeUndefined();
    });

    it('should create realistic base64-like receipt data by default', () => {
      const receipt = mockAppleReceipt();

      // Should look like base64 (alphanumeric + / + =)
      expect(receipt.receiptData).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
      expect(receipt.receiptData.length).toBeGreaterThan(10);
    });
  });

  describe('mockGoogleReceipt', () => {
    it('should create a basic Google receipt with default values', () => {
      const receipt = mockGoogleReceipt();

      expect(receipt).toMatchObject({
        purchaseToken: expect.stringMatching(/^google_purchase_token_/),
        productId: 'premium_subscription',
        packageName: 'com.example.testapp',
      });
    });

    it('should create receipt with custom purchase token', () => {
      const customToken = 'custom_purchase_token_123';
      const receipt = mockGoogleReceipt({ purchaseToken: customToken });

      expect(receipt.purchaseToken).toBe(customToken);
    });

    it('should create receipt with custom product ID', () => {
      const customProductId = 'basic_monthly';
      const receipt = mockGoogleReceipt({ productId: customProductId });

      expect(receipt.productId).toBe(customProductId);
    });

    it('should create receipt with custom package name', () => {
      const customPackage = 'com.custom.app';
      const receipt = mockGoogleReceipt({ packageName: customPackage });

      expect(receipt.packageName).toBe(customPackage);
    });

    it('should create receipt with all custom fields', () => {
      const customData = {
        purchaseToken: 'token_xyz_789',
        productId: 'pro_yearly',
        packageName: 'com.mycompany.myapp',
      };

      const receipt = mockGoogleReceipt(customData);

      expect(receipt).toEqual(customData);
    });

    it('should generate unique purchase tokens', () => {
      const receipt1 = mockGoogleReceipt();
      const receipt2 = mockGoogleReceipt();

      expect(receipt1.purchaseToken).not.toBe(receipt2.purchaseToken);
      expect(receipt1.purchaseToken).toMatch(/^google_purchase_token_/);
      expect(receipt2.purchaseToken).toMatch(/^google_purchase_token_/);
    });

    it('should handle partial overrides', () => {
      const receipt = mockGoogleReceipt({ productId: 'new_product' });

      expect(receipt.productId).toBe('new_product');
      expect(receipt.packageName).toBe('com.example.testapp'); // default
      expect(receipt.purchaseToken).toMatch(/^google_purchase_token_/); // generated
    });

    it('should create valid package name format by default', () => {
      const receipt = mockGoogleReceipt();

      expect(receipt.packageName).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
    });

    it('should handle empty string values', () => {
      const receipt = mockGoogleReceipt({
        purchaseToken: '',
        productId: '',
        packageName: '',
      });

      expect(receipt.purchaseToken).toBe('');
      expect(receipt.productId).toBe('');
      expect(receipt.packageName).toBe('');
    });
  });

  describe('integration scenarios', () => {
    it('should work together for comprehensive test scenarios', async () => {
      // Mock the user creation to return the expected data
      const expectedUser = {
        id: 'test-user-id',
        email: 'integration@example.com',
        name: 'Integration User',
        emailVerified: true,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        googleId: null,
        appleId: null,
        facebookId: null,
        profilePhotoUrl: null,
      };
      mockedPrisma.user.create.mockResolvedValueOnce(expectedUser as any);

      // Create a user
      const user = await createUser({
        email: 'integration@example.com',
        name: 'Integration User',
      });

      // Create mock receipts and events
      const stripeEvent = mockStripeEvent({
        customerId: 'cus_integration_123',
        type: 'invoice.payment_succeeded',
      });

      const appleReceipt = mockAppleReceipt({
        password: 'integration-secret',
      });

      const googleReceipt = mockGoogleReceipt({
        productId: 'premium_monthly',
        packageName: 'com.integration.app',
      });

      // Verify all data is created correctly
      expect(user.email).toBe('integration@example.com');
      expect(stripeEvent.data.object.customer).toBe('cus_integration_123');
      expect(appleReceipt.password).toBe('integration-secret');
      expect(googleReceipt.productId).toBe('premium_monthly');
    });

    it('should handle bulk creation for load testing', async () => {
      const users = await Promise.all([
        createUser({ email: 'user1@example.com' }),
        createUser({ email: 'user2@example.com' }),
        createUser({ email: 'user3@example.com' }),
      ]);

      const events = [
        mockStripeEvent({ type: 'customer.subscription.created' }),
        mockStripeEvent({ type: 'invoice.payment_succeeded' }),
        mockStripeEvent({ type: 'customer.subscription.deleted' }),
      ];

      expect(users).toHaveLength(3);
      expect(events).toHaveLength(3);
      expect(events.map(e => e.type)).toEqual([
        'customer.subscription.created',
        'invoice.payment_succeeded',
        'customer.subscription.deleted'
      ]);
    });
  });

  describe('error edge cases', () => {
    it('should handle createUser with minimal data', async () => {
      await createUser({});

      expect(mockedPrisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          name: 'Test User',
          emailVerified: true,
          isActive: true,
        },
      });
    });

    it('should handle mock functions with null/undefined values', () => {
      const stripeEvent = mockStripeEvent({
        customerId: null as any,
        subscriptionId: undefined as any,
      });

      expect(stripeEvent.data.object.customer).toBeNull();
      expect(stripeEvent.data.object.subscription).toBeUndefined();
    });

    it('should handle extreme string lengths', () => {
      const longString = 'a'.repeat(1000);

      const receipt = mockGoogleReceipt({
        purchaseToken: longString,
        productId: longString,
        packageName: longString,
      });

      expect(receipt.purchaseToken).toBe(longString);
      expect(receipt.productId).toBe(longString);
      expect(receipt.packageName).toBe(longString);
    });
  });
});