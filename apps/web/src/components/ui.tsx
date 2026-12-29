import type { PropsWithChildren, ReactNode } from 'react';

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  featured?: boolean;
};

export function PageHeader({ eyebrow, title, description, actions, featured }: PageHeaderProps) {
  return (
    <div className={featured ? 'page-header page-header-feature' : 'page-header'}>
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="page-description">{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

type SectionCardProps = PropsWithChildren<{
  title: string;
  description?: string;
  footer?: ReactNode;
}>;

export function SectionCard({ title, description, footer, children }: SectionCardProps) {
  return (
    <section className="section-card">
      <div className="section-card-header">
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
      </div>
      <div className="section-card-body">{children}</div>
      {footer ? <div className="section-card-footer">{footer}</div> : null}
    </section>
  );
}

type NoticeTone = 'info' | 'success' | 'danger';

/** What an action has to say when it is done. */
export type Feedback = { tone: NoticeTone; message: string };

type NoticeProps = PropsWithChildren<{
  tone?: NoticeTone;
}>;

export function Notice({ tone = 'info', children }: NoticeProps) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

type StatCardProps = {
  label: string;
  value: string;
  hint?: string;
};

export function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div className="stat-card">
      <p className="stat-label">{label}</p>
      <strong className="stat-value">{value}</strong>
      {hint ? <p className="stat-hint">{hint}</p> : null}
    </div>
  );
}

type EmptyStateProps = {
  title: string;
  description: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="loading-state" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** A page that could not load. Saying so beats showing empty lists as if there were nothing. */
export function LoadErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="page-stack">
      <Notice tone="danger">{message}</Notice>
      <div>
        <button type="button" className="ghost-button" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}

type SegmentedControlProps<T extends string> = {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  compact?: boolean;
};

export function SegmentedControl<T extends string>({ label, value, options, onChange, compact }: SegmentedControlProps<T>) {
  return (
    <div className={`segmented-control${compact ? ' compact' : ''}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? 'segment-active' : ''}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
