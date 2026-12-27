import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { AppState, Linking, Platform } from "react-native";
import { type QueryClient, focusManager } from "@tanstack/react-query";
import { config } from "../src/config";
import type { ReactNode } from "react";
import App from "../src/App";
import { sessionClient } from "../src/session/provider";

const mockNavigate = jest.fn();
const mockReset = jest.fn();
const mockHandleStripe = jest.fn<(url: string) => Promise<boolean>>(
  async () => true,
);
const mockDelete = jest.fn(async () => undefined);
const mockRead = jest.fn<() => Promise<string | null>>();
const mockWrite = jest.fn(async () => undefined);
type MockRoute = { name: string; params?: Record<string, unknown> };
let mockRoute: MockRoute | undefined;
let mockNavigationReady: () => void;
let mockRefreshStack: () => void;
let mockRenderRoute: (route: MockRoute) => void;
let mockCache: QueryClient;
const mockCurrentRoute = jest.fn(() => mockRoute);
const mockCapture = jest.fn();
const mockTrackScreen = jest.fn();
let mockOpenNotification: (route: string) => void;
const MockText =
  jest.requireActual<typeof import("react-native")>("react-native").Text;
const mockPass = ({ children }: { children: ReactNode }) => children;
const mockScreen = () => null;

jest.mock("react-native-safe-area-context", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return { SafeAreaProvider: View, SafeAreaView: View };
});
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "after-first-unlock",
  deleteItemAsync: () => mockDelete(),
  getItemAsync: () => mockRead(),
  setItemAsync: () => mockWrite(),
}));
jest.mock("@react-navigation/native", () => ({
  createNavigationContainerRef: () => ({
    isReady: () => true,
    navigate: (...args: unknown[]) => mockNavigate(...args),
    resetRoot: (...args: unknown[]) => mockReset(...args),
    getCurrentRoute: () => mockCurrentRoute(),
  }),
  NavigationContainer: ({
    children,
    onReady,
    onStateChange,
  }: {
    children: ReactNode;
    onReady: () => void;
    onStateChange: () => void;
  }) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    mockNavigationReady = onReady;
    mockRenderRoute = (route) => {
      mockRoute = route;
      onStateChange();
      mockRefreshStack();
    };
    useEffect(() => {
      mockNavigationReady();
    }, []);
    return children;
  },
  DarkTheme: { colors: {} },
  DefaultTheme: { colors: {} },
}));
jest.mock("@react-navigation/native-stack", () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({
      children,
      initialRouteName,
    }: {
      children: ReactNode;
      initialRouteName: string;
    }) => {
      const { Children, isValidElement, useState } =
        jest.requireActual<typeof import("react")>("react");
      const [, refresh] = useState(0);
      mockRefreshStack = () => refresh((count) => count + 1);
      type MockEntry = {
        name?: string;
        children?: ReactNode | ((props: { route: MockRoute }) => ReactNode);
      };
      const route = mockRoute ?? { name: initialRouteName };
      const entries = Children.toArray(children).flatMap((child) =>
        isValidElement<MockEntry>(child) && !child.props.name
          ? Children.toArray(child.props.children as ReactNode)
          : [child],
      );
      const entry = entries.find(
        (child) =>
          isValidElement<MockEntry>(child) && child.props.name === route.name,
      );
      return isValidElement<MockEntry>(entry) &&
        typeof entry.props.children === "function" ? (
        entry.props.children({ route })
      ) : (
        <MockText>Destination unavailable</MockText>
      );
    },
    Group: () => null,
    Screen: () => null,
  }),
}));
jest.mock("@stripe/stripe-react-native", () => ({
  StripeProvider: (props: { children: ReactNode }) => mockPass(props),
  useStripe: () => ({ handleURLCallback: mockHandleStripe }),
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        appName: "Foundation",
        scheme: "foundation-rn",
        host: "app.example.com",
        apiOrigin: "https://api.example.com",
        billing: true,
        calls: false,
        chat: true,
        stripeKey: "fixture",
      },
    },
  },
}));
jest.mock("../src/native/telemetry", () => ({ setupTelemetry: jest.fn() }));
jest.mock("../src/native/analytics", () => ({
  trackScreen: (...args: unknown[]) => mockTrackScreen(...args),
}));
jest.mock("../src/features/privacy", () => ({
  PrivacyProvider: (props: { children: ReactNode }) => mockPass(props),
  PrivacyScreen: () => mockScreen(),
  usePrivacy: () => ({ ready: true, capture: mockCapture }),
}));
jest.mock("../src/features/billing", () => ({
  BillingProvider: ({ children }: { children: ReactNode }) => {
    const query = jest.requireActual<typeof import("@tanstack/react-query")>(
      "@tanstack/react-query",
    );
    mockCache = query.useQueryClient();
    return children;
  },
  AddPaymentScreen: () => null,
  PaymentsScreen: () => null,
  StoreScreen: () => null,
  SubscriptionsScreen: () => null,
}));
jest.mock("../src/features/account", () => ({
  DeleteAccountScreen: () => null,
  EditProfileScreen: () => null,
  FAQScreen: () => null,
  ProfileScreen: () => null,
  SupportScreen: ({ bug }: { bug: boolean }) => (
    <MockText>{bug ? "Bug form" : "Support form"}</MockText>
  ),
}));
jest.mock("../src/features/calls", () => ({
  useIncomingCalls: (open: (route: string) => void) => {
    mockOpenNotification = open;
  },
  CallScreen: ({ call }: { call?: { id: string } }) => (
    <MockText>{call?.id}</MockText>
  ),
}));
jest.mock("../src/features/chat", () => ({ ChatScreen: () => null }));
jest.mock("../src/features/home", () => ({ GalleryScreen: () => null }));
jest.mock("../src/features/verification-webview", () => ({
  LegalDocument: ({ kind }: { kind: string }) => (
    <MockText>
      {kind === "terms" ? "Terms document" : "Privacy document"}
    </MockText>
  ),
}));
jest.mock("../src/features/auth", () => ({
  WelcomeScreen: () => <MockText>Welcome screen</MockText>,
  CredentialsScreen: ({ signup }: { signup: boolean }) => (
    <MockText>{signup ? "Sign-up form" : "Login form"}</MockText>
  ),
  ForgotPasswordScreen: () => <MockText>Password recovery form</MockText>,
  ResetPasswordScreen: ({
    params,
  }: {
    params: { uid: string; token: string };
  }) => <MockText>{params.uid + ":" + params.token}</MockText>,
  VerifyPhoneScreen: ({ params }: { params: { phone?: string } }) => (
    <MockText>{params.phone ?? "Phone challenge missing"}</MockText>
  ),
  VerifyEmailScreen: ({ token }: { token?: string }) => (
    <MockText>{token ?? "Check your inbox"}</MockText>
  ),
}));
jest.mock("../src/navigation/shell", () => ({
  Frame: ({ children, title }: { title: string; children: ReactNode }) => (
    <>
      <MockText>{title}</MockText>
      {children}
    </>
  ),
  FrameProvider: (props: { children: ReactNode }) => mockPass(props),
  TabsScreen: ({ entry }: { entry: string }) => (
    <MockText>{entry + " tab"}</MockText>
  ),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute = undefined;
  Object.assign(config, {
    chat: true,
    calls: false,
    billing: true,
    stripeKey: "fixture",
  });
});

afterEach(async () => {
  mockCache?.clear();
  focusManager.setFocused(undefined);
  await act(async () =>
    sessionClient.retire(sessionClient.snapshot().generation),
  );
  jest.restoreAllMocks();
});

test("startup can recover from secure storage failure, and a cold protected link resumes after sign-in", async () => {
  const consoleWarn = jest
    .spyOn(console, "warn")
    .mockImplementation(() => undefined);
  const initialUrl = jest
    .spyOn(Linking, "getInitialURL")
    .mockResolvedValue("foundation-rn://chat");
  let emitLink: (event: { url: string }) => void = () => undefined;
  const lifecycle: ((state: "active" | "background") => void)[] = [];
  jest
    .spyOn(Linking, "addEventListener")
    .mockImplementation((_event, listener) => {
      emitLink = listener;
      return { remove: jest.fn() } as unknown as ReturnType<
        typeof Linking.addEventListener
      >;
    });
  const restore = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, listener) => {
      lifecycle.push(listener);
      return { remove: jest.fn() };
    });
  const resume = jest
    .spyOn(sessionClient, "resume")
    .mockResolvedValue(undefined);
  mockRead.mockRejectedValueOnce(
    Object.assign(new Error("locked"), { code: "KEYCHAIN_LOCKED" }),
  );
  mockRead.mockResolvedValueOnce(null);
  await AsyncStorage.clear();
  render(<App />);
  expect(
    await screen.findByText("Could not restore your session."),
  ).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Welcome" }],
    }),
  );
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(initialUrl).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
  await act(async () =>
    sessionClient.signIn(
      {
        access: "access",
        refresh: "refresh",
        user: { id: "customer", name: "Customer", emailVerified: true },
      },
      sessionClient.snapshot().generation,
    ),
  );
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("Chat"));
  expect(mockWrite).toHaveBeenCalledTimes(1);

  act(() => emitLink({ url: "foundation-rn://home/missing" }));
  expect(mockNavigate).toHaveBeenLastCalledWith("Chat");
  const originalPlatform = Platform.OS;
  try {
    Platform.OS = "ios";
    act(() => emitLink({ url: "foundation-rn://safepay?returned=true" }));
    expect(mockHandleStripe).toHaveBeenCalledWith(
      "foundation-rn://safepay?returned=true",
    );
    expect(mockNavigate).toHaveBeenLastCalledWith("Chat");
  } finally {
    Platform.OS = originalPlatform;
  }
  act(() => lifecycle.forEach((listener) => listener("active")));
  expect(restore).toHaveBeenCalled();
  expect(resume).toHaveBeenCalledTimes(1);
  consoleWarn.mockRestore();
});

