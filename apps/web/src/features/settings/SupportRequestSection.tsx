import { useState, type FormEvent } from 'react';
import { submitSupportRequest } from '../../api/settings';
import { describeError } from '../../api/http';
import { Notice, SegmentedControl } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { isEmail } from '../../utils/validation';

type SupportMode = 'support' | 'bug';

const TIPS: Record<SupportMode, string[]> = {
  bug: [
    'Include steps to reproduce the bug.',
    'Mention the browser, OS, or device you are using.',
    'Describe what you expected to happen.',
    'Paste any relevant error message you saw.',
  ],
  support: [
    'Be specific about the issue or question.',
    'Include the context that helps support reproduce it quickly.',
    'Check the FAQs first if you want the fastest answer.',
  ],
};

export function SupportRequestSection() {
  const { apiFetch, user } = useAuth();
  const [mode, setMode] = useState<SupportMode>('support');
  const [title, setTitle] = useState('');
  const [editedEmail, setEditedEmail] = useState<string | null>(null);
  const email = editedEmail ?? user?.email ?? '';
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (title.trim().length < 5) {
      setErrorMessage('Title must be at least 5 characters long.');
      return;
    }

    if (email.trim() && !isEmail(email.trim())) {
      setErrorMessage('Enter a valid email address or leave the field blank.');
      return;
    }

    if (description.trim().length < 10) {
      setErrorMessage('Description must be at least 10 characters long.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await submitSupportRequest(apiFetch, {
        title: title.trim(),
        email: email.trim() || undefined,
        description: description.trim(),
        isBugReport: mode === 'bug',
      });

      setSuccessMessage(response.message);
      setTitle('');
      setDescription('');
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to submit your request.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="form-stack" noValidate onSubmit={(event) => void handleSubmit(event)}>
      {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
      {successMessage ? <Notice tone="success">{successMessage}</Notice> : null}

      <SegmentedControl
        compact
        label="Support mode"
        value={mode}
        options={[
          { value: 'support', label: 'Support' },
          { value: 'bug', label: 'Bug report' },
        ]}
        onChange={setMode}
      />

      <label className="field">
        <span>{mode === 'bug' ? 'Bug title' : 'Subject'}</span>
        <input
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={mode === 'bug' ? 'Short bug summary' : 'What do you need help with?'}
        />
      </label>

      <label className="field">
        <span>Email (for response)</span>
        <input
          type="email"
          value={email}
          onChange={(event) => setEditedEmail(event.target.value)}
          placeholder="name@example.com"
        />
      </label>

      <label className="field">
        <span>{mode === 'bug' ? 'Describe the issue and steps to reproduce it' : 'How can we help?'}</span>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={7}
          maxLength={5000}
          placeholder={
            mode === 'bug'
              ? 'Tell us what happened, how to reproduce it, and what you expected instead.'
              : 'Describe your issue or question in as much detail as you need.'
          }
        />
      </label>

      <div className="support-tips">
        <strong>{mode === 'bug' ? 'Bug report tips' : 'Support tips'}</strong>
        {TIPS[mode].map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <button type="submit" className="primary-button" disabled={isSubmitting}>
        {isSubmitting ? 'Submitting...' : mode === 'bug' ? 'Submit bug report' : 'Submit support request'}
      </button>
    </form>
  );
}
