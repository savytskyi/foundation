/** @jest-environment node */
import { createRequire } from "node:module";
import { describe, expect, it, jest } from "@jest/globals";
import { api } from "../src/api/operations";
import type { Session } from "../src/api/models";
import {
  AccountChanged,
  ApiError,
  SessionClient,
  requestPath,
  type Storage,
} from "../src/session/client";

const identity: Session = {
  user: { id: "ada", name: "Ada", emailVerified: false },
  access: "access-1",
  refresh: "refresh-1",
};
const origin = "https://foundation.example";
const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(body, { status, headers });

function storage(initial: unknown = null) {
  let data = initial === null ? null : JSON.stringify(initial);
  const adapter: Storage = {
    read: jest.fn(async () => data),
    write: jest.fn(async (value: string | null) => {
      data = value;
    }),
  };
  return adapter;
}

function credentials(input: string, init?: RequestInit) {
  return [
    new URL(input).pathname,
    new Headers(init?.headers).get("authorization"),
  ];
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe("authenticated transport", () => {
  it("encodes path values and queries without moving them into adjacent segments", () => {
    expect(
      requestPath(api.resetPassword.path, {
        params: { uid: "u/a", token: "?a=b" },
        query: { enabled: false },
      }),
    ).toBe("/api/auth/password-reset/confirm/u%2Fa/%3Fa%3Db?enabled=false");
    expect(() => requestPath(api.resetPassword.path)).toThrow(
      "Missing required URL parameter",
    );
  });

  it("sends an encoded email verification token with the native URL polyfill", async () => {
    const originalSearchParams = globalThis.URLSearchParams;
    const polyfillRequire = createRequire(
      require.resolve("react-native-url-polyfill/package.json"),
    );
    const { URLSearchParams: NativeSearchParams } = polyfillRequire(
      "whatwg-url-without-unicode",
    ) as { URLSearchParams: typeof URLSearchParams };
    globalThis.URLSearchParams = NativeSearchParams;
    try {
      const fetcher = jest.fn(async () => json({ success: true }));
      const client = new SessionClient(origin, storage(), fetcher);
      await expect(
        client.request(api.verifyEmail, { query: { token: "mail+a/=" } }),
      ).resolves.toMatchObject({ success: true });
      expect(fetcher).toHaveBeenCalledWith(
        origin + "/api/auth/verify-email?token=mail%2Ba%2F%3D",
        expect.anything(),
      );
    } finally {
      globalThis.URLSearchParams = originalSearchParams;
    }
  });

  it("cannot use former credentials while an account replacement is on disk", async () => {
    const commit = deferred<void>();
    const disk = storage();
    const fetcher = jest.fn(async () => json(identity.user));
    const client = new SessionClient(origin, disk, fetcher);
    await client.signIn(identity, 0);
    jest.mocked(disk.write).mockReturnValueOnce(commit.promise);
    const next = {
      access: "second-access",
      refresh: "second-refresh",
      user: { ...identity.user, id: "second" },
    };
    const switching = client.signIn(next, 1);
    const observed = client.restore();
    expect(client.snapshot()).toMatchObject({
      generation: 2,
      status: "loading",
      user: undefined,
    });
    await expect(client.request(api.me)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
    commit.resolve(undefined);
    await Promise.all([switching, observed]);
    expect(client.snapshot().user?.id).toBe("second");
    expect(disk.read).not.toHaveBeenCalled();
  });

  it("rotates once for concurrent 401s and replays using the new token", async () => {
    const disk = storage();
    const refresh = deferred<Response>();
    const fetcher = jest.fn(async (input: string, init?: RequestInit) => {
      const [path, auth] = credentials(input, init);
      if (path === api.refresh.path) {
        expect(auth).toBeNull();
        expect(JSON.parse(String(init?.body))).toEqual({
          refreshToken: "refresh-1",
        });
        return refresh.promise;
      }
      return auth === "Bearer access-2"
        ? json(identity.user)
        : json({ error: "Expired" }, 401);
    });
    const client = new SessionClient(origin, disk, fetcher);
    await client.signIn(identity, 0);
    const first = client.request(api.me);
    const second = client.request(api.me);
    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url.endsWith(api.refresh.path)),
      ).toHaveLength(1),
    );
    refresh.resolve(json({ access: "access-2", refresh: "refresh-2" }));
    expect(await Promise.all([first, second])).toEqual([
      identity.user,
      identity.user,
    ]);
    expect(JSON.parse((await disk.read())!)).toMatchObject({
      access: "access-2",
      refresh: "refresh-2",
    });
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it("retains a cached account during a transient validation outage", async () => {
    const disk = storage(identity);
    const response = deferred<Response>();
    const client = new SessionClient(
      origin,
      disk,
      async () => response.promise,
    );
    const startup = client.restore();
    await waitFor(() => expect(client.snapshot().user?.id).toBe("ada"));
    response.resolve(json({ error: "Unavailable" }, 503));
    await startup;
    expect(client.snapshot()).toMatchObject({
      status: "ready",
      user: identity.user,
    });
  });

  it("loads a fresh profile even with an invalid cached user", async () => {
    const disk = storage({ ...identity, user: { name: false } });
    const client = new SessionClient(origin, disk, async () =>
      json(identity.user),
    );
    await client.restore();
    expect(client.snapshot()).toMatchObject({
      status: "ready",
      user: identity.user,
    });
  });

  it("retires an authoritatively revoked session at startup", async () => {
    const disk = storage(identity);
    const client = new SessionClient(origin, disk, async () =>
      json({ error: "Revoked" }, 401),
    );
    await client.restore();
    expect(client.snapshot()).toEqual({
      status: "ready",
      generation: 1,
      user: undefined,
    });
    expect(await disk.read()).toBeNull();
  });

  it("keeps the session when token renewal is rate limited", async () => {
    const disk = storage(identity);
    const client = new SessionClient(origin, disk, async (input) =>
      String(input).endsWith(api.refresh.path)
        ? json({ detail: "Retry shortly", code: "LIMIT" }, 429, {
            "Retry-After": "30",
          })
        : json({}, 401),
    );
    await client.restore();
    await expect(client.request(api.me)).rejects.toMatchObject({
      status: 429,
      code: "LIMIT",
      retryAfter: "30",
    });
    expect(client.snapshot().user).toEqual(identity.user);
    expect(await disk.read()).toBe(JSON.stringify(identity));
  });

  it("rejects prior-account replies after logout and a different login", async () => {
    const old = deferred<Response>();
    const disk = storage();
    const client = new SessionClient(origin, disk, async () => old.promise);
    await client.signIn(identity, 0);
    const request = client.validate();
    const rejected = expect(request).rejects.toBeInstanceOf(AccountChanged);
    await client.retire(1);
    const second = {
      ...identity,
      user: { id: "ben", name: "Ben", emailVerified: false },
    };
    await client.signIn(second, 2);
    old.resolve(json(identity.user));
    await rejected;
    expect(JSON.parse((await disk.read())!)).toEqual(second);
  });

  it("cannot rotate a different account during a pending refresh", async () => {
    const refresh = deferred<Response>();
    const fetcher = jest.fn(async (input: string) =>
      input.endsWith(api.refresh.path) ? refresh.promise : json({}, 401),
    );
    const disk = storage();
    const client = new SessionClient(origin, disk, fetcher);
    await client.signIn(identity, 0);
    const request = client.request(api.me);
    const rejected = expect(request).rejects.toBeInstanceOf(AccountChanged);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    await client.retire(1);
    const newSession = {
      ...identity,
      access: "access-ben",
      refresh: "refresh-ben",
      user: { ...identity.user, id: "ben" },
    };
    await client.signIn(newSession, 2);
    refresh.resolve(json({ access: "access-2", refresh: "refresh-2" }));
    await rejected;
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse((await disk.read())!)).toEqual(newSession);
  });

  it("does not attach a bearer to credential entry points", async () => {
    const client = new SessionClient(origin, storage(), async (input, init) => {
      expect(credentials(String(input), init)).toEqual([api.login.path, null]);
      return json(identity);
    });
    await client.signIn(identity, 0);
    expect(
      await client.request(api.login, {
        body: { email: "ada@example.com", password: "example" },
      }),
    ).toEqual(identity);
  });

  it("reports invalid response bodies without accepting a malformed session", async () => {
    const client = new SessionClient(origin, storage(), async () =>
      json({ user: "unexpected" }),
    );
    await expect(client.request(api.login, { body: {} })).rejects.toThrow(
      "Unexpected response",
    );
    expect(client.snapshot().user).toBeUndefined();
  });

  it("clears local sign-in even if the remote logout fails", async () => {
    const disk = storage();
    const fetcher = jest.fn(async () => json({}, 503));
    const client = new SessionClient(origin, disk, fetcher);
    await client.signIn(identity, 0);
    await client.retire(1, true);
    expect(client.snapshot().user).toBeUndefined();
    expect(await disk.read()).toBeNull();
    expect(fetcher).toHaveBeenCalledWith(
      origin + api.logout.path,
      expect.objectContaining({
        body: JSON.stringify({ refreshToken: identity.refresh }),
      }),
    );
  });

  it("handles absent bodies and transport errors", async () => {
    const disk = storage();
    const client = new SessionClient(
      origin,
      disk,
      async () => new Response(null, { status: 204 }),
    );
    await client.signIn(identity, 0);
    expect(
      await client.request(api.removePayment, { params: { id: "card" } }),
    ).toBeNull();
    const offline = new SessionClient(origin, disk, async () => {
      throw new Error("offline");
    });
    await expect(offline.request(api.forgotPassword)).rejects.toBeInstanceOf(
      ApiError,
    );
  });
});

