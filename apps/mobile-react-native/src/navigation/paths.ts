export const paths = {
  Welcome: "/auth",
  Login: "/auth/login",
  Signup: "/auth/signup",
  ForgotPassword: "/auth/forgot-password",
  ResetPassword: "/auth/reset-password/:uid/:token",
  VerifyEmail: "/auth/verify-email",
  VerifyPhone: "/auth/verify-phone",
  AuthPrivacy: "/auth/privacy-choices",
  Home: "/home",
  Actions: "/actions",
  Settings: "/settings",
  Chat: "/home/chat",
  Call: "/call",
  Profile: "/home/profile",
  EditProfile: "/home/profile/edit",
  FAQ: "/home/settings/faq",
  Support: "/home/settings/support",
  BugReport: "/home/settings/bug-report",
  Terms: "/home/settings/legal-tos",
  PrivacyPolicy: "/home/settings/legal-pp",
  PrivacyChoices: "/home/settings/privacy-choices",
  DeleteAccount: "/home/settings/delete-account",
  Subscriptions: "/home/subscriptions",
  Store: "/home/store",
  Payments: "/home/payments",
  AddPayment: "/home/payments/add",
  AccountVerifyEmail: "/home/verify-email",
} as const;

export type NamedRoute = keyof typeof paths;
export type Flags = {
  billing: boolean;
  chat: boolean;
  calls: boolean;
  actions: boolean;
};
const aliases: Record<string, string> = {
  "/": paths.Home,
  "/profile": paths.Profile,
  "/chat": paths.Chat,
  "/subscriptions": paths.Subscriptions,
  "/payments": paths.Payments,
  "/store": paths.Store,
  "/faq": paths.FAQ,
  "/api/auth/verify-email": paths.VerifyEmail,
  [paths.AccountVerifyEmail]: paths.VerifyEmail,
};
const publicRoutes = new Set<NamedRoute>([
  "Welcome",
  "Login",
  "Signup",
  "ForgotPassword",
  "ResetPassword",
  "VerifyEmail",
  "VerifyPhone",
  "AuthPrivacy",
]);
const incomingRoutes = new Set<string>([
  "/",
  paths.Home,
  paths.Actions,
  paths.Settings,
  paths.Chat,
  paths.Profile,
  paths.FAQ,
  paths.Support,
  paths.Subscriptions,
  paths.Store,
  paths.Payments,
  paths.Welcome,
  paths.Login,
  paths.Signup,
  paths.ForgotPassword,
  paths.VerifyEmail,
]);
const resetPattern = /^\/auth\/reset-password\/([^/]+)\/([^/]+)$/;

export function enabled(route: NamedRoute, flags: Flags, debug: boolean) {
  switch (route) {
    case "Chat":
      return flags.chat;
    case "Call":
      return flags.calls;
    case "Subscriptions":
    case "Store":
    case "Payments":
    case "AddPayment":
      return flags.billing;
    case "Actions":
      return flags.actions || debug;
    default:
      return true;
  }
}

export function parseIncoming(
  input: string,
  rules: Flags & { scheme: string; host?: string; origin?: string },
  local = false,
) {
  try {
    if (
      input.includes("\\") ||
      Array.from(input).some((character) => character.charCodeAt(0) <= 32)
    )
      return;
    let url: URL;
    let path: string;
    if (local) {
      if (!input.startsWith("/") || input.startsWith("//")) return;
      url = new URL(input, "https://local.invalid");
      path = url.pathname;
    } else {
      url = new URL(input);
      if (url.username || url.password) return;
      if (
        url.protocol === "https:" &&
        rules.host &&
        url.host.toLowerCase() === rules.host.toLowerCase()
      ) {
        path = url.pathname;
        if (rules.origin) {
          const base = new URL(rules.origin);
          const prefix = base.pathname.replace(/\/$/, "");
          const verification = prefix + "/api/auth/verify-email";
          if (
            prefix &&
            url.origin === base.origin &&
            (path === verification || path === verification + "/")
          )
            path = "/api/auth/verify-email";
        }
      } else if (
        url.protocol.toLowerCase() === rules.scheme.toLowerCase() + ":" &&
        !url.port
      ) {
        const host = url.hostname.toLowerCase();
        path = (host && host !== "localhost" ? "/" + host : "") + url.pathname;
      } else return;
    }
    const normalized = path.replace(/\/$/, "") || "/";
    const target = aliases[normalized] ?? normalized;
    if (!incomingRoutes.has(target) && !resetPattern.test(target)) return;
    if (matchPath(target).name === "Unknown") return;
    if (!rules.chat && target === paths.Chat) return;
    if (
      !rules.billing &&
      ([paths.Subscriptions, paths.Payments, paths.Store] as string[]).includes(
        target,
      )
    )
      return;
    return target + url.search;
  } catch {
    return;
  }
}

export function matchPath(input: string): {
  name: NamedRoute | "Unknown" | "Root";
  params?: Record<string, string>;
} {
  const [path = "", query = ""] = input.split(/\?(.*)/s, 2);
  if (path === "/") return { name: "Root" };
  const reset = resetPattern.exec(path);
  if (reset) {
    try {
      return {
        name: "ResetPassword",
        params: {
          uid: decodeURIComponent(reset[1]!),
          token: decodeURIComponent(reset[2]!),
        },
      };
    } catch {
      return { name: "Unknown", params: { uri: input } };
    }
  }
  const route = (Object.keys(paths) as NamedRoute[]).find(
    (key) => paths[key] === path,
  );
  return route
    ? { name: route, params: Object.fromEntries(new URLSearchParams(query)) }
    : { name: "Unknown", params: { uri: input } };
}

export function requiresAccount(name: NamedRoute | "Root" | "Unknown") {
  return name !== "Root" && (name === "Unknown" || !publicRoutes.has(name));
}
