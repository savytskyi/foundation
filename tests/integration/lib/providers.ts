import type { BrowserContext } from '@playwright/test';
import { urls } from './config';

/** Browser scripts of Stripe, Cloudflare, Google and Apple, reduced to what the web app uses. */
const STRIPE = `
  window.Stripe = function () {
    const element = { mount(node) { node.textContent = 'Card number'; }, on() { return element; }, off() { return element; }, once() { return element; },
      update() {}, unmount() {}, destroy() {}, clear() {} };
    const confirm = (clientSecret, data) => fetch('https://api.stripe.com/confirm', { method: 'POST',
      body: JSON.stringify({ clientSecret, card: data && data.payment_method, silent: window.__stripeSilent }) }).then((r) => r.json());
    return { elements: () => ({ create: () => element, getElement: () => element, update() {} }), createToken: async () => ({}), createPaymentMethod: async () => ({}),
      confirmCardPayment: confirm,
      confirmCardSetup: async () => ({ setupIntent: { payment_method: 'pm_' + (window.__nextCard || 'ok') + '_' + Math.random().toString(36).slice(2) } }),
      registerAppInfo() {}, _registerWrapper() {} };
  };`;
const TURNSTILE = `
  window.turnstile = { render(node, options) { setTimeout(() => options.callback('test-turnstile-token'), 0); window.__turnstile = options; return 'w'; },
    reset() { setTimeout(() => window.__turnstile.callback('test-turnstile-token'), 20); }, remove() {} };`;
const GOOGLE = `
  window.google = { accounts: { id: { initialize(options) { window.__google = options; }, cancel() {}, prompt() {}, disableAutoSelect() {},
    renderButton(node) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Continue with Google';
      b.onclick = () => window.__google.callback({ credential: 'google|' + window.__socialEmail }); node.replaceChildren(b); } } } };`;
const APPLE = `
  window.AppleID = { auth: { init(options) { window.__apple = options; },
    signIn: async () => ({ authorization: { id_token: 'apple|' + window.__socialEmail + '|' + window.__apple.nonce } }) } };`;

const SCRIPTS: Record<string, string> = {
  'js.stripe.com': STRIPE,
  'challenges.cloudflare.com': TURNSTILE,
  'accounts.google.com': GOOGLE,
  'appleid.cdn-apple.com': APPLE,
};

export async function installProviders(context: BrowserContext, outside: Set<string>) {
  await context.route((url) => url.hostname !== 'localhost', async (route) => {
    const { hostname } = new URL(route.request().url());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (hostname === 'api.stripe.com') {
      const answer = await fetch(`${urls.control}/stripe/confirm`, { method: 'POST', body: route.request().postData() });
      await route.fulfill({ headers, contentType: 'application/json', body: await answer.text() });
    } else if (SCRIPTS[hostname]) {
      await route.fulfill({ headers, contentType: 'text/javascript', body: SCRIPTS[hostname] });
    } else {
      outside.add(hostname);
      await route.abort();
    }
  });
}
