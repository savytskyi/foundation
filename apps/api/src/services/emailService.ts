import { getSupportNotificationDestination } from '../config/providerConfiguration';
import { lockAccount, requireCurrentSession } from './currentAccount';
import { logger } from '../lib/logger';
import Mailgun from 'mailgun.js';
import formData from 'form-data';
import crypto from 'crypto';
import { type SupportRequest, type User } from '../lib/prisma';
import { TokenService } from './tokenService';
import prisma from '../lib/database';
import { NotConfiguredError, ServiceUnavailableError } from '../lib/errors';
import { escapeHtml } from '../utils/escapeHtml';

// The default of 60 seconds is longer than the clients wait for an answer.
const MAILGUN_REQUEST_TIMEOUT_MS = 10_000;

/** A server without a mail provider is normal during development and needs no stack trace. */
function logFailure(message: string, error: unknown): void {
  if (error instanceof NotConfiguredError) {
    logger.warn(`${message} ${error.message}`);
  } else {
    logger.error(message, error);
  }
}

export class EmailService {
  private mailgun: any;
  private domain: string;

  constructor() {
    const username = process.env.MAILGUN_USERNAME?.trim() || 'api';
    const apiKey = process.env.MAILGUN_API_KEY?.trim() ?? '';
    this.domain = process.env.MAILGUN_DOMAIN?.trim() ?? '';

    if (!apiKey || !this.domain) {
      logger.warn('Mailgun credentials not configured. Email sending won\'t work.');
      return;
    }

    // Initialize Mailgun
    const mailgunClient = new Mailgun(formData);
    this.mailgun = mailgunClient.client({
      username: username,
      key: apiKey,
      url: process.env.MAILGUN_URL || 'https://api.mailgun.net',
      timeout: MAILGUN_REQUEST_TIMEOUT_MS,
    });
  }

