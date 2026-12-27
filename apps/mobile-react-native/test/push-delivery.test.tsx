import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, render, waitFor } from "@testing-library/react-native";
import { EventType, type Event } from "@notifee/react-native";
import { AppState, Platform } from "react-native";
import type { FirebaseMessagingTypes } from "@react-native-firebase/messaging";
import {
  dismissIncoming,
  keepAndroidCallActive,
  presentCall,
  registerPushHandlers,
  resolveSystemAnswer,
  showIncoming,
  stopAndroidCallService,
  systemCallAudio,
  unregisterPush,
  usePush,
} from "../src/native/push";
import { SessionClient } from "../src/session/client";

type Receive = (message: FirebaseMessagingTypes.RemoteMessage) => Promise<void>;
let mockBackground: Receive;
let mockNativeChange: () => void;
let mockNotifeeEvent: (event: Event) => void;
const mockDrain =
  jest.fn<() => Promise<Array<{ id: string; action: "accept" | "end" }>>>();
const mockNotifeeInitial = jest.fn<() => Promise<Event["detail"] | null>>();
const mockUnsubscribe = jest.fn();
const mockNativeRemove = jest.fn();
let mockNotificationAction: (event: Event) => Promise<void>;
const mockInitialTap =
  jest.fn<() => Promise<FirebaseMessagingTypes.RemoteMessage | null>>();
const mockStopService = jest.fn(async () => undefined);
const mockShow =
  jest.fn<
    (
      id: string,
      name: string,
      video: boolean,
      expires: number | null,
    ) => Promise<boolean>
  >();
const mockAnswer = jest.fn(async (id: string, accepted: boolean) =>
  Boolean(id && accepted),
);
const mockAudio = jest.fn<(id: string) => Promise<boolean>>(async () => true);
let mockForeground: Receive;
let mockRefresh: (token: string) => void;
let mockCallStatus = "RINGING";
let mockClient: SessionClient;
const mockRoute = jest.fn();
const mockSettle = jest.fn(async () => undefined);
const mockRequest =
  jest.fn<(path: string, method?: string, body?: unknown) => Response>();
