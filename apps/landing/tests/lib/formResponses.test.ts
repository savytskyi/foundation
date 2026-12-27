import { describe, expect, it } from "vitest";
import {
  respondWithFailure,
  respondWithSuccess,
  sanitizeRedirectPath,
} from "../../src/lib/formResponses";
import { readJson } from "../helpers";

describe("form responses", () => {
  it("sanitizes redirect paths", () => {
    expect(sanitizeRedirectPath("/thank-you?plan=pro#done")).toBe("/thank-you?plan=pro#done");
    expect(sanitizeRedirectPath("https://evil.example")).toBe("/thank-you");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/thank-you");
  });

  it("returns JSON success responses when requested", async () => {
    const request = new Request("https://template.test/api/contact", {
      headers: { Accept: "application/json" },
    });
    const response = respondWithSuccess(request, {
      message: "Sent",
      headers: { "X-Test": "1" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-test")).toBe("1");
    expect(await readJson<{ message: string }>(response)).toEqual({ message: "Sent" });
  });

  it("redirects HTML requests to a sanitized destination", () => {
    const request = new Request("https://template.test/api/contact");
    const response = respondWithSuccess(request, {
      message: "Sent",
      redirectTo: "https://evil.example/steal",
    });

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://template.test/thank-you");
  });

  it("returns JSON failures when requested", async () => {
    const request = new Request("https://template.test/api/contact", {
      headers: { "Content-Type": "application/json" },
    });
    const response = respondWithFailure(request, {
      message: "Invalid",
      status: 400,
    });

    expect(response.status).toBe(400);
    expect(await readJson<{ message: string }>(response)).toEqual({ message: "Invalid" });
  });

  it("renders escaped HTML failures with a same-host back link", async () => {
    const request = new Request("https://template.test/api/contact", {
      headers: {
        Referer: "https://template.test/pricing?plan=pro#faq",
      },
    });
    const response = respondWithFailure(request, {
      title: `<Bad "title">`,
      message: `Can't submit <form>`,
      status: 422,
    });
    const body = await response.text();

    expect(response.status).toBe(422);
    expect(body).toContain("&lt;Bad &quot;title&quot;&gt;");
    expect(body).toContain("Can&#39;t submit &lt;form&gt;");
    expect(body).toContain('href="/pricing?plan=pro#faq"');
  });

  it("falls back to the homepage when the referer is missing or cross-host", async () => {
    const missingReferer = new Request("https://template.test/api/contact");
    const missingRefererResponse = respondWithFailure(missingReferer, {
      message: "Try again",
      status: 500,
    });

    expect(await missingRefererResponse.text()).toContain('href="/"');

    const request = new Request("https://template.test/api/contact", {
      headers: {
        Referer: "https://other.example/contact",
      },
    });
    const response = respondWithFailure(request, {
      message: "Try again",
      status: 500,
    });

    expect(await response.text()).toContain('href="/"');
  });

  it("falls back to the homepage when the referer is invalid", async () => {
    const request = new Request("https://template.test/api/contact", {
      headers: {
        Referer: "://bad-url",
      },
    });
    const response = respondWithFailure(request, {
      message: "Try again",
      status: 500,
    });

    expect(await response.text()).toContain('href="/"');
  });
});
