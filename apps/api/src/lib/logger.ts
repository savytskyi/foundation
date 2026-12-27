import { redactUrl } from '../utils/redactUrl';
import { getRequestId } from './requestContext';

type Level = 'info' | 'warn' | 'error';

const SENSITIVE_KEY = /(authorization|cookie|password|secret|token|credential|signature|private_?key|api_?key)/i;
const MAX_DEPTH = 5;
const MAX_ENTRIES = 50;

/** JSON for log collectors in production, readable text elsewhere. LOG_FORMAT overrides both. */
function usesJson(): boolean {
  const format = process.env.LOG_FORMAT?.trim().toLowerCase();
  return format ? format === 'json' : process.env.NODE_ENV === 'production';
}

/**
 * Only the fields that explain an error. HTTP client errors also carry the whole
 * request, with its access tokens and API keys, and those must not reach a log.
 */
function describeError(error: Error, depth: number): Record<string, unknown> {
  const { code, statusCode, status, cause } = error as Error & Record<string, unknown>;
  return {
    name: error.name,
    message: redactUrl(error.message),
    ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
    ...(typeof statusCode === 'number' ? { statusCode } : typeof status === 'number' ? { statusCode: status } : {}),
    ...(error.stack ? { stack: redactUrl(error.stack) } : {}),
    ...(cause === undefined ? {} : { cause: toLoggable(cause, depth + 1) }),
  };
}

function toLoggable(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactUrl(value);
  if (typeof value === 'bigint') return value.toString();
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[Truncated]';
  if (value instanceof Error) return describeError(value, depth);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (Array.isArray(value)) return value.slice(0, MAX_ENTRIES).map((entry) => toLoggable(entry, depth + 1));

  return Object.fromEntries(Object.entries(value).slice(0, MAX_ENTRIES).map(([key, entry]) => [
    key,
    SENSITIVE_KEY.test(key) ? '[Redacted]' : toLoggable(entry, depth + 1),
  ]));
}

function write(level: Level, message: string, details: unknown[]): void {
  const print = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  if (!usesJson()) {
    print(message, ...details);
    return;
  }

  const requestId = getRequestId();
  print(JSON.stringify({
    time: new Date().toISOString(),
    level,
    ...(requestId ? { requestId } : {}),
    message: redactUrl(message),
    ...(details.length > 0 ? { details: toLoggable(details.length === 1 ? details[0] : details) } : {}),
  }));
}

/** The only place that writes to the console, apart from command-line scripts. */
export const logger = {
  info: (message: string, ...details: unknown[]): void => write('info', message, details),
  warn: (message: string, ...details: unknown[]): void => write('warn', message, details),
  error: (message: string, ...details: unknown[]): void => write('error', message, details),
};
