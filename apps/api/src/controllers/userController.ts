import { logger } from '../lib/logger';
import { Request, Response } from 'express';
import prisma from '../lib/database';
import { BadRequestError, ConflictError, NotFoundError, ServiceUnavailableError } from '../lib/errors';
import { Prisma } from '../lib/prisma';
import { FirebaseService, isManagedProfilePhoto } from '../services/firebaseService';
import { currentSessionWhere, handleEndedSession } from '../services/currentAccount';
import { findPushRecipients, registerDevicePushToken } from '../services/pushTokenService';
import { sanitizeAttributionPayload } from '../services/attributionService';
import { saveConsent } from '../services/consentService';
import type { Consent } from '../utils/consent';
import { saveUserAttribution } from '../services/userAttributionService';
import { syncUserAnalyticsProfile } from '../services/userAnalyticsService';
import { getRouteParam } from '../utils/requestParams';
import { returnUserValues } from '../utils/serializeUser';
import { validateProfilePhotoBase64 } from '../utils/profilePhotoValidation';

export const getProfile = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;

  // Update last seen timestamp
  await prisma.user.update({
    where: currentSessionWhere(user),
    data: { lastSeenAt: new Date() },
  }).catch(handleEndedSession);

  res.json(returnUserValues(user));
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  const { id: userId, profilePhotoUrl: previousPhoto } = req.user!;
  const { name } = req.body;
  const profilePhotoUrl = req.body.profilePhotoUrl === '' ? null : req.body.profilePhotoUrl;
  const photoChanged = profilePhotoUrl !== undefined && profilePhotoUrl !== previousPhoto;
  if (photoChanged && isManagedProfilePhoto(profilePhotoUrl)) {
    throw new BadRequestError('Use the profile photo upload endpoint for managed photos');
  }

  const updatedUser = await prisma.user.update({
    where: { ...currentSessionWhere(req.user!), ...(photoChanged && { profilePhotoUrl: previousPhoto }) },
    data: { ...(name !== undefined && { name }), ...(photoChanged && { profilePhotoUrl }) },
  }).catch((error: unknown) => {
    if (photoChanged && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ConflictError('The profile photo has changed. Reload and try again.');
    }
    return handleEndedSession(error);
  });

  if (photoChanged) await FirebaseService.deleteProfilePhoto(userId, previousPhoto);
  res.json(returnUserValues(updatedUser));
};

/** Answers with what is stored: fields without consent are ignored, not refused. */
export const updateAttribution = async (
  req: Request,
  res: Response,
): Promise<void> => {
  if (!sanitizeAttributionPayload(req.body.attribution)) {
    throw new BadRequestError('Attribution payload is required');
  }

  const user = await saveUserAttribution(req.user!, req.body.attribution);
  await syncUserAnalyticsProfile({ id: user.id, attribution: user.attribution });

  res.json({ attribution: user.attribution });
};

export const updateConsent = async (req: Request, res: Response): Promise<void> => {
  const { analytics, marketing } = req.body as Consent;
  res.json({ consent: await saveConsent(req.user!.id, { analytics, marketing }, req.user!.tokenVersion) });
};

export const uploadProfilePhoto = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const profilePhoto = validateProfilePhotoBase64(req.body?.imageBase64);

  let publicUrl: string | undefined;
  try {
    const firebaseService = new FirebaseService();
    publicUrl = await firebaseService.uploadProfilePhoto(
      user.id,
      profilePhoto.buffer,
      profilePhoto.contentType,
      profilePhoto.extension,
    );

    // A competing upload or account deletion may have won while storage was writing.
    const updatedUser = await prisma.user.update({
      where: { ...currentSessionWhere(user), profilePhotoUrl: user.profilePhotoUrl },
      data: { profilePhotoUrl: publicUrl },
    });

    await FirebaseService.deleteProfilePhoto(user.id, user.profilePhotoUrl);
    res.json({
      profilePhotoUrl: updatedUser.profilePhotoUrl,
    });
  } catch (error) {
    if (publicUrl && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      await FirebaseService.deleteProfilePhoto(user.id, publicUrl);
      throw new ConflictError('The profile photo has changed. Reload and try again.');
    }
    // A connection failure can leave the commit outcome unknown. Keep the new
    // object in that case so that a committed profile cannot lose its photo.
    if (publicUrl) logger.error('Profile photo write outcome unknown', { publicUrl });
    logger.error('Error uploading profile photo:', error);
    throw new ServiceUnavailableError('Failed to upload profile photo');
  }
};

