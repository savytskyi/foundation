export const getSecret = (name: string): string | undefined => process.env[name];
