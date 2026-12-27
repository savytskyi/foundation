import { describe, expect, test } from 'vitest';
import { scrubText, withoutQuery } from '../../src/utils/privateText';

describe('withoutQuery', () => {
  test.each([
    ['https://app.example.com/login?email=ada@example.com#x', 'https://app.example.com/login'],
    ['/auth/reset-password/uid-1/token-1?next=/', '/auth/reset-password/:uid/:token'],
    ['', ''],
  ])('%s', (url, expected) => expect(withoutQuery(url)).toBe(expected));
});

describe('scrubText', () => {
  test.each([
    ['Email ada.lovelace+x@example.co.uk is taken', 'Email [email] is taken'],
    ['+1 (555) 123-4567 is not valid', '[phone] is not valid'],
    ['Bearer eyJhbGciOiJI.eyJpZCI6.c2lnbg', 'Bearer [token]'],
    ['POST /api/auth/password-reset/confirm/uid/token failed', 'POST /api/auth/password-reset/confirm/:uid/:token failed'],
    ['at https://app.example.com/login?q=secret:10', 'at https://app.example.com/login'],
    ['to /billing?plan=pro#top', 'to /billing'],
    ['What now? Nothing.', 'What now? Nothing.'],
    ['TypeError: x is undefined (assets/index-a1b2.js:1:200)', 'TypeError: x is undefined (assets/index-a1b2.js:1:200)'],
  ])('%s', (text, expected) => expect(scrubText(text)).toBe(expected));

  test('shortens long texts', () => {
    expect(scrubText('x'.repeat(2050))).toBe(`${'x'.repeat(2000)}...`);
  });
});
