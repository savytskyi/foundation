import type { APIContext } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";

const captureLandingResponseFailure = vi.fn();
const captureLandingServerException = vi.fn();
const initializeLandingServerSentry = vi.fn();
const defineMiddleware = vi.fn((handler: unknown) => handler);

vi.mock("astro:middleware", () => ({ defineMiddleware }));
vi.mock("../src/lib/sentry/server", () => ({
  captureLandingResponseFailure,
  captureLandingServerException,
  initializeLandingServerSentry,
}));

const importModule = async () => {
  vi.resetModules();
  captureLandingResponseFailure.mockReset();
  captureLandingServerException.mockReset();
  initializeLandingServerSentry.mockReset();
  defineMiddleware.mockClear();

  return import("../src/middleware");
};

const createContext = (path: string) => {
  const request = new Request(`https://template.test${path}`);
  return {
    request,
    url: new URL(request.url),
  } as APIContext;
};

describe("middleware", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("initializes Sentry and captures API server errors", async () => {
    const { onRequest } = await importModule();
    const apiContext = createContext("/api/contact");
    const apiResponse = new Response("failed", { status: 500 });

    await expect(onRequest(apiContext, () => Promise.resolve(apiResponse))).resolves.toBe(apiResponse);

    expect(defineMiddleware).toHaveBeenCalledTimes(1);
    expect(initializeLandingServerSentry).toHaveBeenCalledTimes(1);
    expect(captureLandingResponseFailure).toHaveBeenCalledWith(
      apiContext.request,
      "/api/contact",
      apiResponse,
    );
  });

  it("does not capture successful, rejected or page responses", async () => {
    const { onRequest } = await importModule();
    const apiResponse = new Response("ok", { status: 200 });
    const pageResponse = new Response("not found", { status: 404 });

    await onRequest(createContext("/api/contact"), () => Promise.resolve(apiResponse));
    await onRequest(createContext("/api/contact"), () => Promise.resolve(new Response("invalid", { status: 400 })));
    await onRequest(createContext("/about"), () => Promise.resolve(pageResponse));

    expect(captureLandingResponseFailure).not.toHaveBeenCalled();
  });

  it("captures thrown server exceptions and rethrows them", async () => {
    const { onRequest } = await importModule();
    const context = createContext("/api/contact");
    const error = new Error("route failed");

    await expect(onRequest(context, () => Promise.reject(error))).rejects.toThrow(error);

    expect(captureLandingServerException).toHaveBeenCalledWith(
      context.request,
      "/api/contact",
      error,
    );
  });
});
