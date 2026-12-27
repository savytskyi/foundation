import { api, type Operation } from "../api/operations";
import { session, tokens, type Session, type User } from "../api/models";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Something went wrong. Please try again.";
}

export class AccountChanged extends ApiError {
  constructor() {
    super("The active account changed.", 0, "ACCOUNT_CHANGED");
  }
}

type Credentials = { access: string; refresh: string; user?: User };
export type SessionState = {
  status: "loading" | "ready" | "error";
  user?: User;
  generation: number;
};
type Transport = (url: string, options?: RequestInit) => Promise<Response>;
export type Storage = {
  read(): Promise<string | null>;
  write(value: string | null): Promise<void>;
};
type RequestOptions = {
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: object;
  generation?: number;
};

export function requestPath(
  path: string,
  { params, query }: RequestOptions = {},
) {
  const resolved = path.replace(/:([a-zA-Z]+)/g, (_, key: string) => {
    const value = params?.[key];
    if (!value) throw new Error("Missing required URL parameter " + key);
    return encodeURIComponent(value);
  });
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) search.append(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? resolved + "?" + encoded : resolved;
}

export class SessionClient {
  private state: SessionState = { status: "loading", generation: 0 };
  private credentials?: Credentials;
  private listeners = new Set<() => void>();
  private saves = Promise.resolve();
  private revocation = Promise.resolve();
  private restoring?: Promise<void>;
  private refresh?: {
    generation: number;
    access: string;
    result: Promise<void>;
  };
  private lastValidation = 0;

  constructor(
    readonly origin: string,
    private storage: Storage,
    private transport: Transport = fetch,
  ) {}

  snapshot = () => this.state;
  listen = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(
    status: SessionState["status"],
    generation = this.state.generation,
  ) {
    this.state = { status, generation, user: this.credentials?.user };
    this.listeners.forEach((listener) => listener());
  }

  private persist(value?: Credentials) {
    const write = this.saves.then(() =>
      this.storage.write(value ? JSON.stringify(value) : null),
    );
    this.saves = write.catch(() => undefined);
    return write;
  }

  check(generation: number) {
    if (generation !== this.state.generation) throw new AccountChanged();
  }

  async signIn(value: Session, generation: number) {
    this.check(generation);
    const next = generation + 1;
    const previous = this.credentials;
    this.credentials = undefined;
    this.publish("loading", next);
    try {
      await this.persist(value);
      this.check(next);
      this.credentials = value;
      this.lastValidation = Date.now();
      this.publish("ready");
    } catch (error) {
      if (this.state.generation === next) {
        this.credentials = previous;
        this.publish("ready");
      }
      throw error;
    }
  }

  async retire(generation: number, revoke = false) {
    this.check(generation);
    const previous = this.credentials;
    this.credentials = undefined;
    this.lastValidation = 0;
    const saved = this.persist();
    if (revoke && previous) {
      this.revocation = this.send(
        api.logout,
        { body: { refreshToken: previous.refresh } },
        previous.access,
        10_000,
      ).then(
        () => undefined,
        () => undefined,
      );
    }
    this.publish("ready", generation + 1);
    try {
      await saved;
    } catch {
      // Retry the local clear unless another session has taken ownership.
      if (this.state.generation === generation + 1) await this.persist();
    }
  }

  restore = () => {
    this.restoring ??= this.restoreFromDisk().finally(() => {
      this.restoring = undefined;
    });
    return this.restoring;
  };

  private async restoreFromDisk() {
    const generation = this.state.generation;
    try {
      // Headless push can request restoration while sign-in is persisting.
      await this.saves;
      this.check(generation);
      if (this.state.status === "ready") return;
      const raw = await this.storage.read();
      this.check(generation);
      let stored: unknown;
      try {
        stored = raw ? JSON.parse(raw) : null;
      } catch {
        stored = null;
      }
      const cached = session.safeParse(stored);
      const secrets = tokens.safeParse(stored);
      this.credentials = cached.success
        ? cached.data
        : secrets.success
          ? secrets.data
          : undefined;
      this.publish(
        this.credentials && !this.credentials.user ? "loading" : "ready",
      );
      if (this.credentials) await this.validate(generation);
    } catch (error) {
      if (
        error instanceof AccountChanged ||
        this.state.generation !== generation
      )
        return;
      this.publish(this.credentials?.user ? "ready" : "error");
    }
  }

