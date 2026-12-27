import { findPushRecipients } from './pushTokenService';
import { logger } from '../lib/logger';
import { AccessToken } from 'livekit-server-sdk';
import crypto from 'crypto';
import { Prisma, type CallStatus } from '../lib/prisma';
import prisma from '../lib/database';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors';
import { FirebaseService } from './firebaseService';
import { ringCutoff, ringExpiresAt } from './callDeadline';
import { VoipPushService } from './voipPushService';

type CallProvider = 'livekit' | 'none';

const DEFAULT_CALL_POLL_INTERVAL_MS = 5000;

const parseBool = (value: string | undefined, defaultValue: boolean) => {
  if (value === undefined) return defaultValue;
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase());
};

type CallSettings = {
  pollIntervalMs: number;
  livekitUrl?: string;
  livekitApiKey?: string;
  livekitApiSecret?: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  callsEnabled: boolean;
  provider: CallProvider;
};

const getCallSettings = (): CallSettings => {
  const rawPollInterval = Number.parseInt(process.env.CALLS_POLL_INTERVAL_MS || '', 10);
  const pollIntervalMs = Number.isFinite(rawPollInterval) && rawPollInterval > 0
    ? rawPollInterval
    : DEFAULT_CALL_POLL_INTERVAL_MS;

  const livekitUrl = process.env.LIVEKIT_URL;
  const livekitApiKey = process.env.LIVEKIT_API_KEY;
  const livekitApiSecret = process.env.LIVEKIT_API_SECRET;

  const callsEnabledEnv = process.env.CALLS_ENABLED;
  const audioEnabled = parseBool(process.env.CALLS_ENABLE_AUDIO, true);
  const videoEnabled = parseBool(process.env.CALLS_ENABLE_VIDEO, true);

  const isLiveKitConfigured = Boolean(livekitUrl && livekitApiKey && livekitApiSecret);
  const callsCapabilitiesEnabled = audioEnabled || videoEnabled;
  const callsEnabled = isLiveKitConfigured
    && callsCapabilitiesEnabled
    && (callsEnabledEnv === undefined || parseBool(callsEnabledEnv, false));

  return {
    pollIntervalMs,
    livekitUrl,
    livekitApiKey,
    livekitApiSecret,
    audioEnabled,
    videoEnabled,
    callsEnabled,
    provider: callsEnabled ? 'livekit' : 'none',
  };
};

const buildRoomName = (callId: string) => `call-${callId}`;

type CallDbClient = Pick<typeof prisma, 'callSession' | 'callParticipant'>;

const callInclude = {
  createdBy: { select: { id: true, name: true, profilePhotoUrl: true } },
  participants: {
    include: { user: { select: { id: true, name: true, profilePhotoUrl: true } } },
  },
} satisfies Prisma.CallSessionInclude;

type CallWithPeople = Prisma.CallSessionGetPayload<{ include: typeof callInclude }>;

const serializeCall = (call: CallWithPeople) => ({
  id: call.id,
  roomName: call.roomName,
  status: call.status,
  isVideo: call.isVideo,
  createdAt: call.createdAt.toISOString(),
  ...(call.status === 'RINGING' && { ringExpiresAt: ringExpiresAt(call.createdAt) }),
  updatedAt: call.updatedAt.toISOString(),
  startedAt: call.startedAt ? call.startedAt.toISOString() : null,
  endedAt: call.endedAt ? call.endedAt.toISOString() : null,
  createdById: call.createdById,
  caller: call.createdBy
    ? {
        id: call.createdBy.id,
        name: call.createdBy.name,
        profilePhotoUrl: call.createdBy.profilePhotoUrl,
      }
    : null,
  participants: call.participants.map((participant) => ({
    id: participant.id,
    userId: participant.userId,
    status: participant.status,
    joinedAt: participant.joinedAt ? participant.joinedAt.toISOString() : null,
    leftAt: participant.leftAt ? participant.leftAt.toISOString() : null,
    user: participant.user
      ? {
          id: participant.user.id,
          name: participant.user.name,
          profilePhotoUrl: participant.user.profilePhotoUrl,
        }
      : null,
  })),
});

