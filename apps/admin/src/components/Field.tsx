import type { PropsWithChildren } from 'react';

type FieldProps = PropsWithChildren<{ label: string; isWide?: boolean }>;

/** A labelled form control. */
export function Field({ label, isWide = false, children }: FieldProps) {
  return (
    <label className={isWide ? 'field field--full' : 'field'}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** The same layout for a value that cannot be edited. */
export function ReadOnlyField({ label, children }: PropsWithChildren<{ label: string }>) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="field-value">{children}</div>
    </div>
  );
}
