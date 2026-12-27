import { currentSessionWhere, handleEndedSession, lockAccount, requireCurrentSession } from '../services/currentAccount';
import { hasSignInMethod } from '../services/signInMethods';
import { Request, Response } from 'express';
import crypto from 'crypto';
import type { Prisma } from '../lib/prisma';
import prisma from '../lib/database';
import { BadRequestError, NotFoundError } from '../lib/errors';
import { EmailService } from '../services/emailService';
import { deleteUserAccount } from '../services/accountDeletionService';
import { claimEmailToken } from '../services/emailVerificationService';
import {
  getTrustedEmail,
  isSocialProvider,
  SOCIAL_ID_FIELDS,
  verifySocialToken,
} from '../services/socialAuthService';
import { applyEmailChange } from '../utils/identity';
import { requireCurrentPassword } from '../utils/reauthenticate';
import { serializeConnectedAccounts, serializeSettingsUser } from '../utils/serializeUser';
import { renderConfirmationPage, renderLegalPage } from '../views/pages';

// Update user profile
export const updateUserProfile = async (req: Request, res: Response): Promise<void> => {
  const { name, bio, birthdate } = req.body;

  const updatedUser = await prisma.user.update({
    where: currentSessionWhere(req.user!),
    data: {
      ...(name !== undefined && { name }),
      ...(bio !== undefined && { bio }),
      ...(birthdate !== undefined && {
        birthdate: birthdate === null || birthdate === ''
          ? null
          : new Date(birthdate),
      }),
    },
  }).catch(handleEndedSession);

  res.json({
    ...serializeSettingsUser(updatedUser),
    bio: updatedUser.bio,
    birthdate: updatedUser.birthdate,
    ...serializeConnectedAccounts(updatedUser),
  });
};

// Request email update
export const requestEmailUpdate = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { newEmail, password } = req.body;

  await requireCurrentPassword(req.user!, password);

  // Check if email already exists
  const existingUser = await prisma.user.findUnique({
    where: { email: newEmail },
  });

  if (existingUser) {
    throw new BadRequestError('Email already in use');
  }

  // Generate verification token
  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  const currentUser = await prisma.$transaction(async (tx) => {
    const current = requireCurrentSession(await lockAccount(tx, userId), req.user!.tokenVersion);
    await tx.emailVerification.create({ data: { userId, email: newEmail, token, expiresAt } });
    return current;
  });

  // Send verification email
  const emailService = new EmailService();
  await emailService.sendEmailChangeVerification(currentUser, newEmail, token);
  await emailService.sendEmailChangeNotice(currentUser);

  res.json({
    message: 'Verification email sent',
    expiresAt: expiresAt.toISOString(),
  });
};

// Verify email update
export const verifyEmailUpdate = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { token } = req.body;

  const updatedUser = await prisma.$transaction(async (tx) => {
    requireCurrentSession(await lockAccount(tx, userId), req.user!.tokenVersion);
    const verification = await claimEmailToken(tx, token, userId);
    return applyEmailChange(tx, userId, verification.email);
  });

  res.json({
    message: 'Email updated successfully',
    user: serializeSettingsUser(updatedUser),
  });
};

// Verify email update from link (no auth required)
export const verifyEmailUpdateFromLink = async (
  req: Request,
  res: Response
): Promise<void> => {
  const token = req.query.token;

  if (!token || typeof token !== 'string') {
    throw new BadRequestError('Invalid verification token');
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    const verification = await claimEmailToken(tx, token);
    return applyEmailChange(tx, verification.userId, verification.email);
  });

  const preferredType = req.accepts(['json', 'html']);

  if (preferredType !== 'json') {
    res.send(renderConfirmationPage(
      'Email Updated',
      'Your email address has been successfully verified and updated.',
    ));
  } else {
    res.json({
      success: true,
      message: 'Email updated successfully',
      email: updatedUser.email,
    });
  }
};