it("waits for remote session retirement before accepting new credentials", async () => {
  const loggedOut = deferred<Response>();
  const fetcher = jest.fn(async (url: string) =>
    url.endsWith(api.logout.path) ? loggedOut.promise : json(identity),
  );
  const client = new SessionClient(origin, storage(), fetcher);
  await client.signIn(identity, 0);
  await client.retire(1, true);
  expect(client.snapshot().user).toBeUndefined();
  const login = client.request(api.login);
  expect(fetcher).toHaveBeenCalledTimes(1);
  loggedOut.resolve(new Response(null, { status: 204 }));
  expect(await login).toEqual(identity);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("notifies listeners and retries a transient startup storage error on resume", async () => {
  const disk = storage(identity);
  const read = disk.read;
  disk.read = jest
    .fn<typeof read>()
    .mockRejectedValueOnce(new Error("locked"))
    .mockImplementation(read);
  const client = new SessionClient(origin, disk, async () =>
    json(identity.user),
  );
  const listener = jest.fn();
  const stop = client.listen(listener);
  await client.restore();
  expect(client.snapshot().status).toBe("error");
  expect(listener).toHaveBeenCalled();
  await client.resume();
  expect(client.snapshot().user).toEqual(identity.user);
  stop();
  listener.mockClear();
  await client.retire(0);
  expect(listener).not.toHaveBeenCalled();
});

async function waitFor(assertion: () => void) {
  const end = Date.now() + 1_000;
  for (;;) {
    try {
      assertion();
      return;
    } catch (error) {
      if (Date.now() >= end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
}

it("restores signed out from unreadable legacy content and clears an invalidated session after replay", async () => {
  const malformed = storage();
  jest.mocked(malformed.read).mockResolvedValueOnce("{");
  const unavailable = jest.fn<typeof fetch>();
  const empty = new SessionClient(origin, malformed, unavailable);
  await empty.restore();
  await empty.resume();
  expect(empty.snapshot()).toMatchObject({ status: "ready", user: undefined });
  expect(unavailable).not.toHaveBeenCalled();

  const disk = storage();
  const fetcher = jest.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith(api.refresh.path))
      return json({ access: "new", refresh: "new-rt" });
    return json({ message: credentials(url, options)[1] }, 401);
  });
  const client = new SessionClient(origin, disk, fetcher);
  await client.signIn(identity, 0);
  await expect(client.request(api.me)).rejects.toMatchObject({
    status: 401,
    message: "Bearer new",
  });
  expect(client.snapshot().user).toBeUndefined();
  expect(await disk.read()).toBeNull();
});

it("keeps the previous identity on a failed switch and retries a failed local logout clear", async () => {
  const disk = storage();
  const client = new SessionClient(origin, disk, jest.fn<typeof fetch>());
  await client.signIn(identity, 0);
  jest.mocked(disk.write).mockRejectedValueOnce(new Error("locked"));
  await expect(
    client.signIn(
      {
        ...identity,
        user: { ...identity.user, id: "ben" },
      },
      1,
    ),
  ).rejects.toThrow("locked");
  expect(client.snapshot()).toMatchObject({
    status: "ready",
    generation: 2,
    user: identity.user,
  });
  await expect(
    client.updateUser({ ...identity.user, id: "ben" }, 2),
  ).rejects.toBeInstanceOf(AccountChanged);
  jest.mocked(disk.write).mockRejectedValueOnce(new Error("locked"));
  await client.retire(2);
  expect(await disk.read()).toBeNull();
  await expect(client.updateUser(identity.user, 3)).rejects.toBeInstanceOf(
    AccountChanged,
  );
});

it("revalidates on resume after one minute and throttles a failed validation", async () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
  const updated = { ...identity.user, name: "Ada Lovelace" };
  const fetcher = jest
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(updated))
    .mockResolvedValueOnce(json({}, 503));
  const disk = storage();
  const client = new SessionClient(origin, disk, fetcher);
  try {
    await client.signIn(identity, 0);
    now.mockReturnValue(60_999);
    await client.resume();
    expect(fetcher).not.toHaveBeenCalled();
    now.mockReturnValue(61_000);
    await client.resume();
    expect(client.snapshot().user).toEqual(updated);
    expect(JSON.parse((await disk.read())!).user).toEqual(updated);
    now.mockReturnValue(121_000);
    await client.resume();
    await client.resume();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(client.snapshot().user).toEqual(updated);
  } finally {
    now.mockRestore();
  }
});

