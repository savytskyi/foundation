import { appEnv } from '../config/env';

const APPLE_SCRIPT_ID = 'apple-signin-sdk';
const APPLE_SCRIPT_SRC =
  'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
const APPLE_NONCE_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._';

let appleScriptPromise: Promise<void> | null = null;

function getAppleAuth() {
  const auth = window.AppleID?.auth;
  if (!auth) {
    throw new Error('Apple Sign In is unavailable.');
  }

  return auth;
}

function buildAppleName(response: AppleSignInResponse): string | undefined {
  const firstName = response.user?.name?.firstName?.trim() ?? '';
  const lastName = response.user?.name?.lastName?.trim() ?? '';
  const fullName = `${firstName} ${lastName}`.trim();
  return fullName || undefined;
}

function generateAppleNonce(length = 32) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Secure random number generation is unavailable.');
  }

  const values = new Uint8Array(length);
  globalThis.crypto.getRandomValues(values);
  return Array.from(values, (value) => APPLE_NONCE_CHARSET[value % APPLE_NONCE_CHARSET.length]).join('');
}

async function sha256Hex(value: string) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function loadAppleScript() {
  if (window.AppleID?.auth) {
    return;
  }

  if (!appleScriptPromise) {
    appleScriptPromise = new Promise<void>((resolve, reject) => {
      const existingScript = document.getElementById(APPLE_SCRIPT_ID) as HTMLScriptElement | null;
      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(), { once: true });
        existingScript.addEventListener('error', () => reject(new Error('Unable to load Apple Sign In.')), {
          once: true,
        });
        return;
      }

      const script = document.createElement('script');
      script.id = APPLE_SCRIPT_ID;
      script.src = APPLE_SCRIPT_SRC;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Unable to load Apple Sign In.'));
      document.head.appendChild(script);
    });
  }

  try {
    await appleScriptPromise;
  } catch (error) {
    // Forget the failed download, so that the next click tries again.
    appleScriptPromise = null;
    document.getElementById(APPLE_SCRIPT_ID)?.remove();
    throw error;
  }

  getAppleAuth();
}

/** Resolves to null when the user closes Apple's window. */
export async function beginAppleSignIn() {
  if (!appEnv.appleServiceId || !appEnv.appleRedirectUri) {
    throw new Error('Apple Sign In is not configured.');
  }

  await loadAppleScript();

  const appleAuth = getAppleAuth();
  const nonce = generateAppleNonce();
  appleAuth.init({
    clientId: appEnv.appleServiceId,
    scope: 'name email',
    redirectURI: appEnv.appleRedirectUri,
    usePopup: true,
    // Apple and the token only ever see the hash. Our server gets the value itself.
    nonce: await sha256Hex(nonce),
  });

  let response: AppleSignInResponse;

  try {
    response = await appleAuth.signIn();
  } catch (error) {
    const reason = (error as { error?: string } | null)?.error;
    if (reason === 'popup_closed_by_user' || reason === 'user_cancelled_authorize') {
      return null;
    }
    throw error;
  }

  const idToken = response.authorization?.id_token;

  if (!idToken) {
    throw new Error('Apple Sign In did not return an identity token.');
  }

  return {
    idToken,
    nonce,
    name: buildAppleName(response),
  };
}
