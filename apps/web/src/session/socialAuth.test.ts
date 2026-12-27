import { createHash } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';

describe('social auth helpers', () => {
  test('fails when apple env values are missing', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', '');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', '');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    await expect(beginAppleSignIn()).rejects.toThrow('Apple Sign In is not configured.');
  });

  test('uses the existing Apple SDK when it is already available', async () => {
    const init = vi.fn();
    const signIn = vi.fn().mockResolvedValue({
      authorization: { id_token: 'apple-token' },
      user: { name: { firstName: 'Jane', lastName: 'Doe' } },
    });

    window.AppleID = { auth: { init, signIn } };
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const result = await beginAppleSignIn();
    const { nonce } = result!;

    expect(result).toEqual({ idToken: 'apple-token', nonce, name: 'Jane Doe' });
    expect(nonce).toHaveLength(32);
    expect(init).toHaveBeenCalledWith({
      clientId: 'service-id',
      scope: 'name email',
      redirectURI: 'https://example.com/callback',
      usePopup: true,
      nonce: createHash('sha256').update(nonce).digest('hex'),
    });
  });

  test('fails when secure random nonce generation is unavailable', async () => {
    const init = vi.fn();
    const signIn = vi.fn();
    const originalCrypto = globalThis.crypto;

    window.AppleID = { auth: { init, signIn } };
    vi.stubGlobal('crypto', {});
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');

    await expect(beginAppleSignIn()).rejects.toThrow('Secure random number generation is unavailable.');
    expect(signIn).not.toHaveBeenCalled();
    vi.stubGlobal('crypto', originalCrypto);
  });

  test('loads the Apple SDK script when needed', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const promise = beginAppleSignIn();

    const script = document.getElementById('apple-signin-sdk') as HTMLScriptElement;
    expect(script).toBeTruthy();

    const init = vi.fn();
    const signIn = vi.fn().mockResolvedValue({ authorization: { id_token: 'apple-token' } });
    window.AppleID = { auth: { init, signIn } };
    script.onload?.(new Event('load'));

    const result = await promise;

    expect(result).toEqual({
      idToken: 'apple-token',
      nonce: expect.stringMatching(/^.{32}$/),
      name: undefined,
    });
  });

  test('reuses an in-flight Apple SDK script load', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const firstPromise = beginAppleSignIn();
    const secondPromise = beginAppleSignIn();

    const scripts = document.querySelectorAll('#apple-signin-sdk');
    expect(scripts).toHaveLength(1);

    const init = vi.fn();
    const signIn = vi
      .fn()
      .mockResolvedValueOnce({ authorization: { id_token: 'apple-token-1' } })
      .mockResolvedValueOnce({ authorization: { id_token: 'apple-token-2' } });
    window.AppleID = { auth: { init, signIn } };
    (scripts[0] as HTMLScriptElement).onload?.(new Event('load'));

    // Both wait for a nonce hash of their own, so either may open Apple's window first.
    const results = await Promise.all([firstPromise, secondPromise]);
    expect(results.map((result) => result?.idToken).sort()).toEqual(['apple-token-1', 'apple-token-2']);
  });

  test('fails when the Apple SDK loads without exposing auth helpers', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const promise = beginAppleSignIn();

    const script = document.getElementById('apple-signin-sdk') as HTMLScriptElement;
    script.onload?.(new Event('load'));

    await expect(promise).rejects.toThrow('Apple Sign In is unavailable.');
  });

  test('rejects when a newly inserted Apple SDK script fails to load', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const promise = beginAppleSignIn();

    const script = document.getElementById('apple-signin-sdk') as HTMLScriptElement;
    script.onerror?.(new Event('error'));

    await expect(promise).rejects.toThrow('Unable to load Apple Sign In.');
  });

  test('reuses an existing Apple script element and surfaces missing tokens', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    const existingScript = document.createElement('script');
    existingScript.id = 'apple-signin-sdk';
    document.head.appendChild(existingScript);
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const promise = beginAppleSignIn();

    const init = vi.fn();
    const signIn = vi.fn().mockResolvedValue({ authorization: {} });
    window.AppleID = { auth: { init, signIn } };
    existingScript.dispatchEvent(new Event('load'));

    await expect(promise).rejects.toThrow('Apple Sign In did not return an identity token.');
  });

  test('rejects when an existing Apple SDK script emits an error', async () => {
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    const existingScript = document.createElement('script');
    existingScript.id = 'apple-signin-sdk';
    document.head.appendChild(existingScript);
    vi.resetModules();

    const { beginAppleSignIn } = await import('./socialAuth');
    const promise = beginAppleSignIn();

    existingScript.dispatchEvent(new Event('error'));

    await expect(promise).rejects.toThrow('Unable to load Apple Sign In.');
  });

  test.each([
    [{ error: 'popup_closed_by_user' }, null],
    [{ error: 'user_cancelled_authorize' }, null],
  ])('treats %o as a change of mind, not an error', async (reason, expected) => {
    window.AppleID = { auth: { init: vi.fn(), signIn: vi.fn().mockRejectedValue(reason) } };
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();
    const { beginAppleSignIn } = await import('./socialAuth');
    await expect(beginAppleSignIn()).resolves.toBe(expected);
  });

  test('reports other Apple failures', async () => {
    const signIn = vi.fn().mockRejectedValueOnce({ error: 'popup_blocked_by_browser' }).mockRejectedValueOnce(null);
    window.AppleID = { auth: { init: vi.fn(), signIn } };
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'service-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.resetModules();
    const { beginAppleSignIn } = await import('./socialAuth');
    await expect(beginAppleSignIn()).rejects.toEqual({ error: 'popup_blocked_by_browser' });
    await expect(beginAppleSignIn()).rejects.toBeNull();
  });
});
