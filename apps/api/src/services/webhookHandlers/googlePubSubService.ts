import { logger } from '../../lib/logger';
import { PubSub } from '@google-cloud/pubsub';
import {GoogleWebhookHandler} from "./googleWebhookHandlers";
import * as path from 'path';
import { parseGoogleServiceAccountJson } from '../google/googleServiceAccount';

export class GooglePubSubService {
  private pubsub: PubSub | null = null;
  private subscriptionName: string;
  private projectId: string;
  private handler: GoogleWebhookHandler;

  private isIgnorableTestPayload(payload: unknown): boolean {
    return typeof payload === 'string' && payload.trim().toLowerCase() === 'test';
  }

  private isIgnorableNotificationData(notificationData: unknown): boolean {
    if (this.isIgnorableTestPayload(notificationData)) {
      return true;
    }

    return Boolean(
      notificationData &&
        typeof notificationData === 'object' &&
        !Array.isArray(notificationData) &&
        (notificationData as { test?: unknown }).test === true,
    );
  }

  constructor() {
    this.projectId = process.env.GOOGLE_CLOUD_PROJECT_ID || '';
    this.subscriptionName = process.env.GOOGLE_PUBSUB_SUBSCRIPTION_ID || '';
    this.handler = new GoogleWebhookHandler();

    this.initializePubSub();
  }

  private initializePubSub() {
    try {
      const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
      const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

      const parsedServiceAccount =
        serviceAccountJson && serviceAccountJson.trim()
          ? parseGoogleServiceAccountJson(serviceAccountJson)
          : null;

      const resolvedProjectId = this.projectId || parsedServiceAccount?.project_id || '';
      if (resolvedProjectId) {
        this.projectId = resolvedProjectId;
      }

      const resolvedPath =
        !parsedServiceAccount && serviceAccountPath && serviceAccountPath.trim()
          ? path.isAbsolute(serviceAccountPath)
            ? serviceAccountPath
            : path.resolve(process.cwd(), serviceAccountPath)
          : undefined;

      const clientOptions =
        parsedServiceAccount && this.projectId
          ? {
              projectId: this.projectId,
              credentials: {
                client_email: parsedServiceAccount.client_email,
                private_key: parsedServiceAccount.private_key,
              },
            }
          : resolvedPath && this.projectId
            ? {
                projectId: this.projectId,
                keyFilename: resolvedPath,
              }
            : null;

      if (!clientOptions) {
        logger.warn('Google Pub/Sub not configured. Real-time notifications won\'t work.');
        return;
      }

      this.pubsub = new PubSub(clientOptions);

      logger.info('Google Pub/Sub initialized');
    } catch (error) {
      logger.error('Error initializing Google Pub/Sub:', error);
    }
  }

  // Use high-level API for continuous listening as per documentation
  async startListening(callback?: (message: any) => void): Promise<any> {
    if (!this.pubsub || !this.subscriptionName) {
      return null;
    }

    const subscription = this.pubsub.subscription(this.subscriptionName);

    const messageHandler = async (message: any) => {
      try {
        const result = await this.processMessage(message);
        if (result) {
          message.ack();
          if (callback) {
            callback(message);
          }
        } else {
          message.nack();
        }
      } catch (error) {
        logger.error('Error in Pub/Sub message handler:', error);
        message.nack();
      }
    };

    subscription.on('message', messageHandler);
    subscription.on('error', (error) => {
      logger.error('Pub/Sub subscription error:', error);
    });

    logger.info(`Listening for messages on ${this.subscriptionName}`);
    return subscription;
  }

  private async processMessage(message: any): Promise<boolean> {
    try {
      let notificationData: any;
      const rawData = message.data.toString('utf-8');

      if (this.isIgnorableTestPayload(rawData)) {
        logger.warn('Ignoring Pub/Sub test payload');
        return true;
      }

      // Try to parse the message data
      try {
        // First try direct JSON parsing
        notificationData = JSON.parse(rawData);
      } catch (jsonError) {
        // Try base64 decoding
        try {
          const decodedData = Buffer.from(message.data, 'base64').toString('utf-8');

          if (this.isIgnorableTestPayload(decodedData)) {
            logger.warn('Ignoring Pub/Sub test payload');
            return true;
          }

          notificationData = JSON.parse(decodedData);
        } catch (base64Error) {
          logger.error('Failed to parse Pub/Sub message data:', {
            jsonError: (jsonError as Error).message,
            base64Error: (base64Error as Error).message,
          });
          return false;
        }
      }

      if (this.isIgnorableNotificationData(notificationData)) {
        logger.warn('Ignoring Pub/Sub test payload');
        return true;
      }

      // Process the notification
      return message.id
        ? await this.handler.handleNotification(notificationData, message.id)
        : await this.handler.handleNotification(notificationData);
    } catch (error) {
      logger.error('Error processing Google Play notification:', error);
      throw error; // Re-throw so the messageHandler can properly nack the message
    }
  }

  async close(): Promise<void> {
    if (!this.pubsub) {
      return;
    }

    try {
      await this.pubsub.close();
      logger.info('Google Pub/Sub client closed');
    } catch (error) {
      logger.warn('Google Pub/Sub client did not close cleanly:', error);
    }
  }
}
