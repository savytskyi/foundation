import { useEffect, useState } from 'react';
import { resendVerificationEmail } from '../api/auth';
import { describeError } from '../api/http';
import type { Feedback } from '../components/ui';
import { useAuth } from '../session/AuthProvider';

/** Shown until the user's e-mail address is verified. */
export function EmailVerificationBanner({ email }: { email: string }) {
  const { apiFetch, refreshProfile } = useAuth();
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({
    tone: 'info',
    message: `Send a new verification email to ${email}.`,
  });

  // The link in the e-mail opens elsewhere, so look again when the user comes back.
  useEffect(() => {
    const handleFocus = () => void refreshProfile();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshProfile]);

  async function handleResend() {
    setIsSending(true);

    try {
      const response = await resendVerificationEmail(apiFetch);
      setFeedback({ tone: 'success', message: `Verification email sent to ${response.email}.` });
    } catch (error) {
      setFeedback({ tone: 'danger', message: describeError(error, 'Unable to send verification email.') });
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className={`verification-banner notice notice-${feedback.tone}`} role="status">
      <div className="verification-banner-copy">
        <strong>Email not verified</strong>
        <p className="verification-banner-message">{feedback.message}</p>
      </div>
      <button
        type="button"
        className="ghost-button verification-banner-action"
        onClick={() => void handleResend()}
        disabled={isSending}
      >
        {isSending ? 'Sending...' : 'Send verification email'}
      </button>
    </div>
  );
}
