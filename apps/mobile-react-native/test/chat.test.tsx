import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import PubNub from "pubnub";
import { Alert, AppState, Linking } from "react-native";
import { config } from "../src/config";
import { api } from "../src/api/operations";
import type { ChatConfig, Message } from "../src/api/models";
import { ChatScreen } from "../src/features/chat";
import { SessionClient } from "../src/session/client";

let mockClient: SessionClient;
let respond: (url: URL, request?: RequestInit) => Response;
const room = "conversation";
const messagesPath = "/api/chat/rooms/" + room + "/messages";
const cursors: string[] = [];
const customer = { id: "customer", name: "Customer", emailVerified: true };
const peer = { id: "peer", name: "Peer" };
const originalState = AppState.currentState;
let chatSettings: ChatConfig;
let failHistory: boolean;
let failRoom: boolean;
const mockNavigate = jest.fn();
const mockMicrophone = jest.fn(async () => ({ granted: true }));
const mockSubscribe = jest.fn();
const mockSetupToken = jest.fn();
const mockDestroy = jest.fn();
const mockListener =
  jest.fn<
    (listener: {
      message(event: { channel: string; message: unknown }): void;
      status(event: { category: string; error?: boolean }): void;
    }) => void
  >();

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  createNavigationContainerRef: () => ({}),
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock("pubnub", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    setToken: mockSetupToken,
    addListener: mockListener,
    subscribe: mockSubscribe,
    destroy: mockDestroy,
  })),
}));
jest.mock("@livekit/react-native", () => ({}));
jest.mock("expo-crypto", () => ({
  randomUUID: () => "fixture-message-request",
}));
jest.mock("livekit-client", () => ({}));
jest.mock("expo-audio", () => ({
  requestRecordingPermissionsAsync: () => mockMicrophone(),
}));
jest.mock("expo-camera", () => ({
  Camera: { requestCameraPermissionsAsync: async () => ({ granted: true }) },
}));
jest.mock("../src/native/push", () => ({}));
jest.mock("../src/config", () => ({ config: { calls: false } }));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));

beforeEach(async () => {
  AppState.currentState = "active";
  jest.clearAllMocks();
  cursors.length = 0;
  chatSettings = { provider: "simple", pollIntervalMs: 120000 };
  failHistory = false;
  failRoom = false;
  config.calls = false;
  mockClient = new SessionClient(
    "https://foundation.example",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, init) => {
      const target = new URL(url);
      if (target.pathname === api.defaultRoom.path)
        return failRoom
          ? Response.json({ error: "Room unavailable" }, { status: 503 })
          : Response.json({ id: room, participants: [customer, peer] });
      if (target.pathname === api.chatConfig.path)
        return Response.json(chatSettings);
      if (failHistory && target.pathname === messagesPath)
        return Response.json(
          { error: "Conversation unavailable" },
          { status: 503 },
        );
      return respond(target, init);
    },
  );
  await mockClient.signIn(
    { user: customer, access: "access", refresh: "refresh" },
    0,
  );
});

afterEach(() => {
  AppState.currentState = originalState;
});

function item(index: number, senderId = peer.id): Message {
  return {
    id: String(index),
    senderId,
    content: "Message " + index,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    isRead: false,
  };
}

function show() {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={cache}>
      <ChatScreen />
    </QueryClientProvider>,
  );
}

test("chat catch-up reads past the first cursor page after history loads", async () => {
  const history = [item(0)];
  const timestamp = item(1).timestamp;
  const missed = Array.from({ length: 55 }, (_, index) => ({
    ...item(index + 1),
    id: String(index + 1).padStart(3, "0"),
    timestamp,
  }));
  const ids: string[] = [];
  respond = (url) => {
    expect(url.pathname).toBe(messagesPath);
    const cursor = url.searchParams.get("after");
    if (!cursor) return Response.json(history);
    cursors.push(cursor);
    const id = url.searchParams.get("afterId") ?? "";
    ids.push(id);
    return Response.json(
      missed
        .filter(
          (entry) =>
            entry.timestamp > cursor ||
            (entry.timestamp === cursor && entry.id > id),
        )
        .slice(0, 50),
    );
  };
  show();
  await waitFor(() => {
    expect(cursors).toContain(item(0).timestamp);
    expect(cursors).toContain(timestamp);
    expect(ids).toEqual(expect.arrayContaining(["0", "050"]));
  });
});

