type StatusBadgeProps = {
  label: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
};

export function StatusBadge({ label, tone = 'default' }: StatusBadgeProps) {
  return <span className={`badge badge--${tone}`}>{label}</span>;
}
