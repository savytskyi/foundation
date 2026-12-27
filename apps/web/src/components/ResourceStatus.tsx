import { LoadErrorState, LoadingState } from './ui';

type ResourceStatusProps = {
  error: string | null;
  label: string;
  onRetry: () => void;
};

export function ResourceStatus({ error, label, onRetry }: ResourceStatusProps) {
  return error
    ? <LoadErrorState message={error} onRetry={onRetry} />
    : <LoadingState label={label} />;
}
