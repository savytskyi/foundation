import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { User } from '../api/types';
import {
  SESSION_STORAGE_KEY,
  clearStoredSession,
  loadStoredSession,
  saveStoredSession,
  type SessionState,
} from './authSessionStorage';

function makeUser(): User {
  return {
    id: 'user-1',
    email: 'jane@example.com',
    phoneNumber: '+15551234567',
    name: 'Jane Developer',
    profilePhotoUrl: null,
    appleId: null,
    googleId: null,
    facebookId: null,
    bio: null,
    birthdate: null,
    emailVerified: true,
  };
}

function makeSession(): SessionState {
  return {
    id: 'session-1',
    accessToken: '',
    user: makeUser(),
  };
}

describe('auth session storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('loads null when no session is stored or stored data is invalid', () => {
    expect(loadStoredSession()).toBeNull();

    window.localStorage.setItem(SESSION_STORAGE_KEY, 'not-json');

    expect(loadStoredSession()).toBeNull();
  });

  test('saves, loads, and clears serialized sessions', () => {
    const session = makeSession();
    const { id, user } = session;

    saveStoredSession({ ...session, accessToken: 'secret', legacyRefreshToken: 'secret' });

    expect(window.localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify({ id, user }));
    expect(loadStoredSession()).toEqual(session);

    clearStoredSession();

    expect(window.localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(loadStoredSession()).toBeNull();
  });

  test.each(['null', '{}', '"text"', '{"id":"s","user":{}}', '{"user":{"id":"user-1"}}'])(
    'treats incomplete stored data as signed out: %s',
    (value) => {
      window.localStorage.setItem(SESSION_STORAGE_KEY, value);
      expect(loadStoredSession()).toBeNull();
    },
  );

  test('a full or blocked storage does not break signing in', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    expect(() => saveStoredSession(makeSession())).not.toThrow();
    setItem.mockRestore();
  });
});