export const getPushTokens = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;

  const pushTokens = await prisma.devicePushToken.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });

  res.json(pushTokens);
};

export const registerPushToken = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { token, deviceIdentifier, deviceType, deviceName, pushType, pollsCallStatus } = req.body;

  const { pushToken, isNew } = await registerDevicePushToken({
    userId,
    token,
    pushType: pushType || 'FCM',
    ...(pollsCallStatus === true && deviceType === 'IOS' && pushType === 'APNS_VOIP' ? { pollsCallStatus } : {}),
    deviceIdentifier,
    deviceType,
    deviceName,
  }, req.user!.tokenVersion);

  if (isNew) {
    res.status(201);
  }
  res.json(pushToken);
};

export const deletePushToken = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const tokenId = getRouteParam(req, 'tokenId');

  const { count } = await prisma.devicePushToken.deleteMany({
    where: { id: tokenId, userId, user: currentSessionWhere(req.user!) },
  });
  if (!count) throw new NotFoundError('Push token not found');

  res.status(204).send();
};

export const debugPushNotification = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const { title, body, data } = req.body;

  // Get user's active push tokens
  const deviceTokens = await findPushRecipients([user.id], 'FCM');

  if (deviceTokens.length === 0) {
    throw new BadRequestError('No active device tokens found for this user');
  }

  const tokens = deviceTokens.map(dt => dt.token);

  const firebaseService = new FirebaseService();
  const result = await firebaseService.sendPushNotification({
    title: title || 'Debug Notification',
    body: body || 'This is a test notification from the backend.',
    data: data || { type: 'debug', debug: 'true' },
  }, tokens);

  if (result.success) {
    res.json({
      message: 'Debug notification sent successfully',
      results: result,
    });
  } else {
    throw new BadRequestError(`Failed to send notification: ${result.message}`);
  }
};

export const debugPushNotificationDelayed = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const { title, body, data, route } = req.body;

  // Get user's active push tokens
  const deviceTokens = await findPushRecipients([user.id], 'FCM');

  if (deviceTokens.length === 0) {
    throw new BadRequestError('No active device tokens found for this user');
  }

  // Send immediate response to user
  res.json({
    message: 'Debug notification scheduled to be sent in 5 seconds',
    userId: user.id,
    tokenCount: deviceTokens.length,
  });

  // Schedule the push notification to be sent after 5 seconds
  setTimeout(async () => {
    try {
      const tokens = (await findPushRecipients([user.id], 'FCM')).map(({ token }) => token);
      if (!tokens.length) return;
      const firebaseService = new FirebaseService();
      const notificationData = {
        title: title || 'Delayed Debug Notification',
        body: body || 'This notification was sent after a 5-second delay.',
        data: {
          ...data,
          type: 'debug_delayed',
          debug: 'true',
          route: route || '/actions', // Default to /actions route
        },
      };

      const result = await firebaseService.sendPushNotification(notificationData, tokens);

      logger.info(`📱 Delayed push notification sent to user ${user.id}:`, {
        success: result.success,
        successCount: result.successCount,
        failureCount: result.failureCount,
      });
    } catch (error) {
      logger.error(`📱 Error sending delayed push notification to user ${user.id}:`, error);
    }
  }, 5000);
};
