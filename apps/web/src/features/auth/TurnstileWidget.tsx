import { useEffect, useRef, useState } from 'react';
import { describeError } from '../../api/http';
import { appEnv } from '../../config/env';

type TurnstileWidgetProps = {
  onTokenChange: (token: string) => void;
  resetSignal: number;
};

type TurnstileRenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
};

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) {
    return Promise.resolve();
  }

  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Unable to load human verification.'));
    document.head.appendChild(script);
  });

  // Forget a failed download, so that opening the form again retries it.
  turnstileScriptPromise.catch(() => {
    turnstileScriptPromise = null;
    document.querySelector(`script[src="${TURNSTILE_SCRIPT_URL}"]`)?.remove();
  });

  return turnstileScriptPromise;
}

export function TurnstileWidget({ onTokenChange, resetSignal }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!appEnv.turnstileSiteKey || !containerRef.current) {
      return undefined;
    }

    let isCancelled = false;

    void loadTurnstileScript()
      .then(() => {
        if (isCancelled || !containerRef.current || !window.turnstile) {
          return;
        }

        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: appEnv.turnstileSiteKey,
          callback: (token) => {
            setErrorMessage(null);
            onTokenChange(token);
          },
          'expired-callback': () => onTokenChange(''),
          'error-callback': () => {
            onTokenChange('');
            setErrorMessage('Human verification failed. Please try again.');
          },
        });
      })
      .catch((error: unknown) => {
        setErrorMessage(describeError(error, 'Unable to load human verification.'));
      });

    return () => {
      isCancelled = true;

      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [onTokenChange]);

  useEffect(() => {
    if (!widgetIdRef.current || !window.turnstile) {
      return;
    }

    window.turnstile.reset(widgetIdRef.current);
    onTokenChange('');
  }, [onTokenChange, resetSignal]);

  if (!appEnv.turnstileSiteKey) {
    return null;
  }

  return (
    <div className="turnstile-panel">
      <div ref={containerRef} />
      {errorMessage ? <p className="turnstile-error" role="alert">{errorMessage}</p> : null}
    </div>
  );
}
