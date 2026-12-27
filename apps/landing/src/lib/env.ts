import { getSecret } from "astro:env/server";

/**
 * Reads a variable when the code runs. Do not use `import.meta.env` for configuration: the build
 * replaces it with the value, which writes secrets into the compiled server files.
 */
export const readEnv = (name: string): string | undefined => getSecret(name)?.trim() || undefined;
