import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeFirestore } from "../fakeFirestore";

let store = createFakeFirestore();
vi.mock("../../src/lib/leads/firestore", () => ({ getLeadStoreFirestore: () => store.firestore }));

const { storeLead } = await import("../../src/lib/leads/store");
const signup = { source: "email_capture", email: "Taylor@Example.com", attribution: {}, submittedAt: "2026-01-01T00:00:00.000Z" } as const;

describe("lead store", () => {
  beforeEach(() => {
    store = createFakeFirestore();
  });

  it("keeps one profile for each address and every submission", async () => {
    await storeLead({ ...signup, attribution: { utm_source: "news" } });
    await storeLead({ ...signup, source: "contact_form", email: "taylor@example.com", name: "Taylor", message: "Hello", submittedAt: "2026-01-02T00:00:00.000Z" });
    await storeLead({ ...signup, submittedAt: "2026-01-03T00:00:00.000Z" });

    expect(store.list("lead_profiles")).toEqual({
      "taylor@example.com": {
        email: "taylor@example.com",
        name: "Taylor",
        firstSource: "email_capture",
        latestSource: "email_capture",
        latestMessage: "Hello",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-03T00:00:00.000Z",
        attribution: { utm_source: "news" },
        eventCount: 3,
      },
    });
    expect(Object.values(store.list("lead_events"))).toHaveLength(3);
  });

  it("stores an address with a slash, which is not allowed in a document id", async () => {
    await storeLead({ ...signup, email: "a/b@example.com" });
    expect(store.list("lead_profiles")["a%2Fb@example.com"]?.email).toBe("a/b@example.com");
  });
});
