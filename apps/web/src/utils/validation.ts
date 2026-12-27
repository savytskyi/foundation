// Keep in step with the backend's schemas. The server decides; this only saves a round trip.
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72;

export function isEmail(value: string) {
  return /^\S+@\S+\.\S+$/.test(value);
}

/** The backend needs the country code, for example +1 555 123 4567. */
export function isInternationalPhone(value: string) {
  return /^(\+|00)[1-9]\d{6,14}$/.test(value.replace(/[\s().-]/g, ''));
}

/** What is wrong with a new password, or null. Existing passwords may follow older rules. */
export function describeNewPasswordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`;
  }
  return null;
}
