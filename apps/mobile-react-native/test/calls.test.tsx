import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert, AppState, Linking, Platform } from "react-native";
import { api } from "../src/api/operations";
import type { Call } from "../src/api/models";
import { beginCall, CallScreen, useIncomingCalls } from "../src/features/calls";
import type { CallAction } from "../src/native/push";
import { ApiError, SessionClient } from "../src/session/client";

const mockMic = jest.fn<() => Promise<{ granted: boolean }>>();
const mockCamera = jest.fn<() => Promise<{ granted: boolean }>>();
const mockRequest =
  jest.fn<(path: string, method?: string, body?: unknown) => Response>();
const mockDismiss = jest.fn<(id: string) => Promise<void>>(
  async () => undefined,
);
const mockPresent = jest.fn<(call: Call) => Promise<boolean>>(
  async () => false,
);
const mockSystemAnswer = jest.fn(
  async (_id: string, accepted: boolean) => accepted,
);
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockStartAudio = jest.fn(async () => undefined);
const mockStopAudio = jest.fn(async () => undefined);
const mockSetCamera = jest.fn<(enabled: boolean) => Promise<void>>(
  async () => undefined,
);
const mockSetMic = jest.fn<(enabled: boolean) => Promise<void>>(
  async () => undefined,
);
const mockSystemAudio = jest.fn<() => Promise<boolean | null>>();
const mockForegroundCall = jest.fn<(video: boolean) => Promise<void>>(
  async () => undefined,
);
const mockStopForeground = jest.fn(async () => undefined);
let mockAction: (action: CallAction) => Promise<void>;
let mockClient: SessionClient;
const initialPlatform = Platform.OS;
const initialAppState = AppState.currentState;
const invite: Call = {
  id: "invite",
  roomName: "room",
  status: "RINGING",
  isVideo: false,
  createdById: "caller",
  caller: { id: "caller", name: "Ada" },
  participants: [],
};
const configuration = {
  enabled: true,
  supportsAudio: true,
  supportsVideo: true,
  provider: "livekit",
  pollIntervalMs: 2000,
};

jest.mock("@livekit/react-native", () => ({
  AudioSession: {
    startAudioSession: () => mockStartAudio(),
    stopAudioSession: () => mockStopAudio(),
  },
  LiveKitRoom: ({ children, ...props }: { children: React.ReactNode }) => {
    const { View } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return (
      <View testID="media-room" {...props}>
        {children}
      </View>
    );
  },
  VideoTrack: ({ mirror }: { mirror?: boolean }) => {
    const { View } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return <View testID={mirror ? "local-video" : "remote-video"} />;
  },
  isTrackReference: () => true,
  useTracks: () => [
    { participant: { identity: "recipient" } },
    { participant: { identity: "caller" } },
  ],
  useRemoteParticipants: () => [{ identity: "caller" }],
  useLocalParticipant: () => ({
    localParticipant: {
      identity: "recipient",
      setCameraEnabled: mockSetCamera,
      setMicrophoneEnabled: mockSetMic,
    },
    isMicrophoneEnabled: true,
    isCameraEnabled: true,
  }),
}));
jest.mock("livekit-client", () => ({
  Track: { Source: { Camera: "camera" } },
}));
jest.mock("@react-navigation/native", () => ({
  createNavigationContainerRef: () => ({
    isReady: () => true,
    navigate: (...args: unknown[]) => mockNavigate(...args),
  }),
  useIsFocused: () => true,
  useNavigation: () => ({ canGoBack: () => true, goBack: mockGoBack }),
}));
jest.mock("expo-audio", () => ({
  getRecordingPermissionsAsync: () => mockMic(),
  requestRecordingPermissionsAsync: () => mockMic(),
}));
jest.mock("expo-camera", () => ({
  Camera: {
    getCameraPermissionsAsync: () => mockCamera(),
    requestCameraPermissionsAsync: () => mockCamera(),
  },
}));
jest.mock("../src/config", () => ({ config: { calls: true } }));
jest.mock("../src/native/push", () => ({
  systemCallAudio: () => mockSystemAudio(),
  keepAndroidCallActive: (video: boolean) => mockForegroundCall(video),
  stopAndroidCallService: () => mockStopForeground(),
  usePush: (_route: unknown, handler: typeof mockAction) => {
    mockAction = handler;
  },
  dismissIncoming: (id: string) => mockDismiss(id),
  presentCall: (call: Call) => mockPresent(call),
  resolveSystemAnswer: (id: string, accepted: boolean) =>
    mockSystemAnswer(id, accepted),
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));

beforeEach(async () => {
  jest.clearAllMocks();
  AppState.currentState = "active";
  Platform.OS = "ios";
  mockMic.mockResolvedValue({ granted: true });
  mockSystemAudio.mockResolvedValue(null);
  mockCamera.mockResolvedValue({ granted: true });
  mockSystemAnswer.mockImplementation(async (_id, accepted) => accepted);
  mockRequest.mockImplementation((path) => {
    if (path === api.callConfig.path) return Response.json(configuration);
    if (path === api.incomingCalls.path) return Response.json([invite]);
    if (path === "/api/calls/invite") return Response.json(invite);
    if (path === "/api/calls/invite/accept")
      return Response.json({
        ...invite,
        status: "ACTIVE",
        token: "room-token",
      });
    if (path.endsWith("/end") || path.endsWith("/decline"))
      return Response.json({});
    return Response.json({ error: "Unexpected request" }, { status: 501 });
  });
  mockClient = new SessionClient(
    "https://api.example.com",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, options) => {
      const location = new URL(url);
      return mockRequest(
        location.pathname + location.search,
        options?.method,
        options?.body && JSON.parse(String(options.body)),
      );
    },
  );
  await mockClient.signIn(
    {
      user: { id: "recipient", name: "Recipient", emailVerified: true },
      access: "access",
      refresh: "refresh",
    },
    0,
  );
});