// Connect social account
export const connectSocialAccount = async (req: Request, res: Response): Promise<void> => {
  const currentUser = req.user!;
  const userId = currentUser.id;
  const { provider, authToken, nonce, password } = req.body;

  await requireCurrentPassword(currentUser, password);

  if (!isSocialProvider(provider)) {
    throw new BadRequestError('Invalid provider');
  }

  const userData = await verifySocialToken(provider, { authToken, nonce });
  if (!userData) {
    throw new BadRequestError(`Invalid ${provider[0].toUpperCase()}${provider.slice(1)} token`);
  }

  const idField = SOCIAL_ID_FIELDS[provider];
  const socialId = userData[idField];
  if (!socialId) {
    throw new BadRequestError('Invalid social account data');
  }

  const trustedEmail = getTrustedEmail(userData);
  const updateData: Prisma.UserUpdateInput = { [idField]: socialId };

  // Check if social ID is already connected to another account
  const existingUser = await prisma.user.findFirst({
    where: {
      [idField]: socialId,
      NOT: { id: userId },
    },
  });

  if (existingUser) {
    throw new BadRequestError('This social account is already connected to another user');
  }

  if (trustedEmail) {
    const existingEmailUser = await prisma.user.findFirst({
      where: {
        email: trustedEmail,
        NOT: { id: userId },
      },
    });

    if (existingEmailUser) {
      throw new BadRequestError('This social account email is already used by another user');
    }

    if (currentUser.email === trustedEmail && !currentUser.emailVerified) {
      updateData.emailVerified = true;
      updateData.emailVerifiedAt = new Date();
    }
  }

  // Update user
  const updatedUser = await prisma.user.update({
    where: currentSessionWhere(currentUser),
    data: updateData,
  }).catch(handleEndedSession);

  res.json({
    message: `${provider} account connected successfully`,
    user: { ...serializeSettingsUser(updatedUser), ...serializeConnectedAccounts(updatedUser) },
  });
};

// Disconnect social account
export const disconnectSocialAccount = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { provider } = req.params;

  const updatedUser = await prisma.$transaction(async (tx) => {
    const user = requireCurrentSession(await lockAccount(tx, userId), req.user!.tokenVersion);

    if (!isSocialProvider(provider)) {
      throw new BadRequestError('Invalid provider');
    }
    if (!hasSignInMethod({ ...user, [SOCIAL_ID_FIELDS[provider]]: null })) {
      throw new BadRequestError('Cannot disconnect the only authentication method');
    }

    return tx.user.update({
      where: { id: userId },
      data: { [SOCIAL_ID_FIELDS[provider]]: null },
    });
  });

  res.json({
    message: `${provider} account disconnected successfully`,
    user: { ...serializeSettingsUser(updatedUser), ...serializeConnectedAccounts(updatedUser) },
  });
};

// Delete account: stop billing, revoke access, erase personal data
export const deleteAccount = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { password } = req.body;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new NotFoundError('User not found');
  }

  await requireCurrentPassword(user, password);

  const { activeStoreSubscriptions } = await deleteUserAccount(user);

  res.json({
    message: 'Account deleted successfully',
    // Apple and Google only let the customer cancel these, so tell them.
    activeStoreSubscriptions,
  });
};

// Get privacy policy
export const getPrivacyPolicy = async (_req: Request, res: Response): Promise<void> => {
  res.send(renderLegalPage('Privacy Policy'));
};

// Get terms of service
export const getTermsOfService = async (_req: Request, res: Response): Promise<void> => {
  res.send(renderLegalPage('Terms of Service'));
};

// Submit support request
export const submitSupportRequest = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  const { title, email, description, isBugReport = false } = req.body;

  const supportRequest = await prisma.$transaction(async (tx) => {
    const current = requireCurrentSession(await lockAccount(tx, userId), req.user!.tokenVersion);
    return tx.supportRequest.create({
      data: {
        userId,
        title,
        email: email || current.email || '',
        description,
        isBugReport,
        nextNotificationAt: new Date(),
      },
    });
  });

  res.status(201).json({
    message: 'Support request submitted successfully',
    requestId: supportRequest.id,
  });
};

// Get FAQs
export const getFAQs = async (_req: Request, res: Response): Promise<void> => {
  const faqs = await prisma.fAQ.findMany({
    where: { isActive: true },
    orderBy: [
      { sortOrder: 'asc' },
      { createdAt: 'desc' },
    ],
  });

  res.json(faqs);
};
