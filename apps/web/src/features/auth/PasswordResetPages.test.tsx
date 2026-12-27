import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ForgotPasswordPage, ResetPasswordPage } from './PasswordResetPages';

const mockAuth = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn(),
}));

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));

describe('PasswordResetPages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.requestPasswordReset.mockResolvedValue(undefined);
    mockAuth.confirmPasswordReset.mockResolvedValue(undefined);
  });

  test('requests a password reset email', async () => {
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'jane@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    await waitFor(() => expect(mockAuth.requestPasswordReset).toHaveBeenCalledWith('jane@example.com'));
    expect(screen.getByText('If an account exists for jane@example.com, a reset link has been sent.')).toBeInTheDocument();
  });

  test('surfaces fallback errors when reset email delivery fails without an Error object', async () => {
    mockAuth.requestPasswordReset.mockRejectedValueOnce('nope');
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'jane@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByText('Unable to send reset email.')).toBeInTheDocument();
  });

  test('surfaces auth error messages from reset email delivery failures', async () => {
    mockAuth.requestPasswordReset.mockRejectedValueOnce(new Error('Email service unavailable'));
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'jane@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByText('Email service unavailable')).toBeInTheDocument();
  });

  test('confirms a password reset from route params', async () => {
    render(
      <MemoryRouter initialEntries={['/auth/reset-password/uid-123/token-123']}>
        <Routes>
          <Route path="/auth/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(screen.getByText('Password must be at least 8 characters long.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() =>
      expect(mockAuth.confirmPasswordReset).toHaveBeenCalledWith('uid-123', 'token-123', 'password123'),
    );
    expect(screen.getByText('Your password has been reset. You can now sign in with the new password.')).toBeInTheDocument();
  });

  test('blocks incomplete reset links and surfaces fallback reset failures', async () => {
    const incompleteView = render(
      <MemoryRouter initialEntries={['/auth/reset-password/uid-123']}>
        <Routes>
          <Route path="/auth/reset-password/:uid" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('This reset link is invalid or incomplete.')).toBeInTheDocument();
    const incompleteForm = incompleteView.container.querySelector('form');
    expect(incompleteForm).not.toBeNull();
    fireEvent.submit(incompleteForm!);
    expect(screen.getByText('This reset link is missing required information.')).toBeInTheDocument();
    expect(mockAuth.confirmPasswordReset).not.toHaveBeenCalled();

    incompleteView.unmount();
    mockAuth.confirmPasswordReset.mockRejectedValueOnce('nope');
    render(
      <MemoryRouter initialEntries={['/auth/reset-password/uid-123/token-123']}>
        <Routes>
          <Route path="/auth/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText('Unable to reset password.')).toBeInTheDocument();
  });

  test('surfaces auth error messages from reset confirmation failures', async () => {
    mockAuth.confirmPasswordReset.mockRejectedValueOnce(new Error('Reset token expired'));
    render(
      <MemoryRouter initialEntries={['/auth/reset-password/uid-123/token-123']}>
        <Routes>
          <Route path="/auth/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText('Reset token expired')).toBeInTheDocument();
  });

  test('rejects passwords the server cannot store completely', () => {
    render(
      <MemoryRouter initialEntries={['/auth/reset-password/uid-123/token-123']}>
        <Routes>
          <Route path="/auth/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const password = 'a'.repeat(73);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: password } });
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.getByText('Password must be at most 72 characters long.')).toBeInTheDocument();
    expect(mockAuth.confirmPasswordReset).not.toHaveBeenCalled();
  });
});
