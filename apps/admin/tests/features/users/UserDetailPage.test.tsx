import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminRole, Product, SubscriptionPlan, UserDetail } from '../../../src/api/types';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  currentAdminRole: { value: 'SUPER_ADMIN' as AdminRole | null },
  currentAdminMfaEnabled: { value: true },
}));

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({
    apiFetch: mocks.apiFetch,
    user: {
      id: 'admin-1',
      name: 'Admin User',
      email: 'admin@example.com',
      isStaff: true,
      adminRole: mocks.currentAdminRole.value,
      adminMfaEnabled: mocks.currentAdminMfaEnabled.value,
      isActive: true,
      emailVerified: true,
    },
  }),
}));

import { UserDetailPage } from '../../../src/features/users/UserDetailPage';
import { buildUserUpdatePayload, userUpdateRequiresMfa } from '../../../src/features/users/userUpdate';
import { normalizeMfaCodeInput, parseMfaCode } from '../../../src/utils/adminMfa';
import { parseRequiredInteger } from '../../../src/utils/number';

const userDetail: UserDetail = {
  id: 'user-1',
  name: 'Ada User',
  email: 'ada@example.com',
  phoneNumber: null,
  bio: null,
  birthdate: null,
  profilePhotoUrl: null,
  emailVerified: true,
  emailVerifiedAt: '2024-01-01T00:00:00.000Z',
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
  _count: {
    subscriptions: 0,
    oneTimePurchases: 0,
  },
};

const plan: SubscriptionPlan = {
  id: 'plan-1',
  name: 'Pro',
  description: null,
  priceCents: 999,
  currency: 'USD',
  interval: 'MONTH',
  stripePriceId: null,
  appleProductId: null,
  googleProductId: null,
};

const product: Product = {
  id: 'product-1',
  name: 'Credits Pack',
  description: null,
  priceCents: 499,
  currency: 'USD',
  isConsumable: true,
  value: 50,
  metadata: null,
  stripeProductId: null,
  appleProductId: null,
  googleProductId: null,
};

const unchangedUserForm = {
  name: 'Ada User',
  email: 'ada@example.com',
  phoneNumber: '',
  bio: '',
  birthdate: '',
  profilePhotoUrl: '',
  credits: '10',
  status: 'ACTIVE' as const,
  isActive: true,
  isStaff: false,
  adminRole: '' as const,
  emailVerified: true,
};

