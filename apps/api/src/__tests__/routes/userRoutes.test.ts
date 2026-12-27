import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../../middleware/errorHandler';

jest.mock('../../middleware/auth', () => ({
  authenticate: jest.fn((req: any, _res: any, next: any) => {
    req.user = { id: 'user123' };
    next();
  }),
}));

jest.mock('../../controllers/userController');
jest.mock('../../controllers/productController');

import userRoutes from '../../routes/user';
import { authenticate } from '../../middleware/auth';
import * as userController from '../../controllers/userController';

const mockAuthenticate = authenticate as jest.MockedFunction<typeof authenticate>;
const mockUserController = userController as jest.Mocked<typeof userController>;

describe('User Routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/users', userRoutes);
  app.use(errorHandler);

  beforeEach(() => {
    jest.clearAllMocks();
    mockUserController.updateAttribution.mockImplementation(
      async (req, res) => {
        res.status(200).json({ attribution: req.body.attribution });
      },
    );
  });

  it('returns 400 when attribution payload is missing', async () => {
    const response = await request(app).post('/api/users/attribution').send({});

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('attribution');
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockUserController.updateAttribution).not.toHaveBeenCalled();
  });

  it('calls updateAttribution for a valid attribution payload', async () => {
    const response = await request(app)
      .post('/api/users/attribution')
      .send({
        attribution: {
          gclid: 'gclid-123',
          latestGclid: 'gclid-456',
          utmSource: 'google',
        },
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      attribution: {
        gclid: 'gclid-123',
        latestGclid: 'gclid-456',
        utmSource: 'google',
      },
    });
    expect(mockAuthenticate).toHaveBeenCalled();
    expect(mockUserController.updateAttribution).toHaveBeenCalledTimes(1);
  });
});
