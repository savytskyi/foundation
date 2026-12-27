import { logger } from '../lib/logger';
import { randomUUID } from 'node:crypto';
import admin from 'firebase-admin';
import * as fs from 'fs';
import * as path from 'path';
import { NotificationData, PushNotificationResult } from '../types';
import prisma from '../lib/database';
import type {
  ProfilePhotoContentType,
  ProfilePhotoExtension,
} from '../utils/profilePhotoValidation';

// Only these mean the token itself is dead. Everything else (outage, quota,
// bad payload, wrong credentials) must leave the device registered.
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

const PHOTO_URL_ROOT = 'https://storage.googleapis.com/';
const PHOTO_SUFFIX = /^(?:\d+|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.(?:jpg|png)(?![\s\S])/;

function photoPrefix(userId: string): string {
  return `profiles/${userId}_`;
}

export function isManagedProfilePhoto(url: string | null): boolean {
  const bucket = process.env.FIREBASE_STORAGE_BUCKET?.trim();
  return Boolean(bucket && url?.startsWith(`${PHOTO_URL_ROOT}${bucket}/profiles/`));
}

async function cleanUpPhoto(target: string, remove: () => Promise<unknown>): Promise<void> {
  let deadline: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      remove(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => {
          const error = new Error('Storage cleanup timed out');
          error.name = 'TimeoutError';
          reject(error);
        }, 5_000);
      }),
    ]);
  } catch (error) {
    const reason = error instanceof Error ? (error as NodeJS.ErrnoException).code ?? error.name : 'Unknown';
    logger.error('Profile photo cleanup failed', { target, reason });
  } finally {
    clearTimeout(deadline);
  }
}

export class FirebaseService {
  private static initialized = false;

  constructor() {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    if (FirebaseService.initialized) {
      return;
    }

    try {
      // Check if Firebase is already initialized
      admin.app();
      FirebaseService.initialized = true;
      return;
    } catch {
      this.connect();
    }
  }

