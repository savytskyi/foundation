import express from 'express';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { chatSchemas, validate } from '../middleware/validation';
import * as chatController from '../controllers/chatController';

const router = express.Router();

router.get('/config', authenticate, asyncHandler(chatController.getChatConfig));
router.get('/rooms', authenticate, asyncHandler(chatController.listRooms));
router.get('/rooms/default', authenticate, asyncHandler(chatController.getDefaultRoom));
router.post('/rooms', authenticate, validate(chatSchemas.createRoom), asyncHandler(chatController.createRoom));
router.get('/rooms/:roomId/messages', authenticate, asyncHandler(chatController.getMessages));
router.post(
  '/rooms/:roomId/messages',
  authenticate,
  validate(chatSchemas.sendMessage),
  asyncHandler(chatController.sendMessage)
);
router.post('/rooms/:roomId/read', authenticate, asyncHandler(chatController.markRoomRead));

export default router;
