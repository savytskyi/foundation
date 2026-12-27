type AppleTransactionOwnershipInput = {
  authenticatedUserId: string;
  existingOwnerUserId?: string | null;
  verifiedAppAccountToken?: string | null;
};

export type AppleTransactionOwnershipResult =
  | {
      isAuthorized: true;
    }
  | {
      isAuthorized: false;
      reason: string;
    };

function normalizeString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

export function validateAppleTransactionOwnership(
  input: AppleTransactionOwnershipInput,
): AppleTransactionOwnershipResult {
  const authenticatedUserId = normalizeString(input.authenticatedUserId);
  const verifiedAppAccountToken = normalizeString(input.verifiedAppAccountToken);
  const existingOwnerUserId = normalizeString(input.existingOwnerUserId);

  if (!authenticatedUserId) {
    return {
      isAuthorized: false,
      reason: 'Authenticated user ID is missing',
    };
  }

  if (verifiedAppAccountToken) {
    if (verifiedAppAccountToken !== authenticatedUserId) {
      return {
        isAuthorized: false,
        reason: 'Verified Apple appAccountToken does not match authenticated user',
      };
    }

    return { isAuthorized: true };
  }

  if (existingOwnerUserId) {
    if (existingOwnerUserId !== authenticatedUserId) {
      return {
        isAuthorized: false,
        reason: 'Apple transaction is already linked to another user',
      };
    }

    return { isAuthorized: true };
  }

  // An appAccountToken in the request itself proves nothing: anybody can send their own.
  return {
    isAuthorized: false,
    reason: 'Verified Apple appAccountToken is missing and there is no trusted existing ownership link',
  };
}
