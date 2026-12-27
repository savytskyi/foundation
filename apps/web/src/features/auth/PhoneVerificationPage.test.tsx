import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PhoneVerificationPage } from './PhoneVerificationPage';

const mockAuth = {
  verifyPhoneCode: vi.fn(),
  requestPhoneCode: vi.fn(),
};

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('./TurnstileWidget', () => ({
  TurnstileWidget: ({ onTokenChange }: { onTokenChange: (token: string) => void }) => (
    <button type="button" onClick={() => onTokenChange('turnstile-token')}>
      Complete human verification
    </button>
  ),
}));

function renderPage(state: unknown = { phoneNumber: '+15551234567' }, search = '') {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/auth/verify-phone', search, state }]}>
      <Routes>
        <Route path="/auth/verify-phone" element={<PhoneVerificationPage />} />
        <Route path="/dashboard" element={<div>Dashboard route</div>} />
        <Route path="/login" element={<div>Login route</div>} />
        <Route path="/billing" element={<div>Billing route</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PhoneVerificationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.verifyPhoneCode.mockResolvedValue(undefined);
    mockAuth.requestPhoneCode.mockResolvedValue(undefined);
  });

  test('goes back to login when it was opened without a phone number', () => {
    renderPage(null);
    expect(screen.getByText('Login route')).toBeInTheDocument();
  });

  test('continues to the plan chosen before signing in', async () => {
    renderPage(undefined, '?plan=sub.monthly');
    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(await screen.findByText('Billing route')).toBeInTheDocument();
  });

  test('validates short verification codes', () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(screen.getByText('Enter the verification code you received by SMS.')).toBeInTheDocument();
  });

  test('submits verification and resend flows', async () => {
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    await waitFor(() => expect(mockAuth.verifyPhoneCode).toHaveBeenCalledWith('+15551234567', '123456'));
    expect(await screen.findByText('Dashboard route')).toBeInTheDocument();

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    await waitFor(() => expect(mockAuth.requestPhoneCode).toHaveBeenCalledWith('+15551234567', 'turnstile-token'));
    expect(await screen.findByText('A fresh verification code has been sent.')).toBeInTheDocument();
  });

  test('surfaces fallback errors when verification and resend fail without Error objects', async () => {
    mockAuth.verifyPhoneCode.mockRejectedValueOnce('nope');
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(await screen.findByText('Unable to verify your code.')).toBeInTheDocument();

    mockAuth.requestPhoneCode.mockRejectedValueOnce('nope');
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(await screen.findByText('Unable to resend the code.')).toBeInTheDocument();
  });

  test('surfaces auth error messages when verification and resend fail with Error objects', async () => {
    mockAuth.verifyPhoneCode.mockRejectedValueOnce(new Error('Code expired'));
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
    expect(await screen.findByText('Code expired')).toBeInTheDocument();

    mockAuth.requestPhoneCode.mockRejectedValueOnce(new Error('Too many attempts'));
    fireEvent.click(screen.getByRole('button', { name: 'Complete human verification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(await screen.findByText('Too many attempts')).toBeInTheDocument();
  });

  test('needs human verification before sending another code', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(screen.getByText('Complete the human verification before requesting another SMS code.')).toBeInTheDocument();
    expect(mockAuth.requestPhoneCode).not.toHaveBeenCalled();
  });
});
