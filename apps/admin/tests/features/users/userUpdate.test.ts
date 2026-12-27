import { describe, expect, it } from 'vitest';
import type { UserDetail } from '../../../src/api/types';
import {
  createUserFormState,
  describeUserUpdate,
  getUnauthorizedUserUpdateFields,
  rebaseUserForm,
  type UserUpdatePayload,
} from '../../../src/features/users/userUpdate';

const user: UserDetail = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  phoneNumber: null,
  bio: null,
  birthdate: null,
  profilePhotoUrl: null,
  emailVerified: true,
  emailVerifiedAt: null,
  credits: 10,
  status: 'ACTIVE',
  isActive: true,
  isStaff: false,
  adminRole: null,
  adminMfaEnabled: false,
  attribution: null,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
  lastSeenAt: null,
  subscriptions: [],
  oneTimePurchases: [],
  _count: { subscriptions: 0, oneTimePurchases: 0 },
};

describe('fields a role may change', () => {
  const everything: UserUpdatePayload = {
    name: 'New',
    credits: 1,
    status: 'INACTIVE',
    isActive: false,
    isStaff: true,
    adminRole: 'SUPPORT',
    emailVerified: false,
    email: 'new@example.com',
    phoneNumber: '+15005550006',
  };
  const accessLabels = ['status', 'enabled state', 'staff access', 'admin role', 'email verification', 'email', 'phone number'];

  it.each([
    ['SUPER_ADMIN' as const, []],
    ['BILLING' as const, accessLabels],
    ['SUPPORT' as const, ['credits', ...accessLabels]],
    [null, ['credits', ...accessLabels]],
  ])('refuses the right fields for %s', (role, refused) => {
    expect(getUnauthorizedUserUpdateFields(everything, role)).toEqual(refused);
  });
});

describe('rebaseUserForm', () => {
  it('keeps edits and takes everything else from the server', () => {
    const form = { ...createUserFormState(user), name: 'Edited' };

    expect(rebaseUserForm(form, user, { ...user, name: 'Other', credits: 60 })).toMatchObject({ name: 'Edited', credits: '60' });
  });
});

describe('describeUserUpdate', () => {
  it('lists old and new values and says that the user is signed out', () => {
    expect(describeUserUpdate({ email: 'new@example.com', phoneNumber: '+15005550006', credits: 5, mfaCode: '123456' }, user, false)).toEqual({
      changes: ['Credits: 10 → 5', 'Email: ada@example.com → new@example.com', 'Phone number: none → +15005550006'],
      consequences: ['The user will be signed out on every device.', 'The new email will be marked as unverified.'],
    });
  });

  it('warns that disabling an account does not stop billing', () => {
    const review = describeUserUpdate({ status: 'INACTIVE', isActive: false }, user, false);

    expect(review.changes).toEqual(['Status: ACTIVE → INACTIVE', 'Enabled state: yes → no']);
    expect(review.consequences).toContainEqual(expect.stringContaining('Paid subscriptions are not cancelled'));
  });

  it('explains the effect on staff accounts', () => {
    const staff: UserDetail = { ...user, isStaff: true, adminRole: 'SUPER_ADMIN' };

    expect(describeUserUpdate({ isStaff: false, adminRole: null }, staff, false)).toEqual({
      changes: ['Staff access: yes → no', 'Admin role: SUPER ADMIN → None'],
      consequences: ['The user will be signed out on every device.', 'Admin access and the authenticator enrollment are removed.'],
    });
    expect(describeUserUpdate({ email: 'new@example.com' }, staff, true).consequences).toEqual([
      'You will be signed out.',
      'The new email is unverified, which blocks admin sign-in until it is verified.',
    ]);
    expect(describeUserUpdate({ adminRole: 'SUPER_ADMIN' }, user, false).consequences).toContain(
      'A super admin has full control, including over other admins.',
    );
  });

  it('has no consequences to report for credits alone', () => {
    expect(describeUserUpdate({ credits: 0 }, user, false)).toEqual({ changes: ['Credits: 10 → 0'], consequences: [] });
  });
});