/** A call that is ringing or running. Every other status is final. */
const OPEN_CALL_STATUSES: CallStatus[] = ['RINGING', 'ACTIVE'];
const isOpen = (status: CallStatus): boolean => OPEN_CALL_STATUSES.includes(status);

async function loadCall(client: CallDbClient, callId: string) {
  const call = await client.callSession.findUnique({
    where: { id: callId },
    include: callInclude,
  });

  if (!call) {
    throw new NotFoundError('Call not found');
  }

  return call;
}

type CallPush = {
  label: string;
  voip: Record<string, unknown>;
  android: { title: string; body: string; data: Record<string, string> };
};

export class CallService {
  getConfig() {
    const settings = getCallSettings();
    return {
      enabled: settings.callsEnabled,
      provider: settings.provider,
      pollIntervalMs: settings.pollIntervalMs,
      supportsAudio: settings.audioEnabled,
      supportsVideo: settings.videoEnabled,
      livekit: settings.callsEnabled && settings.livekitUrl ? { url: settings.livekitUrl } : null,
    };
  }

  private assertCallsEnabled(settings: CallSettings) {
    if (!settings.callsEnabled || !settings.livekitUrl || !settings.livekitApiKey || !settings.livekitApiSecret) {
      throw new BadRequestError('Calls are not configured');
    }
  }

  private assertCallTypeAllowed(isVideo: boolean, settings: CallSettings) {
    if (!settings.audioEnabled && !settings.videoEnabled) {
      throw new BadRequestError('Calls are disabled');
    }
    if (isVideo && !settings.videoEnabled) {
      throw new BadRequestError('Video calls are disabled');
    }
    if (!isVideo && !settings.audioEnabled) {
      throw new BadRequestError('Audio calls are disabled');
    }
  }

  private async buildToken(
    roomName: string,
    user: { id: string; name: string },
    settings: CallSettings,
  ): Promise<string> {
    this.assertCallsEnabled(settings);
    const at = new AccessToken(settings.livekitApiKey!, settings.livekitApiSecret!, {
      identity: user.id,
      name: user.name,
      ttl: 60 * 60,
    });

    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    return await at.toJwt();
  }

  private async ensureParticipant(userId: string, callId: string) {
    const participant = await prisma.callParticipant.findFirst({
      where: { callId, userId },
      select: { id: true },
    });

    if (!participant) {
      const callExists = await prisma.callSession.findUnique({
        where: { id: callId },
        select: { id: true },
      });

      if (!callExists) {
        throw new NotFoundError('Call not found');
      }

      throw new ForbiddenError('You are not a participant of this call');
    }
  }

  private async findBusyCall(client: CallDbClient, userId: string, excludeCallId?: string) {
    return client.callSession.findFirst({
      where: {
        OR: [{ status: 'ACTIVE' }, { status: 'RINGING', createdAt: { gt: ringCutoff() } }],
        ...(excludeCallId ? { id: { not: excludeCallId } } : {}),
        participants: {
          some: {
            userId,
            status: { in: ['INVITED', 'ACCEPTED'] },
          },
        },
      },
      select: { id: true },
    });
  }

  async isUserBusy(userId: string, excludeCallId?: string) {
    const busyCall = await this.findBusyCall(prisma, userId, excludeCallId);

    return Boolean(busyCall);
  }

