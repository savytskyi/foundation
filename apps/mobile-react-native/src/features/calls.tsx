import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  useLocalParticipant,
  useRemoteParticipants,
  useTracks,
} from "@livekit/react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from "expo-audio";
import { Camera } from "expo-camera";
import { Track } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "../api/operations";
import type { Call } from "../api/models";
import { config } from "../config";
import { navigation, type AppNavigation } from "../navigation/types";
import {
  dismissIncoming,
  keepAndroidCallActive,
  presentCall,
  resolveSystemAnswer,
  stopAndroidCallService,
  systemCallAudio,
  usePush,
  type CallAction,
} from "../native/push";
import { ApiError, errorMessage } from "../session/client";
import { useSession } from "../session/provider";
import { useAccountQuery } from "../session/query";
import { Button, Copy, Dialog, Page } from "../ui/components";

const terminal = new Set(["ENDED", "DECLINED", "CANCELED", "MISSED"]);
export const isTerminalCall = (call: Call) => terminal.has(call.status);
const isRinging = (call: Call) =>
  call.status === "RINGING" &&
  (call.ringExpiresAt === undefined || call.ringExpiresAt > Date.now());

export async function mediaPermission(video: boolean, prompt = true) {
  const microphone = prompt
    ? await requestRecordingPermissionsAsync()
    : await getRecordingPermissionsAsync();
  if (!microphone.granted) return false;
  if (!video) return true;
  const camera = prompt
    ? await Camera.requestCameraPermissionsAsync()
    : await Camera.getCameraPermissionsAsync();
  return camera.granted;
}

