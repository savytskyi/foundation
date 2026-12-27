/** Removes one-time tokens from a URL or path before it is logged or reported. */
export function redactUrl(url: string): string {
  return url
    .replace(/(\/password-reset\/confirm\/)[^?#\s]*/gi, '$1[redacted]')
    .replace(/([?&](?:token|code|state|nonce|raw_?nonce|id_?token)=)[^&#\s]*/gi, '$1[redacted]');
}
