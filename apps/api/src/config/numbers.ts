/** A positive whole number from the environment, or the default when it is missing or not usable. */
export function positiveIntegerFromEnv(name: string, defaultValue: number): number {
  const value = Number(process.env[name]?.trim() || NaN);
  return Number.isInteger(value) && value > 0 ? value : defaultValue;
}