  private async sendEmail(options: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
    supportRequestId?: string;
  }): Promise<void> {
    if (!this.mailgun) {
      throw new NotConfiguredError('This server cannot send e-mail, because no mail provider is configured.');
    }

    const messageData = {
      from: process.env.MAILGUN_FROM || `noreply@${this.domain}`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      ...(options.replyTo && { 'h:Reply-To': options.replyTo }),
      ...(options.supportRequestId && { 'h:Message-Id': `<support-${options.supportRequestId}@${this.domain}>` }),
    };

    try {
      const result = await this.mailgun.messages.create(this.domain, messageData);
      logger.info(`Email sent successfully: ${result.id}`);
    } catch (error) {
      logger.error('Error sending email:', error);
      // Mailgun's error has the status of its answer. A 401 for our key must not look like the user's session.
      throw new ServiceUnavailableError('The e-mail could not be sent. Please try again later.');
    }
  }

  private getApiBaseUrl(): string {
    const baseUrl =
      process.env.BACKEND_URL ||
      process.env.API_BASE_URL ||
      process.env.FRONTEND_URL ||
      '';
    return baseUrl.replace(/\/+$/, '');
  }

  private getAppName(): string {
    return process.env.APP_NAME?.trim().replace(/[\r\n]/g, ' ') || 'Our App';
  }

  async sendPasswordResetEmail(user: User): Promise<void> {
    try {
      if (!user.email) {
        throw new Error('User has no email address');
      }

      const token = TokenService.generatePasswordResetToken(user);
      const uidb64 = TokenService.encodeUserId(user.id);
      const resetBaseUrl = (process.env.FRONTEND_URL || this.getApiBaseUrl()).replace(/\/+$/, '');
      if (!resetBaseUrl) {
        throw new Error('Password reset base URL not configured');
      }
      const resetUrl = `${resetBaseUrl}/auth/reset-password/${uidb64}/${token}`;
      const escapedName = escapeHtml(user.name);
      const escapedResetUrl = escapeHtml(resetUrl);

      await this.sendEmail({
        to: user.email,
        subject: 'Password Reset Request',
        html: `
          <h2>Password Reset Request</h2>
          <p>Hello ${escapedName},</p>
          <p>You requested a password reset for your account. Click the link below to reset your password:</p>
          <p><a href="${escapedResetUrl}" style="background-color: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Reset Password</a></p>
          <p>If you didn't request this, please ignore this email.</p>
          <p>This link will expire in 1 hour.</p>
        `,
        text: `
          Password Reset Request

          Hello ${user.name},

          You requested a password reset for your account. Click the link below to reset your password:
          ${resetUrl}

          If you didn't request this, please ignore this email.
          This link will expire in 1 hour.
        `,
      });

      logger.info(`Password reset email sent to user ${user.id}`);
    } catch (error) {
      logFailure('Error sending password reset email:', error);
      throw error;
    }
  }

  async sendWelcomeEmail(user: User): Promise<void> {
    try {
      if (!user.email) {
        return; // Skip if no email
      }
      const escapedName = escapeHtml(user.name);
      const appName = this.getAppName();
      const escapedAppName = escapeHtml(appName);

      await this.sendEmail({
        to: user.email,
        subject: `Welcome to ${appName}!`,
        html: `
          <h2>Welcome to ${escapedAppName}!</h2>
          <p>Hello ${escapedName},</p>
          <p>Welcome to our platform! We're excited to have you on board.</p>
          <p>If you have any questions, feel free to reach out to our support team.</p>
          <p>Best regards,<br>${escapedAppName} Team</p>
        `,
        text: `
          Welcome to ${appName}!

          Hello ${user.name},

          Welcome to our platform! We're excited to have you on board.

          If you have any questions, feel free to reach out to our support team.

          Best regards,
          ${appName} Team
        `,
      });

      logger.info(`Welcome email sent to user ${user.id}`);
    } catch (error) {
      logFailure('Error sending welcome email:', error);
      // Don't throw error for welcome emails
    }
  }

  // Sent when user signs up
  async sendEmailSignupVerification(user: User): Promise<void> {
    let token: string | undefined;
    try {
      if (!user.email) {
        throw new Error('User has no email address');
      }

      // Generate verification token
      token = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

      const saved = await prisma.$transaction(async (tx) => {
        const current = requireCurrentSession(await lockAccount(tx, user.id), user.tokenVersion);
        if (current.email !== user.email || current.emailVerified) return false;
        await tx.emailVerification.create({
          data: { userId: user.id, email: user.email!, token: token!, expiresAt },
        });
        return true;
      });
      if (!saved) return;

      const apiBaseUrl = this.getApiBaseUrl();
      const verificationUrl = `${apiBaseUrl}/api/auth/verify-email?token=${token}`;
      const escapedName = escapeHtml(user.name);
      const escapedVerificationUrl = escapeHtml(verificationUrl);
      const appName = this.getAppName();
      const escapedAppName = escapeHtml(appName);

      await this.sendEmail({
        to: user.email,
        subject: 'Verify Your Email Address',
        html: `
          <h2>Welcome to ${escapedAppName}!</h2>
          <p>Hello ${escapedName},</p>
          <p>Thank you for signing up! Please verify your email address by clicking the button below:</p>
          <p style="margin: 30px 0;">
            <a href="${escapedVerificationUrl}" style="background-color: #4361EE; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; display: inline-block;">Verify Email</a>
          </p>
          <p>Or copy and paste this link into your browser:</p>
          <p style="word-break: break-all; color: #666;">${escapedVerificationUrl}</p>
          <p>This link will expire in 24 hours.</p>
          <p>If you didn't create an account, please ignore this email.</p>
          <br>
          <p>Best regards,<br>${escapedAppName} Team</p>
        `,
        text: `
          Welcome to ${appName}!

          Hello ${user.name},

          Thank you for signing up! Please verify your email address by clicking the link below:

          ${verificationUrl}

          This link will expire in 24 hours.

          If you didn't create an account, please ignore this email.

          Best regards,
          ${appName} Team
        `,
      });

      logger.info(`Verification email sent to user ${user.id}`);
    } catch (error) {
      logFailure('Error sending verification email:', error);
      if (token) {
        // The user may ask again at once: only an e-mail that was sent counts for the waiting time.
        await prisma.emailVerification.deleteMany({ where: { token } })
          .catch((cleanupError) => logger.warn('Unsent verification was not removed:', cleanupError));
      }
      throw error;
    }
  }

  // Sent when existing user wants to change his email
  async sendEmailChangeVerification(user: User, newEmail: string, token: string): Promise<void> {
    try {
      const apiBaseUrl = this.getApiBaseUrl();
      const verificationUrl = `${apiBaseUrl}/api/settings/email/verify-update?token=${token}`;
      const escapedName = escapeHtml(user.name);
      const escapedVerificationUrl = escapeHtml(verificationUrl);

      await this.sendEmail({
        to: newEmail,
        subject: 'Verify Your New Email Address',
        html: `
          <h2>Email Verification</h2>
          <p>Hello ${escapedName},</p>
          <p>You requested to change your email address. Please verify your new email by clicking the link below:</p>
          <p><a href="${escapedVerificationUrl}" style="background-color: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Verify Email</a></p>
          <p>Or copy and paste this link: ${escapedVerificationUrl}</p>
          <p>This link will expire in 1 hour.</p>
          <p>If you didn't request this change, please ignore this email.</p>
        `,
        text: `
          Email Verification

          Hello ${user.name},

          You requested to change your email address. Please verify your new email by clicking the link below:
          ${verificationUrl}

          This link will expire in 1 hour.

          If you didn't request this change, please ignore this email.
        `,
      });

      logger.info(`Email change verification sent for user ${user.id}`);
    } catch (error) {
      logFailure('Error sending email verification:', error);
      throw error;
    }
  }

  /** Tells the current address about a requested change, so its owner can react. Never blocks the change. */
  async sendEmailChangeNotice(user: User): Promise<void> {
    if (!user.email) {
      return;
    }

    const message = 'Somebody asked to change the e-mail address of your account. '
      + 'If this was you, no action is needed. If not, reset your password now.';
    try {
      await this.sendEmail({
        to: user.email,
        subject: 'Your Email Address Is Being Changed',
        html: `<p>Hello ${escapeHtml(user.name)},</p><p>${message}</p>`,
        text: `Hello ${user.name},\n\n${message}`,
      });
    } catch (error) {
      logFailure('Error sending email change notice:', error);
    }
  }

  async sendSupportRequestEmail(supportRequest: SupportRequest, user: User): Promise<void> {
    const adminEmail = getSupportNotificationDestination();
    if (!adminEmail) throw new NotConfiguredError('Support notification delivery is not configured.');
    const requestType = supportRequest.isBugReport ? 'Bug Report' : 'Support Request';
    const escapedContact = escapeHtml(user.email || user.phoneNumber || 'No contact info');
    const escapedDescription = escapeHtml(supportRequest.description).replace(/\n/g, '<br>');
    const escapedReplyEmail = escapeHtml(supportRequest.email);
    const escapedTitle = escapeHtml(supportRequest.title);
    const escapedUserName = escapeHtml(user.name);

    await this.sendEmail({
      to: adminEmail,
      replyTo: supportRequest.email,
      supportRequestId: supportRequest.id,
      subject: `${requestType}: ${supportRequest.title}`,
      html: `
        <h2>New ${requestType}</h2>
        <p><strong>From:</strong> ${escapedUserName} (${escapedContact})</p>
        <p><strong>User ID:</strong> ${user.id}</p>
        <p><strong>Reply Email:</strong> ${escapedReplyEmail}</p>
        <p><strong>Title:</strong> ${escapedTitle}</p>
        <p><strong>Description:</strong></p>
        <p>${escapedDescription}</p>
        <hr>
        <p><small>Request ID: ${supportRequest.id}</small></p>
      `,
      text: `
        New ${requestType}

        From: ${user.name} (${user.email || user.phoneNumber || 'No contact info'})
        User ID: ${user.id}
        Reply Email: ${supportRequest.email}
        Title: ${supportRequest.title}

        Description:
        ${supportRequest.description}

        Request ID: ${supportRequest.id}
      `,
    });

    logger.info(`${requestType} email sent to admin`);

  }
}