afterEach(() => {
  Platform.OS = initialPlatform;
  AppState.currentState = initialAppState;
});

function Surface() {
  return useIncomingCalls(() => undefined, true);
}
function show(element: React.ReactNode = <Surface />) {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={cache}>{element}</QueryClientProvider>,
  );
}

test("an incoming call falls back to a button if CallKit cannot show it and accepts through Foundation", async () => {
  show();
  const answer = await screen.findByRole("button", { name: "Answer" });
  expect(mockPresent).toHaveBeenCalledWith(
    expect.objectContaining({ id: invite.id }),
  );
  fireEvent.press(answer);
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith(
      "Call",
      expect.objectContaining({
        call: expect.objectContaining({
          id: invite.id,
          status: "ACTIVE",
          token: "room-token",
        }),
      }),
    ),
  );
  expect(mockDismiss).toHaveBeenCalledWith(invite.id);
});

test("a system answer that times out after server acceptance ends the session without opening media", async () => {
  show();
  await screen.findByRole("button", { name: "Answer" });
  mockSystemAnswer.mockResolvedValueOnce(false);
  await act(() =>
    mockAction({ id: invite.id, action: "accept", system: true }),
  );
  expect(mockRequest.mock.calls.map(([path]) => path)).toEqual(
    expect.arrayContaining([
      "/api/calls/invite",
      "/api/calls/invite/accept",
      "/api/calls/invite/end",
    ]),
  );
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("permission denial rejects the incoming invitation without joining", async () => {
  Platform.OS = "android";
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show();
    mockMic.mockResolvedValueOnce({ granted: false });
    fireEvent.press(await screen.findByRole("button", { name: "Answer" }));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Allow call permissions",
        expect.any(String),
      ),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/invite/decline",
      "POST",
      undefined,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  } finally {
    alert.mockRestore();
  }
});

test("outgoing video needs camera permission, then respects both sides' busy state", async () => {
  mockCamera.mockResolvedValueOnce({ granted: false });
  await expect(beginCall(mockClient, 1, "caller", true)).rejects.toMatchObject({
    code: "CALL_PERMISSION",
  });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  mockRequest.mockImplementation((path) => {
    if (path === api.callConfig.path) return Response.json(configuration);
    if (path === api.callBusy.path) return Response.json({ busy: false });
    if (path.startsWith(api.callBusy.path + "?"))
      return Response.json({ busy: true });
    throw new ApiError("Unexpected call creation", 500);
  });
  await expect(beginCall(mockClient, 1, "caller", true)).rejects.toThrow(
    "already in a call",
  );
  expect(mockRequest).toHaveBeenLastCalledWith(
    "/api/calls/busy-status?participantId=caller",
    "GET",
    undefined,
  );
});

test("without an invitation a direct call route displays a recovery message", () => {
  render(<CallScreen />);
  expect(screen.getByText("Missing call details")).toBeTruthy();
});

test("the call screen starts media, controls microphone and camera, then tears down on hang up", async () => {
  const video = {
    ...invite,
    isVideo: true,
    token: "media-token",
    livekitUrl: "wss://livekit.example.com",
  };
  mockRequest.mockImplementation((path) =>
    path === "/api/calls/invite"
      ? Response.json(video)
      : new Response(null, { status: 204 }),
  );
  const view = show(<CallScreen call={video} />);
  expect(await screen.findByText("In call")).toBeTruthy();
  expect(screen.getByTestId("media-room")).toHaveProp("token", "media-token");
  expect(screen.getByTestId("remote-video")).toBeTruthy();
  expect(screen.getByTestId("local-video")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Mute" }));
  fireEvent.press(screen.getByRole("button", { name: "Turn camera off" }));
  expect(mockSetMic).toHaveBeenCalledWith(false);
  expect(mockSetCamera).toHaveBeenCalledWith(false);
  fireEvent.press(screen.getByRole("button", { name: "Hang up" }));
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/invite/end",
      "POST",
      undefined,
    ),
  );
  expect(mockGoBack).toHaveBeenCalledTimes(1);
  view.unmount();
  await waitFor(() => expect(mockStopAudio).toHaveBeenCalledTimes(1));
  expect(mockStopForeground).toHaveBeenCalled();
});

