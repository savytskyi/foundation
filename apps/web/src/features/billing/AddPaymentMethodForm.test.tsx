import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AddPaymentMethodForm } from './AddPaymentMethodForm';

const {
  appEnv,
  stripeRef,
  elementsRef,
  confirmCardSetupMock,
  getElementMock,
  clearCardMock,
  createSetupIntentMock,
  addPaymentMethodMock,
  mockAuth,
} = vi.hoisted(() => ({
  appEnv: { stripePublishableKey: 'pk_test' },
  stripeRef: {
    current: null as { confirmCardSetup: (...args: unknown[]) => unknown } | null,
  },
  elementsRef: {
    current: null as { getElement: (...args: unknown[]) => unknown } | null,
  },
  confirmCardSetupMock: vi.fn(),
  getElementMock: vi.fn(),
  clearCardMock: vi.fn(),
  createSetupIntentMock: vi.fn(),
  addPaymentMethodMock: vi.fn(),
  mockAuth: { apiFetch: vi.fn() },
}));

vi.mock('../../config/env', () => ({ appEnv }));
vi.mock('../../session/AuthProvider', () => ({ useAuth: () => mockAuth }));
vi.mock('@stripe/react-stripe-js', () => ({
  useStripe: () => stripeRef.current,
  useElements: () => elementsRef.current,
  CardElement: () => <div>Card element</div>,
}));
vi.mock('../../api/billing', () => ({
  createSetupIntent: (...args: unknown[]) => createSetupIntentMock(...args),
  addPaymentMethod: (...args: unknown[]) => addPaymentMethodMock(...args),
}));

describe('AddPaymentMethodForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appEnv.stripePublishableKey = 'pk_test';
    stripeRef.current = { confirmCardSetup: confirmCardSetupMock };
    elementsRef.current = { getElement: getElementMock };
    getElementMock.mockReturnValue({ clear: clearCardMock });
    createSetupIntentMock.mockResolvedValue({ clientSecret: 'seti_secret' });
    confirmCardSetupMock.mockResolvedValue({ setupIntent: { payment_method: 'pm_1' } });
    addPaymentMethodMock.mockResolvedValue({ id: 'db-pm-1' });
  });

  test('guards against missing Stripe configuration and setup state', async () => {
    const onPaymentMethodAdded = vi.fn();
    appEnv.stripePublishableKey = '';
    const { rerender } = render(<AddPaymentMethodForm defaultToPrimary={false} onPaymentMethodAdded={onPaymentMethodAdded} />);

    expect(screen.getByText('Card payments are not available right now.')).toBeInTheDocument();

    appEnv.stripePublishableKey = 'pk_test';
    stripeRef.current = null;
    rerender(<AddPaymentMethodForm defaultToPrimary={false} onPaymentMethodAdded={onPaymentMethodAdded} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('Stripe is still loading.')).toBeInTheDocument();

    stripeRef.current = { confirmCardSetup: confirmCardSetupMock };
    getElementMock.mockReturnValue(null);
    rerender(<AddPaymentMethodForm defaultToPrimary={false} onPaymentMethodAdded={onPaymentMethodAdded} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('The card form is not ready yet.')).toBeInTheDocument();
  });

  test('surfaces confirmation failures and missing payment method identifiers', async () => {
    const onPaymentMethodAdded = vi.fn();
    confirmCardSetupMock.mockResolvedValueOnce({ error: { message: 'Card was declined' } });
    render(<AddPaymentMethodForm defaultToPrimary={true} onPaymentMethodAdded={onPaymentMethodAdded} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('Card was declined')).toBeInTheDocument();

    confirmCardSetupMock.mockResolvedValueOnce({ setupIntent: { payment_method: null } });
    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('Stripe did not return a payment method identifier.')).toBeInTheDocument();
    expect(addPaymentMethodMock).not.toHaveBeenCalled();
  });

  test('uses fallback messages for setup and confirmation failures without Error details', async () => {
    const onPaymentMethodAdded = vi.fn();
    createSetupIntentMock.mockRejectedValueOnce('nope');
    render(<AddPaymentMethodForm defaultToPrimary={false} onPaymentMethodAdded={onPaymentMethodAdded} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('Unable to add your payment method.')).toBeInTheDocument();

    confirmCardSetupMock.mockResolvedValueOnce({ error: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));
    expect(await screen.findByText('Unable to confirm card setup.')).toBeInTheDocument();
  });

  test('submits cards with the selected default preference', async () => {
    const onPaymentMethodAdded = vi.fn();
    confirmCardSetupMock.mockResolvedValueOnce({ setupIntent: { payment_method: { id: 'pm_2' } } });
    addPaymentMethodMock.mockResolvedValueOnce({ id: 'db-pm-2' });
    render(<AddPaymentMethodForm defaultToPrimary={true} onPaymentMethodAdded={onPaymentMethodAdded} />);

    const defaultCheckbox = screen.getByRole('checkbox', { name: 'Use as my default payment method' });
    expect(defaultCheckbox).toBeChecked();
    fireEvent.click(defaultCheckbox);
    expect(defaultCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));

    await waitFor(() => expect(createSetupIntentMock).toHaveBeenCalledWith(mockAuth.apiFetch));
    await waitFor(() => expect(addPaymentMethodMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'pm_2', false));
    expect(onPaymentMethodAdded).toHaveBeenCalledWith({ id: 'db-pm-2' });
    expect(clearCardMock).toHaveBeenCalled();
  });

  test('accepts Stripe setup intents that return the payment method id as a string', async () => {
    const onPaymentMethodAdded = vi.fn();
    confirmCardSetupMock.mockResolvedValueOnce({ setupIntent: { payment_method: 'pm_string' } });
    addPaymentMethodMock.mockResolvedValueOnce({ id: 'db-pm-string' });
    render(<AddPaymentMethodForm defaultToPrimary={false} onPaymentMethodAdded={onPaymentMethodAdded} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add payment method' }));

    await waitFor(() => expect(addPaymentMethodMock).toHaveBeenCalledWith(mockAuth.apiFetch, 'pm_string', false));
    expect(onPaymentMethodAdded).toHaveBeenCalledWith({ id: 'db-pm-string' });
  });
});
