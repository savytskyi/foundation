import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { EmptyState, LoadingState, Notice, PageHeader, SectionCard, StatCard } from './ui';

describe('ui components', () => {
  test('renders the full component set with optional content', () => {
    render(
      <>
        <PageHeader eyebrow="Account" title="Page title" description="Helpful copy" actions={<button>Action</button>} />
        <SectionCard title="Section" description="Section description" footer={<span>Footer</span>}>
          <div>Body content</div>
        </SectionCard>
        <Notice tone="success">Saved</Notice>
        <StatCard label="Credits" value="42" hint="Available now" />
        <EmptyState title="Nothing here" description="Add content to continue." action={<button>Retry</button>} />
      </>,
    );

    expect(screen.getByText('Account')).toBeInTheDocument();
    expect(screen.getByText('Page title')).toBeInTheDocument();
    expect(screen.getByText('Action')).toBeInTheDocument();
    expect(screen.getByText('Section description')).toBeInTheDocument();
    expect(screen.getByText('Footer')).toBeInTheDocument();
    expect(screen.getByText('Saved')).toHaveClass('notice-success');
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
  });

  test('renders defaults when optional values are omitted', () => {
    render(
      <>
        <PageHeader title="Simple" />
        <SectionCard title="Plain">Only content</SectionCard>
        <StatCard label="Empty hint" value="0" />
        <LoadingState />
      </>,
    );

    expect(screen.getByText('Simple')).toBeInTheDocument();
    expect(screen.getByText('Only content')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });
});