it("does not rotate twice when a late 401 arrives after a concurrent rotation", async () => {
  const late = deferred<Response>();
  const fetcher = jest.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith(api.refresh.path))
      return json({ access: "new", refresh: "new-rt" });
    return credentials(url, options)[1] === "Bearer new"
      ? json(identity.user)
      : late.promise;
  });
  const client = new SessionClient(origin, storage(), fetcher);
  await client.signIn(identity, 0);
  const delayed = client.request(api.me);
  fetcher.mockResolvedValueOnce(json({}, 401));
  await expect(client.request(api.me)).resolves.toEqual(identity.user);
  late.resolve(json({}, 401));
  await expect(delayed).resolves.toEqual(identity.user);
  expect(
    fetcher.mock.calls.filter(([url]) => url.endsWith(api.refresh.path)),
  ).toHaveLength(1);
});

it.each([
  [200, "<html>proxy page</html>", "Unexpected response from the server.", 0],
  [
    502,
    "<html>proxy page</html>",
    "The server could not complete the request.",
    502,
  ],
  [
    400,
    JSON.stringify("invalid"),
    "The server could not complete the request.",
    400,
  ],
])(
  "handles a non-contract response with HTTP %s",
  async (status, body, message, apiStatus) => {
    const client = new SessionClient(
      origin,
      storage(),
      async () => new Response(body, { status }),
    );
    await expect(client.request(api.forgotPassword)).rejects.toMatchObject({
      message,
      status: apiStatus,
    });
  },
);

it("aborts stalled transport with the timeout message", async () => {
  jest.useFakeTimers();
  try {
    const client = new SessionClient(
      origin,
      storage(),
      async (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    const rejected = expect(
      client.request(api.forgotPassword),
    ).rejects.toMatchObject({
      message: "The request timed out. Try again.",
      status: 0,
    });
    await jest.advanceTimersByTimeAsync(20_000);
    await rejected;
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
