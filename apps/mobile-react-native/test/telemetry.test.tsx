import { beforeEach, expect, jest, test } from "@jest/globals";
import type * as Sentry from "@sentry/react-native";
import { config } from "../src/config";
import { setupTelemetry } from "../src/native/telemetry";

const mockInit =
  jest.fn<(options: Parameters<typeof Sentry.init>[0]) => void>();
jest.mock("@sentry/react-native", () => ({
  init: (options: unknown) =>
    mockInit(options as Parameters<typeof Sentry.init>[0]),
}));
jest.mock("../src/config", () => ({ config: {} }));

beforeEach(() => {
  config.sentryDsn = undefined;
  mockInit.mockClear();
});

test("diagnostics are optional and JavaScript events omit context and redact sensitive fields", async () => {
  setupTelemetry();
  expect(mockInit).not.toHaveBeenCalled();
  config.sentryDsn = "https://public@example.com/1";
  setupTelemetry();
  const options = mockInit.mock.calls[0]![0]!;
  expect(options).toMatchObject({
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
  });
  expect(options.beforeBreadcrumb?.({ message: "private event" })).toBeNull();
  const event = await options.beforeSend?.(
    {
      type: undefined,
      event_id: "fixture",
      message:
        "Account ada@example.com tried https://api.example.com/private?q=token",
      user: { id: "customer" },
      request: { url: "https://api.example.com/private" },
      exception: {
        values: [
          {
            type: "AuthError",
            value: "Bearer secret",
            stacktrace: {
              frames: [
                {
                  filename: "https://api.example.com/bundle",
                  function: "signIn",
                  lineno: 5,
                },
              ],
            },
          },
        ],
      },
    },
    {},
  );
  expect(event?.message).toBe("Account [redacted] tried [url]");
  expect(event?.user).toBeUndefined();
  expect(event?.request).toBeUndefined();
  expect(event?.exception?.values?.[0]).toMatchObject({
    value: "[redacted]",
    stacktrace: {
      frames: [{ filename: "[url]", function: "signIn", lineno: 5 }],
    },
  });
});
