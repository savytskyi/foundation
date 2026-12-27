import { logger } from '../lib/logger';
import twilio from 'twilio';
import { TwilioVerificationResult } from '../types';

// The default of 30 seconds is longer than the clients wait for an answer.
const TWILIO_REQUEST_TIMEOUT_MS = 10_000;

const NOT_CONFIGURED: TwilioVerificationResult = {
  success: false,
  unavailable: true,
  message: 'SMS verification service not configured',
};

/** No answer, a server error, or credentials Twilio does not accept. */
function isUnavailable(error: { status?: unknown }): boolean {
  return typeof error.status !== 'number' || error.status >= 500 || error.status === 401;
}

export class TwilioService {
  private client: twilio.Twilio | null = null;
  private serviceSid: string | null = null;

  constructor() {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    this.serviceSid = process.env.TWILIO_SERVICE_SID || null;

    if (accountSid && authToken && this.serviceSid) {
      this.client = twilio(accountSid, authToken, { timeout: TWILIO_REQUEST_TIMEOUT_MS });
    } else {
      logger.warn('Twilio credentials not configured. SMS verification won\'t work.');
    }
  }

  async sendVerificationCode(phoneNumber: string): Promise<TwilioVerificationResult> {
    try {
      if (!this.client || !this.serviceSid) {
        return NOT_CONFIGURED;
      }

      const verification = await this.client.verify.v2
        .services(this.serviceSid)
        .verifications.create({
          to: phoneNumber,
          channel: 'sms',
        });

      if (verification.status === 'pending') {
        return {
          success: true,
          message: 'Verification code sent successfully',
          expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), // 10 minutes
        };
      } else {
        return {
          success: false,
          message: `Failed to send verification code. Status: ${verification.status}`,
        };
      }
    } catch (error: any) {
      logger.error('Twilio error:', error.message);
      return {
        success: false,
        // 404 here means that the Verify service itself does not exist.
        ...((isUnavailable(error) || error.status === 404) && { unavailable: true }),
        message: `Failed to send verification code: ${error.message}`,
      };
    }
  }

  async verifyCode(phoneNumber: string, code: string): Promise<TwilioVerificationResult> {
    try {
      if (!this.client || !this.serviceSid) {
        return NOT_CONFIGURED;
      }

      const verificationCheck = await this.client.verify.v2
        .services(this.serviceSid)
        .verificationChecks.create({
          to: phoneNumber,
          code: code,
        });

      if (verificationCheck.status === 'approved') {
        return {
          success: true,
          message: 'Phone number verified successfully',
        };
      } else {
        return {
          success: false,
          message: `Verification failed: ${verificationCheck.status}`,
        };
      }
    } catch (error: any) {
      logger.error('Twilio verification error:', error.message);
      return {
        success: false,
        ...(isUnavailable(error) && { unavailable: true }),
        // 404: the code was used already, has expired, or was never sent.
        message: error.status === 404
          ? 'This code is no longer valid. Please request a new one.'
          : `Verification failed: ${error.message}`,
      };
    }
  }
}
