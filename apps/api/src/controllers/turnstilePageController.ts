import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { NotFoundError } from '../lib/errors';

/**
 * Human-verification page for the mobile app. Cloudflare only issues tokens in a
 * browser on an allowed host, so the app opens this page in a WebView and gets
 * the token through the `TurnstileChannel` JavaScript channel. The site key is
 * public; the token is still checked server-side by requireTurnstile.
 */
export const renderTurnstilePage = (_req: Request, res: Response): void => {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
  if (!siteKey || !/^[\w-]+$/.test(siteKey)) {
    throw new NotFoundError('Human verification is not configured');
  }

  const nonce = randomBytes(16).toString('base64');
  res.set('Content-Security-Policy', [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' https://challenges.cloudflare.com`,
    'frame-src https://challenges.cloudflare.com',
    'connect-src https://challenges.cloudflare.com',
    `style-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '));
  res.set('Cache-Control', 'no-store');
  // Cloudflare's frame does not send CORP/COEP headers.
  res.removeHeader('Cross-Origin-Embedder-Policy');
  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Verification</title>
  <style nonce="${nonce}">body{display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0}</style>
</head>
<body>
  <div id="widget"></div>
  <script nonce="${nonce}">
    function send(message) { if (window.TurnstileChannel) window.TurnstileChannel.postMessage(message); }
    function onTurnstileReady() {
      turnstile.render('#widget', { sitekey: '${siteKey}', callback: send });
    }
  </script>
  <script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileReady" async defer></script>
</body>
</html>`);
};