  /** Never throws: a chat message or a call must not fail because of the notification about it. */
  private connect(): void {
    const credentialsPath = process.env.FIREBASE_CREDENTIALS_PATH?.trim();
    const storageBucket = process.env.FIREBASE_STORAGE_BUCKET?.trim();

    if (!credentialsPath) {
      logger.warn('Firebase credentials not configured. Push notifications and storage won\'t work.');
      return;
    }

    try {
      const serviceAccount = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), credentialsPath), 'utf8'));
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        // Only for profile photos. Push works without it.
        ...(storageBucket && { storageBucket }),
      });
      FirebaseService.initialized = true;
      logger.info('Firebase initialized successfully');
    } catch (error) {
      // Not the message: a JSON error quotes the file, which holds a private key.
      const reason = (error as NodeJS.ErrnoException).code ?? (error as Error).name;
      logger.error('FIREBASE_CREDENTIALS_PATH does not lead to a usable service account:', reason);
    }
  }

  async sendPushNotification(
    notification: NotificationData,
    tokens: string[]
  ): Promise<PushNotificationResult> {
    try {
      if (!FirebaseService.initialized) {
        return {
          success: false,
          message: 'Firebase not initialized',
        };
      }

      if (!tokens || tokens.length === 0) {
        return {
          success: false,
          message: 'No tokens provided',
        };
      }

      const data: Record<string, string> = notification.data || {};
      const isCallNotification = data.type === 'call' || data.type === 'call_end';
      const message: admin.messaging.MulticastMessage = {
        data,
        tokens,
        ...(isCallNotification
          ? {
              android: { priority: 'high' },
              apns: {
                headers: {
                  'apns-priority': '5',
                  'apns-push-type': 'background',
                },
                payload: {
                  aps: {
                    contentAvailable: true,
                  },
                },
              },
            }
          : {
              notification: {
                title: notification.title,
                body: notification.body,
              },
            }),
      };

      const response = await admin.messaging().sendEachForMulticast(message);

      // Handle failed tokens
      if (response.failureCount > 0) {
        const invalidTokens: string[] = [];

        response.responses.forEach((resp, idx) => {
          if (resp.success) {
            return;
          }

          const code = resp.error?.code ?? 'unknown';
          logger.warn(`Failed to send push notification: ${code}`);
          if (DEAD_TOKEN_CODES.has(code)) {
            invalidTokens.push(tokens[idx]);
          }
        });

        // Deactivate invalid tokens in database
        if (invalidTokens.length > 0) {
          await prisma.devicePushToken.updateMany({
            where: {
              pushType: 'FCM',
              token: {
                in: invalidTokens,
              },
            },
            data: {
              isActive: false,
            },
          });
        }
      }

      return {
        success: true,
        successCount: response.successCount,
        failureCount: response.failureCount,
      };
    } catch (error) {
      logger.error('Error sending push notification:', error);
      return {
        success: false,
        message: (error as Error).message,
      };
    }
  }

  async uploadProfilePhoto(
    userId: string,
    imageBuffer: Buffer,
    contentType: ProfilePhotoContentType,
    extension: ProfilePhotoExtension,
  ): Promise<string> {
    try {
      if (!FirebaseService.initialized) {
        throw new Error('Firebase not initialized');
      }
      const storageBucket = process.env.FIREBASE_STORAGE_BUCKET?.trim();
      if (!storageBucket) throw new Error('Firebase storage bucket not configured');

      const filename = `${photoPrefix(userId)}${randomUUID()}.${extension}`;

      // Get storage bucket
      const bucket = admin.storage().bucket(storageBucket);
      const file = bucket.file(filename);

      try {
        await file.save(imageBuffer, {
          metadata: { contentType },
          public: true,
        });
        await file.makePublic();
      } catch (error) {
        await cleanUpPhoto(filename, () => file.delete({ ignoreNotFound: true }));
        throw error;
      }

      // Return public URL
      const publicUrl = `${PHOTO_URL_ROOT}${bucket.name}/${filename}`;
      return publicUrl;
    } catch (error) {
      logger.error('Error uploading profile photo:', error);
      throw error;
    }
  }

  /** A profile URL may be user-supplied. Only delete an exact key in this user's namespace. */
  static async deleteProfilePhoto(userId: string, url: string | null | undefined): Promise<void> {
    if (!url || !isManagedProfilePhoto(url)) return;

    const bucket = process.env.FIREBASE_STORAGE_BUCKET!.trim();
    const objectName = url.slice(`${PHOTO_URL_ROOT}${bucket}/`.length);
    const prefix = photoPrefix(userId);
    if (!objectName.startsWith(prefix) || !PHOTO_SUFFIX.test(objectName.slice(prefix.length))) return;

    await cleanUpPhoto(objectName, async () => {
      new FirebaseService();
      if (!FirebaseService.initialized) throw new Error('Firebase not initialized');
      await admin.storage().bucket(bucket).file(objectName).delete({ ignoreNotFound: true });
    });
  }

  /** Account deletion also clears prior uploads that no longer have a profile URL. */
  static async deleteAccountProfilePhotos(userId: string): Promise<void> {
    const bucket = process.env.FIREBASE_STORAGE_BUCKET?.trim();
    if (!bucket) return;

    const prefix = photoPrefix(userId);
    await cleanUpPhoto(prefix, async () => {
      new FirebaseService();
      if (!FirebaseService.initialized) throw new Error('Firebase not initialized');
      const [files] = await admin.storage().bucket(bucket).getFiles({ prefix });
      await Promise.all(files
        .filter((file) => file.name.startsWith(prefix) && PHOTO_SUFFIX.test(file.name.slice(prefix.length)))
        .map((file) => cleanUpPhoto(file.name, () => file.delete({ ignoreNotFound: true }))));
    });
  }
}
