import { describe, expect, it, vi } from "vitest";

const sentryState = vi.hoisted(() => {
  const scope = {
    setContext: vi.fn(),
    setLevel: vi.fn(),
    setTag: vi.fn(),
  };

  return {
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    flush: vi.fn(() => Promise.resolve(true)),
    init: vi.fn(),
    scope,
    withScope: vi.fn((callback: (candidate: typeof scope) => void) => callback(scope)),
  };
});

vi.mock("@sentry/node", () => ({
  captureException: sentryState.captureException,
  captureMessage: sentryState.captureMessage,
  flush: sentryState.flush,
  init: sentryState.init,
  withScope: sentryState.withScope,
}));

const importModule = async () => {
  vi.resetModules();
  sentryState.captureException.mockClear();
  sentryState.captureMessage.mockClear();
  sentryState.flush.mockClear();
  sentryState.init.mockClear();
  sentryState.withScope.mockClear();
  sentryState.scope.setContext.mockClear();
  sentryState.scope.setLevel.mockClear();
  sentryState.scope.setTag.mockClear();

  return import("../../src/lib/sentry/server");
};

const createRequest = () =>
  new Request("https://template.test/api/contact?debug=true", {
    method: "POST",
    headers: {
      Authorization: "Bearer secret-token",
      Cookie: "session=secret",
      "Content-Type": "application/json",
      "X-Api-Key": "api-secret",
    },
  });

describe("landing server Sentry integration", () => {
  it("does not initialize or capture when Sentry is not configured", async () => {
    vi.stubEnv("SENTRY_DSN", "   ");
    const { captureLandingResponseFailure, captureLandingServerException, initializeLandingServerSentry } = await importModule();

    initializeLandingServerSentry();
    await captureLandingResponseFailure(createRequest(), "/api/contact", new Response("failed", { status: 500 }));
    await captureLandingServerException(createRequest(), "/api/contact", new Error("boom"));

    expect(sentryState.init).not.toHaveBeenCalled();
    expect(sentryState.withScope).not.toHaveBeenCalled();
    expect(sentryState.captureException).not.toHaveBeenCalled();
    expect(sentryState.captureMessage).not.toHaveBeenCalled();
  });

  it("does not initialize when the Sentry DSN env var is missing", async () => {
    const { initializeLandingServerSentry } = await importModule();

    initializeLandingServerSentry();

    expect(sentryState.init).not.toHaveBeenCalled();
  });

  it("initializes Sentry once with a trimmed DSN and environment", async () => {
    vi.stubEnv("SENTRY_DSN", " https://sentry.example/123 ");
    vi.stubEnv("DEV", true);
    const { initializeLandingServerSentry } = await importModule();

    initializeLandingServerSentry();
    initializeLandingServerSentry();

    expect(sentryState.init).toHaveBeenCalledTimes(1);
    expect(sentryState.init).toHaveBeenCalledWith({
      dsn: "https://sentry.example/123",
      environment: "development",
      sendDefaultPii: false,
      beforeSend: expect.any(Function),
    });
  });

  it("initializes Sentry with production environment outside dev mode", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    vi.stubEnv("DEV", false);
    const { initializeLandingServerSentry } = await importModule();

    initializeLandingServerSentry();

    expect(sentryState.init).toHaveBeenCalledWith({
      dsn: "https://sentry.example/123",
      environment: "production",
      sendDefaultPii: false,
      beforeSend: expect.any(Function),
    });
  });

  it("captures response failures without headers, address or query and parsed JSON reasons", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();

    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      Response.json({ error: "Email address is required." }, { status: 422 }),
    );

    expect(sentryState.scope.setTag).toHaveBeenCalledWith("http.method", "POST");
    expect(sentryState.scope.setTag).toHaveBeenCalledWith("http.route", "/api/contact");
    expect(sentryState.scope.setTag).toHaveBeenCalledWith("http.status_code", "422");
    expect(sentryState.scope.setLevel).toHaveBeenCalledWith("warning");
    expect(sentryState.scope.setContext).toHaveBeenCalledWith("request", {
      method: "POST",
      path: "/api/contact",
    });
    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 422,
      reason: "Email address is required.",
    });
    expect(sentryState.captureMessage).toHaveBeenCalledWith(
      "Landing response 422 for POST /api/contact: Email address is required.",
    );
  });

  it("captures server response failures as errors and falls back to body text reasons", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();

    await captureLandingResponseFailure(
      createRequest(),
      "/api/email-capture",
      new Response("upstream timed out", { status: 503, statusText: "Service Unavailable" }),
    );

    expect(sentryState.scope.setLevel).toHaveBeenCalledWith("error");
    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 503,
      reason: "upstream timed out",
    });
    expect(sentryState.captureMessage).toHaveBeenCalledWith(
      "Landing response 503 for POST /api/email-capture: upstream timed out",
    );
  });

  it("uses status text when response failure bodies are empty or invalid JSON", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();

    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      new Response("   ", { status: 404, statusText: "Not Found" }),
    );
    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      new Response("{", {
        headers: { "Content-Type": "application/json" },
        status: 502,
        statusText: "Bad Gateway",
      }),
    );

    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 404,
      reason: "Not Found",
    });
    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 502,
      reason: "Bad Gateway",
    });
  });

  it("falls back to HTTP status labels when failure responses have no reason text", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();

    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      new Response("   ", { status: 503, statusText: "" }),
    );
    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      new Response("{", {
        headers: { "Content-Type": "application/json" },
        status: 504,
        statusText: "",
      }),
    );

    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 503,
      reason: "HTTP 503",
    });
    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 504,
      reason: "HTTP 504",
    });
  });

  it("falls back to full JSON text when no recognized failure reason fields exist", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();

    await captureLandingResponseFailure(
      createRequest(),
      "/api/contact",
      Response.json({ code: 123, error: "" }, { status: 400 }),
    );

    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 400,
      reason: "{\"code\":123,\"error\":\"\"}",
    });
  });

  it("trims long response failure bodies before reporting them", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingResponseFailure } = await importModule();
    const longReason = "x".repeat(2050);
    const trimmedReason = `${"x".repeat(2000)}...`;

    await captureLandingResponseFailure(
      createRequest(),
      "/api/email-capture",
      new Response(longReason, { status: 500 }),
    );

    expect(sentryState.scope.setContext).toHaveBeenCalledWith("response", {
      statusCode: 500,
      reason: trimmedReason,
    });
    expect(sentryState.captureMessage).toHaveBeenCalledWith(
      `Landing response 500 for POST /api/email-capture: ${trimmedReason}`,
    );
  });

  it("captures thrown Error objects and non-error failures distinctly", async () => {
    vi.stubEnv("SENTRY_DSN", "https://sentry.example/123");
    const { captureLandingServerException } = await importModule();
    const error = new Error("database unavailable");

    await captureLandingServerException(createRequest(), "/api/contact", error);
    await captureLandingServerException(createRequest(), "/api/contact", "timeout");

    // The host may stop the function right after the response.
    expect(sentryState.flush).toHaveBeenCalledTimes(2);

    expect(sentryState.captureException).toHaveBeenCalledWith(error);
    expect(sentryState.captureMessage).toHaveBeenCalledWith(
      "Non-error exception for POST /api/contact: timeout",
    );
    expect(sentryState.scope.setLevel).toHaveBeenCalledWith("error");
  });
});
