import { findPushRecipients } from './pushTokenService';
import { logger } from '../lib/logger';
import axios from 'axios';
import crypto from 'crypto';
import prisma from '../lib/database';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors';
import { Prisma } from '../lib/prisma';
import { FirebaseService } from './firebaseService';
import { errorMessage } from '../utils/errorMessage';

type ChatProvider = 'simple' | 'pubnub';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const RAW_POLL_INTERVAL_MS = Number.parseInt(process.env.CHAT_POLL_INTERVAL_MS || '', 10);
const CHAT_POLL_INTERVAL_MS = Number.isFinite(RAW_POLL_INTERVAL_MS) && RAW_POLL_INTERVAL_MS > 0
  ? RAW_POLL_INTERVAL_MS
  : DEFAULT_POLL_INTERVAL_MS;

const CHAT_PROVIDER = (process.env.CHAT_PROVIDER || 'simple').toLowerCase();
const PUBNUB_PUBLISH_KEY = process.env.PUBNUB_PUBLISH_KEY;
const PUBNUB_SUBSCRIBE_KEY = process.env.PUBNUB_SUBSCRIBE_KEY;
const PUBNUB_SECRET_KEY = process.env.PUBNUB_SECRET_KEY;
const PUBNUB_ORIGIN = process.env.PUBNUB_ORIGIN || 'https://ps.pndsn.com';
const PUBNUB_SERVER_UUID = process.env.PUBNUB_SERVER_UUID || 'chat-service';
const CHAT_DEFAULT_RECIPIENT_ID = process.env.CHAT_DEFAULT_RECIPIENT_ID;
const PUBNUB_REQUEST_TIMEOUT_MS = 5000;
const DEFAULT_PUBNUB_TOKEN_TTL_MINUTES = 60;
const RAW_PUBNUB_TOKEN_TTL_MINUTES = Number.parseInt(
  process.env.CHAT_PUBNUB_TOKEN_TTL_MINUTES || '',
  10
);
const PUBNUB_TOKEN_TTL_MINUTES =
  Number.isFinite(RAW_PUBNUB_TOKEN_TTL_MINUTES) &&
  RAW_PUBNUB_TOKEN_TTL_MINUTES > 0 &&
  RAW_PUBNUB_TOKEN_TTL_MINUTES <= 43200
    ? RAW_PUBNUB_TOKEN_TTL_MINUTES
    : DEFAULT_PUBNUB_TOKEN_TTL_MINUTES;

const isPubNubConfigured = Boolean(PUBNUB_PUBLISH_KEY && PUBNUB_SUBSCRIBE_KEY && PUBNUB_SECRET_KEY);
const effectiveProvider: ChatProvider =
  CHAT_PROVIDER === 'pubnub' && isPubNubConfigured ? 'pubnub' : 'simple';

const buildDirectKey = (a: string, b: string) => [a, b].sort().join(':');
const roomChannel = (roomId: string) => `room.${roomId}`;
const PUBNUB_READ_PERMISSION = 1;
const PUBNUB_WRITE_PERMISSION = 2;

