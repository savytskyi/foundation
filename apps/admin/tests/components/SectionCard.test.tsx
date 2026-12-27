import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SectionCard } from '../../src/components/SectionCard';

describe('SectionCard', () => {
  it('renders optional descriptions and actions when provided', () => {
    render(
      <SectionCard title="Billing" description="Manage billing settings." actions={<button type="button">Refresh</button>}>
        <div>Card body</div>
      </SectionCard>,
    );

    expect(screen.getByRole('heading', { name: 'Billing' })).toBeInTheDocument();
    expect(screen.getByText('Manage billing settings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.getByText('Card body')).toBeInTheDocument();
  });

  it('omits optional description and actions markup when they are not provided', () => {
    render(
      <SectionCard title="Users">
        <div>User rows</div>
      </SectionCard>,
    );

    expect(screen.getByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(screen.queryByText('Manage billing settings.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('User rows')).toBeInTheDocument();
  });
});
