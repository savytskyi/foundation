// @vitest-environment node

import { describe, expect, test } from 'vitest';
import type { User } from '../api/types';
import {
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

describe('auth session storage outside the browser', () => {
  test('does not read or write browser storage without a window global', () => {
    expect(loadStoredSession()).toBeNull();
    expect(() => saveStoredSession(makeSession())).not.toThrow();
    expect(() => clearStoredSession()).not.toThrow();
  });
});