const mockDisplay = jest.fn<(options: unknown) => Promise<void>>(
  async () => undefined,
);
const mockCancel = jest.fn<(id: string) => Promise<void>>(
  async () => undefined,
);
const mockRinging = jest.fn<() => Promise<string[]>>();
const mockDismiss = jest.fn<(id: string) => Promise<void>>(
  async () => undefined,
);
const mockVoipToken = jest.fn<() => Promise<string | null>>();
const mockPermission = jest.fn(async () => undefined);
const mockRegisterRemote = jest.fn(async () => undefined);
const initialPlatform = Platform.OS;
const initialState = AppState.currentState;

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("@notifee/react-native", () => ({
  __esModule: true,
  default: {
    createChannel: async ({ id }: { id: string }) => id,
    displayNotification: (options: unknown) => mockDisplay(options),
    cancelNotification: (id: string) => mockCancel(id),
    cancelAllNotifications: async () => undefined,
    onBackgroundEvent: (handler: typeof mockNotificationAction) => {
      mockNotificationAction = handler;
    },
    onForegroundEvent: (callback: typeof mockNotifeeEvent) => {
      mockNotifeeEvent = callback;
      return mockUnsubscribe;
    },
    getInitialNotification: () => mockNotifeeInitial(),
    registerForegroundService: jest.fn(),
    requestPermission: async () => undefined,
    stopForegroundService: () => mockStopService(),
  },
  EventType: { PRESS: 1, ACTION_PRESS: 2 },
  AndroidForegroundServiceType: {
    FOREGROUND_SERVICE_TYPE_MICROPHONE: 128,
    FOREGROUND_SERVICE_TYPE_CAMERA: 64,
  },
  AndroidCategory: { CALL: "call" },
  AndroidImportance: { HIGH: "high" },
}));
jest.mock("@react-native-firebase/messaging", () => ({
  getMessaging: () => ({ isDeviceRegisteredForRemoteMessages: false }),
  getToken: async () => "fcm-token",
  setBackgroundMessageHandler: (_instance: unknown, handler: Receive) => {
    mockBackground = handler;
  },
  onMessage: (_instance: unknown, handler: Receive) => {
    mockForeground = handler;
    return () => undefined;
  },
  onTokenRefresh: (_instance: unknown, handler: typeof mockRefresh) => {
    mockRefresh = handler;
    return () => undefined;
  },
  onNotificationOpenedApp: () => () => undefined,
  getInitialNotification: () => mockInitialTap(),
  requestPermission: () => mockPermission(),
  registerDeviceForRemoteMessages: () => mockRegisterRemote(),
}));
let mockUuid = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => "fixture-" + ++mockUuid }));
jest.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: () => ({
    ringing: () => mockRinging(),
    show: (...args: Parameters<typeof mockShow>) => mockShow(...args),
    resolveAnswer: (id: string, accepted: boolean) => mockAnswer(id, accepted),
    waitForAudio: (id: string) => mockAudio(id),
    dismiss: (id: string) => mockDismiss(id),
    token: () => mockVoipToken(),
    drain: () => mockDrain(),
    reset: async () => undefined,
    addListener: (_event: string, callback: () => void) => {
      mockNativeChange = callback;
      return { remove: mockNativeRemove };
    },
  }),
}));
jest.mock("../src/config", () => ({
  config: { calls: true, firebase: true, appName: "Foundation" },
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
  get sessionClient() {
    return mockClient;
  },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  AppState.currentState = "active";
  mockCallStatus = "RINGING";
  mockVoipToken.mockResolvedValue(null);
  mockInitialTap.mockResolvedValue(null);
  mockNotifeeInitial.mockResolvedValue(null);
  mockDrain.mockResolvedValue([]);
  mockShow.mockResolvedValue(true);
  mockRinging.mockResolvedValue([]);
  await AsyncStorage.clear();
  mockRequest.mockImplementation((path, method, body) => {
    if (path === "/api/calls/call")
      return Response.json({
        id: "call",
        roomName: "room",
        status: mockCallStatus,
        isVideo: false,
        createdById: "caller",
        caller: { id: "caller", name: "Ada" },
        participants: [],
      });
    if (path === "/api/users/push-tokens" && method === "POST") {
      const registration = body as {
        token: string;
        pushType: string;
        deviceType: string;
      };
      return Response.json({ id: registration.token, ...registration });
    }
    if (path === "/api/users/push-tokens") return Response.json([]);
    return new Response(null, { status: 204 });
  });
  mockClient = new SessionClient(
    "https://api.example.com",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, options) =>
      mockRequest(
        new URL(url).pathname,
        options?.method,
        options?.body && JSON.parse(String(options.body)),
      ),
  );
  await mockClient.signIn(
    {
      user: { id: "customer", name: "Customer", emailVerified: true },
      access: "access",
      refresh: "refresh",
    },
    0,
  );
});

afterEach(() => {
  Platform.OS = initialPlatform;
  AppState.currentState = initialState;
});

function Surface() {
  usePush(mockRoute, mockSettle, true);
  return null;
}

test("Android validates incoming notifications with the API, displays one invite, and handles termination", async () => {
  Platform.OS = "android";
  registerPushHandlers();
  render(<Surface />);
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/users/push-tokens",
      "POST",
      expect.objectContaining({ token: "fcm-token", deviceType: "ANDROID" }),
    ),
  );
  const call = {
    fcmOptions: {},
    data: { type: "call", callId: "call", callerName: "Untrusted label" },
  };
  await act(() => mockBackground(call));
  await act(() => mockBackground(call));
  expect(mockDisplay).toHaveBeenCalledTimes(1);
  expect(mockDisplay).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "Ada",
      data: { callId: "call", owner: "customer" },
    }),
  );
  await act(() =>
    mockBackground({
      fcmOptions: {},
      data: { type: "call_end", callId: "call" },
    }),
  );
  expect(mockCancel).toHaveBeenCalledWith("call");
  await act(() =>
    mockForeground({
      fcmOptions: {},
      notification: { title: "Update" },
      data: { route: "/settings" },
    }),
  );
  expect(mockDisplay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: "Update",
      data: { route: "/settings", owner: "customer" },
    }),
  );
  act(() => mockRefresh("rotated-fcm"));
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/users/push-tokens/fcm-token",
      "DELETE",
      undefined,
    ),
  );
  await unregisterPush(mockClient, 1);
  expect(mockRequest).toHaveBeenCalledWith(
    "/api/users/push-tokens/rotated-fcm",
    "DELETE",
    undefined,
  );
});

