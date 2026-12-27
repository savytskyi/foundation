import { beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { EventType, type Event } from "@notifee/react-native";
import { act, render, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import { registerPushHandlers, usePush } from "../src/native/push";
import { SessionClient } from "../src/session/client";

let mockClient: SessionClient;
const mockRegisterBackground =
  jest.fn<(listener: (event: Event) => Promise<void>) => void>();
const mockRoute = jest.fn();
const mockCall = jest.fn(async () => undefined);
let mockCounter = 0;

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("@notifee/react-native", () => ({
  __esModule: true,
  default: {
    onBackgroundEvent: (listener: (event: Event) => Promise<void>) =>
      mockRegisterBackground(listener),
    onForegroundEvent: () => () => undefined,
    getInitialNotification: async () => null,
    cancelAllNotifications: async () => undefined,
    cancelNotification: async () => undefined,
    registerForegroundService: () => undefined,
  },
  EventType: { PRESS: 1, ACTION_PRESS: 2 },
}));
jest.mock("@react-native-firebase/messaging", () => ({}));
jest.mock("expo-crypto", () => ({ randomUUID: () => String(++mockCounter) }));
jest.mock("../src/config", () => ({
  config: { calls: true, firebase: false },
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
  get sessionClient() {
    return mockClient;
  },
}));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockRegisterBackground.mockClear();
  mockRoute.mockClear();
  mockCall.mockClear();
  mockClient = new SessionClient("https://foundation.example", {
    read: async () => null,
    write: async () => undefined,
  });
  await signIn("customer");
  registerPushHandlers();
});

async function signIn(id: string) {
  await mockClient.signIn(
    {
      access: "access-" + id,
      refresh: "refresh-" + id,
      user: { id, name: id, emailVerified: true },
    },
    mockClient.snapshot().generation,
  );
}

function Listener({ ready }: { ready: boolean }) {
  usePush(mockRoute, mockCall, ready);
  return null;
}

function press(
  data: { owner: string; route?: string; callId?: string },
  id = "open",
) {
  const receive = mockRegisterBackground.mock.calls.at(-1)?.[0];
  if (!receive) throw new Error("Missing native event handler");
  return receive({
    type: EventType.PRESS,
    detail: { notification: { data }, pressAction: { id } },
  });
}

async function currentOwner(id: string) {
  await waitFor(async () =>
    expect(await AsyncStorage.getItem("foundation.push.account")).toBe(id),
  );
}

test("a cold notification tap waits for navigation and is consumed only once", async () => {
  const saved = AppState.currentState;
  AppState.currentState = "active";
  try {
    const listener = render(<Listener ready={false} />);
    await currentOwner("customer");
    await act(async () => {
      await press({ owner: "customer", route: "/home/profile" });
    });
    expect(mockRoute).not.toHaveBeenCalled();
    listener.rerender(<Listener ready />);
    await waitFor(() =>
      expect(mockRoute).toHaveBeenCalledWith("/home/profile"),
    );
    listener.unmount();
    render(<Listener ready />);
    await currentOwner("customer");
    expect(mockRoute).toHaveBeenCalledTimes(1);
  } finally {
    AppState.currentState = saved;
  }
});

test("old-account taps are discarded while a call notification opens without answering", async () => {
  const saved = AppState.currentState;
  AppState.currentState = "active";
  try {
    const listener = render(<Listener ready />);
    await currentOwner("customer");
    await signIn("peer");
    listener.rerender(<Listener ready />);
    await currentOwner("peer");
    await act(async () => {
      await press({ owner: "customer", callId: "earlier-call" }, "answer");
      await press({ owner: "peer", callId: "new-call" }, "show");
    });
    await waitFor(() =>
      expect(mockCall).toHaveBeenCalledWith({ id: "new-call", action: "show" }),
    );
    expect(mockCall).toHaveBeenCalledTimes(1);
  } finally {
    AppState.currentState = saved;
  }
});
