import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { api, documents } from "../src/api/operations";
import { matchPath, parseIncoming } from "../src/navigation/paths";
import { SessionClient } from "../src/session/client";

const origin = process.env.FOUNDATION_SANDBOX_URL;
const mailLog = process.env.FOUNDATION_SANDBOX_MAIL_LOG;

it.skipIf(!origin)(
  "runs account, support, chat, and billing reads against the Foundation sandbox",
  async () => {
    const url = new URL(origin!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    let stored: string | null = null;
    const client = new SessionClient(url.origin, {
      read: async () => stored,
      write: async (value) => {
        stored = value;
      },
    });
    const password = "mobile-test-password-23";
    const email = "mobile-" + randomUUID() + "@example.com";
    const signUp = await client.request(api.register, {
      body: { name: "Mobile test", email, password },
    });
    await client.signIn(signUp, 0);
    try {
      expect((await client.validate()).email).toBe(email);
      await client.request(api.updateProfile, {
        body: {
          name: "Native test",
          bio: "Foundation mobile integration",
          birthdate: "1998-06-15T00:00:00.000Z",
        },
      });
      expect(await client.validate()).toMatchObject({
        name: "Native test",
        bio: "Foundation mobile integration",
      });
      expect(
        await client.request(api.updateConsent, {
          body: { analytics: true, marketing: false },
        }),
      ).toEqual({ consent: { analytics: true, marketing: false } });
      expect((await client.request(api.faqs)).length).toBeGreaterThan(0);
      expect(
        await client.request(api.support, {
          body: {
            title: "Native test request",
            description: "Testing a development fixture.",
            isBugReport: false,
            email,
          },
        }),
      ).toHaveProperty("requestId");
      expect(
        (await fetch(url.origin + documents.terms)).headers.get("content-type"),
      ).toContain("text/html");
      expect(await client.request(api.chatConfig)).toHaveProperty("provider");
      expect(await client.request(api.callConfig)).toHaveProperty("enabled");
      expect(await client.request(api.plans)).toEqual(expect.any(Array));
      expect(
        await client.request(api.subscriptions, {
          query: { includeManageable: true },
        }),
      ).toEqual(expect.any(Array));
      expect(await client.request(api.products)).toEqual(expect.any(Array));
      expect(await client.request(api.credits)).toEqual({ credits: 0 });
      expect(await client.request(api.premium)).toEqual({
        hasPremiumPack: false,
      });
      expect(await client.request(api.paymentMethods)).toEqual([]);
      expect(await client.request(api.appleAvailability)).toMatchObject({
        native: expect.any(Boolean),
        web: expect.any(Boolean),
      });
      const push = await client.request(api.registerPush, {
        body: { token: randomUUID(), deviceType: "ANDROID", pushType: "FCM" },
      });
      expect(await client.request(api.pushTokens)).toEqual([push]);
      await client.request(api.removePush, { params: { id: push.id } });
      expect(await client.request(api.pushTokens)).toEqual([]);
      const generation = client.snapshot().generation;
      await client.retire(generation, true);
      const signedBackIn = await client.request(api.login, {
        body: { email, password },
      });
      expect(signedBackIn.user.id).toBe(signUp.user.id);
      await client.signIn(signedBackIn, client.snapshot().generation);
    } finally {
      if (client.snapshot().user?.id === signUp.user.id) {
        await client.request(api.deleteAccount, { body: { password } });
        await client.retire(client.snapshot().generation);
      }
    }
  },
  30_000,
);

it.skipIf(!(origin && mailLog))(
  "redeems sandbox verification and password reset links and rejects the former session",
  async () => {
    const url = new URL(origin!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const client = new SessionClient(url.origin, {
      read: async () => null,
      write: async () => undefined,
    });
    const email = "mobile-mail-" + randomUUID() + "@example.com";
    let password = "mobile-old-password";
    const rules = {
      scheme: "foundation-rn",
      billing: true,
      chat: true,
      calls: true,
      actions: true,
    };
    async function readLink(subject: string, route: string) {
      let result: URL | undefined;
      const marker = `--- e-mail to ${email}: ${subject}\n`;
      await vi.waitFor(
        async () => {
          const log = await readFile(mailLog!, "utf8");
          const mail = log.split(marker)[1]?.split("\n---")[0];
          const link = mail?.match(/https?:\/\/[^\s]+/)?.[0];
          if (link) {
            const parsed = new URL(link);
            if (parsed.pathname.startsWith(route)) result = parsed;
          }
          if (!result) throw new Error("Sandbox email has not arrived");
        },
        { timeout: 5000 },
      );
      return result!;
    }

    const registration = await client.request(api.register, {
      body: { name: "Mobile email fixture", email, password },
    });
    await client.signIn(registration, 0);
    try {
      const verification = await readLink(
        "Verify Your Email Address",
        "/api/auth/verify-email",
      );
      await expect(client.request(api.resendEmail)).rejects.toMatchObject({
        status: 400,
      });
      const parsed = parseIncoming(
        rules.scheme +
          "://localhost" +
          verification.pathname +
          verification.search,
        rules,
      );
      const token = matchPath(parsed ?? "").params?.token;
      expect(token).toBeTruthy();
      expect(
        await client.request(api.verifyEmail, { query: { token } }),
      ).toMatchObject({
        success: true,
      });
      expect((await client.validate()).emailVerified).toBe(true);

      await client.request(api.forgotPassword, { body: { email } });
      const reset = await readLink(
        "Password Reset Request",
        "/auth/reset-password/",
      );
      const target = matchPath(
        parseIncoming(rules.scheme + "://localhost" + reset.pathname, rules) ??
          "",
      );
      expect(target.name).toBe("ResetPassword");
      const replacement = "mobile-new-password";
      await client.request(api.resetPassword, {
        params: target.params,
        body: { password: replacement },
      });
      await expect(client.validate()).rejects.toMatchObject({
        status: expect.any(Number),
      });
      await expect(
        client.request(api.login, { body: { email, password } }),
      ).rejects.toMatchObject({ status: 401 });
      password = replacement;
      const newSession = await client.request(api.login, {
        body: { email, password },
      });
      await client.signIn(newSession, client.snapshot().generation);
      expect(client.snapshot().user?.id).toBe(registration.user.id);
    } finally {
      if (client.snapshot().user?.id === registration.user.id)
        await client.request(api.deleteAccount, { body: { password } });
    }
  },
  30_000,
);

it.skipIf(!origin)(
  "uses the sandbox SMS provider with the Foundation phone contracts",
  async () => {
    const url = new URL(origin!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const client = new SessionClient(url.origin, {
      read: async () => null,
      write: async () => undefined,
    });
    const digits = Math.floor(Math.random() * 10_000)
      .toString()
      .padStart(4, "0");
    const phoneNumber = "+1202555" + digits;
    const response = await client.request(api.phoneRequest, {
      body: { phoneNumber, turnstileToken: "test-turnstile-token" },
    });
    expect(response).toHaveProperty("expiresAt");
    const session = await client.request(api.phoneVerify, {
      body: { phoneNumber, verificationCode: "123456", name: "Phone fixture" },
    });
    expect(session.user.phoneNumber).toBe(phoneNumber);
    await client.signIn(session, 0);
    try {
      expect(await client.validate()).toMatchObject({
        name: "Phone fixture",
        phoneNumber,
      });
    } finally {
      await client.request(api.deleteAccount, { body: {} });
      await client.retire(1);
    }
  },
  30_000,
);
