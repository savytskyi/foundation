import { useMemo, useState } from 'react';
import { getFAQs } from '../../api/settings';
import type { JsonRequest } from '../../api/http';
import type { FAQ } from '../../api/types';
import { EmptyState, LoadingState, Notice } from '../../components/ui';
import { useApiData } from '../../session/useApiData';

function matchesSearch(faq: FAQ, query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return true;
  }

  return `${faq.question} ${faq.answer} ${faq.category ?? ''}`.toLowerCase().includes(normalizedQuery);
}

async function loadFAQs(request: JsonRequest) {
  const faqs = await getFAQs(request);
  return Array.isArray(faqs) ? faqs : [];
}

const NO_FAQS: FAQ[] = [];

export function FAQSection() {
  const { data, error, reload } = useApiData(loadFAQs, 'Unable to load FAQs.');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const faqs = data ?? NO_FAQS;

  const categories = useMemo(() => {
    const dynamicCategories = faqs
      .map((faq) => faq.category)
      .filter((category): category is string => Boolean(category))
      .sort((left, right) => left.localeCompare(right));

    return ['All', ...new Set(dynamicCategories)];
  }, [faqs]);

  const filteredFaqs = useMemo(
    () =>
      faqs.filter((faq) => {
        const categoryMatches = selectedCategory === 'All' || faq.category === selectedCategory;
        return categoryMatches && matchesSearch(faq, searchQuery);
      }),
    [faqs, searchQuery, selectedCategory],
  );

  if (error) {
    return (
      <Notice tone="danger">
        {error}
        <div className="inline-actions">
          <button type="button" className="ghost-button" onClick={() => void reload()}>
            Retry
          </button>
        </div>
      </Notice>
    );
  }

  if (!data) {
    return <LoadingState label="Loading FAQs..." />;
  }

  return (
    <div className="form-stack">
      <div className="faq-controls">
        <label className="field">
          <span>Search FAQs</span>
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search questions, answers, or categories"
          />
        </label>

        <div className="field">
          <span>Category</span>
          <div className="chip-group" role="group" aria-label="FAQ categories">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className={`chip${selectedCategory === category ? ' chip-active' : ''}`}
                aria-pressed={selectedCategory === category}
                onClick={() => setSelectedCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredFaqs.length > 0 ? (
        <div className="faq-list">
          {filteredFaqs.map((faq) => (
            <details key={faq.id} className="faq-item">
              <summary className="faq-question">
                <span>{faq.question}</span>
                <small>{faq.category ?? 'General'}</small>
              </summary>
              <div className="faq-answer">{faq.answer}</div>
            </details>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No FAQs matched"
          description={
            searchQuery || selectedCategory !== 'All'
              ? 'Try a different search term or switch back to all categories.'
              : 'There are no questions here yet.'
          }
        />
      )}
    </div>
  );
}
