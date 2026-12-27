import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { describeError } from '../../api/http';
import { getAfterSignInPath, keepSelection } from '../../session/afterSignIn';
import { Notice } from '../../components/ui';
import { useAuth } from '../../session/AuthProvider';
import { maskPhoneNumber } from '../../utils/format';
import { TurnstileWidget } from './TurnstileWidget';

export function PhoneVerificationPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const phoneNumber = (location.state as { phoneNumber?: string } | null)?.phoneNumber ?? '';
  const [verificationCode, setVerificationCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function resetTurnstile() {
    setTurnstileToken('');
    setTurnstileResetSignal((current) => current + 1);
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (verificationCode.trim().length < 4) {
      setErrorMessage('Enter the verification code you received by SMS.');
      return;
    }

    setIsSubmitting(true);
    try {
      await auth.verifyPhoneCode(phoneNumber, verificationCode.trim());
      navigate(getAfterSignInPath(location), { replace: true });
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to verify your code.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    setErrorMessage(null);
    setInfoMessage(null);

    if (!turnstileToken) {
      setErrorMessage('Complete the human verification before requesting another SMS code.');
      return;
    }

    setIsSubmitting(true);
    try {
      await auth.requestPhoneCode(phoneNumber, turnstileToken);
      setInfoMessage('A fresh verification code has been sent.');
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to resend the code.'));
    } finally {
      resetTurnstile();
      setIsSubmitting(false);
    }
  }

  if (!phoneNumber) {
    return <Navigate to={`/login${keepSelection(location.search)}`} replace />;
  }

  return (
    <main className="centered-page">
      <form className="auth-card narrow" onSubmit={(event) => void handleVerify(event)}>
        <div className="auth-header-copy">
          <h2>Verify your phone</h2>
          <p>Enter the code sent to {maskPhoneNumber(phoneNumber)} to finish signing in.</p>
        </div>

        {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
        {infoMessage ? <Notice tone="success">{infoMessage}</Notice> : null}

        <label className="field">
          <span>Verification code</span>
          <input
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            value={verificationCode}
            onChange={(event) => setVerificationCode(event.target.value)}
            placeholder="123456"
          />
        </label>

        <TurnstileWidget onTokenChange={setTurnstileToken} resetSignal={turnstileResetSignal} />

        <div className="button-row">
          <button type="submit" className="primary-button" disabled={isSubmitting}>
            {isSubmitting ? 'Verifying...' : 'Verify code'}
          </button>
          <button type="button" className="ghost-button" onClick={() => void handleResend()} disabled={isSubmitting}>
            Resend code
          </button>
        </div>

        <p className="auth-footer-copy">
          Need to change the phone number? <Link to={`/login${keepSelection(location.search)}`}>Back to sign in</Link>
        </p>
      </form>
    </main>
  );
}
