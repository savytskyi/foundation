import { Notice } from './Notice';

export type FeedbackMessage = { tone: 'error' | 'success'; text: string };

type FeedbackProps = {
  message: FeedbackMessage | null;
  onDismiss: () => void;
};

/** The result of the last action. It stays in view, because the button may be far down the page. */
export function Feedback({ message, onDismiss }: FeedbackProps) {
  if (!message) {
    return null;
  }

  return (
    <div className="feedback">
      <Notice tone={message.tone}>{message.text}</Notice>
      <button type="button" className="button button--ghost" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