  async updateUser(value: User, generation: number) {
    this.check(generation);
    if (
      !this.credentials ||
      (this.credentials.user && value.id !== this.credentials.user.id)
    ) {
      throw new AccountChanged();
    }
    const updated = { ...this.credentials, user: value };
    this.credentials = updated;
    const saved = this.persist(updated);
    this.publish("ready");
    await saved;
    this.check(generation);
  }

  async validate(generation = this.state.generation) {
    const value = await this.request(api.me, { generation });
    await this.updateUser(value, generation);
    this.lastValidation = Date.now();
    return value;
  }

  resume() {
    if (this.state.status === "error") return this.restore();
    if (this.credentials && Date.now() - this.lastValidation >= 60_000) {
      this.lastValidation = Date.now();
      return this.validate().catch(() => undefined);
    }
    return Promise.resolve();
  }

  async request<T>(
    operation: Operation<T>,
    options: RequestOptions = {},
  ): Promise<T> {
    const generation = options.generation ?? this.state.generation;
    this.check(generation);
    if (operation.auth === "sign-in") {
      // A late logout can advance the server token version for a new login.
      await this.revocation;
      this.check(generation);
    }
    const access =
      operation.auth === "public" || operation.auth === "sign-in"
        ? undefined
        : this.credentials?.access;
    if (!access && operation.auth === "required")
      throw new ApiError("Sign in to continue.", 401);
    try {
      const value = await this.send(operation, options, access);
      this.check(generation);
      return value;
    } catch (error) {
      this.check(generation);
      if (!(error instanceof ApiError) || error.status !== 401 || !access)
        throw error;
      await this.renew(generation, access);
      this.check(generation);
      try {
        const value = await this.send(
          operation,
          options,
          this.credentials?.access,
        );
        this.check(generation);
        return value;
      } catch (retryError) {
        this.check(generation);
        if (
          retryError instanceof ApiError &&
          retryError.status === 401 &&
          operation.auth === "required"
        ) {
          await this.retire(generation);
        }
        throw retryError;
      }
    }
  }

  private async renew(generation: number, access: string) {
    this.check(generation);
    const credentials = this.credentials;
    if (!credentials) throw new AccountChanged();
    if (credentials.access !== access) return;
    if (
      this.refresh?.generation === generation &&
      this.refresh.access === access
    )
      return this.refresh.result;
    const result = this.rotate(generation, credentials.refresh);
    this.refresh = { generation, access, result };
    try {
      await result;
    } finally {
      if (this.refresh?.result === result) this.refresh = undefined;
    }
  }

  private async rotate(generation: number, refresh: string) {
    try {
      const next = await this.send(
        api.refresh,
        { body: { refreshToken: refresh } },
        undefined,
        10_000,
      );
      this.check(generation);
      if (this.credentials?.refresh !== refresh) throw new AccountChanged();
      this.credentials = { ...this.credentials, ...next };
      await this.persist(this.credentials);
    } catch (error) {
      this.check(generation);
      if (
        this.credentials?.refresh === refresh &&
        error instanceof ApiError &&
        [400, 401].includes(error.status)
      ) {
        await this.retire(generation);
      }
      throw error;
    }
  }

  private async send<T>(
    operation: Operation<T>,
    options: RequestOptions,
    access?: string,
    timeout = 20_000,
  ): Promise<T> {
    const url = this.origin + requestPath(operation.path, options);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await this.transport(url, {
        method: operation.method,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(access ? { Authorization: "Bearer " + access } : {}),
        },
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
      const text = await response.text();
      let payload: unknown = null;
      try {
        if (text) payload = JSON.parse(text);
      } catch {
        if (response.ok)
          throw new ApiError("Unexpected response from the server.", 0);
      }
      if (!response.ok) {
        const object =
          payload && typeof payload === "object"
            ? (payload as Record<string, unknown>)
            : {};
        const message = [object.error, object.message, object.detail].find(
          (item): item is string => typeof item === "string",
        );
        throw new ApiError(
          message ?? "The server could not complete the request.",
          response.status,
          typeof object.code === "string" ? object.code : undefined,
          response.headers.get("Retry-After") ?? undefined,
        );
      }
      const parsed = operation.schema.safeParse(payload);
      if (!parsed.success)
        throw new ApiError("Unexpected response from the server.", 0);
      return parsed.data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        controller.signal.aborted
          ? "The request timed out. Try again."
          : "Could not reach the server. Check your connection.",
        0,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
