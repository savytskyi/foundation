import { describe, expect, it } from "vitest";
import {
  RequestBodySizeLimitError,
  parseLimitedFormDataRequest,
  parseLimitedJsonObjectRequest,
  readLimitedRequestText,
} from "../../src/lib/requestBody";

const createRequest = (body: BodyInit, headers: HeadersInit = {}) =>
  new Request("https://template.test/api/test", {
    method: "POST",
    headers,
    body,
  });

describe("request body helpers", () => {
  it("reads text bodies within the configured limit", async () => {
    await expect(readLimitedRequestText(createRequest("hello"), 5)).resolves.toBe("hello");
  });

  it("treats missing bodies as empty text", async () => {
    await expect(readLimitedRequestText(
      new Request("https://template.test/api/test", { method: "POST" }),
      5,
    )).resolves.toBe("");
  });

  it("rejects text bodies that exceed the configured limit", async () => {
    await expect(readLimitedRequestText(createRequest("hello"), 4)).rejects.toThrow(
      new RequestBodySizeLimitError(4),
    );
  });

  it("rejects oversized content-length headers before reading the body", async () => {
    await expect(readLimitedRequestText(createRequest("", { "Content-Length": "6" }), 5)).rejects.toThrow(
      "Request body must be 5 bytes or smaller.",
    );
    await expect(readLimitedRequestText(createRequest("", { "Content-Length": "2048" }), 1024)).rejects.toThrow(
      "Request body must be 1 KB or smaller.",
    );
    await expect(readLimitedRequestText(createRequest("", { "Content-Length": "1048577" }), 1024 * 1024)).rejects.toThrow(
      "Request body must be 1 MB or smaller.",
    );
  });

  it("ignores malformed content-length headers and enforces the streamed body size", async () => {
    await expect(readLimitedRequestText(createRequest("hello", { "Content-Length": "not-a-number" }), 5)).resolves.toBe("hello");
  });

  it("skips empty stream chunks while reading request bodies", async () => {
    const stream = new ReadableStream<Uint8Array | undefined>({
      start(controller) {
        controller.enqueue(undefined);
        controller.enqueue(new TextEncoder().encode("ok"));
        controller.close();
      },
    });
    const request = new Request("https://template.test/api/test", {
      method: "POST",
      body: stream as BodyInit,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    await expect(readLimitedRequestText(request, 5)).resolves.toBe("ok");
  });

  it("parses JSON object bodies and rejects non-object JSON", async () => {
    await expect(parseLimitedJsonObjectRequest(
      createRequest(JSON.stringify({ ok: true }), { "Content-Type": "application/json" }),
      1024,
    )).resolves.toEqual({ ok: true });

    await expect(parseLimitedJsonObjectRequest(
      createRequest("null", { "Content-Type": "application/json" }),
      1024,
    )).rejects.toThrow("Request body must be a JSON object.");
  });

  it("parses form data bodies within the configured limit", async () => {
    const formData = new FormData();
    formData.set("email", "taylor@example.com");

    const parsedFormData = await parseLimitedFormDataRequest(createRequest(formData), 1024);

    expect(parsedFormData.get("email")).toBe("taylor@example.com");
  });

  it("passes through platform form parsing errors for missing form content types", async () => {
    await expect(parseLimitedFormDataRequest(
      new Request("https://template.test/api/test", { method: "POST" }),
      1024,
    )).rejects.toThrow();
  });
});
