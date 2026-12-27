import * as Sentry from "@sentry/react-native";
import { config } from "../config";

function scrub(value?: string) {
  return value
    ?.replace(/https?:\/\/[^\s]+/gi, "[url]")
    .replace(
      /\bBearer\s+\S+|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b|\+?\d[\d ()-]{7,}\d|\b[A-Za-z0-9_-]{20,}\b/gi,
      "[redacted]",
    );
}

export function setupTelemetry() {
  if (!config.sentryDsn) return;
  Sentry.init({
    dsn: config.sentryDsn,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: false,
    tracesSampleRate: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event) => {
      const {
        type,
        event_id,
        timestamp,
        level,
        platform,
        release,
        dist,
        environment,
      } = event;
      return {
        type,
        event_id,
        timestamp,
        level,
        platform,
        release,
        dist,
        environment,
        message: scrub(event.message),
        exception: event.exception?.values
          ? {
              values: event.exception.values.map((exception) => ({
                type: scrub(exception.type),
                value: scrub(exception.value),
                stacktrace: exception.stacktrace?.frames
                  ? {
                      frames: exception.stacktrace.frames.map((frame) => ({
                        filename: scrub(frame.filename),
                        function: scrub(frame.function),
                        lineno: frame.lineno,
                        colno: frame.colno,
                        in_app: frame.in_app,
                      })),
                    }
                  : undefined,
              })),
            }
          : undefined,
      };
    },
  });
}