export function useIncomingCalls(
  onRoute: (route: string) => void,
  navigationReady: boolean,
) {
  const { client, generation, user } = useSession();
  const accepting = useRef(new Set<string>());
  const expired = useRef<string | undefined>(undefined);
  const polledRing = useRef<string | undefined>(undefined);
  const [preview, setPreview] = useState<Call>();
  useEffect(() => {
    expired.current = undefined;
    polledRing.current = undefined;
    setPreview(undefined);
  }, [generation]);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => listener.remove();
  }, []);
  const configuration = useAccountQuery(api.callConfig, {}, config.calls);
  const incoming = useQuery({
    queryKey: ["account", generation, "incomingCalls"],
    enabled: Boolean(
      user && config.calls && foreground && configuration.data?.enabled,
    ),
    queryFn: () => client.request(api.incomingCalls, { generation }),
    refetchInterval: Math.max(1000, configuration.data?.pollIntervalMs ?? 5000),
    retry: false,
  });
  useEffect(() => {
    if (!foreground || !user) return;
    if (!incoming.data) return;
    const invite = incoming.data.find(isRinging);
    if (polledRing.current && polledRing.current !== invite?.id) {
      void dismissIncoming(polledRing.current).catch(() => undefined);
      polledRing.current = undefined;
    }
    if (!invite) {
      setPreview(undefined);
      return;
    }
    if (expired.current === invite.id) return;
    if (accepting.current.has(invite.id)) return;
    polledRing.current = invite.id;
    if (Platform.OS === "android") {
      if (!accepting.current.has(invite.id)) setPreview(invite);
      return;
    }
    let active = true;
    void presentCall(invite).then((shown) => {
      if (active && !shown && !accepting.current.has(invite.id))
        setPreview(invite);
    });
    return () => {
      active = false;
    };
  }, [incoming.data, foreground, user?.id]);
  const previewId = preview?.id;
  const deadline = preview?.ringExpiresAt;
  useEffect(() => {
    if (!previewId) return;
    const timer = setTimeout(
      () => {
        if (accepting.current.has(previewId)) return;
        expired.current = previewId;
        setPreview((invite) => (invite?.id === previewId ? undefined : invite));
        void dismissIncoming(previewId).catch(() => undefined);
        // Updated servers expire the invite even if both clients have stopped.
        if (deadline === undefined)
          void client
            .request(api.missCall, { generation, params: { id: previewId } })
            .catch(() => undefined);
      },
      deadline === undefined ? 30_000 : Math.max(0, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [client, deadline, generation, previewId]);
  async function handle({ id, action, system }: CallAction) {
    if (!user || !config.calls || accepting.current.has(id)) return;
    if (action === "show") {
      const invite = await client.request(api.callStatus, {
        generation,
        params: { id },
      });
      if (isRinging(invite)) setPreview(invite);
      return;
    }
    if (polledRing.current === id) polledRing.current = undefined;
    setPreview((previous) => (previous?.id === id ? undefined : previous));
    if (action !== "accept") {
      const operation = {
        decline: api.declineCall,
        end: api.endCall,
        miss: api.missCall,
      }[action];
      await client
        .request(operation, { generation, params: { id } })
        .catch(() => undefined);
      return;
    }
    accepting.current.add(id);
    try {
      const call = await client.request(api.callStatus, {
        generation,
        params: { id },
      });
      if (isTerminalCall(call) || call.createdById === user.id) {
        await dismissIncoming(id);
        return;
      }
      const foreground = AppState.currentState === "active";
      if (!(await mediaPermission(call.isVideo && foreground, foreground))) {
        await client
          .request(api.declineCall, { generation, params: { id } })
          .catch(() => undefined);
        await dismissIncoming(id);
        if (foreground)
          Alert.alert(
            "Allow call permissions",
            "Enable the microphone and, for video calls, the camera in Settings.",
          );
        return;
      }
      const accepted = await client.request(api.acceptCall, {
        generation,
        params: { id },
      });
      if (system && !(await resolveSystemAnswer(id, true))) {
        await client.request(api.endCall, { generation, params: { id } });
        return;
      }
      if (navigation.isReady()) navigation.navigate("Call", { call: accepted });
    } catch (error) {
      if (system) await resolveSystemAnswer(id, false).catch(() => undefined);
      await dismissIncoming(id).catch(() => undefined);
      if (AppState.currentState === "active")
        Alert.alert("Could not join call", errorMessage(error));
    } finally {
      accepting.current.delete(id);
    }
  }
  usePush(onRoute, handle, navigationReady);
  if (!preview || !user) return null;
  const invite = preview;
  const act = (action: "accept" | "decline") => {
    setPreview(undefined);
    void dismissIncoming(invite.id).catch(() => undefined);
    void handle({ id: invite.id, action }).catch(() => undefined);
  };
  return (
    <Dialog
      title={invite.isVideo ? "Incoming video call" : "Incoming audio call"}
      close={() => act("decline")}
    >
      <Copy>{invite.caller?.name ?? "Incoming call"}</Copy>
      <Button label="Answer" onPress={() => act("accept")} />
      <Button label="Decline" kind="danger" onPress={() => act("decline")} />
    </Dialog>
  );
}

export async function beginCall(
  client: ReturnType<typeof useSession>["client"],
  generation: number,
  participantId: string,
  isVideo: boolean,
) {
  const configuration = await client.request(api.callConfig, { generation });
  if (
    !configuration.enabled ||
    !(isVideo ? configuration.supportsVideo : configuration.supportsAudio)
  ) {
    throw new ApiError("Calling is currently unavailable.", 0);
  }
  if (!(await mediaPermission(isVideo)))
    throw new ApiError(
      isVideo
        ? "Allow microphone and camera access in Settings to place a video call."
        : "Allow microphone access in Settings to place an audio call.",
      0,
      "CALL_PERMISSION",
    );
  if ((await client.request(api.callBusy, { generation })).busy)
    throw new ApiError("You already have an active call.", 0);
  if (
    (
      await client.request(api.callBusy, {
        generation,
        query: { participantId },
      })
    ).busy
  ) {
    throw new ApiError("This participant is already in a call.", 0);
  }
  return client.request(api.createCall, {
    generation,
    body: { participantId, isVideo },
  });
}

function CallMedia({ call, hangUp }: { call: Call; hangUp: () => void }) {
  const { user } = useSession();
  const tracks = useTracks([Track.Source.Camera]).filter(isTrackReference);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } =
    useLocalParticipant();
  const participants = useRemoteParticipants();
  const remote = tracks.find(
    (track) => track.participant.identity === participants[0]?.identity,
  );
  const local = tracks.find(
    (track) => track.participant.identity === localParticipant.identity,
  );
  const localId = user?.id ?? localParticipant.identity;
  const peer =
    call.caller && call.caller.id !== localId
      ? call.caller.name
      : call.participants.find((participant) => participant.userId !== localId)
          ?.user?.name;
  return (
    <View style={styles.stage}>
      {remote && (
        <VideoTrack
          trackRef={remote}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
        />
      )}
      {local && (
        <VideoTrack
          trackRef={local}
          style={styles.preview}
          objectFit="cover"
          mirror
        />
      )}
      <View style={styles.status}>
        <View style={styles.callDetails}>
          <Text style={styles.name}>
            {peer || (call.isVideo ? "Video call" : "Audio call")}
          </Text>
          <Text style={styles.caption}>
            {participants.length ? "In call" : "Ringing…"}
          </Text>
        </View>
      </View>
      <View style={styles.controls}>
        <Button
          kind="secondary"
          label={isMicrophoneEnabled ? "Mute" : "Unmute"}
          onPress={() => {
            void localParticipant
              .setMicrophoneEnabled(!isMicrophoneEnabled)
              .catch((error) =>
                Alert.alert("Microphone unavailable", errorMessage(error)),
              );
          }}
        />
        {call.isVideo && (
          <Button
            kind="secondary"
            label={isCameraEnabled ? "Turn camera off" : "Turn camera on"}
            onPress={() => {
              void localParticipant
                .setCameraEnabled(!isCameraEnabled)
                .catch((error) =>
                  Alert.alert("Camera unavailable", errorMessage(error)),
                );
            }}
          />
        )}
        <Button kind="danger" label="Hang up" onPress={hangUp} />
      </View>
    </View>
  );
}

export function CallScreen({ call }: { call?: Call }) {
  if (!call)
    return (
      <Page>
        <Copy>Missing call details</Copy>
      </Page>
    );
  return <ActiveCall key={call.id} initial={call} />;
}

function ActiveCall({ initial }: { initial: Call }) {
  const nav = useNavigation<AppNavigation>();
  const focused = useIsFocused();
  const hadFocus = useRef(focused);
  const { client, generation } = useSession();
  const [granted, setGranted] = useState<boolean>();
  const [failure, setFailure] = useState<string>();
  const [audioReady, setAudioReady] = useState(false);
  const [startVideo] = useState(
    () => initial.isVideo && AppState.currentState === "active",
  );
  const ending = useRef(false);
  const status = useQuery({
    queryKey: ["account", generation, "call", initial.id],
    queryFn: () =>
      client.request(api.callStatus, {
        generation,
        params: { id: initial.id },
      }),
    enabled: !ending.current,
    refetchInterval: 3000,
    retry: false,
  });
  const call = status.data ?? initial;
  const leave = (notify: boolean) => {
    if (ending.current) return;
    ending.current = true;
    if (notify)
      void client
        .request(api.endCall, { generation, params: { id: initial.id } })
        .catch(() => undefined);
    void dismissIncoming(initial.id).catch(() => undefined);
    if (nav.canGoBack()) nav.goBack();
    else nav.navigate("Home");
  };
  useEffect(() => {
    if (isTerminalCall(call)) leave(false);
  }, [call.status]);
  useEffect(() => {
    if (!focused && hadFocus.current && !ending.current) {
      ending.current = true;
      void client
        .request(api.endCall, { generation, params: { id: initial.id } })
        .catch(() => undefined);
      void dismissIncoming(initial.id).catch(() => undefined);
    }
    if (focused && !hadFocus.current && ending.current) {
      if (nav.canGoBack()) nav.goBack();
      else nav.navigate("Home");
    }
    hadFocus.current = focused;
  }, [client, focused, generation, initial.id, nav]);

  useEffect(() => {
    let alive = true;
    const permission = (prompt: boolean) => {
      void mediaPermission(
        startVideo,
        prompt && AppState.currentState === "active",
      )
        .then((value) => {
          if (alive) setGranted(value);
        })
        .catch(() => {
          if (alive) setGranted(false);
        });
    };
    permission(true);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") permission(false);
    });
    return () => {
      alive = false;
      listener.remove();
    };
  }, [startVideo]);
  useEffect(() => {
    if (!granted || !focused) return;
    let alive = true;
    let started: Promise<void> | undefined;
    if (AppState.currentState === "active")
      void keepAndroidCallActive(initial.isVideo)
        .then(() => {
          if (!alive) void stopAndroidCallService().catch(() => undefined);
        })
        .catch(() => undefined);
    void systemCallAudio(initial.id)
      .then(async (active) => {
        if (!alive) return;
        if (active === false)
          throw new Error("CallKit did not activate audio.");
        if (active === null) {
          started = AudioSession.startAudioSession();
          await started;
        }
        if (alive) setAudioReady(true);
      })
      .catch(() => {
        if (alive) setFailure("Could not start the audio session.");
      });
    return () => {
      alive = false;
      setAudioReady(false);
      void stopAndroidCallService().catch(() => undefined);
      if (started)
        void started
          .then(() => AudioSession.stopAudioSession())
          .catch(() => undefined);
    };
  }, [focused, granted, initial.id, initial.isVideo]);
  useEffect(
    () => () => {
      if (!ending.current)
        void client
          .request(api.endCall, { generation, params: { id: initial.id } })
          .catch(() => undefined);
      void dismissIncoming(initial.id).catch(() => undefined);
    },
    [client, generation, initial.id],
  );
  const serverUrl = initial.livekitUrl ?? call.livekitUrl;
  const token = initial.token ?? call.token;

  return (
    <SafeAreaView style={styles.stage}>
      {focused && granted && audioReady && serverUrl && token && !failure ? (
        <LiveKitRoom
          serverUrl={serverUrl}
          token={token}
          connect
          audio
          video={startVideo}
          onError={() => setFailure("Unable to connect to this call.")}
          onDisconnected={() => {
            if (!ending.current) setFailure("The call disconnected.");
          }}
        >
          <CallMedia call={call} hangUp={() => leave(true)} />
        </LiveKitRoom>
      ) : (
        <View style={styles.center}>
          <Text style={styles.name}>
            {failure ??
              (granted && audioReady && (!serverUrl || !token)
                ? "Missing media credentials"
                : "Connecting…")}
          </Text>
          <Button label="End call" kind="danger" onPress={() => leave(true)} />
        </View>
      )}
      {granted === false && (
        <Dialog title="Permissions required" close={() => leave(true)}>
          <Copy>
            {initial.isVideo
              ? "Allow camera and microphone access for video calls."
              : "Allow microphone access for audio calls."}
          </Copy>
          <Button
            label="Open settings"
            onPress={() => {
              void Linking.openSettings();
            }}
          />
          <Button kind="danger" label="End call" onPress={() => leave(true)} />
        </Dialog>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: "#0D1420" },
  center: { flex: 1, padding: 24, gap: 20, justifyContent: "center" },
  status: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  callDetails: {
    alignItems: "center",
    backgroundColor: "#0D1420CC",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 16,
    gap: 8,
  },
  controls: {
    backgroundColor: "#0D1420CC",
    padding: 20,
    flexWrap: "wrap",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  preview: {
    position: "absolute",
    right: 16,
    top: 16,
    width: 104,
    height: 144,
    borderRadius: 12,
    overflow: "hidden",
  },
  name: {
    color: "white",
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
  },
  caption: { color: "#D6E4F8", fontSize: 16 },
});
