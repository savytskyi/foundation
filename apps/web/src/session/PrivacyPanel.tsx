import { useEffect, useRef, useState } from 'react';
import { setPrivacyPanelOpen, useConsent } from '../analytics/consent';
import { describeError } from '../api/http';
import type { Consent } from '../api/types';
import { Notice } from '../components/ui';
import { resolveApiUrl } from '../config/env';
import { useAuth } from './AuthProvider';

/** Asks once, and again whenever somebody opens it. Saying no takes as little as saying yes. */
export function PrivacyPanel() {
  const { choice, isOpen, isAvailable } = useConsent();
  return isAvailable && (isOpen || !choice) ? (
    <PanelForm key={`${choice?.analytics}-${choice?.marketing}`} choice={choice} takeFocus={isOpen} />
  ) : null;
}

function PanelForm({ choice, takeFocus }: { choice: Consent | null; takeFocus: boolean }) {
  const { saveConsent } = useAuth();
  const [analytics, setAnalytics] = useState(choice?.analytics ?? false);
  const [marketing, setMarketing] = useState(choice?.marketing ?? false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Opened on purpose, so go there. When it only asks, it must not interrupt.
  useEffect(() => {
    if (takeFocus) {
      headingRef.current?.focus();
    }
  }, [takeFocus]);

  function save(consent: Consent) {
    setPrivacyPanelOpen(false);
    // The choice already counts here. The settings page says so if the account does not know it yet.
    saveConsent(consent).catch(() => undefined);
  }

  return (
    <section className="privacy-panel section-card" aria-labelledby="privacy-panel-title">
      <h2 id="privacy-panel-title" ref={headingRef} tabIndex={-1}>Your privacy choices</h2>
      <p>
        Nothing optional is stored or sent unless you agree. You can change this at any time.{' '}
        <a href={resolveApiUrl('/api/settings/privacy-policy')} target="_blank" rel="noreferrer">Privacy Policy</a>
      </p>
      <label className="checkbox-row">
        <input type="checkbox" checked={analytics} onChange={(event) => setAnalytics(event.target.checked)} />
        <span><strong>Analytics</strong> How this app is found and used, under a random ID and your account ID.</span>
      </label>
      <label className="checkbox-row">
        <input type="checkbox" checked={marketing} onChange={(event) => setMarketing(event.target.checked)} />
        <span><strong>Marketing</strong> Which advertisement brought you here.</span>
      </label>
      <div className="button-row">
        <button type="button" className="primary-button" onClick={() => save({ analytics: false, marketing: false })}>
          Only essential
        </button>
        <button type="button" className="primary-button" onClick={() => save({ analytics: true, marketing: true })}>
          Allow all
        </button>
        <button type="button" className="ghost-button" onClick={() => save({ analytics, marketing })}>
          Save choices
        </button>
      </div>
    </section>
  );
}

/** For pages without an account, so that a choice can be changed there too. */
export function PrivacyLink() {
  const { choice, isAvailable } = useConsent();

  return isAvailable && choice ? (
    <button type="button" className="ghost-button privacy-link" onClick={() => setPrivacyPanelOpen(true)}>
      Privacy choices
    </button>
  ) : null;
}

const describeChoice = ({ analytics, marketing }: Consent) =>
  `Analytics: ${analytics ? 'allowed' : 'off'}. Marketing: ${marketing ? 'allowed' : 'off'}.`;

export function PrivacySettings() {
  const { saveConsent } = useAuth();
  const { choice } = useConsent();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function retry(consent: Consent) {
    setErrorMessage(null);
    try {
      await saveConsent(consent);
    } catch (error) {
      setErrorMessage(describeError(error, 'Unable to save your choice.'));
    }
  }

  return (
    <div className="stack-list">
      <p>{choice ? describeChoice(choice) : 'You have not chosen yet, so everything optional is off.'}</p>
      {choice && !choice.synced ? (
        <>
          <Notice tone="danger">
            {errorMessage ?? 'This choice counts in this browser, but your account does not have it yet.'}
          </Notice>
          <button type="button" className="ghost-button" onClick={() => void retry(choice)}>
            Save to my account
          </button>
        </>
      ) : null}
      <button type="button" className="primary-button" onClick={() => setPrivacyPanelOpen(true)}>
        Change privacy choices
      </button>
    </div>
  );
}