test("signed-in deep links validate routing, preserve public verification, and clear the previous account's data", async () => {
  const remove = jest.fn();
  let emitLink: (event: { url: string }) => void = () => undefined;
  jest
    .spyOn(Linking, "getInitialURL")
    .mockRejectedValueOnce(new Error("no initial activity"));
  jest
    .spyOn(Linking, "addEventListener")
    .mockImplementation((_event, listener) => {
      emitLink = listener;
      return { remove } as unknown as ReturnType<
        typeof Linking.addEventListener
      >;
    });
  const signIn = async (id: string) =>
    act(async () =>
      sessionClient.signIn(
        {
          access: id,
          refresh: id,
          user: { id, name: id, emailVerified: true },
        },
        sessionClient.snapshot().generation,
      ),
    );
  await signIn("first");
  const view = render(<App />);
  const old = sessionClient.snapshot().generation;
  mockCache.setQueryData(["account", old, "profile"], { name: "first" });
  mockCache.setQueryData(["public-catalog"], ["plan"]);
  act(() => emitLink({ url: "https://outside.example.com/home/profile" }));
  act(() => emitLink({ url: "foundation-rn://auth/login" }));
  expect(mockNavigate).not.toHaveBeenCalled();
  act(() => emitLink({ url: "foundation-rn://auth/reset-password/ada/a%2Fb" }));
  expect(mockNavigate).toHaveBeenLastCalledWith("ResetPassword", {
    uid: "ada",
    token: "a/b",
  });
  act(() =>
    emitLink({
      url: "https://app.example.com/api/auth/verify-email?token=a%2Bb",
    }),
  );
  expect(mockNavigate).toHaveBeenLastCalledWith("VerifyEmail", {
    token: "a+b",
  });
  expect(mockCapture).toHaveBeenCalledWith(
    "https://app.example.com/api/auth/verify-email?token=a%2Bb",
  );
  act(() => mockOpenNotification("/payments"));
  expect(mockNavigate).toHaveBeenLastCalledWith("Payments");
  await signIn("second");
  expect(mockCache.getQueryData(["account", old, "profile"])).toBeUndefined();
  expect(mockCache.getQueryData(["public-catalog"])).toEqual(["plan"]);
  expect(mockReset).toHaveBeenLastCalledWith({
    index: 0,
    routes: [{ name: "Home" }],
  });
  act(() => mockRenderRoute({ name: "Login" }));
  await act(async () =>
    sessionClient.retire(sessionClient.snapshot().generation),
  );
  expect(mockReset).toHaveBeenLastCalledWith({
    index: 0,
    routes: [{ name: "Login" }],
  });
  view.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

test("registered destinations carry the expected frame and route arguments", async () => {
  await sessionClient.signIn(
    {
      access: "customer",
      refresh: "customer",
      user: { id: "customer", name: "Customer", emailVerified: true },
    },
    sessionClient.snapshot().generation,
  );
  config.calls = true;
  render(<App />);
  const destinations: [MockRoute, string][] = [
    [{ name: "Login" }, "Login form"],
    [{ name: "Signup" }, "Sign-up form"],
    [{ name: "ForgotPassword" }, "Password recovery form"],
    [{ name: "ResetPassword" }, ":"],
    [
      { name: "ResetPassword", params: { uid: "ada", token: "mail" } },
      "ada:mail",
    ],
    [{ name: "VerifyPhone" }, "Phone challenge missing"],
    [
      { name: "VerifyPhone", params: { phone: "+14155550123" } },
      "+14155550123",
    ],
    [
      { name: "VerifyEmail", params: { token: "external-mail-token" } },
      "external-mail-token",
    ],
    [{ name: "AuthPrivacy" }, "Privacy choices"],
    [{ name: "Home" }, "Home tab"],
    [{ name: "Actions" }, "Actions tab"],
    [{ name: "Settings" }, "Settings tab"],
    [{ name: "Chat" }, "Chat"],
    [
      { name: "Call", params: { call: { id: "incoming-call" } } },
      "incoming-call",
    ],
    [{ name: "Profile" }, "Profile"],
    [{ name: "EditProfile" }, "Edit profile"],
    [{ name: "FAQ" }, "Frequently asked questions"],
    [{ name: "Support" }, "Support form"],
    [{ name: "BugReport" }, "Bug form"],
    [{ name: "Terms" }, "Terms document"],
    [{ name: "PrivacyPolicy" }, "Privacy document"],
    [{ name: "PrivacyChoices" }, "Privacy choices"],
    [{ name: "DeleteAccount" }, "Delete account"],
    [{ name: "Store" }, "Store"],
    [{ name: "Payments" }, "Payment methods"],
    [{ name: "AddPayment" }, "Add payment method"],
    [{ name: "Subscriptions" }, "Subscriptions"],
    [
      { name: "AccountVerifyEmail", params: { token: "account-mail-token" } },
      "account-mail-token",
    ],
    [{ name: "Gallery" }, "UI elements"],
    [{ name: "Unknown" }, "This page could not be found."],
  ];
  for (const [route, text] of destinations) {
    act(() => mockRenderRoute(route));
    expect(screen.getByText(text)).toBeTruthy();
    expect(mockTrackScreen).toHaveBeenLastCalledWith("customer", route.name);
  }
  await act(async () =>
    sessionClient.retire(sessionClient.snapshot().generation),
  );
  act(() => mockRenderRoute({ name: "Profile" }));
  expect(screen.queryByText("Profile")).toBeNull();
  expect(screen.getByText("Loading…")).toBeTruthy();
});
