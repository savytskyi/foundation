import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { SupportRequestSection } from './SupportRequestSection';

const submitSupportRequestMock = vi.fn();
const mockAuth = {
  apiFetch: vi.fn(),
  user: { email: 'jane@example.com' as string | null },
};

vi.mock('../../session/AuthProvider', () => ({
  useAuth: () => mockAuth,
}));
vi.mock('../../api/settings', () => ({
  submitSupportRequest: (...args: unknown[]) => submitSupportRequestMock(...args),
}));

describe('SupportRequestSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = { email: 'jane@example.com' };
    submitSupportRequestMock.mockResolvedValue({ message: 'Support request submitted successfully' });
  });

  test('validates the form before submitting', async () => {
    render(<SupportRequestSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));
    expect(await screen.findByText('Title must be at least 5 characters long.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('What do you need help with?'), { target: { value: 'Hello' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'Short' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));
    expect(await screen.findByText('Description must be at least 10 characters long.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'invalid' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'This is a long enough description.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));
    expect(await screen.findByText('Enter a valid email address or leave the field blank.')).toBeInTheDocument();
  });

  test('submits support and bug report modes', async () => {
    render(<SupportRequestSection />);

    fireEvent.change(screen.getByPlaceholderText('What do you need help with?'), { target: { value: 'Need support' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'This is a detailed support request.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));

    await waitFor(() =>
      expect(submitSupportRequestMock).toHaveBeenCalledWith(expect.any(Function), {
        title: 'Need support',
        email: 'jane@example.com',
        description: 'This is a detailed support request.',
        isBugReport: false,
      }),
    );
    expect(await screen.findByText('Support request submitted successfully')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Bug report' }));
    expect(screen.getByText('Bug report tips')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Support' }));
    expect(screen.getByText('Support tips')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bug report' }));
    fireEvent.change(screen.getByPlaceholderText('Short bug summary'), { target: { value: 'Bug title' } });
    fireEvent.change(screen.getByPlaceholderText('Tell us what happened, how to reproduce it, and what you expected instead.'), {
      target: { value: 'These are the exact steps to reproduce the issue.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit bug report' }));

    await waitFor(() =>
      expect(submitSupportRequestMock).toHaveBeenLastCalledWith(expect.any(Function), {
        title: 'Bug title',
        email: 'jane@example.com',
        description: 'These are the exact steps to reproduce the issue.',
        isBugReport: true,
      }),
    );
  });

  test('surfaces backend submission errors', async () => {
    submitSupportRequestMock.mockRejectedValueOnce(new Error('Support failed'));
    render(<SupportRequestSection />);

    fireEvent.change(screen.getByPlaceholderText('What do you need help with?'), { target: { value: 'Need support' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'This is a detailed support request.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));

    expect(await screen.findByText('Support failed')).toBeInTheDocument();
  });

  test('submits without an email when the user has no contact email and leaves the field blank', async () => {
    mockAuth.user = { email: null };
    render(<SupportRequestSection />);

    expect(screen.getByPlaceholderText('name@example.com')).toHaveValue('');
    fireEvent.change(screen.getByPlaceholderText('What do you need help with?'), { target: { value: 'Need support' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'This is a detailed support request.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));

    await waitFor(() =>
      expect(submitSupportRequestMock).toHaveBeenCalledWith(mockAuth.apiFetch, {
        title: 'Need support',
        email: undefined,
        description: 'This is a detailed support request.',
        isBugReport: false,
      }),
    );
  });

  test('uses the fallback submission error for non-error failures', async () => {
    submitSupportRequestMock.mockRejectedValueOnce('nope');
    render(<SupportRequestSection />);

    fireEvent.change(screen.getByPlaceholderText('What do you need help with?'), { target: { value: 'Need support' } });
    fireEvent.change(screen.getByPlaceholderText('Describe your issue or question in as much detail as you need.'), {
      target: { value: 'This is a detailed support request.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit support request' }));

    expect(await screen.findByText('Unable to submit your request.')).toBeInTheDocument();
  });
});
