import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { chooseConsent, confirmConsent, setPrivacyPanelOpen } from '../analytics/consent';
import { PrivacyLink, PrivacyPanel, PrivacySettings } from './PrivacyPanel';

const env = vi.hoisted(() => ({ isAvailable: true }));
vi.mock('../config/env', () => ({ hasOptionalAnalytics: () => env.isAvailable, resolveApiUrl: (path: string) => path }));
const saveConsent = vi.hoisted(() => vi.fn());
vi.mock('./AuthProvider', () => ({ useAuth: () => ({ saveConsent }) }));
vi.mock('../sentry', () => ({ captureAppError: vi.fn() }));

const no = { analytics: false, marketing: false };
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  env.isAvailable = true;
  localStorage.clear();
  setPrivacyPanelOpen(false);
  saveConsent.mockReset().mockImplementation((consent: typeof no) => {
    chooseConsent(consent, 'ada');
    return Promise.resolve();
  });
});

describe('PrivacyPanel', () => {
  test('asks nothing when nothing optional is configured', () => {
    env.isAvailable = false;
    render(<><PrivacyPanel /><PrivacyLink /></>);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test.each([
    ['Only essential', no],
    ['Allow all', { analytics: true, marketing: true }],
    ['Save choices', no],
  ])('asks with nothing ticked; “%s” answers', (name, expected) => {
    render(<PrivacyPanel />);
    expect(screen.getAllByRole('checkbox').some((box) => (box as HTMLInputElement).checked)).toBe(false);
    expect(document.activeElement).toBe(document.body);
    click(name);
    expect(saveConsent).toHaveBeenCalledWith(expected);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  test('takes each purpose by itself', () => {
    render(<PrivacyPanel />);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Marketing/ }));
    click('Save choices');
    expect(saveConsent).toHaveBeenCalledWith({ analytics: false, marketing: true });
  });

  test('opens again with the current choice, and closes also when the account could not be told', async () => {
    chooseConsent({ analytics: true, marketing: false }, 'ada');
    saveConsent.mockRejectedValue(new Error('offline'));
    render(<><PrivacyPanel /><PrivacyLink /></>);
    expect(screen.queryByRole('heading')).toBeNull();
    click('Privacy choices');
    expect(screen.getByRole('heading')).toHaveFocus();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Analytics/, checked: true }));
    await act(async () => click('Save choices'));
    expect(saveConsent).toHaveBeenCalledWith(no);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('PrivacySettings', () => {
  test('says what is on, and opens the panel', () => {
    render(<><PrivacyPanel /><PrivacySettings /></>);
    expect(screen.getByText(/You have not chosen yet/)).toBeInTheDocument();
    click('Only essential');
    expect(screen.getByText('Analytics: off. Marketing: off.')).toBeInTheDocument();
    act(() => {
      chooseConsent({ analytics: true, marketing: true }, 'ada');
      confirmConsent('ada', { analytics: true, marketing: true });
    });
    expect(screen.getByText('Analytics: allowed. Marketing: allowed.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    click('Change privacy choices');
    expect(screen.getByRole('heading', { name: 'Your privacy choices' })).toBeInTheDocument();
  });

  test('says when the account does not know the choice, and tries again', async () => {
    chooseConsent(no, 'ada');
    render(<PrivacySettings />);
    expect(screen.getByRole('alert')).toHaveTextContent('your account does not have it yet');

    saveConsent.mockRejectedValueOnce(new Error('Server is down'));
    await act(async () => click('Save to my account'));
    expect(screen.getByRole('alert')).toHaveTextContent('Server is down');

    saveConsent.mockImplementationOnce(() => {
      confirmConsent('ada', no);
      return Promise.resolve();
    });
    await act(async () => click('Save to my account'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
