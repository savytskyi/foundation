import express from 'express';
import request from 'supertest';
import { errorHandler } from '../../middleware/errorHandler';

const mockAuthenticate = jest.fn((req: any, _res: any, next: any) => {
  req.user = { id: 'user123' };
  next();
});

jest.mock('../../middleware/auth', () => ({
  authenticate: (...args: any[]) => mockAuthenticate(...args),
}));

jest.mock('../../controllers/paymentController', () => ({
  getPaymentMethods: jest.fn(async (_req: any, res: any) => {
    res.status(200).json([]);
  }),
  getInvoices: jest.fn(async (_req: any, res: any) => {
    res.status(200).json([]);
  }),
  createSetupIntent: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ clientSecret: 'seti_secret', setupIntentId: 'seti_123' });
  }),
  addPaymentMethod: jest.fn(async (req: any, res: any) => {
    res.status(201).json(req.body);
  }),
  setDefaultPaymentMethod: jest.fn(async (_req: any, res: any) => {
    res.status(200).json({ isDefault: true });
  }),
  removePaymentMethod: jest.fn(async (_req: any, res: any) => {
    res.status(204).send();
  }),
}));

jest.mock('../../controllers/productController', () => ({
  getProducts: jest.fn(async (_req: any, res: any) => {
    res.status(200).json([]);
  }),
  purchaseWithStripe: jest.fn(async (req: any, res: any) => {
    res.status(201).json(req.body);
  }),
  finalizeStripePurchase: jest.fn(async (req: any, res: any) => {
    res.status(200).json(req.body);
  }),
}));

import paymentRoutes from '../../routes/payments';
import productRoutes from '../../routes/product';
import * as paymentController from '../../controllers/paymentController';
import * as productController from '../../controllers/productController';

const mockPaymentController = paymentController as jest.Mocked<typeof paymentController>;
const mockProductController = productController as jest.Mocked<typeof productController>;

describe('Payment and Product Route Validation', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentRoutes);
  app.use('/api/products', productRoutes);
  app.use(errorHandler);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects invalid add-payment-method payloads before the controller runs', async () => {
    const response = await request(app)
      .post('/api/payments/add-payment-method')
      .send({ paymentMethodId: 'pm_test_123', makeDefault: 'true' });

    expect(response.status).toBe(400);
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockPaymentController.addPaymentMethod).not.toHaveBeenCalled();
  });

  it('normalizes valid add-payment-method payloads before the controller runs', async () => {
    const response = await request(app)
      .post('/api/payments/add-payment-method')
      .send({ paymentMethodId: ' pm_card_visa ', makeDefault: true });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ paymentMethodId: 'pm_card_visa', makeDefault: true });
    expect(mockPaymentController.addPaymentMethod).toHaveBeenCalledTimes(1);
  });

  it('rejects unexpected create-setup-intent body fields before the controller runs', async () => {
    const response = await request(app)
      .post('/api/payments/create-setup-intent')
      .send({ paymentMethodId: 'pm_test_123' });

    expect(response.status).toBe(400);
    expect(mockPaymentController.createSetupIntent).not.toHaveBeenCalled();
  });

  it('rejects unexpected set-default body fields before the controller runs', async () => {
    const response = await request(app)
      .post('/api/payments/payment-methods/payment-method-1/set-default')
      .send({ isDefault: true });

    expect(response.status).toBe(400);
    expect(mockPaymentController.setDefaultPaymentMethod).not.toHaveBeenCalled();
  });

  it('rejects invalid Stripe purchase payloads before the controller runs', async () => {
    const response = await request(app)
      .post('/api/products/purchase-with-stripe')
      .send({
        productId: 'credits',
        stripeProductId: 'credits',
        requestId: 'purchase-request-123',
        extra: true,
      });

    expect(response.status).toBe(400);
    expect(mockProductController.purchaseWithStripe).not.toHaveBeenCalled();
  });

  it('normalizes valid Stripe purchase payloads before the controller runs', async () => {
    const response = await request(app)
      .post('/api/products/purchase-with-stripe')
      .send({
        productId: ' credits ',
        stripeProductId: ' credits ',
        paymentMethodId: ' pm_card_visa ',
        requestId: ' purchase-request-123 ',
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      productId: 'credits',
      stripeProductId: 'credits',
      paymentMethodId: 'pm_card_visa',
      requestId: 'purchase-request-123',
    });
    expect(mockProductController.purchaseWithStripe).toHaveBeenCalledTimes(1);
  });

  it('rejects blank finalize-stripe-purchase IDs before the controller runs', async () => {
    const response = await request(app)
      .post('/api/products/finalize-stripe-purchase')
      .send({ purchaseId: '   ' });

    expect(response.status).toBe(400);
    expect(mockProductController.finalizeStripePurchase).not.toHaveBeenCalled();
  });
});
