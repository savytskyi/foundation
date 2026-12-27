import { jest } from '@jest/globals';

jest.mock('axios');
jest.mock('../../services/firebaseService');
jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    chatRoom: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    chatRoomParticipant: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    chatMessage: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      groupBy: jest.fn(),
      updateMany: jest.fn(),
    },
    devicePushToken: {
      findMany: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const originalEnv = { ...process.env };

const loadChatService = async (envOverrides: Record<string, string | undefined> = {}) => {
  process.env = { ...originalEnv };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  jest.resetModules();

  const [{ ChatService }, prismaModule, axiosModule, firebaseModule] = await Promise.all([
    import('../../services/chatService'),
    import('../../lib/database'),
    import('axios'),
    import('../../services/firebaseService'),
  ]);

  const axiosInstance = (axiosModule as any).default ?? axiosModule;

  return {
    ChatService,
    prisma: prismaModule.default as jest.Mocked<typeof prismaModule.default>,
    axios: axiosInstance as jest.Mocked<typeof axiosInstance>,
    FirebaseService: firebaseModule.FirebaseService as jest.MockedClass<
      typeof firebaseModule.FirebaseService
    >,
  };
};

const mockPubNubGrant = (prisma: any, axios: any, roomIds = ['room-1'], token = 'pam-token') => {
  prisma.chatRoom.findMany.mockResolvedValue(roomIds.map((id) => ({ id })));
  axios.post.mockResolvedValue({ data: { data: { token } } });
};

describe('ChatService', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  it('returns simple config when pubnub is requested but keys are missing', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: '',
      PUBNUB_SUBSCRIBE_KEY: '',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
  });

  it('defaults to simple provider when CHAT_PROVIDER is not set', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: undefined,
      PUBNUB_PUBLISH_KEY: '',
      PUBNUB_SUBSCRIBE_KEY: '',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
  });

  it('defaults to simple provider when CHAT_PROVIDER is empty', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: '',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
  });

  it('uses default poll interval when configured value is invalid', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      CHAT_POLL_INTERVAL_MS: '0',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(5000);
  });

  it('uses default poll interval when configured value is missing', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      CHAT_POLL_INTERVAL_MS: undefined,
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(5000);
  });

  it('uses default poll interval when configured value is empty', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      CHAT_POLL_INTERVAL_MS: '',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(5000);
  });

  it('uses default poll interval when configured value is not a number', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      CHAT_POLL_INTERVAL_MS: 'not-a-number',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(5000);
  });

  it('uses configured poll interval when valid', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      CHAT_POLL_INTERVAL_MS: '7000',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(7000);
  });

  it('uses default poll interval when environment value is unset', async () => {
    const savedEnv = { ...process.env };
    delete process.env.CHAT_POLL_INTERVAL_MS;

    jest.resetModules();
    const { ChatService } = await import('../../services/chatService');

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.pollIntervalMs).toBe(5000);

    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  });

  it('returns pubnub config when keys are present', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      PUBNUB_ORIGIN: 'https://custom-origin',
    });
    mockPubNubGrant(prisma, axios, ['room-1', 'room-2'], 'user-token');

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(config.pubnub).toEqual({
      subscribeKey: 'sub',
      origin: 'https://custom-origin',
      uuid: 'user-1',
      authKey: 'user-token',
    });
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('https://custom-origin/v3/pam/sub/grant?'),
      expect.any(String),
      expect.objectContaining({ timeout: 5000 })
    );
    expect(JSON.parse(axios.post.mock.calls[0][1])).toEqual({
      ttl: 60,
      permissions: {
        resources: {
          channels: {
            'room.room-1': 1,
            'room.room-2': 1,
          },
        },
        uuid: 'user-1',
      },
    });
  });

  it('uses configured PubNub token TTL when it is in range', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      CHAT_PUBNUB_TOKEN_TTL_MINUTES: '30',
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(JSON.parse(axios.post.mock.calls[0][1]).ttl).toBe(30);
  });

  it('uses default PubNub token TTL when the configured value exceeds the provider limit', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      CHAT_PUBNUB_TOKEN_TTL_MINUTES: '43201',
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(JSON.parse(axios.post.mock.calls[0][1]).ttl).toBe(60);
  });

  it('accepts PubNub grant responses that return the token at the top level', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
    });
    prisma.chatRoom.findMany.mockResolvedValue([{ id: 'room-1' }] as any);
    axios.post.mockResolvedValue({ data: { token: 'flat-token' } });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(config.pubnub?.authKey).toBe('flat-token');
  });

  it('falls back to simple config when PubNub grant returns no token', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
    });
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    prisma.chatRoom.findMany.mockResolvedValue([{ id: 'room-1' }] as any);
    axios.post.mockResolvedValue({ data: { data: {} } });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to grant PubNub chat access:',
      expect.any(String)
    );

    consoleWarnSpy.mockRestore();
  });

  it('percent-encodes PubNub path and signing values that encodeURIComponent leaves alone', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub!*',
      PUBNUB_SUBSCRIBE_KEY: "sub~()'",
      PUBNUB_SECRET_KEY: 'secret',
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    await service.getConfig("user~()'");

    const url = axios.post.mock.calls[0][0] as string;
    expect(url).toContain('/v3/pam/sub%7E%28%29%27/grant?');
    expect(url).toContain('uuid=user%7E%28%29%27');
  });

  it('defaults to simple provider when pubnub secret key is missing', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: undefined,
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
  });

  it('uses simple config when the user has no pubnub-authorized rooms', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
    });
    prisma.chatRoom.findMany.mockResolvedValue([]);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('falls back to simple config when pubnub token grant fails', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
    });
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    prisma.chatRoom.findMany.mockResolvedValue([{ id: 'room-1' }] as any);
    axios.post.mockRejectedValue(new Error('grant failed'));

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to grant PubNub chat access:',
      expect.any(String)
    );

    consoleWarnSpy.mockRestore();
  });

  it('defaults to simple provider when CHAT_PROVIDER is unset', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: undefined,
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
    });

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('simple');
    expect(config.pubnub).toBeUndefined();
  });

  it('uses default PubNub origin when not configured', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      PUBNUB_ORIGIN: undefined,
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(config.pubnub?.origin).toBe('https://ps.pndsn.com');
  });

  it('uses default pubnub origin when not configured', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      PUBNUB_ORIGIN: undefined,
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(config.pubnub?.origin).toBe('https://ps.pndsn.com');
  });

  it('uses default pubnub origin when configured value is empty', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub',
      PUBNUB_SUBSCRIBE_KEY: 'sub',
      PUBNUB_SECRET_KEY: 'secret',
      PUBNUB_ORIGIN: '',
    });
    mockPubNubGrant(prisma, axios);

    const service = new ChatService();
    const config = await service.getConfig('user-1');

    expect(config.provider).toBe('pubnub');
    expect(config.pubnub?.origin).toBe('https://ps.pndsn.com');
  });

  it('throws when default recipient is not configured', async () => {
    const { ChatService } = await loadChatService({
      CHAT_DEFAULT_RECIPIENT_ID: '',
    });

    const service = new ChatService();

    await expect(service.getDefaultRoom('user-1')).rejects.toThrow(
      'Default chat recipient not configured'
    );
  });

  it('returns the default room when configured', async () => {
    const { ChatService, prisma } = await loadChatService({
      CHAT_DEFAULT_RECIPIENT_ID: 'user-2',
    });

    const createdRoom = {
      id: 'room-default',
      directKey: 'user-1:user-2',
      participants: [
        { user: { id: 'user-1', name: 'User One', profilePhotoUrl: null } },
        { user: { id: 'user-2', name: 'User Two', profilePhotoUrl: null } },
      ],
    };

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2' } as any);
    prisma.chatRoom.findUnique.mockResolvedValue(null);
    prisma.chatRoom.create.mockResolvedValue(createdRoom as any);

    const service = new ChatService();
    const room = await service.getDefaultRoom('user-1');

    expect(room.id).toBe('room-default');
  });

  it('throws when creating a direct room with yourself', async () => {
    const { ChatService } = await loadChatService();

    const service = new ChatService();

    await expect(service.getOrCreateDirectRoom('user-1', 'user-1')).rejects.toThrow(
      'Cannot create a chat with yourself'
    );
  });

  it('throws when direct room participant is not found', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.user.findFirst.mockResolvedValue(null);

    const service = new ChatService();

    await expect(service.getOrCreateDirectRoom('user-1', 'user-2')).rejects.toThrow(
      'Recipient not found'
    );
  });

  it('creates a direct room when none exists', async () => {
    const { ChatService, prisma } = await loadChatService();

    const createdRoom = {
      id: 'room-1',
      directKey: 'user-a:user-b',
      participants: [
        { user: { id: 'user-a', name: 'User A', profilePhotoUrl: null } },
        { user: { id: 'user-b', name: 'User B', profilePhotoUrl: null } },
      ],
    };

    prisma.user.findFirst.mockResolvedValue({ id: 'user-b' } as any);
    prisma.chatRoom.findUnique.mockResolvedValue(null);
    prisma.chatRoom.create.mockResolvedValue(createdRoom as any);

    const service = new ChatService();
    const room = await service.getOrCreateDirectRoom('user-b', 'user-a');

    expect(prisma.chatRoom.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          directKey: 'user-a:user-b',
        }),
      })
    );
    expect(room.id).toBe('room-1');
    expect(room.participants).toHaveLength(2);
  });

  it('returns existing direct room without creating a new one', async () => {
    const { ChatService, prisma } = await loadChatService();

    const existingRoom = {
      id: 'room-2',
      directKey: 'user-1:user-2',
      participants: [
        { user: { id: 'user-1', name: 'User One', profilePhotoUrl: null } },
        { user: { id: 'user-2', name: 'User Two', profilePhotoUrl: null } },
      ],
    };

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2' } as any);
    prisma.chatRoom.findUnique.mockResolvedValue(existingRoom as any);

    const service = new ChatService();
    const room = await service.getOrCreateDirectRoom('user-1', 'user-2');

    expect(prisma.chatRoom.create).not.toHaveBeenCalled();
    expect(room.id).toBe('room-2');
  });

  it('lists rooms and returns last message when available', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoom.findMany.mockResolvedValue([
      {
        id: 'room-1',
        participants: [
          { user: { id: 'user-1', name: 'User One', profilePhotoUrl: null } },
          { user: { id: 'user-2', name: 'User Two', profilePhotoUrl: null } },
        ],
        messages: [],
      },
      {
        id: 'room-2',
        participants: [
          { user: { id: 'user-1', name: 'User One', profilePhotoUrl: null } },
          { user: { id: 'user-3', name: 'User Three', profilePhotoUrl: null } },
        ],
        messages: [
          {
            id: 'message-1',
            roomId: 'room-2',
            senderId: 'user-1',
            content: 'Hi',
            createdAt: new Date('2024-01-01T00:00:00Z'),
            isRead: false,
          },
        ],
      },
    ] as any);
    prisma.chatMessage.groupBy.mockResolvedValue([
      { roomId: 'room-2', _count: { id: 2 } },
    ] as any);

    const service = new ChatService();
    const rooms = await service.listRooms('user-1');

    expect(rooms[0].lastMessage).toBeNull();
    expect(rooms[0].unreadCount).toBe(0);
    expect(rooms[1].lastMessage?.content).toBe('Hi');
    expect(rooms[1].unreadCount).toBe(2);
    expect(prisma.chatMessage.groupBy).toHaveBeenCalledWith({
      by: ['roomId'],
      where: {
        roomId: { in: ['room-1', 'room-2'] },
        senderId: { not: 'user-1' },
        isRead: false,
      },
      _count: { id: true },
    });
  });

  it('lists no rooms without querying unread counts', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoom.findMany.mockResolvedValue([]);

    const service = new ChatService();
    const rooms = await service.listRooms('user-1');

    expect(rooms).toEqual([]);
    expect(prisma.chatMessage.groupBy).not.toHaveBeenCalled();
  });

  it('filters messages by timestamp when "after" is provided', async () => {
    const { ChatService, prisma } = await loadChatService();
    const after = new Date('2024-01-02T00:00:00Z');

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([]);

    const service = new ChatService();
    await service.getMessages('user-1', 'room-1', after, 10);

    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          roomId: 'room-1',
          createdAt: { gt: after },
        }),
        take: 10,
      })
    );
  });

  it('uses the second cursor key to retain messages from the same timestamp', async () => {
    const { ChatService, prisma } = await loadChatService();
    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([]);
    const after = new Date('2024-01-01');
    await new ChatService().getMessages('user-1', 'room-1', after, 2, 'message-1');
    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith({
      where: {
        roomId: 'room-1',
        OR: [{ createdAt: { gt: after } }, { createdAt: after, id: { gt: 'message-1' } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 2,
    });
  });

  it('reads only the requested read messages of the sender without marking the room', async () => {
    const { ChatService, prisma } = await loadChatService();
    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([]);
    expect(await new ChatService().getReadMessages('user-1', 'room-1', ['message-1'])).toEqual([]);
    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith({
      where: { roomId: 'room-1', senderId: 'user-1', id: { in: ['message-1'] }, isRead: true },
    });
    expect(prisma.chatMessage.updateMany).not.toHaveBeenCalled();
  });

  it('fetches messages without an "after" filter when not provided', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([]);

    const service = new ChatService();
    await service.getMessages('user-1', 'room-1');

    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { roomId: 'room-1' },
      })
    );
  });

  it('returns a previously committed send without publishing it again', async () => {
    const { ChatService, prisma, FirebaseService } = await loadChatService();
    const { Prisma } = await import('../../lib/prisma');
    const conflict = new Prisma.PrismaClientKnownRequestError('Duplicate', {
      code: 'P2002', clientVersion: 'test',
    });
    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant' } as any);
    prisma.$transaction.mockRejectedValue(conflict);
    prisma.chatMessage.findUnique.mockResolvedValue({
      id: 'message-1', roomId: 'room-1', senderId: 'user-1', content: 'Hello',
      isRead: true, createdAt: new Date('2024-01-01'),
    } as any);
    const send = (content: string, requestId?: string) =>
      new ChatService().sendMessage({ id: 'user-1', name: 'User' }, 'room-1', content, requestId);
    await expect(send(' Hello ', 'request-1')).resolves.toMatchObject({ id: 'message-1', isRead: true });
    await expect(send('Different', 'request-1')).rejects.toMatchObject({ statusCode: 409 });
    await expect(send('Hello')).rejects.toBe(conflict);
    prisma.chatMessage.findUnique.mockResolvedValue(null);
    await expect(send('Hello', 'request-1')).rejects.toBe(conflict);
    const offline = new Error('Database offline');
    prisma.$transaction.mockRejectedValue(offline);
    await expect(send('Hello', 'request-1')).rejects.toBe(offline);
    expect(FirebaseService).not.toHaveBeenCalled();
    expect(prisma.chatRoomParticipant.findMany).not.toHaveBeenCalled();
  });

  it('marks unread incoming messages in the room as read when messages are fetched', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-2',
        content: 'Incoming unread',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        isRead: false,
      },
      {
        id: 'message-2',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Own unread',
        createdAt: new Date('2024-01-01T00:01:00Z'),
        isRead: false,
      },
      {
        id: 'message-3',
        roomId: 'room-1',
        senderId: 'user-2',
        content: 'Incoming read',
        createdAt: new Date('2024-01-01T00:02:00Z'),
        isRead: true,
      },
    ] as any);

    const service = new ChatService();
    const messages = await service.getMessages('user-1', 'room-1');

    expect(prisma.chatMessage.updateMany).toHaveBeenCalledWith({
      where: {
        roomId: 'room-1',
        senderId: { not: 'user-1' },
        isRead: false,
      },
      data: { isRead: true },
    });
    expect(messages.map((message) => message.isRead)).toEqual([true, false, true]);
  });

  it('marks the room read even when the fetched page has no unread incoming messages', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.findMany.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Own message',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        isRead: false,
      },
    ] as any);

    const service = new ChatService();
    await service.getMessages('user-1', 'room-1');

    expect(prisma.chatMessage.updateMany).toHaveBeenCalledWith({
      where: {
        roomId: 'room-1',
        senderId: { not: 'user-1' },
        isRead: false,
      },
      data: { isRead: true },
    });
  });

  it('marks a room read explicitly', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.chatMessage.updateMany.mockResolvedValue({ count: 3 } as any);

    const service = new ChatService();
    const result = await service.markRoomRead('user-1', 'room-1');

    expect(result).toEqual({ readCount: 3 });
    expect(prisma.chatMessage.updateMany).toHaveBeenCalledWith({
      where: {
        roomId: 'room-1',
        senderId: { not: 'user-1' },
        isRead: false,
      },
      data: { isRead: true },
    });
  });

  it('throws NotFoundError when room does not exist', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue(null);
    prisma.chatRoom.findUnique.mockResolvedValue(null);

    const service = new ChatService();

    await expect(service.getMessages('user-1', 'room-404')).rejects.toThrow('Chat room not found');
  });

  it('throws ForbiddenError when user is not a participant', async () => {
    const { ChatService, prisma } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue(null);
    prisma.chatRoom.findUnique.mockResolvedValue({ id: 'room-1' } as any);

    const service = new ChatService();

    await expect(service.getMessages('user-1', 'room-1')).rejects.toThrow(
      'You are not a participant of this room'
    );
  });

  it('rejects empty messages', async () => {
    const { ChatService } = await loadChatService();

    const service = new ChatService();

    await expect(
      service.sendMessage({ id: 'user-1', name: 'User One' }, 'room-1', '   ')
    ).rejects.toThrow('Message content is required');
  });

  it('does nothing when there are no recipients', async () => {
    const { ChatService, prisma, FirebaseService } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([]);

    const service = new ChatService();
    await service.sendMessage({ id: 'user-1', name: 'User One' }, 'room-1', 'Hello');

    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('does nothing when recipients have no active tokens', async () => {
    const { ChatService, prisma, FirebaseService } = await loadChatService();

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
    prisma.devicePushToken.findMany.mockResolvedValue([]);

    const service = new ChatService();
    await service.sendMessage({ id: 'user-1', name: 'User One' }, 'room-1', 'Hello');

    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('warns when push notifications fail and uses fallback title', async () => {
    const { ChatService, prisma, FirebaseService } = await loadChatService();
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const firebaseInstance = {
      sendPushNotification: jest.fn().mockResolvedValue({ success: false, message: 'fail' }),
    };
    FirebaseService.mockImplementation(() => firebaseInstance as any);

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
    prisma.devicePushToken.findMany.mockResolvedValue([{ token: 'token-1' }] as any);

    const service = new ChatService();
    await service.sendMessage({ id: 'user-1', name: '' }, 'room-1', 'Hello');

    expect(firebaseInstance.sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'New message',
      }),
      ['token-1']
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to send chat push notification:',
      'fail'
    );

    consoleWarnSpy.mockRestore();
  });

  it('logs when pubnub publish fails', async () => {
    const { ChatService, prisma, axios } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub-key',
      PUBNUB_SUBSCRIBE_KEY: 'sub-key',
      PUBNUB_SECRET_KEY: 'secret-key',
    });
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([]);
    axios.post
      .mockResolvedValueOnce({ data: { data: { token: 'server-token' } } })
      .mockRejectedValueOnce(new Error('pubnub down'));

    const service = new ChatService();
    await service.sendMessage({ id: 'user-1', name: 'User One' }, 'room-1', 'Hello');

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      'Failed to publish chat message to PubNub:',
      expect.any(String)
    );

    consoleWarnSpy.mockRestore();
  });

  it('publishes to pubnub and sends push notifications when configured', async () => {
    const { ChatService, prisma, axios, FirebaseService } = await loadChatService({
      CHAT_PROVIDER: 'pubnub',
      PUBNUB_PUBLISH_KEY: 'pub-key',
      PUBNUB_SUBSCRIBE_KEY: 'sub-key',
      PUBNUB_SECRET_KEY: 'secret-key',
    });

    const firebaseInstance = {
      sendPushNotification: jest.fn().mockResolvedValue({ success: true }),
    };
    FirebaseService.mockImplementation(() => firebaseInstance as any);

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
    prisma.devicePushToken.findMany.mockResolvedValue([{ token: 'token-1' }] as any);
    axios.post
      .mockResolvedValueOnce({ data: { data: { token: 'server-token' } } })
      .mockResolvedValueOnce({ data: {} });

    const service = new ChatService();
    const result = await service.sendMessage(
      { id: 'user-1', name: 'User One' },
      'room-1',
      'Hello'
    );

    expect(result.id).toBe('message-1');
    expect(axios.post).toHaveBeenLastCalledWith(
      'https://ps.pndsn.com/publish/pub-key/sub-key/0/room.room-1/0?auth=server-token&uuid=chat-service',
      expect.objectContaining({
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
      }),
      expect.objectContaining({ timeout: 5000 })
    );
    expect(firebaseInstance.sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'User One',
        body: 'Hello',
        data: expect.objectContaining({
          type: 'chat',
          roomId: 'room-1',
          messageId: 'message-1',
          senderId: 'user-1',
        }),
      }),
      ['token-1']
    );
  });

  it('does not publish to pubnub when provider is simple', async () => {
    const { ChatService, prisma, axios, FirebaseService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
    });

    const firebaseInstance = {
      sendPushNotification: jest.fn().mockResolvedValue({ success: true }),
    };
    FirebaseService.mockImplementation(() => firebaseInstance as any);

    prisma.chatRoomParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.$transaction.mockResolvedValue([
      {
        id: 'message-1',
        roomId: 'room-1',
        senderId: 'user-1',
        content: 'Hello',
        isRead: false,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
      null,
    ]);
    prisma.chatRoomParticipant.findMany.mockResolvedValue([{ userId: 'user-2' }] as any);
    prisma.devicePushToken.findMany.mockResolvedValue([{ token: 'token-1' }] as any);

    const service = new ChatService();
    await service.sendMessage({ id: 'user-1', name: 'User One' }, 'room-1', 'Hello');

    expect(axios.post).not.toHaveBeenCalled();
    expect(firebaseInstance.sendPushNotification).toHaveBeenCalled();
  });

  it('throws from PubNub token grant when called without all signing keys', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      PUBNUB_PUBLISH_KEY: '',
      PUBNUB_SUBSCRIBE_KEY: '',
      PUBNUB_SECRET_KEY: '',
    });

    const service = new ChatService();

    await expect((service as any).grantPubNubToken('user-1', ['room.room-1'], 1))
      .rejects.toThrow('PubNub PAM is not configured');
  });

  it('throws from PubNub signing when called without signing keys', async () => {
    const { ChatService } = await loadChatService({
      CHAT_PROVIDER: 'simple',
      PUBNUB_PUBLISH_KEY: '',
      PUBNUB_SECRET_KEY: '',
    });

    const service = new ChatService();

    expect(() => (service as any).buildSignedPubNubQuery(
      'POST',
      '/v3/pam/sub/grant',
      { timestamp: 1, uuid: 'user-1' },
      '{}',
    )).toThrow('PubNub signing is not configured');
  });
});
