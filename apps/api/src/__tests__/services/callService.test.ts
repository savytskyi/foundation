import { jest } from '@jest/globals';
jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomUUID: jest.fn(() => 'call-123'),
}));

jest.mock('livekit-server-sdk', () => ({
  AccessToken: jest.fn().mockImplementation(() => ({
    addGrant: jest.fn(),
    toJwt: jest.fn(() => 'token-123'),
  })),
}));

jest.mock('../../services/firebaseService', () => ({
  FirebaseService: jest.fn().mockImplementation(() => ({
    sendPushNotification: jest.fn().mockResolvedValue({
      success: true,
      successCount: 1,
      failureCount: 0,
    }),
  })),
}));

jest.mock('../../services/voipPushService', () => ({
  VoipPushService: jest.fn().mockImplementation(() => ({
    sendVoipNotification: jest.fn().mockResolvedValue({
      success: true,
      successCount: 1,
      failureCount: 0,
    }),
  })),
}));

jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: {
    callSession: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    callParticipant: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
    },
    devicePushToken: {
      findMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const originalEnv = { ...process.env };

const loadCallService = async (envOverrides: Record<string, string | undefined> = {}) => {
  process.env = { ...originalEnv };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  jest.resetModules();

  const [{ CallService }, prismaModule, firebaseModule, voipModule] = await Promise.all([
    import('../../services/callService'),
    import('../../lib/database'),
    import('../../services/firebaseService'),
    import('../../services/voipPushService'),
  ]);

  const prisma = prismaModule.default as jest.Mocked<typeof prismaModule.default>;
  prisma.$transaction.mockImplementation(async (callback: any) => {
    if (typeof callback === 'function') {
      return callback(prisma);
    }
    return [];
  });

  return {
    CallService,
    prisma,
    FirebaseService: firebaseModule.FirebaseService as jest.MockedClass<
      typeof firebaseModule.FirebaseService
    >,
    VoipPushService: voipModule.VoipPushService as jest.MockedClass<
      typeof voipModule.VoipPushService
    >,
  };
};

const baseDate = new Date('2024-01-01T00:00:00.000Z');
const buildCall = (overrides: Record<string, any> = {}) => ({
  id: 'call-1',
  roomName: 'call-call-1',
  status: 'RINGING',
  isVideo: true,
  createdAt: baseDate,
  updatedAt: new Date(baseDate.getTime() + 1000),
  startedAt: null,
  endedAt: null,
  createdById: 'user-1',
  createdBy: { id: 'user-1', name: 'User One', profilePhotoUrl: null },
  participants: [
    {
      id: 'participant-1',
      userId: 'user-1',
      status: 'ACCEPTED',
      joinedAt: null,
      leftAt: null,
      user: { id: 'user-1', name: 'User One', profilePhotoUrl: null },
    },
    {
      id: 'participant-2',
      userId: 'user-2',
      status: 'INVITED',
      joinedAt: null,
      leftAt: null,
      user: { id: 'user-2', name: 'User Two', profilePhotoUrl: null },
    },
  ],
  ...overrides,
});

describe('CallService', () => {
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.clearAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  it('returns disabled config when LiveKit is not configured', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: undefined,
      LIVEKIT_API_KEY: undefined,
      LIVEKIT_API_SECRET: undefined,
    });

    const service = new CallService();
    const config = service.getConfig();

    expect(config.enabled).toBe(false);
    expect(config.provider).toBe('none');
    expect(config.livekit).toBeNull();
  });

  it('returns disabled config when audio and video are disabled', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_ENABLE_AUDIO: 'false',
      CALLS_ENABLE_VIDEO: 'false',
    });

    const service = new CallService();
    const config = service.getConfig();

    expect(config.enabled).toBe(false);
    expect(config.supportsAudio).toBe(false);
    expect(config.supportsVideo).toBe(false);
  });

  it('throws when calls are disabled for all call types', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_ENABLE_AUDIO: 'false',
      CALLS_ENABLE_VIDEO: 'false',
    });

    const service = new CallService();

    expect(() =>
      (service as any).assertCallTypeAllowed(true, {
        audioEnabled: false,
        videoEnabled: false,
      })
    ).toThrow('Calls are disabled');
  });

  it('returns enabled config when LiveKit is configured', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    const service = new CallService();
    const config = service.getConfig();

    expect(config.enabled).toBe(true);
    expect(config.provider).toBe('livekit');
    expect(config.livekit?.url).toBe('https://livekit.example');
  });

  it('uses configured call poll interval when valid', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_POLL_INTERVAL_MS: '7000',
    });

    const service = new CallService();
    const config = service.getConfig();

    expect(config.pollIntervalMs).toBe(7000);
  });

  it('throws when calls are disabled by config', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_ENABLED: 'false',
    });

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true)
    ).rejects.toThrow('Calls are not configured');
  });

  it('throws when video calls are disabled', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_ENABLE_VIDEO: 'false',
    });

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true)
    ).rejects.toThrow('Video calls are disabled');
  });

  it('throws when audio calls are disabled', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      CALLS_ENABLE_AUDIO: 'false',
    });

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', false)
    ).rejects.toThrow('Audio calls are disabled');
  });

  it('throws when calling yourself', async () => {
    const { CallService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-1', true)
    ).rejects.toThrow('Cannot call yourself');
  });

  it('throws when recipient is not found', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue(null);

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true)
    ).rejects.toThrow('Recipient not found');
  });

  it('throws when caller is busy creating a call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue({ id: 'busy-call' } as any);

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true)
    ).rejects.toThrow('User is busy');
  });

  it('throws when recipient is busy creating a call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ id: 'busy-call' } as any);

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', false)
    ).rejects.toThrow('User is busy');
  });

  it('throws busy when createCall hits a transaction conflict', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });
    const { Prisma } = await import('../../lib/prisma');

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Conflict', {
        code: 'P2034',
        clientVersion: 'test',
      })
    );

    const service = new CallService();

    await expect(
      service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true)
    ).rejects.toThrow('User is busy');
  });

  it('creates a call and returns token when successful', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    const createdCall = buildCall({ id: 'call-123', roomName: 'call-call-123' });
    prisma.callSession.create.mockResolvedValue(createdCall as any);
    prisma.devicePushToken.findMany.mockResolvedValue([]);

    const service = new CallService();
    const result = await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true);

    expect(prisma.callSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: 'call-123',
          roomName: 'call-call-123',
        }),
      })
    );
    expect(result.id).toBe('call-123');
    expect(result.token).toBe('token-123');
    expect(result.livekitUrl).toBe('https://test.livekit.io');
  });

  it('sends VoIP push when APNS tokens exist', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true);

    expect(VoipPushService).toHaveBeenCalledTimes(1);
    const voipInstance = (VoipPushService as jest.Mock).mock.results[0]?.value;
    expect(voipInstance.sendVoipNotification).toHaveBeenCalled();
    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('does not fall back to FCM for iOS when APNS delivery fails', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    (VoipPushService as jest.Mock).mockImplementationOnce(() => ({
      sendVoipNotification: jest.fn().mockResolvedValue({
        success: true,
        successCount: 0,
        failureCount: 1,
      }),
    }));

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true);

    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('falls back to default caller name for APNS audio calls', async () => {
    const { CallService, prisma, VoipPushService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123', isVideo: false }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
    ] as any);

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: '' }, 'user-2', false);

    const voipInstance = (VoipPushService as jest.Mock).mock.results[0]?.value;
    const payload = voipInstance.sendVoipNotification.mock.calls[0][0];

    expect(payload.nameCaller).toBe('Incoming call');
    expect(payload.handle).toBe('Incoming call');
    expect(payload.type).toBe(0);
    expect(payload.extra.isVideo).toBe('false');
  });

  it('sends FCM push when Android tokens exist and no APNS tokens exist', async () => {
    const { CallService, prisma, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', false);

    expect(FirebaseService).toHaveBeenCalledTimes(1);
    const firebaseInstance = (FirebaseService as jest.Mock).mock.results[0]?.value;
    expect(firebaseInstance.sendPushNotification).toHaveBeenCalled();
  });

  it('skips FCM push when only iOS FCM tokens exist', async () => {
    const { CallService, prisma, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', false);

    expect(FirebaseService).not.toHaveBeenCalled();
  });
  it('falls back to default caller name for FCM audio calls', async () => {
    const { CallService, prisma, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123', isVideo: false }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: '' }, 'user-2', false);

    const firebaseInstance = (FirebaseService as jest.Mock).mock.results[0]?.value;
    const payload = firebaseInstance.sendPushNotification.mock.calls[0][0];

    expect(payload.title).toBe('Incoming call');
    expect(payload.body).toBe('Incoming audio call');
    expect(payload.data.isVideo).toBe('false');
  });

  it('logs warnings when push delivery fails', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.user.findFirst.mockResolvedValue({ id: 'user-2', name: 'User Two' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.create.mockResolvedValue(buildCall({ id: 'call-123' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
    ] as any);

    (VoipPushService as jest.Mock).mockImplementationOnce(() => ({
      sendVoipNotification: jest.fn().mockResolvedValue({ success: false, message: 'fail' }),
    }));
    (FirebaseService as jest.Mock).mockImplementationOnce(() => ({
      sendPushNotification: jest.fn().mockResolvedValue({ success: false, message: 'fail' }),
    }));

    const service = new CallService();
    await service.createCall({ id: 'user-1', name: 'User One' }, 'user-2', true);

    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it('only sends terminal VoIP pushes to registrations using legacy signaling', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });
    prisma.callSession.findUnique.mockResolvedValue(buildCall({ id: 'call-1', status: 'CANCELED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'polling-voip', deviceType: 'IOS', pushType: 'APNS_VOIP', pollsCallStatus: true },
      { token: 'legacy-voip', deviceType: 'IOS', pushType: 'APNS_VOIP', pollsCallStatus: false },
      { token: 'android', deviceType: 'ANDROID', pushType: 'FCM', pollsCallStatus: false },
    ] as any);

    await new CallService().notifyCallEnded('call-1');
    const apns = (VoipPushService as jest.Mock).mock.results[0]?.value;
    const firebase = (FirebaseService as jest.Mock).mock.results[0]?.value;
    expect(apns.sendVoipNotification).toHaveBeenCalledWith(
      expect.objectContaining({ extra: expect.objectContaining({ type: 'call_end' }) }),
      ['legacy-voip'], undefined,
    );
    expect(firebase.sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'call_end' }) }), ['android'],
    );
  });

  it('lists incoming calls for a user', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findMany.mockResolvedValue([buildCall({ id: 'call-1' })] as any);

    const service = new CallService();
    const calls = await service.getIncomingCalls('user-2');

    expect(calls).toHaveLength(1);
    expect(calls[0].id).toBe('call-1');
  });

  it('throws when fetching call for non-participant', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique.mockResolvedValue(buildCall({ id: 'call-1' }) as any);

    const service = new CallService();
    await expect(service.getCall('user-3', 'call-1')).rejects.toThrow(
      'You are not a participant of this call'
    );
  });

  it('throws when call does not exist for participant check', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await expect(service.getCall('user-3', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when call record is missing after participant check', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await expect(service.getCall('user-1', 'call-1')).rejects.toThrow('Call not found');
  });

  it('returns call details for participant', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique.mockResolvedValue(buildCall({ id: 'call-1' }) as any);

    const service = new CallService();
    const result = await service.getCall('user-1', 'call-1');

    expect(result.id).toBe('call-1');
    expect(result.participants).toHaveLength(2);
  });

  it('serializes optional call fields when present or missing', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    const startedAt = new Date(baseDate.getTime() + 2000);
    const endedAt = new Date(baseDate.getTime() + 3000);

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique.mockResolvedValue({
      id: 'call-1',
      roomName: 'call-call-1',
      status: 'ENDED',
      isVideo: false,
      createdAt: baseDate,
      updatedAt: new Date(baseDate.getTime() + 1000),
      startedAt,
      endedAt,
      createdById: 'user-1',
      createdBy: null,
      participants: [
        {
          id: 'participant-1',
          userId: 'user-1',
          status: 'LEFT',
          joinedAt: startedAt,
          leftAt: endedAt,
          user: null,
        },
      ],
    } as any);

    const service = new CallService();
    const call = await service.getCall('user-1', 'call-1');

    expect(call.startedAt).toBe(startedAt.toISOString());
    expect(call.endedAt).toBe(endedAt.toISOString());
    expect(call.caller).toBeNull();
    expect(call.participants[0].joinedAt).toBe(startedAt.toISOString());
    expect(call.participants[0].leftAt).toBe(endedAt.toISOString());
    expect(call.participants[0].user).toBeNull();
  });

  it('throws when accepting while user is busy in another call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue({ id: 'busy-call' } as any);

    const service = new CallService();

    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'User is busy'
    );
  });

  it('returns busy status for users', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findFirst.mockResolvedValueOnce({ id: 'call-1' } as any);
    prisma.callSession.findFirst.mockResolvedValueOnce(null);
    prisma.callSession.findFirst.mockResolvedValueOnce({ id: 'call-2' } as any);

    const service = new CallService();

    await expect(service.isUserBusy('user-1')).resolves.toBe(true);
    await expect(service.isUserBusy('user-2')).resolves.toBe(false);
    await expect(service.isUserBusy('user-3', 'call-2')).resolves.toBe(true);
  });

  it('throws when accepting a missing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'Call not found'
    );
  });

  it('throws when accepting an inactive call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);

    const service = new CallService();
    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'Call is no longer active'
    );
  });

  it('accepts a ringing call and returns token', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'RINGING' }) as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE', startedAt: baseDate }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const result = await service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1');

    expect(result.status).toBe('ACTIVE');
    expect(result.token).toBe('token-123');
  });

  it('accepts an already active call without resetting start time', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const result = await service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1');

    expect(result.status).toBe('ACTIVE');
  });

  it('throws when accepting a ringing call that ends before the status update succeeds', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'RINGING' }) as any)
      .mockResolvedValueOnce(buildCall({ status: 'MISSED' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();

    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'Call is no longer active'
    );
  });

  it('accepts when a ringing call becomes active before the stale status update completes', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'RINGING' }) as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE', startedAt: baseDate }) as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE', startedAt: baseDate }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const result = await service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1');

    expect(result.status).toBe('ACTIVE');
    expect(result.token).toBe('token-123');
    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: {
        callId: 'call-1',
        userId: 'user-1',
        call: { status: { in: ['RINGING', 'ACTIVE'] } },
      },
      data: { status: 'ACCEPTED', joinedAt: expect.any(Date) },
    });
  });

  it('throws when accepting a ringing call that disappears after a stale update attempt', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'RINGING' }) as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();

    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'Call not found'
    );
  });

  it('throws when an accepted call cannot be reloaded after joining', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findFirst.mockResolvedValue(null);
    prisma.callSession.findUnique
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any)
      .mockResolvedValueOnce(null);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();

    await expect(service.acceptCall({ id: 'user-1', name: 'User One' }, 'call-1')).rejects.toThrow(
      'Call not found'
    );
  });

  it('throws when declining a missing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'INVITED' } as any);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when declining a non-ringing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'INVITED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'ACTIVE', createdById: 'user-1' } as any);

    const service = new CallService();
    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow('Call is no longer ringing');
  });

  it('throws when caller tries to decline a ringing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1', status: 'ACCEPTED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();
    await expect(service.declineCall('user-1', 'call-1')).rejects.toThrow(
      'Only invited participants can decline calls'
    );
  });

  it('throws when a non-invited participant tries to decline a ringing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'ACCEPTED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();
    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow(
      'Only invited participants can decline calls'
    );
  });

  it('declines a ringing call and notifies participants', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'DECLINED' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    const result = await service.declineCall('user-2', 'call-1');

    expect(result.status).toBe('DECLINED');
    expect(notifySpy).toHaveBeenCalledWith('call-1', 'user-2');
  });

  it('throws when a participant disappears while declining a call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();

    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow(
      'You are not a participant of this call'
    );
  });

  it('throws when a ringing call changes before decline can update it', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();

    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow('Call is no longer ringing');
  });

  it('throws when a declined call cannot be reloaded after status updates', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();

    await expect(service.declineCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when caller tries to mark a ringing call as missed', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1', status: 'ACCEPTED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();
    await expect(service.missCall('user-1', 'call-1')).rejects.toThrow(
      'Only invited participants can mark calls as missed'
    );
  });

  it('throws when a non-invited participant tries to mark a ringing call as missed', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'ACCEPTED' } as any);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();
    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow(
      'Only invited participants can mark calls as missed'
    );
  });

  it('marks a ringing call as missed and notifies participants', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2', status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'MISSED' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    const result = await service.missCall('user-2', 'call-1');

    expect(result.status).toBe('MISSED');
    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'call-1', status: 'RINGING' }),
      data: expect.objectContaining({ status: 'MISSED' }),
    });
    expect(notifySpy).toHaveBeenCalledWith('call-1', 'user-2');
  });

  it('throws when a call disappears while marking it missed', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2' } as any);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();

    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when a participant disappears while marking a call missed', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.findUnique.mockResolvedValue({ status: 'RINGING', createdById: 'user-1' } as any);

    const service = new CallService();

    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow(
      'You are not a participant of this call'
    );
  });

  it('returns the existing call without notifying when it is no longer ringing before miss handling', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    const result = await service.missCall('user-2', 'call-1');

    expect(result.status).toBe('ACTIVE');
    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('throws when a non-ringing call disappears during miss fallback reload', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);

    const service = new CallService();

    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('returns the existing call without notifying when a miss update loses a race', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    const result = await service.missCall('user-2', 'call-1');

    expect(result.status).toBe('ACTIVE');
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('throws when a raced miss update cannot reload the latest call state', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();

    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when a missed call cannot be reloaded after updates complete', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst
      .mockResolvedValueOnce({ id: 'participant-2' } as any)
      .mockResolvedValueOnce({ status: 'INVITED' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();

    await expect(service.missCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when ending a missing call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await expect(service.endCall('user-1', 'call-1')).rejects.toThrow('Call not found');
  });

  it('returns existing call when already ended', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ENDED', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'ENDED' }) as any);

    const service = new CallService();
    const result = await service.endCall('user-1', 'call-1');

    expect(result.status).toBe('ENDED');
  });

  it('throws when ended call record is missing', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ENDED', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);

    const service = new CallService();
    await expect(service.endCall('user-1', 'call-1')).rejects.toThrow('Call not found');
  });

  it('cancels ringing call when caller ends', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-1' } as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'RINGING', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'CANCELED' }) as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);
    const result = await service.endCall('user-1', 'call-1');

    expect(result.status).toBe('CANCELED');
    expect(notifySpy).toHaveBeenCalledWith('call-1', 'user-1');
  });

  it('ends active call when non-caller ends', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'ENDED' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);
    const result = await service.endCall('user-2', 'call-1');

    expect(result.status).toBe('ENDED');
    expect(notifySpy).toHaveBeenCalledWith('call-1', 'user-2');
  });

  it('returns the existing call without notifying when an end update loses a race', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(buildCall({ status: 'ACTIVE' }) as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    const result = await service.endCall('user-2', 'call-1');

    expect(result.status).toBe('ACTIVE');
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('throws when a raced end update cannot reload the latest call state', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);

    const service = new CallService();

    await expect(service.endCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('throws when an ended call cannot be reloaded after updates complete', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callParticipant.findFirst.mockResolvedValue({ id: 'participant-2' } as any);
    prisma.callSession.findUnique
      .mockResolvedValueOnce({ status: 'ACTIVE', createdById: 'user-1' } as any)
      .mockResolvedValueOnce(null);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();

    await expect(service.endCall('user-2', 'call-1')).rejects.toThrow('Call not found');
  });

  it('returns early when notifyCallEnded has no call record', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(prisma.devicePushToken.findMany).not.toHaveBeenCalled();
  });

  it('skips call ended push when no recipients remain', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(
      buildCall({
        participants: [
          {
            id: 'participant-1',
            userId: 'user-1',
            status: 'ACCEPTED',
            joinedAt: null,
            leftAt: null,
            user: { id: 'user-1', name: 'User One', profilePhotoUrl: null },
          },
        ],
      }) as any
    );

    const service = new CallService();
    await service.notifyCallEnded('call-1', 'user-1');

    expect(prisma.devicePushToken.findMany).not.toHaveBeenCalled();
  });

  it('sends call ended pushes for remaining participants', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(VoipPushService).toHaveBeenCalledTimes(1);
    expect(FirebaseService).toHaveBeenCalledTimes(1);
  });

  it('sends call ended push via FCM when Android tokens are present and APNS tokens are absent', async () => {
    const { CallService, prisma, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(FirebaseService).toHaveBeenCalledTimes(1);
  });

  it('sends call ended push via APNS only when FCM tokens are missing', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
    ] as any);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(VoipPushService).toHaveBeenCalledTimes(1);
    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('does not fall back to FCM for iOS when call ended APNS delivery fails', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    (VoipPushService as jest.Mock).mockImplementationOnce(() => ({
      sendVoipNotification: jest.fn().mockResolvedValue({
        success: true,
        successCount: 0,
        failureCount: 1,
      }),
    }));

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('skips call ended FCM push when only iOS FCM tokens exist', async () => {
    const { CallService, prisma, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'fcm-ios', deviceType: 'IOS', pushType: 'FCM' },
    ] as any);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(FirebaseService).not.toHaveBeenCalled();
  });

  it('falls back to default name for call ended APNS payloads', async () => {
    const { CallService, prisma, VoipPushService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
    ] as any);

    const service = new CallService();
    await (service as any).sendCallEndedPush({
      id: 'call-1',
      status: 'ENDED',
      isVideo: false,
      createdBy: null,
      participants: [{ userId: 'user-2' }],
    });

    const voipInstance = (VoipPushService as jest.Mock).mock.results[0]?.value;
    const payload = voipInstance.sendVoipNotification.mock.calls[0][0];

    expect(payload.nameCaller).toBe('Call ended');
    expect(payload.handle).toBe('Call ended');
    expect(payload.type).toBe(0);
  });

  it('returns early when no device tokens exist for call ended', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([]);

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(prisma.devicePushToken.findMany).toHaveBeenCalled();
  });

  it('logs warnings when call ended push fails', async () => {
    const { CallService, prisma, VoipPushService, FirebaseService } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(buildCall({ status: 'ENDED' }) as any);
    prisma.devicePushToken.findMany.mockResolvedValue([
      { token: 'apns-token', deviceType: 'IOS', pushType: 'APNS_VOIP' },
      { token: 'fcm-token', deviceType: 'ANDROID', pushType: 'FCM' },
    ] as any);

    (VoipPushService as jest.Mock).mockImplementationOnce(() => ({
      sendVoipNotification: jest.fn().mockResolvedValue({ success: false, message: 'fail' }),
    }));
    (FirebaseService as jest.Mock).mockImplementationOnce(() => ({
      sendPushNotification: jest.fn().mockResolvedValue({ success: false, message: 'fail' }),
    }));

    const service = new CallService();
    await service.notifyCallEnded('call-1');

    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it('ignores LiveKit webhooks without event type or room name', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    const service = new CallService();
    await service.handleLiveKitWebhook({});

    expect(prisma.callSession.findUnique).not.toHaveBeenCalled();
  });

  it('ignores LiveKit webhooks when call is not found', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue(null);

    const service = new CallService();
    await service.handleLiveKitWebhook({
      event: 'participant_joined',
      room: { name: 'call-call-1' },
    });

    expect(prisma.callParticipant.updateMany).not.toHaveBeenCalled();
  });

  it('handles participant_joined when call already active', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);

    const service = new CallService();
    await service.handleLiveKitWebhook({
      event: 'participant_joined',
      room: { name: 'call-call-1' },
      participant: {},
    });

    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
  });

  it('marks participant joined without activating call when only one participant has joined', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'RINGING' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(1);

    const service = new CallService();
    await service.handleLiveKitWebhook({
      event: 'participant_joined',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ callId: 'call-1', userId: 'user-2' }),
      data: expect.objectContaining({ status: 'ACCEPTED' }),
    });
    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
  });

  it('activates call on participant_joined when both participants have joined', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'RINGING' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(2);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    await service.handleLiveKitWebhook({
      event: 'participant_joined',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'call-1', status: 'RINGING' }),
      data: expect.objectContaining({ status: 'ACTIVE' }),
    });
  });

  it('ends calls when last participant leaves', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(0);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'participant_left',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', userId: 'user-2' },
      data: expect.objectContaining({ status: 'LEFT' }),
    });
    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', status: { in: ['RINGING', 'ACTIVE'] } },
      data: expect.objectContaining({ status: 'ENDED' }),
    });
    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', leftAt: null },
      data: expect.objectContaining({ status: 'LEFT', leftAt: expect.any(Date) }),
    });
    expect(notifySpy).toHaveBeenCalledWith('call-1');
  });

  it('ends calls when any participant leaves in a 1:1 call', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(1);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'participant_left',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', status: { in: ['RINGING', 'ACTIVE'] } },
      data: expect.objectContaining({ status: 'ENDED' }),
    });
    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', leftAt: null },
      data: expect.objectContaining({ status: 'LEFT', leftAt: expect.any(Date) }),
    });
    expect(notifySpy).toHaveBeenCalledWith('call-1');
  });

  it('does not end a participant_left webhook while enough participants remain active', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(2);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'participant_left',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('ends calls on participant_left even if still ringing', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'RINGING' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 1 } as any);
    prisma.callParticipant.count.mockResolvedValue(0);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'participant_left',
      room: { name: 'call-call-1' },
      participant: {},
    });

    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', status: { in: ['RINGING', 'ACTIVE'] } },
      data: expect.objectContaining({ status: 'ENDED' }),
    });
    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', leftAt: null },
      data: expect.objectContaining({ status: 'LEFT', leftAt: expect.any(Date) }),
    });
    expect(notifySpy).toHaveBeenCalledWith('call-1');
  });

  it('ignores unhandled LiveKit webhook events', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'room_started',
      room: { name: 'call-call-1' },
    });

    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
    expect(prisma.callParticipant.updateMany).not.toHaveBeenCalled();
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('ends and closes calls on room_finished webhook', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 1 } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'room_finished',
      room: { name: 'call-call-1' },
    });

    expect(prisma.callSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', status: { in: ['RINGING', 'ACTIVE'] } },
      data: expect.objectContaining({ status: 'ENDED' }),
    });
    expect(prisma.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', leftAt: null },
      data: expect.objectContaining({ status: 'LEFT' }),
    });
    expect(notifySpy).toHaveBeenCalledWith('call-1');
  });

  it('handles room_finished when call already ended', async () => {
    const { CallService, prisma } = await loadCallService({
      LIVEKIT_URL: 'https://test.livekit.io',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
    });

    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ENDED' } as any);
    prisma.callParticipant.updateMany.mockResolvedValue({ count: 2 } as any);

    const service = new CallService();
    const notifySpy = jest
      .spyOn(service, 'notifyCallEnded')
      .mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({
      event: 'room_finished',
      room: { name: 'call-call-1' },
    });

    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
    expect(prisma.callParticipant.updateMany).toHaveBeenCalled();
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it.each(['ENDED', 'CANCELED', 'MISSED', 'DECLINED'])('does not reopen a call that is %s when somebody joins late', async (status) => {
    const { CallService, prisma } = await loadCallService({});
    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status } as any);

    await new CallService().handleLiveKitWebhook({
      event: 'participant_joined',
      room: { name: 'call-call-1' },
      participant: { identity: 'user-2' },
    });

    expect(prisma.callParticipant.updateMany).not.toHaveBeenCalled();
    expect(prisma.callSession.updateMany).not.toHaveBeenCalled();
  });

  it('notifies nobody when another request ended the call first', async () => {
    const { CallService, prisma } = await loadCallService({});
    prisma.callSession.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACTIVE' } as any);
    prisma.callSession.updateMany.mockResolvedValue({ count: 0 } as any);
    const service = new CallService();
    const notifySpy = jest.spyOn(service, 'notifyCallEnded').mockResolvedValue(undefined);

    await service.handleLiveKitWebhook({ event: 'room_finished', room: { name: 'call-call-1' } });

    expect(notifySpy).not.toHaveBeenCalled();
  });
});
