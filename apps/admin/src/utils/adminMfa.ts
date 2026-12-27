export function normalizeMfaCodeInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export function parseMfaCode(value: string): string {
  const mfaCode = value.trim();

  if (!/^\d{6}$/.test(mfaCode)) {
    throw new Error('Admin MFA code must be 6 digits.');
  }

  return mfaCode;
}