  async createCall(
    caller: { id: string; name: string; profilePhotoUrl?: string | null },
    participantId: string,
    isVideo: boolean
  ) {
    const settings = getCallSettings();
    this.assertCallsEnabled(settings);
    this.assertCallTypeAllowed(isVideo, settings);

    if (caller.id === participantId) {
      throw new BadRequestError('Cannot call yourself');
    }

    const recipient = await prisma.user.findFirst({
      where: { id: participantId, isActive: true, isDeleted: false },
      select: { id: true, name: true, profilePhotoUrl: true },
    });

    if (!recipient) {
      throw new NotFoundError('Recipient not found');
    }

    let call;
    try {
      call = await prisma.$transaction(
        async (tx) => {
          await this.assertUserNotBusy(tx, caller.id);
          await this.assertUserNotBusy(tx, recipient.id);

          const callId = crypto.randomUUID();
          return tx.callSession.create({
            data: {
              id: callId,
              roomName: buildRoomName(callId),
              createdById: caller.id,
              isVideo,
              participants: {
                create: [
                  { userId: caller.id, status: 'ACCEPTED' },
                  { userId: recipient.id, status: 'INVITED' },
                ],
              },
            },
            include: callInclude,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictError('User is busy');
      }
      throw error;
    }

    await this.sendIncomingCallPush(recipient.id, call, caller);

    logger.info('Calls.create', {
      callId: call.id,
      callerId: caller.id,
      recipientId: recipient.id,
      isVideo,
    });

    return {
      ...serializeCall(call),
      token: await this.buildToken(call.roomName, caller, settings),
      livekitUrl: settings.livekitUrl,
    };
  }

  private async assertUserNotBusy(client: CallDbClient, userId: string, excludeCallId?: string) {
    const busyCall = await this.findBusyCall(client, userId, excludeCallId);
    if (busyCall) {
      throw new ConflictError('User is busy');
    }
  }

  async getIncomingCalls(userId: string) {
    this.assertCallsEnabled(getCallSettings());
    const calls = await prisma.callSession.findMany({
      where: {
        status: 'RINGING',
        createdAt: { gt: ringCutoff() },
        participants: {
          some: {
            userId,
            status: 'INVITED',
          },
        },
      },
      include: callInclude,
      orderBy: { createdAt: 'desc' },
    });

    return calls.map(serializeCall);
  }

  async getCall(userId: string, callId: string) {
    this.assertCallsEnabled(getCallSettings());
    await this.ensureParticipant(userId, callId);

    const call = await loadCall(prisma, callId);

    return serializeCall(call);
  }

  async acceptCall(user: { id: string; name: string }, callId: string) {
    const settings = getCallSettings();
    this.assertCallsEnabled(settings);
    await this.ensureParticipant(user.id, callId);
    await this.assertUserNotBusy(prisma, user.id, callId);

    const now = new Date();
    const updatedCall = await prisma.$transaction(async (tx) => {
      const call = await loadCall(tx, callId);

      if (!isOpen(call.status)) {
        throw new BadRequestError('Call is no longer active');
      }

      if (call.status === 'RINGING') {
        const updateResult = await tx.callSession.updateMany({
          where: { id: callId, status: 'RINGING', createdAt: { gt: ringCutoff(now.getTime()) } },
          data: {
            status: 'ACTIVE',
            startedAt: now,
          },
        });

        if (updateResult.count === 0) {
          const latest = await loadCall(tx, callId);

          if (latest.status !== 'ACTIVE') {
            throw new BadRequestError('Call is no longer active');
          }
        }
      }

      await tx.callParticipant.updateMany({
        where: {
          callId,
          userId: user.id,
          call: { status: { in: OPEN_CALL_STATUSES } },
        },
        data: { status: 'ACCEPTED', joinedAt: now },
      });

      const refreshed = await loadCall(tx, callId);

      if (refreshed.status !== 'ACTIVE') throw new BadRequestError('Call is no longer active');
      return refreshed;
    });

    logger.info('Calls.accept', { callId, userId: user.id });

    return {
      ...serializeCall(updatedCall),
      token: await this.buildToken(updatedCall.roomName, user, settings),
      livekitUrl: settings.livekitUrl,
    };
  }

  async declineCall(userId: string, callId: string) {
    this.assertCallsEnabled(getCallSettings());
    await this.ensureParticipant(userId, callId);

    const now = new Date();
    const updatedCall = await prisma.$transaction(async (tx) => {
      const call = await tx.callSession.findUnique({
        where: { id: callId },
        select: { status: true, createdById: true },
      });

      if (!call) {
        throw new NotFoundError('Call not found');
      }

      const participant = await tx.callParticipant.findFirst({
        where: { callId, userId },
        select: { status: true },
      });

      if (!participant) {
        throw new ForbiddenError('You are not a participant of this call');
      }

      if (participant.status !== 'INVITED' || call.createdById === userId) {
        throw new BadRequestError('Only invited participants can decline calls');
      }

      if (call.status !== 'RINGING') {
        throw new BadRequestError('Call is no longer ringing');
      }

      const updateResult = await tx.callSession.updateMany({
        where: { id: callId, status: 'RINGING' },
        data: {
          status: 'DECLINED',
          endedAt: now,
        },
      });

      if (updateResult.count === 0) {
        throw new BadRequestError('Call is no longer ringing');
      }

      await tx.callParticipant.updateMany({
        where: { callId, userId },
        data: { status: 'DECLINED', leftAt: now },
      });

      await tx.callParticipant.updateMany({
        where: {
          callId,
          status: 'ACCEPTED',
        },
        data: { status: 'LEFT', leftAt: now },
      });

      const refreshed = await loadCall(tx, callId);

      return refreshed;
    });

    await this.notifyCallEnded(callId, userId);

    logger.info('Calls.decline', { callId, userId });

    return serializeCall(updatedCall);
  }

  async missCall(userId: string, callId: string) {
    this.assertCallsEnabled(getCallSettings());
    await this.ensureParticipant(userId, callId);

    const now = new Date();
    const { updatedCall, didUpdate } = await prisma.$transaction(async (tx) => {
      const call = await tx.callSession.findUnique({
        where: { id: callId },
        select: { status: true, createdById: true },
      });

      if (!call) {
        throw new NotFoundError('Call not found');
      }

      const participant = await tx.callParticipant.findFirst({
        where: { callId, userId },
        select: { status: true },
      });

      if (!participant) {
        throw new ForbiddenError('You are not a participant of this call');
      }

      if (participant.status !== 'INVITED' || call.createdById === userId) {
        throw new BadRequestError('Only invited participants can mark calls as missed');
      }

      if (call.status !== 'RINGING') {
        const existingCall = await loadCall(tx, callId);

        return { updatedCall: existingCall, didUpdate: false };
      }

      const updateResult = await tx.callSession.updateMany({
        where: { id: callId, status: 'RINGING' },
        data: {
          status: 'MISSED',
          endedAt: now,
        },
      });

      if (updateResult.count === 0) {
        const existingCall = await loadCall(tx, callId);

        return { updatedCall: existingCall, didUpdate: false };
      }

      await tx.callParticipant.updateMany({
        where: {
          callId,
          status: 'INVITED',
        },
        data: {
          status: 'MISSED',
          leftAt: now,
        },
      });

      await tx.callParticipant.updateMany({
        where: {
          callId,
          status: 'ACCEPTED',
        },
        data: {
          status: 'LEFT',
          leftAt: now,
        },
      });

      const refreshed = await loadCall(tx, callId);

      return { updatedCall: refreshed, didUpdate: true };
    });

    if (didUpdate) {
      await this.notifyCallEnded(callId, userId);
    }

    logger.info('Calls.missed', { callId, userId });

    return serializeCall(updatedCall);
  }

  async endCall(userId: string, callId: string) {
    this.assertCallsEnabled(getCallSettings());
    await this.ensureParticipant(userId, callId);

    const now = new Date();
    const { updatedCall, didUpdate } = await prisma.$transaction(async (tx) => {
      const call = await tx.callSession.findUnique({
        where: { id: callId },
        select: { status: true, createdById: true },
      });

      if (!call) {
        throw new NotFoundError('Call not found');
      }

      if (!isOpen(call.status)) {
        const existingCall = await loadCall(tx, callId);

        return { updatedCall: existingCall, didUpdate: false };
      }

      const isCaller = call.createdById === userId;
      const status = call.status === 'RINGING' && isCaller ? 'CANCELED' : 'ENDED';

      const updateResult = await tx.callSession.updateMany({
        where: { id: callId, status: call.status },
        data: {
          status,
          endedAt: now,
        },
      });

      if (updateResult.count === 0) {
        const existingCall = await loadCall(tx, callId);

        return { updatedCall: existingCall, didUpdate: false };
      }

      await tx.callParticipant.updateMany({
        where: {
          callId,
          status: { in: ['ACCEPTED', 'INVITED'] },
        },
        data: {
          status: 'LEFT',
          leftAt: now,
        },
      });

      const refreshed = await loadCall(tx, callId);

      return { updatedCall: refreshed, didUpdate: true };
    });

    if (didUpdate) {
      await this.notifyCallEnded(callId, userId);
    }

    logger.info('Calls.end', { callId, userId, status: updatedCall.status });

    return serializeCall(updatedCall);
  }

  async notifyCallEnded(callId: string, excludeUserId?: string) {
    const call = await prisma.callSession.findUnique({
      where: { id: callId },
      include: callInclude,
    });

    if (!call) {
      return;
    }

    await this.sendCallEndedPush(call, excludeUserId);
  }

  async handleLiveKitWebhook(event: any) {
    const eventType = event?.event as string | undefined;
    const roomName = event?.room?.name as string | undefined;
    const participantIdentity = event?.participant?.identity as string | undefined;

    if (!eventType || !roomName) {
      return;
    }

    const call = await prisma.callSession.findUnique({
      where: { roomName },
      select: { id: true, status: true },
    });

    if (!call) {
      return;
    }

    if (eventType === 'participant_joined') {
      await this.handleParticipantJoined(call, participantIdentity);
    } else if (eventType === 'participant_left') {
      await this.handleParticipantLeft(call, participantIdentity);
    } else if (eventType === 'room_finished') {
      await this.finishCall(call);
    } else {
      return;
    }

    logger.info(`Calls.webhook.${eventType}`, { callId: call.id, participantIdentity });
  }

  private async handleParticipantJoined(
    call: { id: string; status: CallStatus },
    participantIdentity: string | undefined,
  ): Promise<void> {
    // Events can arrive late, and a token outlives the call: neither may reopen it.
    if (!isOpen(call.status)) {
      return;
    }

    const now = new Date();
    if (participantIdentity) {
      await prisma.callParticipant.updateMany({
        where: {
          callId: call.id,
          userId: participantIdentity,
          call: { OR: [{ status: 'ACTIVE' }, { status: 'RINGING', createdAt: { gt: ringCutoff(now.getTime()) } }] },
        },
        data: { status: 'ACCEPTED', joinedAt: now },
      });
    }

    if (call.status === 'RINGING' && await this.countPresent(call.id) >= 2) {
      await prisma.callSession.updateMany({
        where: { id: call.id, status: 'RINGING', createdAt: { gt: ringCutoff(now.getTime()) } },
        data: { status: 'ACTIVE', startedAt: now },
      });
    }
  }

  private async handleParticipantLeft(
    call: { id: string; status: CallStatus },
    participantIdentity: string | undefined,
  ): Promise<void> {
    if (participantIdentity) {
      await prisma.callParticipant.updateMany({
        where: { callId: call.id, userId: participantIdentity },
        data: { status: 'LEFT', leftAt: new Date() },
      });
    }

    // For 1:1 calls, end immediately when either participant leaves.
    if (await this.countPresent(call.id) < 2 && isOpen(call.status)) {
      await this.finishCall(call);
    }
  }

  private countPresent(callId: string): Promise<number> {
    return prisma.callParticipant.count({
      where: { callId, status: 'ACCEPTED', leftAt: null },
    });
  }

  /** Ends the call once, however many events and requests try to, and tells the participants. */
  private async finishCall(call: { id: string; status: CallStatus }): Promise<void> {
    const now = new Date();
    const didEnd = await prisma.$transaction(async (tx) => {
      const ended = isOpen(call.status)
        ? await tx.callSession.updateMany({
            where: { id: call.id, status: { in: OPEN_CALL_STATUSES } },
            data: { status: 'ENDED', endedAt: now },
          })
        : { count: 0 };
      await tx.callParticipant.updateMany({
        where: { callId: call.id, leftAt: null },
        data: { status: 'LEFT', leftAt: now },
      });
      return ended.count === 1;
    });

    if (didEnd) {
      await this.notifyCallEnded(call.id);
    }
  }

  private async sendIncomingCallPush(
    recipientId: string,
    call: CallWithPeople,
    caller: { id: string; name: string; profilePhotoUrl?: string | null },
  ): Promise<void> {
    const data = {
      type: 'call',
      callId: call.id,
      roomName: call.roomName,
      callerId: caller.id,
      callerName: caller.name,
      callerAvatar: caller.profilePhotoUrl || '',
      isVideo: call.isVideo ? 'true' : 'false',
      ringExpiresAt: String(ringExpiresAt(call.createdAt)),
    };

    await this.pushToDevices([recipientId], {
      label: 'call',
      voip: this.buildVoipPayload(call, caller.name || 'Incoming call', data),
      android: {
        title: caller.name || 'Incoming call',
        body: call.isVideo ? 'Incoming video call' : 'Incoming audio call',
        data,
      },
    });
  }

  private async sendCallEndedPush(call: CallWithPeople, excludeUserId?: string): Promise<void> {
    const recipientIds = call.participants
      .map((participant) => participant.userId)
      .filter((id) => id !== excludeUserId);
    if (recipientIds.length === 0) {
      return;
    }

    const data = { type: 'call_end', callId: call.id, status: call.status };
    await this.pushToDevices(recipientIds, {
      label: 'call end',
      voip: this.buildVoipPayload(call, call.createdBy?.name || 'Call ended', data),
      android: { title: 'Call ended', body: 'The call has ended.', data },
    });
  }

  private buildVoipPayload(
    call: CallWithPeople,
    callerName: string,
    extra: Record<string, string>,
  ): Record<string, unknown> {
    return {
      id: call.id,
      nameCaller: callerName,
      handle: callerName,
      type: call.isVideo ? 1 : 0,
      extra,
      ios: { supportsVideo: call.isVideo },
    };
  }

  /** iPhones ring through Apple VoIP push only; Android phones through Firebase. */
  private async pushToDevices(userIds: string[], push: CallPush): Promise<void> {
    const devices = await findPushRecipients(userIds);
    const tokensOf = (deviceType: string, pushType: string) => devices
      .filter((device) => device.deviceType === deviceType && device.pushType === pushType)
      .map((device) => device.token);
    const terminal = push.android.data.type === 'call_end';
    const iosTokens = devices
      .filter((device) => device.deviceType === 'IOS' && device.pushType === 'APNS_VOIP'
        && (!terminal || !device.pollsCallStatus))
      .map((device) => device.token);
    const androidTokens = tokensOf('ANDROID', 'FCM');

    // At the same time: a slow Apple server must not delay the Android phones.
    await Promise.all([
      iosTokens.length > 0 && new VoipPushService()
        .sendVoipNotification(push.voip, iosTokens, terminal ? undefined : 0)
        .then((result) => this.warnIfNotSent(`APNS VoIP ${push.label} push`, result)),
      androidTokens.length > 0 && new FirebaseService()
        .sendPushNotification(push.android, androidTokens)
        .then((result) => this.warnIfNotSent(`${push.label} push notification`, result)),
    ]);
  }

  private warnIfNotSent(what: string, result: { success: boolean; message?: string }): void {
    if (!result.success) {
      logger.warn(`Failed to send ${what}:`, result.message);
    }
  }
}
