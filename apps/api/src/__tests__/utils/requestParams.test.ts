import type { Request } from 'express';
import { getRouteParam } from '../../utils/requestParams';

describe('getRouteParam', () => {
  it('returns a string route parameter', () => {
    const req = {
      params: {
        userId: 'user-123',
      },
    } as unknown as Request;

    expect(getRouteParam(req, 'userId')).toBe('user-123');
  });

  it('returns the first value when Express provides an array parameter', () => {
    const req = {
      params: {
        token: ['first-token', 'second-token'],
      },
    } as unknown as Request;

    expect(getRouteParam(req, 'token')).toBe('first-token');
  });

  it('throws a clear error when the route parameter is missing', () => {
    const req = {
      params: {},
    } as unknown as Request;

    expect(() => getRouteParam(req, 'callId')).toThrow('Missing route parameter: callId');
  });

  it('throws when the parameter array does not contain a string value', () => {
    const reqWithEmptyArray = {
      params: {
        productId: [],
      },
    } as unknown as Request;
    const reqWithInvalidFirstValue = {
      params: {
        productId: [123],
      },
    } as unknown as Request;

    expect(() => getRouteParam(reqWithEmptyArray, 'productId')).toThrow(
      'Missing route parameter: productId',
    );
    expect(() => getRouteParam(reqWithInvalidFirstValue, 'productId')).toThrow(
      'Missing route parameter: productId',
    );
  });
});
