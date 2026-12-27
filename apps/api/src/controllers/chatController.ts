import { Request, Response } from 'express';
import { BadRequestError } from '../lib/errors';
import { ChatService } from '../services/chatService';
import { getRouteParam } from '../utils/requestParams';

const chatService = new ChatService();

export const getChatConfig = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  res.json(await chatService.getConfig(user.id));
};

export const getDefaultRoom = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const room = await chatService.getDefaultRoom(user.id);
  res.json(room);
};

export const createRoom = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const { participantId } = req.body;
  const room = await chatService.getOrCreateDirectRoom(user.id, participantId);
  res.status(201).json(room);
};

export const listRooms = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const rooms = await chatService.listRooms(user.id);
  res.json(rooms);
};

export const getMessages = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const roomId = getRouteParam(req, 'roomId');
  const { after, afterId, limit, readIds } = req.query;

  if (readIds !== undefined) {
    const ids = typeof readIds === 'string' ? readIds.split(',') : [];
    if (!ids.length || ids.length > 100 || ids.some(id => !id || id.length > 255) ||
        after !== undefined || afterId !== undefined || limit !== undefined) {
      throw new BadRequestError('Invalid "readIds" message list');
    }
    res.json(await chatService.getReadMessages(user.id, roomId, ids));
    return;
  }

  let afterDate: Date | undefined;
  if (after) {
    const parsedDate = new Date(String(after));
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestError('Invalid "after" timestamp');
    }
    afterDate = parsedDate;
  }

  if (afterId !== undefined &&
      (!afterDate || typeof afterId !== 'string' || !afterId || afterId.length > 255)) {
    throw new BadRequestError('Invalid "afterId" cursor');
  }

  let parsedLimit = 50;
  if (limit) {
    parsedLimit = Number.parseInt(String(limit), 10);
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      throw new BadRequestError('Invalid "limit" value');
    }
    parsedLimit = Math.min(parsedLimit, 100);
  }

  const messages = await chatService.getMessages(user.id, roomId, afterDate, parsedLimit, afterId);
  res.json(messages);
};

export const markRoomRead = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const roomId = getRouteParam(req, 'roomId');
  const result = await chatService.markRoomRead(user.id, roomId);
  res.json(result);
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const roomId = getRouteParam(req, 'roomId');
  const { content, requestId } = req.body;

  const message = await chatService.sendMessage(
    { id: user.id, name: user.name },
    roomId,
    content,
    requestId
  );

  res.status(201).json(message);
};
