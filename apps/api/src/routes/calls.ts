import express from 'express';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { callsSchemas, validate } from '../middleware/validation';
import * as callController from '../controllers/callController';

const router = express.Router();

router.get('/config', authenticate, asyncHandler(callController.getCallConfig));
router.get('/busy-status', authenticate, asyncHandler(callController.getBusyStatus));
router.get('/incoming', authenticate, asyncHandler(callController.listIncomingCalls));
router.get('/:callId', authenticate, asyncHandler(callController.getCall));
router.post('/', authenticate, validate(callsSchemas.createCall), asyncHandler(callController.createCall));
router.post('/:callId/accept', authenticate, asyncHandler(callController.acceptCall));
router.post('/:callId/decline', authenticate, asyncHandler(callController.declineCall));
router.post('/:callId/miss', authenticate, asyncHandler(callController.missCall));
router.post('/:callId/end', authenticate, asyncHandler(callController.endCall));

export default router;
