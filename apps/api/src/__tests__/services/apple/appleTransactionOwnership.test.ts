import { validateAppleTransactionOwnership } from '../../../services/apple/appleTransactionOwnership';

describe('validateAppleTransactionOwnership', () => {
  it('authorizes when verified appAccountToken matches the authenticated user', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: 'user_123',
        verifiedAppAccountToken: 'user_123',
      }),
    ).toEqual({ isAuthorized: true });
  });

  it('rejects mismatched verified appAccountToken values', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: 'user_123',
        verifiedAppAccountToken: 'user_999',
      }),
    ).toEqual({
      isAuthorized: false,
      reason: 'Verified Apple appAccountToken does not match authenticated user',
    });
  });

  it('falls back to an existing owner when the verified token is missing', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: 'user_123',
        existingOwnerUserId: 'user_123',
      }),
    ).toEqual({ isAuthorized: true });
  });

  it('rejects an existing owner mismatch when the verified token is missing', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: 'user_123',
        existingOwnerUserId: 'user_999',
      }),
    ).toEqual({
      isAuthorized: false,
      reason: 'Apple transaction is already linked to another user',
    });
  });

  it('rejects transactions with no trusted ownership binding', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: 'user_123',
      }),
    ).toEqual({
      isAuthorized: false,
      reason:
        'Verified Apple appAccountToken is missing and there is no trusted existing ownership link',
    });
  });

  it('rejects requests without an authenticated user ID', () => {
    expect(
      validateAppleTransactionOwnership({
        authenticatedUserId: '   ',
        verifiedAppAccountToken: 'user_123',
      }),
    ).toEqual({
      isAuthorized: false,
      reason: 'Authenticated user ID is missing',
    });
  });
});