test("chat preserves a failed draft and appends the confirmed reply after retry", async () => {
  let successful = false;
  const requestIds: string[] = [];
  respond = (url, request) => {
    expect(url.pathname).toBe(messagesPath);
    if (request?.method !== "POST") return Response.json([]);
    const sent = JSON.parse(String(request.body));
    expect(sent).toEqual({
      content: "A sandbox reply",
      requestId: expect.any(String),
    });
    requestIds.push(sent.requestId);
    return successful
      ? Response.json({ ...item(1, customer.id), content: sent.content })
      : Response.json(
          { error: "Could not send this message" },
          { status: 503 },
        );
  };
  show();
  expect(
    await screen.findByText(
      "No messages yet. Send a message to start the conversation.",
    ),
  ).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Message"), "A sandbox reply");
  fireEvent.press(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText("Could not send this message")).toBeTruthy();
  expect(screen.getByDisplayValue("A sandbox reply")).toBeTruthy();
  successful = true;
  fireEvent.press(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText("A sandbox reply")).toBeTruthy();
  expect(screen.queryByDisplayValue("A sandbox reply")).toBeNull();
  expect(requestIds).toEqual([expect.any(String), requestIds[0]]);
});

test("failed history retries the actual message endpoint without rendering an empty conversation", async () => {
  failHistory = true;
  respond = () => Response.json([item(1)]);
  show();
  expect(await screen.findByText("Conversation unavailable")).toBeTruthy();
  expect(screen.queryByLabelText("Message")).toBeNull();
  failHistory = false;
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Message 1")).toBeTruthy();
});

test("realtime subscribes only to the scoped room, deduplicates messages and destroys the connection on exit", async () => {
  chatSettings = {
    provider: "pubnub",
    pollIntervalMs: 1000,
    pubnub: {
      subscribeKey: "sub-fixture",
      uuid: customer.id,
      authKey: "scoped-token",
    },
  };
  let reads = 0;
  let catchups = 0;
  respond = (url) => {
    if (url.pathname.endsWith("/read")) {
      reads++;
      return Response.json({ updated: 1 });
    }
    if (url.searchParams.has("after")) catchups++;
    return Response.json([item(0)]);
  };
  const page = show();
  await waitFor(() =>
    expect(mockSubscribe).toHaveBeenCalledWith({ channels: ["room." + room] }),
  );
  expect(mockSetupToken).toHaveBeenCalledWith("scoped-token");
  const listeners = mockListener.mock.calls.at(-1)![0];
  act(() => {
    listeners.message({ channel: "room.other", message: item(1) });
    listeners.message({ channel: "room." + room, message: { invalid: true } });
  });
  expect(screen.queryByText("Message 1")).toBeNull();
  act(() => {
    listeners.message({ channel: "room." + room, message: item(1) });
    listeners.message({ channel: "room." + room, message: item(1) });
  });
  expect(await screen.findByText("Message 1")).toBeTruthy();
  expect(screen.getAllByText("Message 1")).toHaveLength(1);
  await waitFor(() => expect(reads).toBe(1));
  const formerly = catchups;
  act(() => listeners.status({ category: "PNNetworkDownCategory" }));
  await waitFor(() => expect(catchups).toBeGreaterThan(formerly), {
    timeout: 1600,
  });
  act(() => listeners.status({ category: "PNReconnectedCategory" }));
  page.unmount();
  expect(mockDestroy).toHaveBeenCalledTimes(1);
});

