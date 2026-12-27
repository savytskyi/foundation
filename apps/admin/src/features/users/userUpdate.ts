import type { AdminRole, UserDetail } from '../../api/types';
import { canManageBilling, formatAdminRole } from '../../utils/adminRoles';
import { formatDateInput } from '../../utils/format';
import { parseRequiredInteger } from '../../utils/number';

export const MAX_CREDITS = 2_147_483_647;

export type UserFormState = {
  name: string;
  email: string;
  phoneNumber: string;
  bio: string;
  birthdate: string;
  profilePhotoUrl: string;
  credits: string;
  status: 'ACTIVE' | 'INACTIVE';
  isActive: boolean;
  isStaff: boolean;
  adminRole: AdminRole | '';
  emailVerified: boolean;
};

export type UserUpdatePayload = {
  name?: string;
  email?: string | null;
  phoneNumber?: string | null;
  bio?: string | null;
  birthdate?: string | null;
  profilePhotoUrl?: string | null;
  credits?: number;
  /** The credits this form was opened with. The backend refuses the change if they moved on. */
  expectedCredits?: number;
  status?: 'ACTIVE' | 'INACTIVE';
  isActive?: boolean;
  isStaff?: boolean;
  adminRole?: AdminRole | null;
  emailVerified?: boolean;
  mfaCode?: string;
};

const SENSITIVE_USER_UPDATE_FIELDS = [
  'credits',
  'status',
  'isActive',
  'isStaff',
  'adminRole',
  'emailVerified',
  'email',
  'phoneNumber',
] as const satisfies readonly (keyof UserUpdatePayload)[];
type SensitiveUserUpdateField = (typeof SENSITIVE_USER_UPDATE_FIELDS)[number];
const SUPER_ADMIN_USER_UPDATE_FIELDS = [
  'status',
  'isActive',
  'isStaff',
  'adminRole',
  'emailVerified',
  // Login identifiers: whoever controls them can take over the account.
  'email',
  'phoneNumber',
] as const satisfies readonly SensitiveUserUpdateField[];
const USER_UPDATE_FIELD_LABELS: Record<SensitiveUserUpdateField, string> = {
  credits: 'credits',
  status: 'status',
  isActive: 'enabled state',
  isStaff: 'staff access',
  adminRole: 'admin role',
  emailVerified: 'email verification',
  email: 'email',
  phoneNumber: 'phone number',
};

function hasPayloadField(payload: UserUpdatePayload, field: keyof UserUpdatePayload): boolean {
  return Object.prototype.hasOwnProperty.call(payload, field);
}

/** Labels of the changed fields this role may not change. The backend refuses them too. */
export function getUnauthorizedUserUpdateFields(
  payload: UserUpdatePayload,
  adminRole: AdminRole | null | undefined,
): string[] {
  const unauthorizedFields: SensitiveUserUpdateField[] = [];

  if (hasPayloadField(payload, 'credits') && !canManageBilling(adminRole)) {
    unauthorizedFields.push('credits');
  }

  if (adminRole !== 'SUPER_ADMIN') {
    unauthorizedFields.push(...SUPER_ADMIN_USER_UPDATE_FIELDS.filter((field) => hasPayloadField(payload, field)));
  }

  return unauthorizedFields.map((field) => USER_UPDATE_FIELD_LABELS[field]);
}

function normalizeOptionalTrimmed(value: string): string | null {
  const trimmedValue = value.trim();

  return trimmedValue || null;
}

export function createUserFormState(user: UserDetail): UserFormState {
  return {
    name: user.name,
    email: user.email ?? '',
    phoneNumber: user.phoneNumber ?? '',
    bio: user.bio ?? '',
    birthdate: formatDateInput(user.birthdate),
    profilePhotoUrl: user.profilePhotoUrl ?? '',
    credits: String(user.credits),
    status: user.status,
    isActive: user.isActive,
    isStaff: user.isStaff,
    adminRole: user.adminRole ?? '',
    emailVerified: user.emailVerified,
  };
}

