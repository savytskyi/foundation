const MAX_LENGTH = 2000;
const RESET_LINK = /\/auth\/(reset-password|password-reset\/confirm)\/[^/?#\s"'<>]+\/[^/?#\s"'<>]+/g;

const redactResetLinks = (value: string) => value.replace(RESET_LINK, '/auth/$1/:uid/:token');

/** An address without what identifies somebody: one-time links, query and fragment. */
export function withoutQuery(url: string) {
  return redactResetLinks(url).replace(/[?#].*$/s, '');
}

/** For texts nobody wrote with an outside service in mind, such as error messages that repeat an input. */
export function scrubText(value: string) {
  const text = redactResetLinks(value)
    .replace(/((?:https?:\/)?\/[^\s"'<>?#]*)[?#][^\s"'<>]*/g, '$1')
    .replace(/[^\s@"'<>(),:;=/]+@[^\s@"'<>(),:;/]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\beyJ[\w-]+(\.[\w-]*){0,2}/g, '[token]')
    .replace(/\+\d[\d\s().-]{6,}\d/g, '[phone]');

  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}...` : text;
}