test("an unavailable room retries before loading messages and read receipts appear only on your messages", async () => {
  failRoom = true;
  const history = jest.fn(() =>
    Response.json([
      { ...item(1, customer.id), isRead: true },
      { ...item(2), isRead: true },
    ]),
  );
  respond = history;
  show();
  expect(await screen.findByText("Room unavailable")).toBeTruthy();
  expect(history).not.toHaveBeenCalled();
  failRoom = false;
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Message 1")).toBeTruthy();
  expect(screen.getByText("Message 2")).toBeTruthy();
  expect(screen.getAllByText(/· Read/)).toHaveLength(1);
});

test("chat routes the confirmed audio call and surfaces permission denial and a busy participant", async () => {
  config.calls = true;
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  const settings = jest
    .spyOn(Linking, "openSettings")
    .mockResolvedValue(undefined);
  let busy = true;
  const mutations: unknown[] = [];
  respond = (url, init) => {
    if (url.pathname === api.callConfig.path)
      return Response.json({
        enabled: true,
        supportsAudio: true,
        supportsVideo: true,
        provider: "livekit",
        pollIntervalMs: 2000,
      });
    if (url.pathname === api.callBusy.path)
      return Response.json({
        busy: url.searchParams.has("participantId") && busy,
      });
    if (url.pathname === api.createCall.path) {
      mutations.push(JSON.parse(String(init?.body)));
      return Response.json({
        id: "call",
        roomName: "call-room",
        status: "RINGING",
        isVideo: false,
        createdById: customer.id,
        participants: [],
      });
    }
    return Response.json([]);
  };
  try {
    show();
    const audio = () => screen.getByRole("button", { name: "Audio call" });
    expect(
      await screen.findByRole("button", { name: "Video call" }),
    ).toBeEnabled();
    mockMicrophone.mockResolvedValueOnce({ granted: false });
    fireEvent.press(screen.getByRole("button", { name: "Video call" }));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Allow call permissions",
        expect.stringContaining("camera"),
        expect.any(Array),
      ),
    );
    alert.mock.lastCall?.[2]
      ?.find((button) => button.text === "Open settings")
      ?.onPress?.();
    expect(settings).toHaveBeenCalledTimes(1);
    fireEvent.press(audio());
    expect(
      await screen.findByText("This participant is already in a call."),
    ).toBeTruthy();
    expect(mutations).toEqual([]);
    busy = false;
    fireEvent.press(audio());
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith("Call", {
        call: expect.objectContaining({ id: "call" }),
      }),
    );
    expect(mutations).toEqual([{ participantId: peer.id, isVideo: false }]);
  } finally {
    alert.mockRestore();
    settings.mockRestore();
  }
});

test.each(["ps.example.com", "https://ps.example.com/"])(
  "PubNub uses the host from %s and catches up after resuming",
  async (origin) => {
    chatSettings = {
      provider: "pubnub",
      pollIntervalMs: 1000,
      pubnub: {
        subscribeKey: "fixture",
        uuid: customer.id,
        authKey: "scoped",
        origin,
      },
    };
    let onState: (state: "active" | "background") => void = () => undefined;
    const remove = jest.fn();
    const subscription = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_event, callback) => {
        onState = callback;
        return { remove };
      });
    let missed = false;
    respond = (url) => {
      const after = url.searchParams.get("after");
      if (after) {
        cursors.push(after);
        return Response.json(missed ? [item(2)] : []);
      }
      return Response.json([item(1)]);
    };
    try {
      const view = show();
      await waitFor(() => expect(mockSubscribe).toHaveBeenCalledTimes(1));
      expect(PubNub).toHaveBeenLastCalledWith(
        expect.objectContaining({ origin: "ps.example.com" }),
      );
      act(() => onState("background"));
      expect(mockDestroy).toHaveBeenCalledTimes(1);
      missed = true;
      act(() => onState("active"));
      expect(await screen.findByText("Message 2")).toBeTruthy();
      expect(cursors).toEqual([item(1).timestamp, item(1).timestamp]);
      expect(mockSubscribe).toHaveBeenCalledTimes(2);
      view.unmount();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      subscription.mockRestore();
    }
  },
);
