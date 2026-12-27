import { Request, Response } from 'express';
import { CallService } from '../services/callService';
import { getRouteParam } from '../utils/requestParams';

const callService = new CallService();

export const getCallConfig = async (_req: Request, res: Response): Promise<void> => {
  res.json(callService.getConfig());
};

export const createCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const { participantId, isVideo = true } = req.body;
  const call = await callService.createCall(
    { id: user.id, name: user.name, profilePhotoUrl: user.profilePhotoUrl },
    participantId,
    Boolean(isVideo)
  );
  res.status(201).json(call);
};

export const listIncomingCalls = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const calls = await callService.getIncomingCalls(user.id);
  res.json(calls);
};

export const getCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const callId = getRouteParam(req, 'callId');
  const call = await callService.getCall(user.id, callId);
  res.json(call);
};

export const acceptCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const callId = getRouteParam(req, 'callId');
  const call = await callService.acceptCall({ id: user.id, name: user.name }, callId);
  res.json(call);
};

export const declineCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const callId = getRouteParam(req, 'callId');
  const call = await callService.declineCall(user.id, callId);
  res.json(call);
};

export const missCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const callId = getRouteParam(req, 'callId');
  const call = await callService.missCall(user.id, callId);
  res.json(call);
};

export const endCall = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const callId = getRouteParam(req, 'callId');
  const call = await callService.endCall(user.id, callId);
  res.json(call);
};

export const getBusyStatus = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const participantId = req.query.participantId as string | undefined;
  const targetUserId = participantId || user.id;
  const busy = await callService.isUserBusy(targetUserId);
  res.json({ userId: targetUserId, busy });
};
