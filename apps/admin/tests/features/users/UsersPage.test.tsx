import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserListItem, UserListResponse } from '../../../src/api/types';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock('../../../src/app/AuthProvider', () => ({
  useAuth: () => ({
    apiFetch: mocks.apiFetch,
  }),
}));

import { UsersPage } from '../../../src/features/users/UsersPage';

function makeUser(overrides: Partial<UserListItem> = {}): UserListItem {
  const base: UserListItem = {
    id: 'user-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phoneNumber: '+15555550123',
    isStaff: false,
    adminRole: null,
    adminMfaEnabled: false,
    isActive: true,
    status: 'ACTIVE',
    emailVerified: true,
    credits: 10,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    lastSeenAt: null,
    _count: {
      subscriptions: 1,
      oneTimePurchases: 2,
    },
  };

  return {
    ...base,
    ...overrides,
    _count: {
      ...base._count,
      ...(overrides._count ?? {}),
    },
  };
}

function listResponse(items: UserListItem[], overrides: Partial<UserListResponse> = {}): UserListResponse {
  return {
    items,
    page: 1,
    pageSize: 20,
    total: items.length,
    ...overrides,
  };
}

function renderUsersPage() {
  return render(
    <MemoryRouter>
      <UsersPage />
    </MemoryRouter>,
  );
}

function expectRequest(path: string) {
  expect(mocks.apiFetch.mock.calls.map(([requestPath]) => requestPath)).toContain(path);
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

describe('UsersPage', () => {
  beforeEach(() => {
    mocks.apiFetch.mockReset();
  });

  it('loads and renders user rows with account state and detail links', async () => {
    mocks.apiFetch.mockResolvedValueOnce(
      listResponse([
        makeUser({
          id: 'user-1',
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          phoneNumber: null,
          isStaff: true,
          credits: 42,
          lastSeenAt: '2024-02-03T10:30:00.000Z',
          _count: { subscriptions: 2, oneTimePurchases: 3 },
        }),
        makeUser({
          id: 'user-2',
          name: 'Grace Hopper',
          email: null,
          phoneNumber: '+15555550124',
          status: 'INACTIVE',
          isActive: false,
          credits: 0,
          _count: { subscriptions: 0, oneTimePurchases: 0 },
        }),
      ]),
    );

    renderUsersPage();

    const adaLink = await screen.findByRole('link', { name: 'Ada Lovelace' });

    expect(adaLink).toHaveAttribute('href', '/users/user-1');
    expect(screen.getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute('href', '/users/user-2');
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(screen.getByText('Staff')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getAllByText('Not set').length).toBeGreaterThanOrEqual(1);
    expectRequest('/api/admin/users?search=&page=1&pageSize=20');
  });

  it('trims and URL-encodes searches while resetting pagination to the first page', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/api/admin/users?search=&page=1&pageSize=20') {
        return listResponse([makeUser({ id: 'user-1', name: 'First Page User' })], { total: 45 });
      }

      if (path === '/api/admin/users?search=&page=2&pageSize=20') {
        return listResponse([makeUser({ id: 'user-2', name: 'Second Page User' })], { page: 2, total: 45 });
      }

      if (path === '/api/admin/users?search=&page=3&pageSize=20') {
        return listResponse([makeUser({ id: 'user-3', name: 'Third Page User' })], { page: 3, total: 45 });
      }

      if (path === '/api/admin/users?search=Ada%20%2B%20Team%40example.com&page=1&pageSize=20') {
        return listResponse([], { total: 0 });
      }

      throw new Error(`Unexpected request: ${path}`);
    });

    renderUsersPage();

    expect(await screen.findByText('First Page User')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /next/i }));

    expect(await screen.findByText('Second Page User')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /previous/i }));

    expect(await screen.findByText('First Page User')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /next/i }));

    expect(await screen.findByText('Second Page User')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText(/search by id/i), '  Ada + Team@example.com  ');
    await userEvent.click(screen.getByRole('button', { name: /search/i }));

    expect(await screen.findByText('No users matched this search.')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expectRequest('/api/admin/users?search=Ada%20%2B%20Team%40example.com&page=1&pageSize=20');
  });

  it('surfaces loading failures without leaving the table stuck in a loading state', async () => {
    mocks.apiFetch.mockRejectedValueOnce(new Error('Backend unavailable'));

    renderUsersPage();

    expect(await screen.findByText('Backend unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Loading users...')).not.toBeInTheDocument();
    expect(screen.queryByText('No users matched this search.')).not.toBeInTheDocument();

    mocks.apiFetch.mockResolvedValueOnce(listResponse([makeUser()]));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.queryByText('Backend unavailable')).not.toBeInTheDocument();
  });

  it('uses a safe fallback message when a load failure is not an Error', async () => {
    mocks.apiFetch.mockRejectedValueOnce('network failed');

    renderUsersPage();

    await waitFor(() => {
      expect(screen.getByText('Unable to load users')).toBeInTheDocument();
    });
  });

  it('ignores successful user list loads after the page unmounts', async () => {
    const usersRequest = createDeferred<UserListResponse>();
    mocks.apiFetch.mockReturnValueOnce(usersRequest.promise);

    const { unmount } = renderUsersPage();
    expect(screen.getByText('Loading users...')).toBeInTheDocument();

    unmount();

    await act(async () => {
      usersRequest.resolve(listResponse([makeUser()]));
      await usersRequest.promise;
    });

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it('ignores failed user list loads after the page unmounts', async () => {
    const usersRequest = createDeferred<UserListResponse>();
    mocks.apiFetch.mockReturnValueOnce(usersRequest.promise);

    const { unmount } = renderUsersPage();
    expect(screen.getByText('Loading users...')).toBeInTheDocument();

    unmount();

    await act(async () => {
      usersRequest.reject(new Error('Load finished too late'));
      await Promise.resolve();
    });

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it('restores the search and the page after going back from a user', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page'));
      return listResponse([makeUser()], { page, total: 45 });
    });
    const router = createMemoryRouter(
      [
        { path: '/users', element: <UsersPage /> },
        { path: '/users/:userId', element: <div>User page</div> },
      ],
      { initialEntries: ['/users'] },
    );
    render(<RouterProvider router={router} />);

    await userEvent.type(await screen.findByLabelText('Search users'), 'ada@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    // Personal data must not end up in the address bar or the browser history.
    expect(router.state.location.search).toBe('');

    await userEvent.click(await screen.findByRole('link', { name: 'Ada Lovelace' }));
    expect(await screen.findByText('User page')).toBeInTheDocument();
    await act(() => router.navigate(-1));

    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Search users')).toHaveValue('ada@example.com');
    expect(mocks.apiFetch).toHaveBeenLastCalledWith('/api/admin/users?search=ada%40example.com&page=2&pageSize=20');
  });

  it('moves to the last page when the current one no longer exists', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) =>
      path.includes('page=5') ? listResponse([], { page: 5, total: 21 }) : listResponse([makeUser()], { page: 2, total: 21 }),
    );
    render(
      <MemoryRouter initialEntries={[{ pathname: '/users', state: { search: '', page: 5 } }]}>
        <UsersPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
  });

  it('shows the admin role of staff', async () => {
    mocks.apiFetch.mockResolvedValueOnce(listResponse([makeUser({ isStaff: true, adminRole: 'SUPER_ADMIN' })]));
    renderUsersPage();

    expect(await screen.findByText('SUPER ADMIN')).toBeInTheDocument();
  });
});
