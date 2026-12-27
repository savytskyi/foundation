import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { FAQSection } from './FAQSection';

const apiFetchMock = vi.fn();
const getFAQsMock = vi.fn();

vi.mock('../../session/AuthProvider', () => ({ useAuth: () => ({ apiFetch: apiFetchMock }) }));
vi.mock('../../api/settings', () => ({ getFAQs: (...args: unknown[]) => getFAQsMock(...args) }));

describe('FAQSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('loads FAQs, supports search, and filters by category', async () => {
    getFAQsMock.mockResolvedValueOnce([
      { id: 'faq-1', question: 'How do subscriptions work?', answer: 'They renew automatically.', category: 'Billing' },
      { id: 'faq-2', question: 'How do I change my profile?', answer: 'Open profile settings.', category: 'Account' },
    ]);

    render(<FAQSection />);

    expect(screen.getByText('Loading FAQs...')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('How do subscriptions work?')).toBeInTheDocument());

    fireEvent.change(await screen.findByPlaceholderText('Search questions, answers, or categories'), {
      target: { value: 'profile' },
    });
    expect(screen.getByText('How do I change my profile?')).toBeInTheDocument();
    expect(screen.queryByText('How do subscriptions work?')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search questions, answers, or categories'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Billing' }));
    expect(screen.getByText('How do subscriptions work?')).toBeInTheDocument();
    expect(screen.queryByText('How do I change my profile?')).not.toBeInTheDocument();
  });

  test('renders empty and error states', async () => {
    getFAQsMock.mockResolvedValueOnce([]);
    const view = render(<FAQSection />);
    expect(await screen.findByText('No FAQs matched')).toBeInTheDocument();

    view.unmount();
    getFAQsMock.mockRejectedValueOnce(new Error('FAQ failed'));
    render(<FAQSection />);
    expect(await screen.findByText('FAQ failed')).toBeInTheDocument();
    expect(screen.queryByText('No FAQs matched')).not.toBeInTheDocument();
  });

  test('handles malformed FAQ payloads, uncategorized FAQs, filtered empty states, and retries', async () => {
    getFAQsMock.mockResolvedValueOnce('not an array');
    const malformedView = render(<FAQSection />);
    expect(await screen.findByText('No FAQs matched')).toBeInTheDocument();

    malformedView.unmount();
    getFAQsMock.mockResolvedValueOnce([
      { id: 'faq-1', question: 'Can I use support?', answer: 'Yes.', category: null },
    ]);
    const uncategorizedView = render(<FAQSection />);
    expect(await screen.findByText('Can I use support?')).toBeInTheDocument();
    expect(screen.getByText('General')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search questions, answers, or categories'), {
      target: { value: 'billing' },
    });
    expect(screen.getByText('Try a different search term or switch back to all categories.')).toBeInTheDocument();

    uncategorizedView.unmount();
    getFAQsMock.mockRejectedValueOnce('nope').mockResolvedValueOnce([
      { id: 'faq-2', question: 'Retry works?', answer: 'Yes.', category: 'Support' },
    ]);
    render(<FAQSection />);
    expect(await screen.findByText('Unable to load FAQs.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Retry works?')).toBeInTheDocument();
  });
});
