import { jest } from '@jest/globals';
import { Request, Response, NextFunction } from 'express';
import { requestLogger } from '../../middleware/logger';

describe('Logger Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;
  let consoleSpy: jest.SpiedFunction<typeof console.log>;

  beforeEach(() => {
    mockReq = {
      method: 'GET',
      path: '/api/test',
      ip: '127.0.0.1',
    };

    const eventListeners: { [event: string]: (() => void) } = {};

    mockRes = {
      statusCode: 200,
      on: jest.fn((event: string, callback: (() => void)) => {
        eventListeners[event] = callback;
      }) as any,
      emit: jest.fn((event: string) => {
        if (eventListeners[event]) {
          eventListeners[event]();
        }
      }) as any,
    };

    mockNext = jest.fn();

    consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    jest.clearAllMocks();
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('should log incoming request', () => {
    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('GET /api/test - 127.0.0.1');
    expect(mockNext).toHaveBeenCalled();
  });

  it('should log response when finished', () => {
    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    // Simulate response finishing
    (mockRes.emit as jest.Mock)('finish');

    expect(consoleSpy).toHaveBeenCalledTimes(2);
    expect(consoleSpy).toHaveBeenNthCalledWith(1, 'GET /api/test - 127.0.0.1');
    expect(consoleSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/GET \/api\/test - 200 - \d+ms/)
    );
  });

  it('should calculate response duration', () => {
    const startTime = Date.now();
    jest.spyOn(Date, 'now')
      .mockReturnValueOnce(startTime)
      .mockReturnValueOnce(startTime + 150);

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    // Simulate response finishing
    (mockRes.emit as jest.Mock)('finish');

    expect(consoleSpy).toHaveBeenNthCalledWith(2, 'GET /api/test - 200 - 150ms');
  });

  it('should handle different HTTP methods', () => {
    mockReq.method = 'POST';

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('POST /api/test - 127.0.0.1');
  });

  it('should handle different paths', () => {
    mockReq.path = '/api/users/123';

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('GET /api/users/123 - 127.0.0.1');
  });

  it('should handle different IP addresses', () => {
    mockReq.ip = '192.168.1.1';

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('GET /api/test - 192.168.1.1');
  });

  it('should handle different status codes', () => {
    mockRes.statusCode = 404;

    requestLogger(mockReq as Request, mockRes as Response, mockNext);
    (mockRes.emit as jest.Mock)('finish');

    expect(consoleSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/GET \/api\/test - 404 - \d+ms/)
    );
  });

  it('should handle error status codes', () => {
    mockRes.statusCode = 500;

    requestLogger(mockReq as Request, mockRes as Response, mockNext);
    (mockRes.emit as jest.Mock)('finish');

    expect(consoleSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/GET \/api\/test - 500 - \d+ms/)
    );
  });

  it('should register finish event listener', () => {
    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(mockRes.on).toHaveBeenCalledWith('finish', expect.any(Function));
  });

  it('should call next immediately', () => {
    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(mockNext).toHaveBeenCalledTimes(1);
    expect(mockNext).toHaveBeenCalledWith();
  });

  it('should handle missing IP address', () => {
    mockReq.ip = undefined;

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('GET /api/test - undefined');
  });

  it('should handle root path', () => {
    mockReq.path = '/';

    requestLogger(mockReq as Request, mockRes as Response, mockNext);

    expect(consoleSpy).toHaveBeenCalledWith('GET / - 127.0.0.1');
  });

  it('should handle zero duration', () => {
    const time = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(time);

    requestLogger(mockReq as Request, mockRes as Response, mockNext);
    (mockRes.emit as jest.Mock)('finish');

    expect(consoleSpy).toHaveBeenNthCalledWith(2, 'GET /api/test - 200 - 0ms');
  });
});