test("permissions recovery prompts use system settings and never start media without microphone access", async () => {
  const settings = jest
    .spyOn(Linking, "openSettings")
    .mockResolvedValue(undefined);
  try {
    mockMic.mockResolvedValueOnce({ granted: false });
    show(<CallScreen call={invite} />);
    expect(await screen.findByText("Permissions required")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Open settings" }));
    expect(settings).toHaveBeenCalledTimes(1);
    expect(mockStartAudio).not.toHaveBeenCalled();
  } finally {
    settings.mockRestore();
  }
});

test("terminal status leaves the call without sending a redundant end mutation", async () => {
  mockRequest.mockImplementation((path) => {
    if (path === "/api/calls/invite")
      return Response.json({ ...invite, status: "CANCELED" });
    throw new Error("Unexpected request: " + path);
  });
  const view = show(<CallScreen call={invite} />);
  await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  view.unmount();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockDismiss).toHaveBeenCalledWith(invite.id);
});

test("foreground preview expires through the legacy miss operation and cannot be answered", async () => {
  jest.useFakeTimers();
  try {
    show();
    expect(await screen.findByRole("button", { name: "Answer" })).toBeEnabled();
    await act(async () => jest.advanceTimersByTimeAsync(30_000));
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    expect(mockDismiss).toHaveBeenCalledWith(invite.id);
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/invite/miss",
      "POST",
      undefined,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test("dismissing a video preview declines the invite, and terminal system actions cannot reopen it", async () => {
  const fallback = mockRequest.getMockImplementation()!;
  const video = { ...invite, isVideo: true, caller: null };
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.incomingCalls.path) return Response.json([]);
    if (path === "/api/calls/invite") return Response.json(video);
    return fallback(path, method, body);
  });
  show();
  await act(() => mockAction({ id: invite.id, action: "show" }));
  expect(screen.getByText("Incoming video call")).toBeTruthy();
  expect(screen.getByText("Incoming call")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Decline" }));
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/invite/decline",
      "POST",
      undefined,
    ),
  );
  expect(mockDismiss).toHaveBeenCalledWith(invite.id);
  mockRequest.mockImplementation((path) => {
    if (path === "/api/calls/invite")
      return Response.json({ ...video, status: "DECLINED" });
    throw new Error("Terminal call must not mutate again: " + path);
  });
  await act(() =>
    mockAction({ id: invite.id, action: "accept", system: true }),
  );
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockSystemAnswer).not.toHaveBeenCalledWith(invite.id, true);
});

test("outgoing audio sends the correct participant and does not request camera permission", async () => {
  mockRequest.mockImplementation((path) => {
    if (path === api.callConfig.path) return Response.json(configuration);
    if (path.startsWith(api.callBusy.path))
      return Response.json({ busy: false });
    if (path === api.createCall.path) return Response.json(invite);
    throw new Error("Unexpected request: " + path);
  });
  await expect(
    beginCall(mockClient, 1, "caller", false),
  ).resolves.toMatchObject({ id: invite.id });
  expect(mockRequest).toHaveBeenLastCalledWith(api.createCall.path, "POST", {
    participantId: "caller",
    isVideo: false,
  });
  expect(mockCamera).not.toHaveBeenCalled();
});

test("CallKit refusing audio activation shows a recovery screen and skips media connection", async () => {
  const call = {
    ...invite,
    token: "media-token",
    livekitUrl: "wss://livekit.example.com",
  };
  mockSystemAudio.mockResolvedValue(false);
  show(<CallScreen call={call} />);
  expect(
    await screen.findByText("Could not start the audio session."),
  ).toBeTruthy();
  expect(screen.queryByTestId("media-room")).toBeNull();
  expect(mockStartAudio).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "End call" }));
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/calls/invite/end",
      "POST",
      undefined,
    ),
  );
});

test("an Android room disconnects visibly and releases its foreground service on exit", async () => {
  Platform.OS = "android";
  const call = {
    ...invite,
    token: "media-token",
    livekitUrl: "wss://livekit.example.com",
  };
  const view = show(<CallScreen call={call} />);
  const room = await screen.findByTestId("media-room");
  expect(mockForegroundCall).toHaveBeenCalledWith(false);
  fireEvent(room, "disconnected");
  expect(screen.getByText("The call disconnected.")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "End call" }));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  view.unmount();
  expect(mockStopForeground).toHaveBeenCalledTimes(1);
});

test("audio controls report a rejected native microphone operation", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    mockSetMic.mockRejectedValueOnce(new Error("route lost"));
    show(
      <CallScreen
        call={{
          ...invite,
          token: "media-token",
          livekitUrl: "wss://livekit.example.com",
        }}
      />,
    );
    fireEvent.press(await screen.findByRole("button", { name: "Mute" }));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Microphone unavailable",
        expect.any(String),
      ),
    );
  } finally {
    alert.mockRestore();
  }
});
