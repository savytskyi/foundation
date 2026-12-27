/**
 * For logging failed HTTP calls. An Axios error also holds the whole request,
 * including access tokens, and console prints all of it.
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