test("iOS registers polling capability and dismisses a native invite after authenticated terminal status", async () => {
  Platform.OS = "ios";
  mockVoipToken.mockResolvedValue("voip-token");
  mockRinging.mockResolvedValueOnce(["call"]);
  mockCallStatus = "CANCELED";
  render(<Surface />);
  await waitFor(() => expect(mockDismiss).toHaveBeenCalledWith("call"));
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/users/push-tokens",
      "POST",
      expect.objectContaining({
        deviceType: "IOS",
        token: "voip-token",
        pushType: "APNS_VOIP",
        pollsCallStatus: true,
      }),
    ),
  );
  expect(mockPermission).toHaveBeenCalledTimes(1);
  expect(mockRegisterRemote).toHaveBeenCalledTimes(1);
  expect(mockSettle).not.toHaveBeenCalled();
});

test("an Android invitation expires once and settles with the owning account", async () => {
  Platform.OS = "android";
  jest.useFakeTimers();
  try {
    await AsyncStorage.setItem("foundation.push.account", "customer");
    const id = "expiring-invitation";
    const deadline = Date.now() + 500;
    expect(await showIncoming(id, "Ada", true, "customer", deadline)).toBe(
      true,
    );
    expect(mockDisplay).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        body: "Incoming video call",
        android: expect.objectContaining({ timeoutAfter: 500 }),
      }),
    );
    await jest.advanceTimersByTimeAsync(499);
    expect(mockRequest).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/" + id + "/miss",
      "POST",
      undefined,
    );
    expect(mockCancel).toHaveBeenCalledWith(id);
    expect(
      await AsyncStorage.getItem("foundation.push.expiry." + id),
    ).toBeNull();
    expect(
      await showIncoming("late-invitation", "Ada", false, "customer", deadline),
    ).toBe(false);
    expect(mockDisplay).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

test("native Android decline settles only for the current account and failed foreground delivery is retryable", async () => {
  Platform.OS = "android";
  registerPushHandlers();
  await AsyncStorage.setItem("foundation.push.account", "customer");
  const decline = (id: string, owner: string) =>
    mockNotificationAction({
      type: EventType.ACTION_PRESS,
      detail: {
        notification: { data: { callId: id, owner } },
        pressAction: { id: "decline" },
      },
    });
  await decline("previous", "former-owner");
  expect(mockRequest).not.toHaveBeenCalled();
  await decline("current", "customer");
  expect(mockRequest).toHaveBeenLastCalledWith(
    "/api/calls/current/decline",
    "POST",
    undefined,
  );
  expect(mockCancel).toHaveBeenCalledWith("current");
  mockDisplay.mockRejectedValueOnce(new Error("notifee unavailable"));
  await expect(showIncoming("delivery-failure", "Ada", false)).resolves.toBe(
    false,
  );
  await expect(showIncoming("delivery-failure", "Ada", false)).resolves.toBe(
    true,
  );
  await dismissIncoming("delivery-failure");
});

test("Android active calls request microphone foreground service and request camera only for video", async () => {
  Platform.OS = "android";
  await keepAndroidCallActive(false);
  expect(mockDisplay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: "Audio call in progress",
      android: expect.objectContaining({
        asForegroundService: true,
        foregroundServiceTypes: [128],
      }),
    }),
  );
  await keepAndroidCallActive(true);
  expect(mockDisplay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: "Video call in progress",
      android: expect.objectContaining({
        asForegroundService: true,
        foregroundServiceTypes: [128, 64],
      }),
    }),
  );
  await stopAndroidCallService();
  expect(mockStopService).toHaveBeenCalledTimes(1);
  Platform.OS = "ios";
  await keepAndroidCallActive(true);
  await stopAndroidCallService();
  expect(mockDisplay).toHaveBeenCalledTimes(2);
  expect(mockStopService).toHaveBeenCalledTimes(1);
});

