import { Link } from 'react-router-dom';
import { normalizeMfaCodeInput } from '../utils/adminMfa';
import { Field } from './Field';

type MfaCodeFieldProps = {
  value: string;
  onChange: (code: string) => void;
};

/** The current authenticator code, which the backend requires for every sensitive change. */
export function MfaCodeField({ value, onChange }: MfaCodeFieldProps) {
  return (
    <Field label="Admin MFA code">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onChange={(event) => onChange(normalizeMfaCodeInput(event.target.value))}
      />
    </Field>
  );
}

export function MfaEnrollmentHelp({ action }: { action: string }) {
  return (
    <>
      <div className="helper-text">
        Set up admin MFA before {action}. If you lost your authenticator, ask a super admin to remove and restore staff access from your admin user record.
      </div>
      <div className="card-actions">
        <Link to="/login" className="button button--primary">
          Set up admin MFA
        </Link>
      </div>
    </>
  );
}
