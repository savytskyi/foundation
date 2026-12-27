/** @jest-environment node */
import { expect, it } from "@jest/globals";
import {
  enabled,
  matchPath,
  parseIncoming,
  requiresAccount,
} from "../src/navigation/paths";

const rules = {
  billing: true,
  chat: true,
  calls: true,
  actions: true,
  scheme: "foundation-rn",
  host: "app.example.com",
};

it("understands custom schemes, exact HTTPS hosts, and push paths", () => {
  expect(parseIncoming("foundation-rn://home/profile", rules)).toBe(
    "/home/profile",
  );
  expect(parseIncoming("foundation-rn:///home/profile/", rules)).toBe(
    "/home/profile",
  );
  expect(parseIncoming("foundation-rn://localhost/chat", rules)).toBe(
    "/home/chat",
  );
  expect(
    parseIncoming(
      "https://app.example.com/api/auth/verify-email?token=a%2Bb",
      rules,
    ),
  ).toBe("/auth/verify-email?token=a%2Bb");
  expect(parseIncoming("https://app.example.com/", rules)).toBe("/home");
  expect(parseIncoming("/faq?from=push", rules, true)).toBe(
    "/home/settings/faq?from=push",
  );
});

it("rejects unknown origins, malformed strings, and disabled features", () => {
  for (const url of [
    "https://app.example.com.evil/home",
    "https://app.example.com:444/home",
    "https://user@app.example.com/home",
    "http://app.example.com/home",
    "https://app.example.com/unknown",
    "other://home",
    "not a url",
    "foundation-rn:\\home",
  ]) {
    expect([url, parseIncoming(url, rules)]).toEqual([url, undefined]);
  }
  expect(parseIncoming("//app.example.com/home", rules, true)).toBeUndefined();
  expect(
    parseIncoming("/store", { ...rules, billing: false }, true),
  ).toBeUndefined();
  expect(
    parseIncoming("/chat", { ...rules, chat: false }, true),
  ).toBeUndefined();
  expect(parseIncoming("/home/payments/add", rules, true)).toBeUndefined();
});

it("keeps reset links and distinguishes public, signed-in, unknown and debug routes", () => {
  expect(matchPath("/")).toEqual({ name: "Root" });
  expect(matchPath("/auth/reset-password/uid/token%2Bgo")).toEqual({
    name: "ResetPassword",
    params: { uid: "uid", token: "token+go" },
  });
  expect(matchPath("/auth/reset-password/%/t").name).toBe("Unknown");
  expect(matchPath("/nope")).toEqual({
    name: "Unknown",
    params: { uri: "/nope" },
  });
  expect(matchPath("/auth/verify-email?token=x%20y").params).toEqual({
    token: "x y",
  });
  expect(requiresAccount("VerifyEmail")).toBe(false);
  expect(requiresAccount("AccountVerifyEmail")).toBe(true);
  expect(requiresAccount("Call")).toBe(true);
  expect(enabled("Payments", { ...rules, billing: false }, false)).toBe(false);
  expect(enabled("Call", { ...rules, calls: false }, false)).toBe(false);
  expect(enabled("Actions", { ...rules, actions: false }, true)).toBe(true);
});

it("ignores unknown external destinations and keeps the internal fallback", () => {
  const unknown = parseIncoming(
    "foundation-rn://home/no-such-page?token=private",
    rules,
  );
  expect(unknown).toBeUndefined();
  expect(matchPath("/home/no-such-page").name).toBe("Unknown");
  expect(
    parseIncoming("https://app.example.com/home/profile/edit", rules),
  ).toBeUndefined();
  expect(
    parseIncoming("https://other.example.com/home/no-such-page", rules),
  ).toBeUndefined();
  expect(parseIncoming("/home/no-such-page", rules, true)).toBeUndefined();
});

it("accepts verification under the configured backend prefix on the owned host", () => {
  expect(
    parseIncoming(
      "https://app.example.com/deployment/api/auth/verify-email?token=sample",
      { ...rules, origin: "https://app.example.com/deployment" },
    ),
  ).toBe("/auth/verify-email?token=sample");
});
