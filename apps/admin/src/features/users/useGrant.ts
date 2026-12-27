import { useState } from 'react';
import { getMutationErrorMessage, hasErrorCode, isResultUnknown } from '../../api/http';
import { useAuth } from '../../app/AuthProvider';
import type { FeedbackMessage } from '../../components/Feedback';
import { parseMfaCode } from '../../utils/adminMfa';
import { useRequestId } from './useRequestId';

type GrantOptions = {
  path: string;
  successMessage: string;
  fallbackError: string;
  onGranted: (message: string) => Promise<void>;
  onFeedback: (message: FeedbackMessage | null) => void;
};

/** Sends one kind of grant so that a retry after a lost answer cannot grant twice. */
export function useGrant({ path, successMessage, fallbackError, onGranted, onFeedback }: GrantOptions) {
  const { apiFetch, user } = useAuth();
  const request = useRequestId(user?.id, path);
  const [mfaCode, setMfaCode] = useState('');
  const [isGranting, setIsGranting] = useState(false);

  /** `readGrant` validates the form and throws an error with a message for the admin. */
  const submit = async (readGrant: () => Record<string, unknown>) => {
    setIsGranting(true);
    onFeedback(null);

    let grant: Record<string, unknown> | undefined;
    let requestId: string | undefined;
    try {
      grant = readGrant();
      const code = parseMfaCode(mfaCode);

      requestId = request.get(grant);
      await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify({ ...grant, requestId, mfaCode: code }),
      });
      request.finish(grant, requestId);
      setMfaCode('');
      await onGranted(successMessage);
    } catch (error) {
      if (grant && requestId && hasErrorCode(error, 'REQUEST_ENDED')) {
        request.finish(grant, requestId);
      }

      if (hasErrorCode(error, 'ADMIN_MFA_INVALID_CODE')) {
        setMfaCode('');
      }

      onFeedback({
        tone: 'error',
        text: isResultUnknown(error)
          ? 'The server did not confirm this grant. Send it again without changing it: if it was already applied, it is not applied twice.'
          : getMutationErrorMessage(error, fallbackError),
      });
    } finally {
      setIsGranting(false);
    }
  };

  const startNew = (readGrant: () => Record<string, unknown>) => {
    try {
      const grant = readGrant();
      request.finish(grant);
      setMfaCode('');
      onFeedback({ tone: 'success', text: 'Ready to submit a separate grant. An earlier grant may already have been applied.' });
    } catch (error) {
      onFeedback({ tone: 'error', text: getMutationErrorMessage(error, fallbackError) });
    }
  };

  return { mfaCode, setMfaCode, isGranting, submit, startNew };
}