function renderUserDetailPage() {
  return render(
    <MemoryRouter initialEntries={['/users/user-1']}>
      <Routes>
        <Route path="/users/:userId" element={<UserDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderUserDetailPageWithoutUserId() {
  return render(
    <MemoryRouter initialEntries={['/users']}>
      <Routes>
        <Route path="/users" element={<UserDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function mockApiFetch({
  user = userDetail,
  subscriptionPlans = [plan],
  catalogProducts = [product],
}: {
  user?: UserDetail;
  subscriptionPlans?: SubscriptionPlan[];
  catalogProducts?: Product[];
} = {}) {
  mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/api/admin/users/user-1' && init?.method === 'PATCH') {
      const { mfaCode: _mfaCode, ...body } = JSON.parse(String(init.body));

      return {
        ...user,
        ...body,
        credits: body.credits ?? user.credits,
      };
    }

    if (path === '/api/admin/users/user-1/subscriptions' && init?.method === 'POST') {
      return { id: 'subscription-1' };
    }

    if (path === '/api/admin/users/user-1/purchases' && init?.method === 'POST') {
      return { purchases: [{ id: 'purchase-1' }] };
    }

    if (path === '/api/admin/users/user-1') {
      return user;
    }

    if (path === '/api/admin/subscription-plans') {
      return subscriptionPlans;
    }

    if (path === '/api/admin/products') {
      return catalogProducts;
    }

    throw new Error(`Unexpected request: ${path}`);
  });
}

async function saveAndConfirm() {
  await userEvent.click(screen.getByRole('button', { name: /save user/i }));
  await userEvent.click(await screen.findByRole('button', { name: /confirm changes/i }));
}

function getMutationCalls() {
  return mocks.apiFetch.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
}

function getRequestBody(path: string, method: string) {
  const call = mocks.apiFetch.mock.calls.find(([requestPath, init]) => requestPath === path && init?.method === method);

  if (!call) {
    throw new Error(`Request was not made: ${method} ${path}`);
  }

  return JSON.parse(String(call[1]?.body));
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

describe('parseRequiredInteger', () => {
  it('returns whole numbers within the allowed range', () => {
    expect(parseRequiredInteger(' 25 ', 'Credits', 0, 100)).toBe(25);
  });

  it.each(['', '   ', 'abc', 'NaN', 'Infinity', '1e2', '1.5', '-1'])('rejects malformed value %j', (value) => {
    expect(() => parseRequiredInteger(value, 'Quantity', 1, 100)).toThrow('Quantity must be a whole number between 1 and 100.');
  });

  it('rejects values above the allowed range', () => {
    expect(() => parseRequiredInteger('101', 'Quantity', 1, 100)).toThrow('Quantity must be a whole number between 1 and 100.');
  });

  it('rejects integers that cannot be represented safely', () => {
    expect(() => parseRequiredInteger('9007199254740992', 'Quantity', 1, Number.MAX_VALUE)).toThrow(
      'Quantity must be a whole number between 1 and 1.7976931348623157e+308.',
    );
  });
});

describe('user update payload helpers', () => {
  it('does not send unchanged sensitive fields', () => {
    const payload = buildUserUpdatePayload(unchangedUserForm, userDetail);

    expect(payload).toEqual({});
    expect(userUpdateRequiresMfa(payload)).toBe(false);
  });

  it('does not assign a default role to unchanged staff users with no admin role', () => {
    const staffUserWithoutRole: UserDetail = {
      ...userDetail,
      isStaff: true,
      adminRole: null,
    };
    const payload = buildUserUpdatePayload(
      {
        ...unchangedUserForm,
        isStaff: true,
      },
      staffUserWithoutRole,
    );

    expect(payload).toEqual({});
  });

  it('normalizes non-sensitive edits without requiring MFA', () => {
    const payload = buildUserUpdatePayload(
      {
        ...unchangedUserForm,
        name: '  Updated User  ',
        bio: 'Hello',
      },
      userDetail,
    );

    expect(payload).toEqual({ name: 'Updated User', bio: 'Hello' });
    expect(userUpdateRequiresMfa(payload)).toBe(false);
  });

  it.each([
    ['email', { email: '  updated@example.com  ', emailVerified: false }, { email: 'updated@example.com' }],
    ['phone', { phoneNumber: '+15555550123' }, { phoneNumber: '+15555550123' }],
  ])('requires MFA to change the %s login identifier', (_label, change, expected) => {
    const payload = buildUserUpdatePayload({ ...unchangedUserForm, ...change }, userDetail);

    expect(payload).toEqual(expected);
    expect(userUpdateRequiresMfa(payload)).toBe(true);
  });

  it('sends nulls when optional profile fields are cleared', () => {
    const userWithOptionalFields: UserDetail = {
      ...userDetail,
      email: 'ada@example.com',
      phoneNumber: '+15555550123',
      bio: 'Existing bio',
      birthdate: '1990-05-06T00:00:00.000Z',
      profilePhotoUrl: 'https://example.com/avatar.png',
    };

    const payload = buildUserUpdatePayload(
      {
        ...unchangedUserForm,
        email: '   ',
        phoneNumber: '',
        bio: '',
        birthdate: '',
        profilePhotoUrl: '   ',
      },
      userWithOptionalFields,
    );

    expect(payload).toEqual({
      email: null,
      phoneNumber: null,
      bio: null,
      birthdate: null,
      profilePhotoUrl: null,
    });
    expect(userUpdateRequiresMfa(payload)).toBe(true);
  });

  it('removes admin role when staff access is removed', () => {
    const staffUser: UserDetail = {
      ...userDetail,
      isStaff: true,
      adminRole: 'BILLING',
    };

    const payload = buildUserUpdatePayload(
      {
        ...unchangedUserForm,
        isStaff: false,
      },
      staffUser,
    );

    expect(payload).toEqual({
      isStaff: false,
      adminRole: null,
    });
    expect(userUpdateRequiresMfa(payload)).toBe(true);
  });

  it('marks changed sensitive fields as requiring MFA', () => {
    const payload = buildUserUpdatePayload(
      {
        ...unchangedUserForm,
        credits: '25',
        isStaff: true,
      },
      userDetail,
    );

    expect(payload).toEqual({
      credits: 25,
      expectedCredits: 10,
      isStaff: true,
      adminRole: 'SUPPORT',
    });
    expect(userUpdateRequiresMfa(payload)).toBe(true);
    expect(userUpdateRequiresMfa({ adminRole: 'SUPPORT' })).toBe(true);
  });

  it('normalizes and validates admin MFA codes', () => {
    expect(normalizeMfaCodeInput('12a 3456')).toBe('123456');
    expect(parseMfaCode(' 123456 ')).toBe('123456');
    expect(() => parseMfaCode('12345')).toThrow('Admin MFA code must be 6 digits.');
    expect(() => parseMfaCode('12345a')).toThrow('Admin MFA code must be 6 digits.');
  });
});

describe('UserDetailPage numeric fields', () => {
  beforeEach(() => {
    mocks.apiFetch.mockReset();
    mocks.currentAdminRole.value = 'SUPER_ADMIN';
    mocks.currentAdminMfaEnabled.value = true;
    mockApiFetch();
  });

  it('blocks malformed credits before sending an update request', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.clear(screen.getByLabelText(/credits/i));
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('Credits must be a whole number between 0 and 2147483647.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('sends non-sensitive profile edits without MFA', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const nameInput = screen.getByLabelText(/^name$/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Grace User');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toEqual({ name: 'Grace User' }));
  });

  it('surfaces update failures without discarding the edited form state', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/users/user-1' && init?.method === 'PATCH') {
        throw new Error('User update rejected');
      }

      if (path === '/api/admin/users/user-1') {
        return userDetail;
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const nameInput = screen.getByLabelText(/^name$/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Grace User');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('User update rejected')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Grace User')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save user/i })).toBeEnabled();
  });

  it('does not send a patch request when there are no user changes', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('No changes to save.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('lets super admins update account access fields with MFA', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /status/i }), 'INACTIVE');
    expect(screen.getByLabelText(/enabled/i)).not.toBeChecked();
    await userEvent.click(screen.getByLabelText(/staff access/i));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /admin role/i }), 'BILLING');
    await userEvent.click(screen.getByLabelText(/email verified/i));
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], '123456');
    await saveAndConfirm();

    await waitFor(() => {
      expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toEqual({
        status: 'INACTIVE',
        isActive: false,
        isStaff: true,
        adminRole: 'BILLING',
        emailVerified: false,
        mfaCode: '123456',
      });
    });
  });

  it('hides sensitive billing and access controls from support admins', async () => {
    mocks.currentAdminRole.value = 'SUPPORT';

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.queryByLabelText(/credits/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/admin mfa code/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /apply subscription/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /grant purchase/i })).not.toBeInTheDocument();
    expect(screen.getByText(/support admins can edit profile fields only/i)).toBeInTheDocument();
  });

  it('renders read-only billing guidance when the admin has no role', async () => {
    mocks.currentAdminRole.value = null;

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.queryByLabelText(/credits/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /apply subscription/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /grant purchase/i })).not.toBeInTheDocument();
    expect(screen.getByText(/your None role can view subscription and purchase history/i)).toBeInTheDocument();
  });

  it('lets billing admins edit credits and grants but not account access', async () => {
    mocks.currentAdminRole.value = 'BILLING';

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByLabelText(/credits/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /apply subscription/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /grant purchase/i })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /status/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/staff access/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /admin role/i })).not.toBeInTheDocument();
  });

  it('lets billing admins without MFA save profile edits but blocks sensitive billing controls', async () => {
    mocks.currentAdminRole.value = 'BILLING';
    mocks.currentAdminMfaEnabled.value = false;

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.queryByLabelText(/credits/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /apply subscription/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /grant purchase/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/admin mfa code/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /set up admin mfa/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/set up admin MFA before changing sensitive user fields or billing grants/i)).toBeInTheDocument();
    expect(screen.getByText(/granting subscriptions and purchases requires admin MFA enrollment/i)).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/^name$/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Grace User');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toEqual({ name: 'Grace User' }));
  });

  it('requires MFA enrollment before super admins can change account access', async () => {
    mocks.currentAdminRole.value = 'SUPER_ADMIN';
    mocks.currentAdminMfaEnabled.value = false;

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.queryByRole('combobox', { name: /status/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /admin role/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/staff access/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/admin mfa code/i)).not.toBeInTheDocument();
    expect(screen.getByText(/set up admin MFA before changing sensitive user fields or billing grants/i)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /set up admin mfa/i })[0]).toHaveAttribute('href', '/login');
  });

  it('renders an empty email form value when the user has no email address', async () => {
    mocks.apiFetch.mockReset();
    mockApiFetch({
      user: {
        ...userDetail,
        email: null,
      },
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByLabelText(/^email$/i)).toHaveValue('');
  });

  it('sends normalized optional profile edits from the account form', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.clear(screen.getByLabelText(/^email$/i));
    await userEvent.type(screen.getByLabelText(/^email$/i), '  updated@example.com  ');
    await userEvent.type(screen.getByLabelText(/phone/i), '+15555550123');
    await userEvent.type(screen.getByLabelText(/birthdate/i), '1990-05-06');
    await userEvent.type(screen.getByLabelText(/profile photo url/i), '  https://example.com/avatar.png  ');
    await userEvent.type(screen.getByLabelText(/bio/i), 'Updated bio');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], '123456');
    await saveAndConfirm();

    await waitFor(() => {
      expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toEqual({
        email: 'updated@example.com',
        phoneNumber: '+15555550123',
        birthdate: '1990-05-06',
        profilePhotoUrl: 'https://example.com/avatar.png',
        bio: 'Updated bio',
        mfaCode: '123456',
      });
    });
  });

  it('shows MFA recovery guidance for staff admin accounts', async () => {
    mockApiFetch({
      user: {
        ...userDetail,
        isStaff: true,
        adminRole: 'BILLING',
        adminMfaEnabled: true,
      },
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByText('Admin MFA Recovery')).toBeInTheDocument();
    expect(screen.getByText(/remove staff access and save with your MFA code/i)).toBeInTheDocument();
    expect(screen.getByText(/backend clears their admin MFA secret/i)).toBeInTheDocument();
  });

  it.each([
    ['SUPPORT', true],
    ['BILLING', true],
    ['SUPER_ADMIN', false],
  ] as const)('does not let %s with MFA=%s edit email or phone', async (role, hasMfa) => {
    mocks.currentAdminRole.value = role;
    mocks.currentAdminMfaEnabled.value = hasMfa;

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByLabelText(/^email$/i)).toBeDisabled();
    expect(screen.getByLabelText(/^phone$/i)).toBeDisabled();
    expect(screen.getByLabelText(/^name$/i)).toBeEnabled();
  });

  it('asks for an MFA code before changing an email', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.type(screen.getByLabelText(/^email$/i), '.au');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('Admin MFA code must be 6 digits.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('lets only super admins save changes to a staff account', async () => {
    mocks.currentAdminRole.value = 'SUPPORT';
    mocks.apiFetch.mockReset();
    mockApiFetch({ user: { ...userDetail, isStaff: true, adminRole: 'BILLING' } });

    renderUserDetailPage();

    expect(await screen.findByRole('button', { name: /save user/i })).toBeDisabled();
    expect(screen.getByText(/only a super admin can change it/i)).toBeInTheDocument();
  });

  it('shows the access decision made by the server', async () => {
    const subscription = {
      id: 'sub-1',
      status: 'ACTIVE',
      provider: 'STRIPE',
      currentPeriodStart: '2024-01-01T00:00:00.000Z',
      currentPeriodEnd: '2099-01-01T00:00:00.000Z',
      canceledAt: null,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      stripeSubscriptionId: null,
      appleOriginalTransactionId: null,
      googlePurchaseToken: null,
      plan,
    };
    mocks.apiFetch.mockReset();
    mockApiFetch({
      user: {
        ...userDetail,
        subscriptions: [
          { ...subscription, isEntitled: false },
          { ...subscription, id: 'sub-2', isEntitled: true },
        ],
      },
    });

    renderUserDetailPage();

    expect(await screen.findByText('No access')).toBeInTheDocument();
    expect(screen.getByText('Has access')).toBeInTheDocument();
  });

  it('requires an address and an explicit choice to verify a replacement email', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });
    const address = screen.getByLabelText(/^email$/i);
    const verified = screen.getByRole('checkbox', { name: /email verified/i });

    expect(verified).toBeChecked();
    await userEvent.clear(address);
    expect(verified).not.toBeChecked();
    expect(verified).toBeDisabled();
    await userEvent.type(address, 'replacement@example.com');
    expect(verified).toBeEnabled();
    expect(verified).not.toBeChecked();
    await userEvent.click(verified);
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], '123456');
    await saveAndConfirm();

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toMatchObject({
      email: 'replacement@example.com', emailVerified: true, mfaCode: '123456',
    }));
  });

  it('blocks sensitive user edits without MFA before sending an update request', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const creditsInput = screen.getByLabelText(/credits/i);
    await userEvent.clear(creditsInput);
    await userEvent.type(creditsInput, '25');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('Admin MFA code must be 6 digits.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('blocks sensitive fields if the admin role changes before save', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const creditsInput = screen.getByLabelText(/credits/i);
    await userEvent.clear(creditsInput);
    await userEvent.type(creditsInput, '25');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /status/i }), 'INACTIVE');

    mocks.currentAdminRole.value = 'SUPPORT';
    await userEvent.type(screen.getByLabelText(/^name$/i), ' Jr');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('Your admin role cannot update credits, status, enabled state.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('uses a safe fallback when user updates fail with non-Error values', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/users/user-1' && init?.method === 'PATCH') {
        throw 'save failed';
      }

      if (path === '/api/admin/users/user-1') {
        return userDetail;
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const nameInput = screen.getByLabelText(/^name$/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Grace User');
    await userEvent.click(screen.getByRole('button', { name: /save user/i }));

    expect(await screen.findByText('Unable to update user')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Grace User')).toBeInTheDocument();
  });

  it('sends valid credits as an integer', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    const creditsInput = screen.getByLabelText(/credits/i);
    await userEvent.clear(creditsInput);
    await userEvent.type(creditsInput, '25');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], '123456');
    await saveAndConfirm();

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toMatchObject({ credits: 25, mfaCode: '123456' }));
  });

  it('lets super admins remove staff access and clears the admin role', async () => {
    mocks.apiFetch.mockReset();
    mockApiFetch({
      user: {
        ...userDetail,
        isStaff: true,
        adminRole: 'BILLING',
        adminMfaEnabled: true,
      },
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    await userEvent.click(screen.getByLabelText(/staff access/i));
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[0], '123456');
    await saveAndConfirm();

    await waitFor(() => {
      expect(getRequestBody('/api/admin/users/user-1', 'PATCH')).toEqual({
        isStaff: false,
        adminRole: null,
        mfaCode: '123456',
      });
    });
  });

  it('blocks malformed subscription hours before sending a grant request', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    const hoursInput = screen.getByLabelText(/hours to add/i);
    await userEvent.clear(hoursInput);
    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));

    expect(await screen.findByText('Hours to add must be a whole number between 1 and 8760.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('sends valid subscription hours as an integer', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    const hoursInput = screen.getByLabelText(/hours to add/i);
    await userEvent.clear(hoursInput);
    await userEvent.type(hoursInput, '48');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[1], '123456');
    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1/subscriptions', 'POST')).toEqual({ planId: 'plan-1', hours: 48, requestId: expect.any(String), mfaCode: '123456' }));
  });

  it('surfaces subscription grant failures and leaves the selected grant inputs intact', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/users/user-1/subscriptions' && init?.method === 'POST') {
        throw new Error('Subscription grant rejected');
      }

      if (path === '/api/admin/users/user-1') {
        return userDetail;
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    const hoursInput = screen.getByLabelText(/hours to add/i);
    await userEvent.clear(hoursInput);
    await userEvent.type(hoursInput, '72');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[1], '123456');
    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));

    expect(await screen.findByText('Subscription grant rejected')).toBeInTheDocument();
    expect(screen.getByDisplayValue('72')).toBeInTheDocument();
    expect(screen.getByDisplayValue('123456')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /apply subscription/i })).toBeEnabled();
  });

  it('uses a safe fallback when subscription grants fail with non-Error values', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/users/user-1/subscriptions' && init?.method === 'POST') {
        throw 'network failed';
      }

      if (path === '/api/admin/users/user-1') {
        return userDetail;
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[1], '123456');
    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));

    expect(await screen.findByText('Unable to update subscription')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /apply subscription/i })).toBeEnabled();
  });

  it('uses the selected plan and product when granting billing items', async () => {
    const secondPlan: SubscriptionPlan = {
      ...plan,
      id: 'plan-2',
      name: 'Annual Pro',
      interval: 'YEAR',
      priceCents: 9999,
    };
    const secondProduct: Product = {
      ...product,
      id: 'product-2',
      name: 'Large Credits Pack',
      value: 200,
    };

    mocks.apiFetch.mockReset();
    mockApiFetch({ subscriptionPlans: [plan, secondPlan], catalogProducts: [product, secondProduct] });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    await userEvent.selectOptions(screen.getByLabelText(/^plan$/i), 'plan-2');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[1], '654321');
    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));

    await waitFor(() => {
      expect(getRequestBody('/api/admin/users/user-1/subscriptions', 'POST')).toEqual({
        planId: 'plan-2',
        hours: 24,
        requestId: expect.any(String),
        mfaCode: '654321',
      });
    });

    await userEvent.selectOptions(screen.getByLabelText(/^product$/i), 'product-2');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[2], '123456');
    await userEvent.click(screen.getByRole('button', { name: /grant purchase/i }));

    await waitFor(() => {
      expect(getRequestBody('/api/admin/users/user-1/purchases', 'POST')).toEqual({
        productId: 'product-2',
        quantity: 1,
        requestId: expect.any(String),
        mfaCode: '123456',
      });
    });
  });

  it('does not grant billing items when no plan or product exists', async () => {
    mocks.apiFetch.mockReset();
    mockApiFetch({ subscriptionPlans: [], catalogProducts: [] });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /apply subscription/i });

    await userEvent.click(screen.getByRole('button', { name: /apply subscription/i }));
    await userEvent.click(screen.getByRole('button', { name: /grant purchase/i }));

    expect(getMutationCalls()).toHaveLength(0);
  });

  it('blocks malformed purchase quantity before sending a grant request', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /grant purchase/i });

    const quantityInput = screen.getByLabelText(/quantity/i);
    await userEvent.clear(quantityInput);
    await userEvent.type(quantityInput, '1.5');
    await userEvent.click(screen.getByRole('button', { name: /grant purchase/i }));

    expect(await screen.findByText('Quantity must be a whole number between 1 and 100.')).toBeInTheDocument();
    expect(getMutationCalls()).toHaveLength(0);
  });

  it('sends valid purchase quantity as an integer', async () => {
    renderUserDetailPage();
    await screen.findByRole('button', { name: /grant purchase/i });

    const quantityInput = screen.getByLabelText(/quantity/i);
    await userEvent.clear(quantityInput);
    await userEvent.type(quantityInput, '3');
    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[2], '123456');
    await userEvent.click(screen.getByRole('button', { name: /grant purchase/i }));

    await waitFor(() => expect(getRequestBody('/api/admin/users/user-1/purchases', 'POST')).toEqual({ productId: 'product-1', quantity: 3, requestId: expect.any(String), mfaCode: '123456' }));
  });

  it('uses a safe fallback when purchase grants fail with non-Error values', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/admin/users/user-1/purchases' && init?.method === 'POST') {
        throw 'network failed';
      }

      if (path === '/api/admin/users/user-1') {
        return userDetail;
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /grant purchase/i });

    await userEvent.type(screen.getAllByLabelText(/admin mfa code/i)[2], '123456');
    await userEvent.click(screen.getByRole('button', { name: /grant purchase/i }));

    expect(await screen.findByText('Unable to grant purchase')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /grant purchase/i })).toBeEnabled();
  });

  it('shows a route error and skips API calls when the user id param is missing', () => {
    renderUserDetailPageWithoutUserId();

    expect(screen.getByText('User id is missing from the route.')).toBeInTheDocument();
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it('surfaces user detail loading failures while mounted', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/api/admin/users/user-1') {
        throw new Error('User detail unavailable');
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();

    expect(await screen.findByText('User detail unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Loading user detail...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('uses a safe user detail loading fallback for non-Error failures', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/api/admin/users/user-1') {
        throw 'load failed';
      }

      if (path === '/api/admin/subscription-plans') {
        return [plan];
      }

      if (path === '/api/admin/products') {
        return [product];
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUserDetailPage();

    expect(await screen.findByText('Unable to load user')).toBeInTheDocument();
    expect(screen.queryByText('Loading user detail...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('ignores successful user detail loads after the route unmounts', async () => {
    const userRequest = createDeferred<UserDetail>();
    const plansRequest = createDeferred<SubscriptionPlan[]>();
    const productsRequest = createDeferred<Product[]>();

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/admin/users/user-1') {
        return userRequest.promise;
      }

      if (path === '/api/admin/subscription-plans') {
        return plansRequest.promise;
      }

      if (path === '/api/admin/products') {
        return productsRequest.promise;
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    const { unmount } = renderUserDetailPage();
    expect(await screen.findByText('Loading user detail...')).toBeInTheDocument();

    unmount();

    await act(async () => {
      userRequest.resolve(userDetail);
      plansRequest.resolve([plan]);
      productsRequest.resolve([product]);
      await Promise.all([userRequest.promise, plansRequest.promise, productsRequest.promise]);
    });

    expect(mocks.apiFetch).toHaveBeenCalledTimes(3);
  });

  it('ignores failed user detail loads after the route unmounts', async () => {
    const userRequest = createDeferred<UserDetail>();
    const plansRequest = createDeferred<SubscriptionPlan[]>();
    const productsRequest = createDeferred<Product[]>();

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/admin/users/user-1') {
        return userRequest.promise;
      }

      if (path === '/api/admin/subscription-plans') {
        return plansRequest.promise;
      }

      if (path === '/api/admin/products') {
        return productsRequest.promise;
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    const { unmount } = renderUserDetailPage();
    expect(await screen.findByText('Loading user detail...')).toBeInTheDocument();

    unmount();

    await act(async () => {
      userRequest.reject(new Error('Load finished too late'));
      plansRequest.resolve([plan]);
      productsRequest.resolve([product]);
      await Promise.resolve();
    });

    expect(mocks.apiFetch).toHaveBeenCalledTimes(3);
  });

  it('renders attribution, subscription, and purchase history from the loaded user', async () => {
    const userWithHistory: UserDetail = {
      ...userDetail,
      attribution: {
        latestUtmSource: 'google',
        appsflyerCampaign: 'launch-campaign',
        latestLandingPath: '/pricing',
        platform: 'ios',
      },
      subscriptions: [
        {
          id: 'subscription-1',
          status: 'ACTIVE',
          provider: 'ADMIN',
          isEntitled: false,
          currentPeriodStart: '2024-02-01T00:00:00.000Z',
          currentPeriodEnd: '2024-03-01T00:00:00.000Z',
          canceledAt: null,
          createdAt: '2024-02-01T00:00:00.000Z',
          updatedAt: '2024-02-01T00:00:00.000Z',
          stripeSubscriptionId: null,
          appleOriginalTransactionId: null,
          googlePurchaseToken: null,
          plan,
        },
      ],
      oneTimePurchases: [
        {
          id: 'purchase-1',
          amountCents: 499,
          currency: 'USD',
          status: 'SUCCEEDED',
          provider: 'ADMIN',
          createdAt: '2024-02-02T00:00:00.000Z',
          updatedAt: '2024-02-02T00:00:00.000Z',
          stripePaymentIntentId: null,
          appleTransactionId: null,
          googleOrderId: null,
          product,
        },
      ],
      _count: {
        subscriptions: 1,
        oneTimePurchases: 1,
      },
    };

    mocks.apiFetch.mockReset();
    mockApiFetch({ user: userWithHistory });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByText('Ads Network')).toBeInTheDocument();
    expect(screen.getAllByText('google')).toHaveLength(2);
    expect(screen.getByText('Campaign')).toBeInTheDocument();
    expect(screen.getByText('launch-campaign')).toBeInTheDocument();
    expect(screen.getByText('Landing Path')).toBeInTheDocument();
    expect(screen.getByText('/pricing')).toBeInTheDocument();
    expect(screen.getByText(/"latestUtmSource": "google"/)).toBeInTheDocument();
    expect(screen.getAllByText('ADMIN')).toHaveLength(2);
    expect(screen.getAllByText('ACTIVE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('SUCCEEDED')).toBeInTheDocument();
    expect(screen.getAllByText('Pro').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Credits Pack').length).toBeGreaterThanOrEqual(1);
  });

  it('renders alternate provider and status tones in subscription and purchase history', async () => {
    const userWithHistory: UserDetail = {
      ...userDetail,
      subscriptions: [
        {
          id: 'subscription-expired',
          status: 'EXPIRED',
          provider: 'STRIPE',
          isEntitled: false,
          currentPeriodStart: '2024-01-01T00:00:00.000Z',
          currentPeriodEnd: '2024-02-01T00:00:00.000Z',
          canceledAt: null,
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-02-01T00:00:00.000Z',
          stripeSubscriptionId: 'sub_123',
          appleOriginalTransactionId: null,
          googlePurchaseToken: null,
          plan,
        },
        {
          id: 'subscription-canceled',
          status: 'CANCELED',
          provider: 'APPLE',
          isEntitled: false,
          currentPeriodStart: null,
          currentPeriodEnd: null,
          canceledAt: '2024-02-15T00:00:00.000Z',
          createdAt: '2024-02-01T00:00:00.000Z',
          updatedAt: '2024-02-15T00:00:00.000Z',
          stripeSubscriptionId: null,
          appleOriginalTransactionId: 'apple-original-1',
          googlePurchaseToken: null,
          plan,
        },
      ],
      oneTimePurchases: [
        {
          id: 'purchase-failed',
          amountCents: 499,
          currency: 'USD',
          status: 'FAILED',
          provider: 'STRIPE',
          createdAt: '2024-02-02T00:00:00.000Z',
          updatedAt: '2024-02-02T00:00:00.000Z',
          stripePaymentIntentId: 'pi_failed',
          appleTransactionId: null,
          googleOrderId: null,
          product,
        },
        {
          id: 'purchase-pending',
          amountCents: 499,
          currency: 'USD',
          status: 'PENDING',
          provider: 'GOOGLE',
          createdAt: '2024-02-03T00:00:00.000Z',
          updatedAt: '2024-02-03T00:00:00.000Z',
          stripePaymentIntentId: null,
          appleTransactionId: null,
          googleOrderId: 'gpa.pending',
          product,
        },
      ],
      _count: {
        subscriptions: 2,
        oneTimePurchases: 2,
      },
    };

    mocks.apiFetch.mockReset();
    mockApiFetch({ user: userWithHistory });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getAllByText('STRIPE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('APPLE')).toBeInTheDocument();
    expect(screen.getByText('GOOGLE')).toBeInTheDocument();
    expect(screen.getByText('EXPIRED')).toBeInTheDocument();
    expect(screen.getByText('CANCELED')).toBeInTheDocument();
    expect(screen.getByText('FAILED')).toBeInTheDocument();
    expect(screen.getByText('PENDING')).toBeInTheDocument();
  });

  it('formats scalar attribution values and falls back past blank strings', async () => {
    mocks.apiFetch.mockReset();
    mockApiFetch({
      user: {
        ...userDetail,
        attribution: {
          latestUtmSource: '   ',
          utmSource: 'fallback-source',
          latestUtmCampaign: null,
          platform: false,
          latestLandingPath: 123,
        },
      },
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getAllByText('fallback-source').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('null').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('false').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('123').length).toBeGreaterThanOrEqual(1);
  });

  it('explains when attribution exists without recognized campaign fields', async () => {
    mocks.apiFetch.mockReset();
    mockApiFetch({
      user: {
        ...userDetail,
        attribution: {
          nestedOnly: { source: 'partner' },
        },
      },
    });

    renderUserDetailPage();
    await screen.findByRole('button', { name: /save user/i });

    expect(screen.getByText('Attribution data exists but does not include the common campaign fields.')).toBeInTheDocument();
  });
});