const encodePubNubValue = (value: string | number) =>
  encodeURIComponent(String(value)).replace(/[!'()*~]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );

const buildPubNubQuery = (params: Record<string, string | number>) =>
  Object.entries(params)
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
    .map(([key, value]) => `${encodePubNubValue(key)}=${encodePubNubValue(value)}`)
    .join('&');

const serializeMessage = (message: any) => ({
  id: message.id,
  roomId: message.roomId,
  senderId: message.senderId,
  content: message.content,
  timestamp: message.createdAt.toISOString(),
  isRead: message.isRead,
});

export class ChatService {
  async getConfig(userId: string) {
    const config: {
      provider: ChatProvider;
      pollIntervalMs: number;
      pubnub?: { subscribeKey: string; origin: string; uuid: string; authKey: string };
    } = {
      provider: effectiveProvider,
      pollIntervalMs: CHAT_POLL_INTERVAL_MS,
    };

    if (effectiveProvider === 'pubnub' && PUBNUB_SUBSCRIBE_KEY) {
      const channels = await this.getParticipantRoomChannels(userId);
      if (channels.length === 0) {
        return { ...config, provider: 'simple' as ChatProvider };
      }

      let authKey: string;
      try {
        authKey = await this.grantPubNubToken(userId, channels, PUBNUB_READ_PERMISSION);
      } catch (error) {
        logger.warn('Failed to grant PubNub chat access:', errorMessage(error));
        return { ...config, provider: 'simple' as ChatProvider };
      }

      config.pubnub = {
        subscribeKey: PUBNUB_SUBSCRIBE_KEY,
        origin: PUBNUB_ORIGIN,
        uuid: userId,
        authKey,
      };
    }

    return config;
  }

  async getDefaultRoom(userId: string) {
    if (!CHAT_DEFAULT_RECIPIENT_ID) {
      throw new BadRequestError('Default chat recipient not configured');
    }

    if (userId === CHAT_DEFAULT_RECIPIENT_ID) {
      const room = await prisma.chatRoom.findFirst({
        where: { directKey: { not: null }, participants: { some: { userId } } },
        include: {
          participants: {
            include: { user: { select: { id: true, name: true, profilePhotoUrl: true } } },
          },
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      });
      if (!room) throw new NotFoundError('No direct conversations yet');
      return this.serializeRoom(room);
    }

    return this.getOrCreateDirectRoom(userId, CHAT_DEFAULT_RECIPIENT_ID);
  }

  async getOrCreateDirectRoom(userId: string, participantId: string) {
    if (userId === participantId) {
      throw new BadRequestError('Cannot create a chat with yourself');
    }

    const otherUser = await prisma.user.findFirst({
      where: { id: participantId, isActive: true, isDeleted: false },
      select: { id: true },
    });

    if (!otherUser) {
      throw new NotFoundError('Recipient not found');
    }

    const directKey = buildDirectKey(userId, participantId);

    const existingRoom = await prisma.chatRoom.findUnique({
      where: { directKey },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, profilePhotoUrl: true } } },
        },
      },
    });

    if (existingRoom) {
      return this.serializeRoom(existingRoom);
    }

    const room = await prisma.chatRoom.create({
      data: {
        directKey,
        participants: {
          create: [{ userId }, { userId: participantId }],
        },
      },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, profilePhotoUrl: true } } },
        },
      },
    });

    return this.serializeRoom(room);
  }

  async listRooms(userId: string) {
    const rooms = await prisma.chatRoom.findMany({
      where: {
        participants: {
          some: { userId },
        },
      },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, profilePhotoUrl: true } } },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const unreadCounts = await this.getUnreadCounts(userId, rooms.map((room) => room.id));

    return rooms.map((room) => ({
      ...this.serializeRoom(room),
      lastMessage: room.messages[0] ? serializeMessage(room.messages[0]) : null,
      unreadCount: unreadCounts.get(room.id) ?? 0,
    }));
  }

  async getMessages(userId: string, roomId: string, after?: Date, limit: number = 50, afterId?: string) {
    await this.ensureParticipant(userId, roomId);

    const direction = after ? 'asc' : 'desc';
    const messages = await prisma.chatMessage.findMany({
      where: {
        roomId,
        ...(after && (afterId
          ? { OR: [{ createdAt: { gt: after } }, { createdAt: after, id: { gt: afterId } }] }
          : { createdAt: { gt: after } })),
      },
      // Without a cursor the client wants the latest page, not the start of the conversation.
      orderBy: [{ createdAt: direction }, { id: direction }],
      take: limit,
    });
    if (!after) {
      messages.reverse();
    }

    await this.markUnreadIncomingMessagesRead(userId, roomId);

    return messages.map((message) =>
      serializeMessage({
        ...message,
        isRead: message.senderId !== userId ? true : message.isRead,
      })
    );
  }

  async markRoomRead(userId: string, roomId: string) {
    await this.ensureParticipant(userId, roomId);
    const result = await this.markUnreadIncomingMessagesRead(userId, roomId);

    return { readCount: result.count };
  }

  async getReadMessages(userId: string, roomId: string, ids: string[]) {
    await this.ensureParticipant(userId, roomId);
    const messages = await prisma.chatMessage.findMany({
      where: { roomId, senderId: userId, id: { in: ids }, isRead: true },
    });
    return messages.map(serializeMessage);
  }

  async sendMessage(sender: { id: string; name: string }, roomId: string, content: string, requestId?: string) {
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      throw new BadRequestError('Message content is required');
    }

    await this.ensureParticipant(sender.id, roomId);

    let message;
    try {
      [message] = await prisma.$transaction([
        prisma.chatMessage.create({
          data: { roomId, senderId: sender.id, content: trimmedContent, requestId },
        }),
        prisma.chatRoom.update({
          where: { id: roomId },
          data: { updatedAt: new Date() },
        }),
      ]);
    } catch (error) {
      if (!requestId || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const previous = await prisma.chatMessage.findUnique({
        where: { roomId_senderId_requestId: { roomId, senderId: sender.id, requestId } },
      });
      if (!previous) throw error;
      if (previous.content !== trimmedContent) {
        throw new ConflictError('This message request was already used for different content');
      }
      return serializeMessage(previous);
    }

    const payload = serializeMessage(message);

    await this.publishMessage(roomId, payload);
    await this.sendPushNotifications(roomId, sender, payload);

    return payload;
  }

  private async getUnreadCounts(userId: string, roomIds: string[]) {
    if (roomIds.length === 0) {
      return new Map<string, number>();
    }

    const counts = await prisma.chatMessage.groupBy({
      by: ['roomId'],
      where: {
        roomId: { in: roomIds },
        senderId: { not: userId },
        isRead: false,
      },
      _count: { id: true },
    });

    return new Map(counts.map((count) => [count.roomId, count._count.id]));
  }

  private async markUnreadIncomingMessagesRead(userId: string, roomId: string) {
    return prisma.chatMessage.updateMany({
      where: {
        roomId,
        senderId: { not: userId },
        isRead: false,
      },
      data: { isRead: true },
    });
  }

  private serializeRoom(room: any) {
    return {
      id: room.id,
      participants: room.participants.map((participant: any) => ({
        id: participant.user.id,
        name: participant.user.name,
        profilePhotoUrl: participant.user.profilePhotoUrl,
      })),
    };
  }

  private async ensureParticipant(userId: string, roomId: string) {
    const participant = await prisma.chatRoomParticipant.findFirst({
      where: { roomId, userId },
      select: { id: true },
    });

    if (!participant) {
      const roomExists = await prisma.chatRoom.findUnique({
        where: { id: roomId },
        select: { id: true },
      });

      if (!roomExists) {
        throw new NotFoundError('Chat room not found');
      }

      throw new ForbiddenError('You are not a participant of this room');
    }
  }

  private async publishMessage(roomId: string, message: any) {
    if (effectiveProvider !== 'pubnub' || !isPubNubConfigured) {
      return;
    }

    try {
      const channel = roomChannel(roomId);
      const authKey = await this.grantPubNubToken(
        PUBNUB_SERVER_UUID,
        [channel],
        PUBNUB_WRITE_PERMISSION
      );
      const query = buildPubNubQuery({ auth: authKey, uuid: PUBNUB_SERVER_UUID });
      const url = `${PUBNUB_ORIGIN}/publish/${PUBNUB_PUBLISH_KEY}/${PUBNUB_SUBSCRIBE_KEY}/0/${encodePubNubValue(channel)}/0?${query}`;
      await axios.post(url, message, {
        headers: { 'Content-Type': 'application/json' },
        timeout: PUBNUB_REQUEST_TIMEOUT_MS,
      });
    } catch (error) {
      logger.warn('Failed to publish chat message to PubNub:', errorMessage(error));
    }
  }

  private async sendPushNotifications(
    roomId: string,
    sender: { id: string; name: string },
    message: any
  ) {
    const recipients = await prisma.chatRoomParticipant.findMany({
      where: {
        roomId,
        userId: { not: sender.id },
      },
      select: { userId: true },
    });

    if (recipients.length === 0) {
      return;
    }

    const recipientIds = recipients.map((recipient) => recipient.userId);
    const tokens = await findPushRecipients(recipientIds, 'FCM');

    if (tokens.length === 0) {
      return;
    }

    const firebaseService = new FirebaseService();
    const result = await firebaseService.sendPushNotification(
      {
        title: sender.name || 'New message',
        body: message.content,
        data: {
          type: 'chat',
          roomId: message.roomId,
          messageId: message.id,
          senderId: sender.id,
        },
      },
      tokens.map((token) => token.token)
    );

    if (!result.success) {
      logger.warn('Failed to send chat push notification:', result.message);
    }
  }

  private async getParticipantRoomChannels(userId: string) {
    const rooms = await prisma.chatRoom.findMany({
      where: {
        participants: {
          some: { userId },
        },
      },
      select: { id: true },
    });

    return rooms.map((room) => roomChannel(room.id));
  }

  private async grantPubNubToken(
    authorizedUuid: string,
    channels: string[],
    permission: number
  ) {
    if (!PUBNUB_PUBLISH_KEY || !PUBNUB_SUBSCRIBE_KEY || !PUBNUB_SECRET_KEY) {
      throw new Error('PubNub PAM is not configured');
    }

    const channelPermissions = channels.reduce<Record<string, number>>((permissions, channel) => {
      permissions[channel] = permission;
      return permissions;
    }, {});

    const body = JSON.stringify({
      ttl: PUBNUB_TOKEN_TTL_MINUTES,
      permissions: {
        resources: {
          channels: channelPermissions,
        },
        uuid: authorizedUuid,
      },
    });
    const path = `/v3/pam/${encodePubNubValue(PUBNUB_SUBSCRIBE_KEY)}/grant`;
    const query = this.buildSignedPubNubQuery('POST', path, {
      timestamp: Math.floor(Date.now() / 1000),
      uuid: authorizedUuid,
    }, body);
    const response = await axios.post(`${PUBNUB_ORIGIN}${path}?${query}`, body, {
      headers: { 'Content-Type': 'application/json' },
      timeout: PUBNUB_REQUEST_TIMEOUT_MS,
    });
    const token = response.data?.data?.token ?? response.data?.token;

    if (typeof token !== 'string' || token.length === 0) {
      throw new Error('PubNub grant token response missing token');
    }

    return token;
  }

  private buildSignedPubNubQuery(
    method: string,
    path: string,
    params: Record<string, string | number>,
    body: string
  ) {
    if (!PUBNUB_PUBLISH_KEY || !PUBNUB_SECRET_KEY) {
      throw new Error('PubNub signing is not configured');
    }

    const query = buildPubNubQuery(params);
    const signatureInput = `${method}\n${PUBNUB_PUBLISH_KEY}\n${path}\n${query}\n${body}`;
    const signature = crypto
      .createHmac('sha256', PUBNUB_SECRET_KEY)
      .update(signatureInput)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    return buildPubNubQuery({ ...params, signature: `v2.${signature}` });
  }
}
