import { jest } from '@jest/globals';
import { Request, Response } from 'express';
let mockChatServiceInstance: any;

jest.mock('../../services/chatService', () => ({
  ChatService: jest.fn(() => mockChatServiceInstance),
}));

describe('Chat Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  const loadController = async () => {
    jest.resetModules();
    return import('../../controllers/chatController');
  };

  beforeEach(() => {
    mockReq = {
      user: {
        id: 'user-1',
        name: 'User One',
      },
      body: {},
      params: {},
      query: {},
    };

    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    mockChatServiceInstance = {
      getConfig: jest.fn(),
      getDefaultRoom: jest.fn(),
      getOrCreateDirectRoom: jest.fn(),
      listRooms: jest.fn(),
      getMessages: jest.fn(),
      getReadMessages: jest.fn(),
      markRoomRead: jest.fn(),
      sendMessage: jest.fn(),
    };

    jest.clearAllMocks();
  });

  it('returns chat config', async () => {
    mockChatServiceInstance.getConfig.mockReturnValue({ provider: 'simple', pollIntervalMs: 5000 });

    const { getChatConfig } = await loadController();
    await getChatConfig(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.getConfig).toHaveBeenCalledWith('user-1');
    expect(mockRes.json).toHaveBeenCalledWith({ provider: 'simple', pollIntervalMs: 5000 });
  });

  it('returns default room', async () => {
    mockChatServiceInstance.getDefaultRoom.mockResolvedValue({ id: 'room-1' });

    const { getDefaultRoom } = await loadController();
    await getDefaultRoom(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.getDefaultRoom).toHaveBeenCalledWith('user-1');
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'room-1' });
  });

  it('creates a room with participant', async () => {
    mockReq.body = { participantId: 'user-2' };
    mockChatServiceInstance.getOrCreateDirectRoom.mockResolvedValue({ id: 'room-1' });

    const { createRoom } = await loadController();
    await createRoom(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.getOrCreateDirectRoom).toHaveBeenCalledWith('user-1', 'user-2');
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'room-1' });
  });

  it('lists rooms for the user', async () => {
    mockChatServiceInstance.listRooms.mockResolvedValue([{ id: 'room-1' }]);

    const { listRooms } = await loadController();
    await listRooms(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.listRooms).toHaveBeenCalledWith('user-1');
    expect(mockRes.json).toHaveBeenCalledWith([{ id: 'room-1' }]);
  });

  it('throws on invalid after parameter', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = { after: 'not-a-date' };

    const { getMessages } = await loadController();
    await expect(getMessages(mockReq as Request, mockRes as Response)).rejects.toThrow(
      'Invalid "after" timestamp'
    );
  });

  it('throws on invalid limit parameter', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = { limit: '0' };

    const { getMessages } = await loadController();
    await expect(getMessages(mockReq as Request, mockRes as Response)).rejects.toThrow(
      'Invalid "limit" value'
    );
  });

  it('fetches messages with valid params', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = { after: '2024-01-01T00:00:00.000Z', afterId: 'message-0', limit: '10' };
    mockChatServiceInstance.getMessages.mockResolvedValue([{ id: 'message-1' }]);

    const { getMessages } = await loadController();
    await getMessages(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.getMessages).toHaveBeenCalledWith(
      'user-1',
      'room-1',
      new Date('2024-01-01T00:00:00.000Z'),
      10,
      'message-0'
    );
    expect(mockRes.json).toHaveBeenCalledWith([{ id: 'message-1' }]);
  });

  it('fetches messages with default params when query is empty', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockChatServiceInstance.getMessages.mockResolvedValue([]);

    const { getMessages } = await loadController();
    await getMessages(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.getMessages).toHaveBeenCalledWith(
      'user-1',
      'room-1',
      undefined,
      50,
      undefined
    );
    expect(mockRes.json).toHaveBeenCalledWith([]);
  });

  it('fetches read receipts by message id without paging the room', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = { readIds: 'message-1,message-2' };
    mockChatServiceInstance.getReadMessages.mockResolvedValue([{ id: 'message-1', isRead: true }]);
    const { getMessages } = await loadController();
    await getMessages(mockReq as Request, mockRes as Response);
    expect(mockChatServiceInstance.getReadMessages)
      .toHaveBeenCalledWith('user-1', 'room-1', ['message-1', 'message-2']);
    expect(mockChatServiceInstance.getMessages).not.toHaveBeenCalled();
    expect(mockRes.json).toHaveBeenCalledWith([{ id: 'message-1', isRead: true }]);
  });

  it.each([
    { readIds: ['a', 'b'] },
    { readIds: 'a,' },
    { readIds: 'a'.repeat(256) },
    { readIds: Array.from({ length: 101 }, (_, index) => String(index)).join(',') },
    { readIds: 'a', after: '2024-01-01' },
    { readIds: 'a', afterId: 'b' },
    { readIds: 'a', limit: '1' },
  ])('refuses invalid read receipt filters %j', async (query) => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = query;
    const { getMessages } = await loadController();
    await expect(getMessages(mockReq as Request, mockRes as Response)).rejects.toThrow('Invalid "readIds"');
    expect(mockChatServiceInstance.getReadMessages).not.toHaveBeenCalled();
  });

  it.each([
    { afterId: 'message-1' },
    { after: '2024-01-01', afterId: ['a', 'b'] },
    { after: '2024-01-01', afterId: '' },
    { after: '2024-01-01', afterId: 'a'.repeat(256) },
  ])('refuses invalid composite cursors %j', async (query) => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.query = query;
    const { getMessages } = await loadController();
    await expect(getMessages(mockReq as Request, mockRes as Response)).rejects.toThrow('Invalid "afterId"');
    expect(mockChatServiceInstance.getMessages).not.toHaveBeenCalled();
  });

  it('sends a message', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockReq.body = { content: 'Hello', requestId: 'send-1' };
    mockChatServiceInstance.sendMessage.mockResolvedValue({ id: 'message-1' });

    const { sendMessage } = await loadController();
    await sendMessage(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.sendMessage).toHaveBeenCalledWith(
      { id: 'user-1', name: 'User One' },
      'room-1',
      'Hello',
      'send-1'
    );
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({ id: 'message-1' });
  });

  it('marks a room read', async () => {
    mockReq.params = { roomId: 'room-1' };
    mockChatServiceInstance.markRoomRead.mockResolvedValue({ readCount: 2 });

    const { markRoomRead } = await loadController();
    await markRoomRead(mockReq as Request, mockRes as Response);

    expect(mockChatServiceInstance.markRoomRead).toHaveBeenCalledWith('user-1', 'room-1');
    expect(mockRes.json).toHaveBeenCalledWith({ readCount: 2 });
  });
});
