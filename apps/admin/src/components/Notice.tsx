import type { PropsWithChildren } from 'react';

type NoticeProps = PropsWithChildren<{ tone: 'error' | 'success' }>;

/** A message that screen readers announce when it appears. */
export function Notice({ tone, children }: NoticeProps) {
  return (
    <div className={`notice notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
