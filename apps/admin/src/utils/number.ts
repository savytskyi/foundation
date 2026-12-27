export function parseRequiredInteger(value: string, label: string, min: number, max: number): number {
  const trimmedValue = value.trim();

  if (trimmedValue.length === 0 || !/^\d+$/.test(trimmedValue)) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }

  const parsedValue = Number(trimmedValue);

  if (!Number.isSafeInteger(parsedValue) || parsedValue < min || parsedValue > max) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }

  return parsedValue;
}