test("CallKit can reject an invitation then accept native presentation and answer activation on retry", async () => {
  Platform.OS = "ios";
  mockShow.mockResolvedValueOnce(false);
  const nativeCall = {
    id: "ios-invite",
    roomName: "room",
    status: "RINGING",
    isVideo: true,
    createdById: "caller",
    participants: [],
    ringExpiresAt: Date.now() + 10_000,
  };
  await expect(presentCall(nativeCall)).resolves.toBe(false);
  await expect(presentCall(nativeCall)).resolves.toBe(true);
  expect(mockShow).toHaveBeenCalledWith(
    nativeCall.id,
    "Incoming call",
    true,
    nativeCall.ringExpiresAt,
  );
  await expect(resolveSystemAnswer(nativeCall.id, false)).resolves.toBe(false);
  expect(mockAnswer).toHaveBeenCalledWith(nativeCall.id, false);
  await expect(systemCallAudio(nativeCall.id)).resolves.toBe(true);
  expect(mockAudio).toHaveBeenCalledWith(nativeCall.id);
});

test("an FCM cold tap routes when authenticated and data-only foreground updates keep their contents", async () => {
  Platform.OS = "ios";
  mockInitialTap.mockResolvedValueOnce({
    fcmOptions: {},
    data: { route: "/home/profile" },
  });
  registerPushHandlers();
  render(<Surface />);
  await waitFor(() => expect(mockRoute).toHaveBeenCalledWith("/home/profile"));
  await act(() =>
    mockForeground({
      fcmOptions: {},
      data: { title: "Plan renewed", body: "Access extended" },
    }),
  );
  expect(mockDisplay).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: "Plan renewed",
      body: "Access extended",
      android: undefined,
      data: undefined,
    }),
  );
  await act(() =>
    mockBackground({
      fcmOptions: {},
      data: { title: "Background-only update" },
    }),
  );
  expect(mockDisplay).toHaveBeenCalledTimes(1);
});

test("native cold and foreground notification taps route through the authenticated listener and are unsubscribed", async () => {
  Platform.OS = "ios";
  mockNotifeeInitial.mockResolvedValueOnce({
    notification: { data: { route: "/settings" } },
  });
  const view = render(<Surface />);
  await waitFor(() => expect(mockRoute).toHaveBeenCalledWith("/settings"));
  await act(async () =>
    mockNotifeeEvent({
      type: EventType.PRESS,
      detail: {
        notification: { data: { route: "/home/profile", owner: "customer" } },
      },
    }),
  );
  await waitFor(() =>
    expect(mockRoute).toHaveBeenLastCalledWith("/home/profile"),
  );
  expect(mockRoute).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  expect(mockNativeRemove).toHaveBeenCalledTimes(1);
});

test("CallKit rechecks ringing invites after a change, drops unauthorized ones and passes native actions onward", async () => {
  Platform.OS = "ios";
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === "/api/calls/stale")
      return Response.json({ error: "Not found" }, { status: 404 });
    return fallback(path, method, body);
  });
  const view = render(<Surface />);
  await waitFor(() => expect(mockRinging).toHaveBeenCalled());
  mockRinging.mockResolvedValueOnce(["stale"]);
  mockDrain.mockResolvedValueOnce([{ id: "answer", action: "accept" }]);
  await act(async () => mockNativeChange());
  await waitFor(() => expect(mockDismiss).toHaveBeenCalledWith("stale"));
  expect(mockSettle).toHaveBeenCalledWith({
    id: "answer",
    action: "accept",
    system: true,
  });
  view.unmount();
});

test("logout cleans up native registrations found after process restart and retains other devices", async () => {
  mockVoipToken.mockResolvedValue("voip-token");
  mockRequest.mockImplementation((path, method) => {
    if (path === "/api/users/push-tokens" && method === "GET")
      return Response.json([
        {
          id: "device-push",
          token: "fcm-token",
          pushType: "FCM",
          deviceType: "IOS",
        },
        {
          id: "device-voip",
          token: "voip-token",
          pushType: "APNS_VOIP",
          deviceType: "IOS",
        },
        {
          id: "other-device",
          token: "unrelated",
          pushType: "FCM",
          deviceType: "ANDROID",
        },
      ]);
    return new Response(null, { status: 204 });
  });
  await mockClient.signIn(
    {
      access: "other",
      refresh: "other",
      user: { id: "other", name: "Other", emailVerified: true },
    },
    1,
  );
  await unregisterPush(mockClient, 2);
  expect(
    mockRequest.mock.calls
      .filter(([, method]) => method === "DELETE")
      .map(([path]) => path)
      .sort(),
  ).toEqual([
    "/api/users/push-tokens/device-push",
    "/api/users/push-tokens/device-voip",
  ]);
});
