import { jest } from '@jest/globals';
import { Request, Response } from 'express';

let mockCallServiceInstance: any;

jest.mock('../../services/callService', () => ({
  CallService: jest.fn(() => mockCallServiceInstance),
}));

describe('Call Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  const loadController = async () => {
    jest.resetModules();
    return import('../../controllers/callController');
  };

  beforeEach(() => {
    mockReq = {
      user: {
        id: 'user-1',
        name: 'User One',
        profilePhotoUrl: 'https://example.com/avatar.png',
      },
      body: {},
      params: {},
      query: {},
    };

    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    mockCallServiceInstance = {
      getConfig: jest.fn(),
      createCall: jest.fn(),
      getIncomingCalls: jest.fn(),
      getCall: jest.fn(),
      acceptCall: jest.fn(),
      declineCall: jest.fn(),
      missCall: jest.fn(),
      endCall: jest.fn(),
      isUserBusy: jest.fn(),
    };

    jest.clearAllMocks();
  });

  it('returns call config', async () => {
    mockCallServiceInstance.getConfig.mockReturnValue({ enabled: true });

    const { getCallConfig } = await loadController();
    await getCallConfig(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.getConfig).toHaveBeenCalledWith();
    expect(mockRes.json).toHaveBeenCalledWith({ enabled: true });
  });

  it('creates a call', async () => {
    mockReq.body = { participantId: 'user-2', isVideo: false };
    mockCallServiceInstance.createCall.mockResolvedValue({ id: 'call-1' });

    const { createCall } = await loadController();
    await createCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.createCall).toHaveBeenCalledWith(
      { id: 'user-1', name: 'User One', profilePhotoUrl: 'https://example.com/avatar.png' },
      'user-2',
      false
    );
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('defaults to video call when isVideo is not provided', async () => {
    mockReq.body = { participantId: 'user-2' };
    mockCallServiceInstance.createCall.mockResolvedValue({ id: 'call-1' });

    const { createCall } = await loadController();
    await createCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.createCall).toHaveBeenCalledWith(
      { id: 'user-1', name: 'User One', profilePhotoUrl: 'https://example.com/avatar.png' },
      'user-2',
      true
    );
  });

  it('lists incoming calls', async () => {
    mockCallServiceInstance.getIncomingCalls.mockResolvedValue([{ id: 'call-1' }]);

    const { listIncomingCalls } = await loadController();
    await listIncomingCalls(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.getIncomingCalls).toHaveBeenCalledWith('user-1');
    expect(mockRes.json).toHaveBeenCalledWith([{ id: 'call-1' }]);
  });

  it('returns call details', async () => {
    mockReq.params = { callId: 'call-1' };
    mockCallServiceInstance.getCall.mockResolvedValue({ id: 'call-1' });

    const { getCall } = await loadController();
    await getCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.getCall).toHaveBeenCalledWith('user-1', 'call-1');
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('accepts a call', async () => {
    mockReq.params = { callId: 'call-1' };
    mockCallServiceInstance.acceptCall.mockResolvedValue({ id: 'call-1' });

    const { acceptCall } = await loadController();
    await acceptCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.acceptCall).toHaveBeenCalledWith(
      { id: 'user-1', name: 'User One' },
      'call-1'
    );
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('declines a call', async () => {
    mockReq.params = { callId: 'call-1' };
    mockCallServiceInstance.declineCall.mockResolvedValue({ id: 'call-1' });

    const { declineCall } = await loadController();
    await declineCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.declineCall).toHaveBeenCalledWith('user-1', 'call-1');
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('ends a call', async () => {
    mockReq.params = { callId: 'call-1' };
    mockCallServiceInstance.endCall.mockResolvedValue({ id: 'call-1' });

    const { endCall } = await loadController();
    await endCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.endCall).toHaveBeenCalledWith('user-1', 'call-1');
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('marks a call as missed', async () => {
    mockReq.params = { callId: 'call-1' };
    mockCallServiceInstance.missCall.mockResolvedValue({ id: 'call-1' });

    const { missCall } = await loadController();
    await missCall(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.missCall).toHaveBeenCalledWith('user-1', 'call-1');
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'call-1' });
  });

  it('returns busy status for the current user when no participant is specified', async () => {
    mockCallServiceInstance.isUserBusy.mockResolvedValue(true);

    const { getBusyStatus } = await loadController();
    await getBusyStatus(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.isUserBusy).toHaveBeenCalledWith('user-1');
    expect(mockRes.json).toHaveBeenCalledWith({ userId: 'user-1', busy: true });
  });

  it('returns busy status for the requested participant', async () => {
    mockReq.query = { participantId: 'user-2' };
    mockCallServiceInstance.isUserBusy.mockResolvedValue(false);

    const { getBusyStatus } = await loadController();
    await getBusyStatus(mockReq as Request, mockRes as Response);

    expect(mockCallServiceInstance.isUserBusy).toHaveBeenCalledWith('user-2');
    expect(mockRes.json).toHaveBeenCalledWith({ userId: 'user-2', busy: false });
  });
});