export function buildUserUpdatePayload(form: UserFormState, user: UserDetail): UserUpdatePayload {
  const payload: UserUpdatePayload = {};
  const name = form.name.trim();
  const email = normalizeOptionalTrimmed(form.email);
  const phoneNumber = normalizeOptionalTrimmed(form.phoneNumber);
  const bio = form.bio || null;
  const birthdate = form.birthdate || null;
  const profilePhotoUrl = normalizeOptionalTrimmed(form.profilePhotoUrl);
  const credits = parseRequiredInteger(form.credits, 'Credits', 0, MAX_CREDITS);
  const adminRole = form.isStaff
    ? form.adminRole || (user.isStaff ? null : 'SUPPORT')
    : null;

  if (name !== user.name) {
    payload.name = name;
  }

  if (email !== user.email) {
    payload.email = email;
  }

  if (phoneNumber !== user.phoneNumber) {
    payload.phoneNumber = phoneNumber;
  }

  if (bio !== user.bio) {
    payload.bio = bio;
  }

  if (birthdate !== (formatDateInput(user.birthdate) || null)) {
    payload.birthdate = birthdate;
  }

  if (profilePhotoUrl !== user.profilePhotoUrl) {
    payload.profilePhotoUrl = profilePhotoUrl;
  }

  if (credits !== user.credits) {
    payload.credits = credits;
    payload.expectedCredits = user.credits;
  }

  if (form.status !== user.status) {
    payload.status = form.status;
  }

  if (form.isActive !== user.isActive) {
    payload.isActive = form.isActive;
  }

  if (form.isStaff !== user.isStaff) {
    payload.isStaff = form.isStaff;
  }

  if (adminRole !== user.adminRole) {
    payload.adminRole = adminRole;
  }

  if (email && form.emailVerified !== (email === user.email && user.emailVerified)) {
    payload.emailVerified = form.emailVerified;
  }

  return payload;
}

export function userUpdateRequiresMfa(payload: UserUpdatePayload): boolean {
  return SENSITIVE_USER_UPDATE_FIELDS.some((field) => hasPayloadField(payload, field));
}

export function hasUserFormChanges(form: UserFormState, user: UserDetail): boolean {
  const savedForm = createUserFormState(user);

  return Object.entries(form).some(([field, value]) => value !== savedForm[field as keyof UserFormState]);
}

/** Moves a form onto newer server data and keeps the fields the admin has edited. */
export function rebaseUserForm(form: UserFormState, previousUser: UserDetail, nextUser: UserDetail): UserFormState {
  const previousForm = createUserFormState(previousUser);
  const edits = Object.entries(form).filter(([field, value]) => value !== previousForm[field as keyof UserFormState]);

  return { ...createUserFormState(nextUser), ...Object.fromEntries(edits) };
}

export type UserUpdateReview = { changes: string[]; consequences: string[] };

function formatReviewValue(value: string | number | boolean | null | undefined): string {
  if (typeof value === 'boolean') {
    return value ? 'yes' : 'no';
  }

  return value === null || value === undefined || value === '' ? 'none' : String(value);
}

/** What a sensitive update changes and what follows from it, for the admin to confirm. */
export function describeUserUpdate(payload: UserUpdatePayload, user: UserDetail, isOwnAccount: boolean): UserUpdateReview {
  const changes = SENSITIVE_USER_UPDATE_FIELDS.filter((field) => hasPayloadField(payload, field)).map((field) => {
    const [from, to] = field === 'adminRole'
      ? [formatAdminRole(user.adminRole), formatAdminRole(payload.adminRole)]
      : [formatReviewValue(user[field]), formatReviewValue(payload[field])];
    const label = USER_UPDATE_FIELD_LABELS[field];

    return `${label[0].toUpperCase()}${label.slice(1)}: ${from} → ${to}`;
  });
  const consequences: string[] = [];

  if (['email', 'phoneNumber', 'status', 'isActive', 'isStaff', 'adminRole'].some((field) => field in payload)) {
    consequences.push(isOwnAccount ? 'You will be signed out.' : 'The user will be signed out on every device.');
  }

  if (payload.email !== undefined && payload.emailVerified !== true) {
    consequences.push(
      user.isStaff
        ? 'The new email is unverified, which blocks admin sign-in until it is verified.'
        : 'The new email will be marked as unverified.',
    );
  }

  if (payload.status === 'INACTIVE') {
    consequences.push('The user cannot sign in while disabled. Paid subscriptions are not cancelled and keep billing.');
  }

  if (payload.isStaff === false) {
    consequences.push('Admin access and the authenticator enrollment are removed.');
  }

  if (payload.adminRole === 'SUPER_ADMIN') {
    consequences.push('A super admin has full control, including over other admins.');
  }

  return { changes, consequences };
}
