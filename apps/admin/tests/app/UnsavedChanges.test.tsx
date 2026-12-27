import { useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsavedChangesGuard, useUnsavedChanges } from '../../src/app/UnsavedChanges';

function Form() {
  const [value, setValue] = useState('');
  useUnsavedChanges(value !== '');
  return <input aria-label="Bio" value={value} onChange={(event) => setValue(event.target.value)} />;
}

function renderForm() {
  const router = createMemoryRouter(
    [
      {
        element: <UnsavedChangesGuard><Outlet /></UnsavedChangesGuard>,
        children: [
          { path: '/form', element: <Form /> },
          { path: '/users', element: <div>Users</div> },
          { path: '/login', element: <div>Login</div> },
        ],
      },
    ],
    { initialEntries: ['/form'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const leavePage = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('unsaved changes', () => {
  const confirm = vi.fn<typeof window.confirm>();

  beforeEach(() => {
    confirm.mockReset();
    vi.stubGlobal('confirm', confirm);
  });

  it('does not get in the way without changes', async () => {
    const router = renderForm();

    expect(leavePage()).toBe(false);
    await act(() => router.navigate('/users'));

    expect(screen.getByText('Users')).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps the page until the admin agrees to discard the changes', async () => {
    const router = renderForm();
    await userEvent.type(screen.getByLabelText('Bio'), 'Draft');
    expect(leavePage()).toBe(true);

    confirm.mockReturnValueOnce(false);
    await act(() => router.navigate('/users'));
    expect(screen.getByLabelText('Bio')).toHaveValue('Draft');

    confirm.mockReturnValueOnce(true);
    await act(() => router.navigate('/users'));
    expect(screen.getByText('Users')).toBeInTheDocument();
    expect(leavePage()).toBe(false);
  });

  it('never holds back the sign-in page after a session has ended', async () => {
    const router = renderForm();
    await userEvent.type(screen.getByLabelText('Bio'), 'Draft');
    await act(() => router.navigate('/login'));

    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });
});
