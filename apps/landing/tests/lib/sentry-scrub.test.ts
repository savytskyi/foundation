import { describe, expect, it } from "vitest";
import { scrubEvent } from "../../src/lib/sentry/scrub";

describe("scrubEvent", () => {
  it("keeps what broke and removes who it was", () => {
    const deep = Array.from({ length: 12 }).reduce<unknown>((inner) => ({ inner }), "end");

    expect(
      scrubEvent({
        type: undefined,
        user: { ip_address: "203.0.113.1" },
        request: {
          method: "POST",
          url: "https://template.test/api/contact?email=ada@example.com",
          data: "name=Ada&message=secret",
          headers: { cookie: "secret" },
        },
        message: "Mail to ada@example.com or +1 555 123 4567 failed at https://api.test/send?to=ada",
        breadcrumbs: [{ data: { status: 500, url: "/x?email=ada" } }],
        extra: { deep, empty: null },
      }),
    ).toEqual({
      type: undefined,
      request: { method: "POST", url: "https://template.test/api/contact" },
      message: "Mail to [email] or [phone] failed at https://api.test/send",
      breadcrumbs: [{ data: { status: 500, url: "/x" } }],
      extra: { deep, empty: null },
    });
  });

  it("works without a request", () => {
    expect(scrubEvent({ type: undefined })).toEqual({ type: undefined });
    expect(scrubEvent({ type: undefined, request: { method: "GET" } })).toEqual({ type: undefined, request: { method: "GET", url: "" } });
  });
});
