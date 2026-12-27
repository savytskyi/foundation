import { useState, type FormEvent, type PropsWithChildren } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../session/AuthProvider';
import { describeError } from '../../api/http';
import { Notice } from '../../components/ui';
import { describeNewPasswordProblem, isEmail, MIN_PASSWORD_LENGTH } from '../../utils/validation';

function PasswordResetShell({
  title,
  description,
  children,
}: PropsWithChildren<{ title: string; description: string }>) {
  return (
    <main className="centered-page">
      <section className="auth-card narrow">
        <div className="auth-header-copy">
          <p className="eyebrow">Account recovery</p>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {children}
      </section>
    </main>
  );
}

export function ForgotPasswordPage() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!isEmail(trimmedEmail)) {
      setErrorMessage('Enter a valid email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      await auth.requestPasswordReset(trimmedEmail);
      setSentEmail(trimmedEmail);
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to send reset email.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <PasswordResetShell
      title="Reset your password"
      description="Enter your email address and we will send a secure link to choose a new password."
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
        {sentEmail ? (
          <Notice tone="success">If an account exists for {sentEmail}, a reset link has been sent.</Notice>
        ) : null}

        <label className="field">
          <span>Email address</span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            autoComplete="email"
          />
        </label>

        <button type="submit" className="primary-button" disabled={isSubmitting}>
          {isSubmitting ? 'Sending...' : 'Send reset link'}
        </button>

        <Link className="ghost-button" to="/login">
          Back to sign in
        </Link>
      </form>
    </PasswordResetShell>
  );
}

export function ResetPasswordPage() {
  const auth = useAuth();
  const { uid = '', token = '' } = useParams();
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const hasResetLink = Boolean(uid && token);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!hasResetLink) {
      setErrorMessage('This reset link is missing required information.');
      return;
    }

    const passwordProblem = describeNewPasswordProblem(password);
    if (passwordProblem) {
      setErrorMessage(passwordProblem);
      return;
    }

    if (password !== passwordConfirmation) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await auth.confirmPasswordReset(uid, token, password);
      setPassword('');
      setPasswordConfirmation('');
      setIsComplete(true);
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to reset password.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <PasswordResetShell
      title="Choose a new password"
      description="Use the password reset link from your email to secure your account."
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {!hasResetLink ? <Notice tone="danger">This reset link is invalid or incomplete.</Notice> : null}
        {errorMessage ? <Notice tone="danger">{errorMessage}</Notice> : null}
        {isComplete ? (
          <Notice tone="success">Your password has been reset. You can now sign in with the new password.</Notice>
        ) : null}

        {!isComplete ? (
          <>
            <label className="field">
              <span>New password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                autoComplete="new-password"
                disabled={!hasResetLink}
              />
            </label>

            <label className="field">
              <span>Confirm password</span>
              <input
                type="password"
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                placeholder="Repeat your new password"
                autoComplete="new-password"
                disabled={!hasResetLink}
              />
            </label>

            <button type="submit" className="primary-button" disabled={isSubmitting || !hasResetLink}>
              {isSubmitting ? 'Resetting...' : 'Reset password'}
            </button>
          </>
        ) : null}

        <Link className="ghost-button" to="/login">
          Back to sign in
        </Link>
      </form>
    </PasswordResetShell>
  );
}
