import jwt from 'jsonwebtoken';
import prisma from '../../lib/database';

export const createUser = async (userData: any = {}) => {
  const data: any = {
    email: userData.email || 'test@example.com',
    name: userData.name || 'Test User',
    emailVerified: userData.emailVerified !== undefined ? userData.emailVerified : true,
    isActive: userData.isActive !== undefined ? userData.isActive : true,
  };

  // Only add optional fields if they are explicitly provided
  if (userData.googleId !== undefined) {
    data.googleId = userData.googleId;
  }
  if (userData.appleId !== undefined) {
    data.appleId = userData.appleId;
  }
  if (userData.facebookId !== undefined) {
    data.facebookId = userData.facebookId;
  }
  if (userData.profilePhotoUrl !== undefined) {
    data.profilePhotoUrl = userData.profilePhotoUrl;
  }

  // Add any other custom fields
  Object.keys(userData).forEach(key => {
    if (!['email', 'name', 'emailVerified', 'isActive', 'googleId', 'appleId', 'facebookId', 'profilePhotoUrl'].includes(key)) {
      data[key] = userData[key];
    }
  });

  return await prisma.user.create({
    data,
  });
};

export const generateJWT = (userId: string, email: string, tokenVersion = 0) => {
  return jwt.sign(
    { userId, email, tokenType: 'access', tokenVersion },
    process.env.JWT_SECRET || 'test-secret',
    { expiresIn: '24h' }
  );
};

export const createAuthHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
});

export const mockStripeEvent = (options: {
  type?: string;
  customerId?: string | null;
  subscriptionId?: string | null;
} = {}) => {
  const type = options.type || 'invoice.payment_succeeded';
  const customerId = 'customerId' in options ? options.customerId : `cus_test_${Math.random().toString(36).substr(2, 9)}`;
  const subscriptionId = 'subscriptionId' in options ? options.subscriptionId : `sub_test_${Math.random().toString(36).substr(2, 9)}`;

  const eventId = `evt_test_${Math.random().toString(36).substr(2, 9)}`;
  const timestamp = Math.floor(Date.now() / 1000);

  let dataObject: any;

  if (type.includes('invoice')) {
    dataObject = {
      id: `in_test_${Math.random().toString(36).substr(2, 9)}`,
      object: 'invoice',
      customer: customerId,
      subscription: subscriptionId,
      status: 'paid',
    };
  } else if (type.includes('subscription')) {
    const subId = subscriptionId || `sub_test_${Math.random().toString(36).substr(2, 9)}`;
    dataObject = {
      id: subId,
      object: 'subscription',
      customer: customerId,
      status: type.includes('deleted') ? 'canceled' : 'active',
      subscription: subscriptionId, // This should be the actual subscriptionId passed, not the generated one
    };
  } else {
    dataObject = {
      id: `obj_test_${Math.random().toString(36).substr(2, 9)}`,
      object: 'charge',
      customer: customerId,
      subscription: subscriptionId,
    };
  }

  return {
    id: eventId,
    object: 'event',
    api_version: '2020-08-27',
    created: timestamp,
    data: {
      object: dataObject,
    },
    livemode: false,
    pending_webhooks: 1,
    request: {
      id: null,
      idempotency_key: null,
    },
    type,
  };
};

export const mockStripeCustomer = (id?: string) => ({
  id: id || 'cus_test_123',
  email: 'test@example.com',
  created: Date.now(),
  metadata: {},
});

export const mockStripeSubscription = (customerId?: string) => ({
  id: 'sub_test_123',
  customer: customerId || 'cus_test_123',
  status: 'active',
  current_period_start: Math.floor(Date.now() / 1000),
  current_period_end: Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60),
  items: {
    data: [{
      price: {
        id: 'price_test_123',
        recurring: { interval: 'month' }
      }
    }]
  },
});

export const mockAppleReceipt = (options: {
  receiptData?: string;
  password?: string;
} = {}) => {
  const receiptData = options.receiptData || Buffer.from(`apple_receipt_${Math.random().toString(36).substr(2, 9)}_${Date.now()}`).toString('base64');

  const result: any = { receiptData };

  if ('password' in options) {
    result.password = options.password;
  } else {
    result.password = 'test-shared-secret';
  }

  return result;
};

export const mockGoogleReceipt = (options: {
  purchaseToken?: string;
  productId?: string;
  packageName?: string;
} = {}) => {
  const {
    purchaseToken = `google_purchase_token_${Math.random().toString(36).substr(2, 9)}`,
    productId = 'premium_subscription',
    packageName = 'com.example.testapp',
  } = options;

  return {
    purchaseToken,
    productId,
    packageName,
  };
};

export const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const testUtils = {
  createUser,
  generateJWT,
  createAuthHeaders,
  mockStripeEvent,
  mockStripeCustomer,
  mockStripeSubscription,
  mockAppleReceipt,
  mockGoogleReceipt,
  delay,
};
