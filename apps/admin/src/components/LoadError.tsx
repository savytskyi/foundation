import { Notice } from './Notice';

type LoadErrorProps = {
  message: string;
  onRetry: () => void;
};

export function LoadError({ message, onRetry }: LoadErrorProps) {
  return (
    <Notice tone="error">
      {message}
      <div className="card-actions">
        <button type="button" className="button button--ghost" onClick={onRetry}>
          Try again
        </button>
      </div>
    </Notice>
  );
}
