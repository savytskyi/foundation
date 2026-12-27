import AsyncStorage from "@react-native-async-storage/async-storage";
import notifee, {
  AndroidCategory,
  AndroidForegroundServiceType,
  AndroidImportance,
  EventType,
  type Event,
} from "@notifee/react-native";
import {
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
  registerDeviceForRemoteMessages,
  setBackgroundMessageHandler,
  onNotificationOpenedApp,
  getInitialNotification,
  type FirebaseMessagingTypes,
} from "@react-native-firebase/messaging";
import * as Crypto from "expo-crypto";
import {
  requireOptionalNativeModule,
  type EventSubscription,
} from "expo-modules-core";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { api } from "../api/operations";
import type { Call } from "../api/models";
import { config } from "../config";
import { ApiError, type SessionClient } from "../session/client";
import { sessionClient, useSession } from "../session/provider";

export type CallAction = {
  action: "accept" | "decline" | "end" | "miss" | "show";
  id: string;
  system?: boolean;
};
type CallEvent = CallAction | { action: "route"; id: string };
type NativeCalls = {
  token(): Promise<string | null>;
  show(
    id: string,
    name: string,
    video: boolean,
    expiresAt: number | null,
  ): Promise<boolean>;
  ringing?(): Promise<string[]>;
  dismiss(id: string): Promise<void>;
  resolveAnswer?(id: string, accepted: boolean): Promise<boolean>;
  waitForAudio?(id: string): Promise<boolean | null>;
  reset(): Promise<void>;
  drain(): Promise<CallAction[]>;
  addListener(event: "onChange", callback: () => void): EventSubscription;
};
const iosCalls =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<NativeCalls>("FoundationCalls")
    : null;

export async function systemCallAudio(id: string) {
  return iosCalls?.waitForAudio?.(id) ?? null;
}
const accountKey = "foundation.push.account";
const deviceKey = "foundation.push.install";
const queuePrefix = "foundation.push.event.";
const expiryPrefix = "foundation.push.expiry.";
const inviteDuration = 30_000;
const ids = new Map<string, { token: string; id: string }>();
const displayed = new Set<string>();
const expiry = new Map<string, ReturnType<typeof setTimeout>>();
let notifyListeners: (() => void) | undefined;

async function enqueue(event: CallEvent, expectedOwner?: string) {
  const account = await AsyncStorage.getItem(accountKey);
  if (!account || (expectedOwner && account !== expectedOwner)) return;
  await AsyncStorage.setItem(
    queuePrefix + Crypto.randomUUID(),
    JSON.stringify({ account, event }),
  );
  notifyListeners?.();
}

export async function resolveSystemAnswer(id: string, accepted: boolean) {
  return iosCalls?.resolveAnswer?.(id, accepted) ?? accepted;
}

export async function dismissIncoming(id: string) {
  const timer = expiry.get(id);
  if (timer) clearTimeout(timer);
  expiry.delete(id);
  if (iosCalls) await iosCalls.dismiss(id);
  if (Platform.OS === "android") {
    await Promise.all([
      AsyncStorage.removeItem(expiryPrefix + id),
      notifee.cancelNotification(id),
    ]);
  }
}

async function expireInvite(id: string, owner: string) {
  const raw = await AsyncStorage.getItem(expiryPrefix + id);
  if (!raw) return;
  const entry = JSON.parse(raw) as { owner: string; at: number };
  if (entry.owner !== owner || entry.at > Date.now()) return;
  await settleAndroidInvite(id, "miss", true, owner);
  await dismissIncoming(id);
}

export async function showIncoming(
  id: string,
  name: string,
  video: boolean,
  owner?: string,
  expiresAt?: number,
) {
  const remaining =
    expiresAt === undefined ? inviteDuration : expiresAt - Date.now();
  if (remaining <= 0 || !config.calls) return false;
  if (displayed.has(id)) return true;
  displayed.add(id);
  if (displayed.size > 200) displayed.delete(displayed.values().next().value!);
  try {
    if (Platform.OS === "ios") {
      const shown =
        (await iosCalls?.show(id, name, video, expiresAt ?? null)) ?? false;
      if (!shown) displayed.delete(id);
      return shown;
    }
    if (Platform.OS === "android") {
      const channelId = await notifee.createChannel({
        id: "calls",
        name: "Incoming calls",
        importance: AndroidImportance.HIGH,
        vibration: true,
      });
      await notifee.displayNotification({
        id,
        title: name,
        body: video ? "Incoming video call" : "Incoming audio call",
        data: { callId: id, ...(owner ? { owner } : {}) },
        android: {
          channelId,
          category: AndroidCategory.CALL,
          importance: AndroidImportance.HIGH,
          timeoutAfter: remaining,
          pressAction: { id: "show", launchActivity: "default" },
          fullScreenAction: { id: "show", launchActivity: "default" },
          actions: [
            { title: "Decline", pressAction: { id: "decline" } },
            {
              title: "Answer",
              pressAction: { id: "answer", launchActivity: "default" },
            },
          ],
        },
      });
      if (owner) {
        await AsyncStorage.setItem(
          expiryPrefix + id,
          JSON.stringify({ owner, at: Date.now() + remaining }),
        );
        expiry.set(
          id,
          setTimeout(() => {
            expiry.delete(id);
            void expireInvite(id, owner).catch(() => undefined);
          }, remaining),
        );
      }
      return true;
    }
  } catch {
    if (Platform.OS === "android")
      await dismissIncoming(id).catch(() => undefined);
  }
  displayed.delete(id);
  return false;
}

async function settleAndroidInvite(
  id: string,
  action: "decline" | "miss",
  background: boolean,
  expectedOwner?: string,
) {
  if (background) {
    try {
      const account = await AsyncStorage.getItem(accountKey);
      if (!account || (expectedOwner && account !== expectedOwner)) return;
      if (sessionClient.snapshot().status !== "ready")
        await sessionClient.restore();
      const session = sessionClient.snapshot();
      if (
        session.user?.id !== account ||
        (await AsyncStorage.getItem(accountKey)) !== account
      )
        return;
      await sessionClient.request(
        action === "decline" ? api.declineCall : api.missCall,
        {
          generation: session.generation,
          params: { id },
        },
      );
      return;
    } catch {
      // Retry the event when the authenticated app comes to the foreground.
    }
  }
  await enqueue({ id, action }, expectedOwner);
}

async function onNotificationEvent(
  { type, detail }: Event,
  background = false,
) {
  const id = detail.notification?.data?.callId;
  if (typeof id === "string" && config.calls) {
    const owner = detail.notification?.data?.owner;
    if (typeof owner !== "string") return;
    if (
      (type === EventType.PRESS || type === EventType.ACTION_PRESS) &&
      detail.pressAction?.id === "answer"
    ) {
      await enqueue({ id, action: "accept" }, owner);
      await dismissIncoming(id);
    }
    if (
      type === EventType.ACTION_PRESS &&
      detail.pressAction?.id === "decline"
    ) {
      await settleAndroidInvite(id, "decline", background, owner);
      await dismissIncoming(id);
    }
    if (type === EventType.PRESS && detail.pressAction?.id === "show")
      await enqueue({ id, action: "show" }, owner);
    return;
  }
  const route = detail.notification?.data?.route;
  const owner = detail.notification?.data?.owner;
  if (type === EventType.PRESS && typeof route === "string")
    await enqueue(
      { action: "route", id: route },
      typeof owner === "string" ? owner : undefined,
    );
}

async function handleMessage(
  message: FirebaseMessagingTypes.RemoteMessage,
  foreground: boolean,
) {
  const owner = await AsyncStorage.getItem(accountKey);
  if (!owner) return;
  const data = message.data ?? {};
  if (
    data.type === "call" &&
    typeof data.callId === "string" &&
    typeof data.callerName === "string"
  ) {
    if (!config.calls || displayed.has(data.callId)) return;
    if (sessionClient.snapshot().status !== "ready")
      await sessionClient.restore();
    const { user, generation } = sessionClient.snapshot();
    if (user?.id !== owner) return;
    const invite = await sessionClient
      .request(api.callStatus, { generation, params: { id: data.callId } })
      .catch(() => undefined);
    if (
      invite?.status === "RINGING" &&
      invite.createdById !== owner &&
      (await AsyncStorage.getItem(accountKey)) === owner
    )
      await showIncoming(
        invite.id,
        invite.caller?.name ?? data.callerName,
        invite.isVideo,
        owner,
        invite.ringExpiresAt,
      );
    return;
  }
  if (data.type === "call_end" && typeof data.callId === "string") {
    await dismissIncoming(data.callId);
    return;
  }
  if (!foreground || (!message.notification && !data.title)) return;
  const channelId =
    Platform.OS === "android"
      ? await notifee.createChannel({
          id: "updates",
          name: "Updates",
          importance: AndroidImportance.HIGH,
        })
      : undefined;
  await notifee.displayNotification({
    title: message.notification?.title ?? String(data.title ?? config.appName),
    body: message.notification?.body ?? String(data.body ?? ""),
    data:
      typeof data.route === "string" ? { route: data.route, owner } : undefined,
    android: channelId
      ? { channelId, pressAction: { id: "open", launchActivity: "default" } }
      : undefined,
    ios: {
      foregroundPresentationOptions: {
        banner: true,
        list: true,
        sound: true,
        badge: false,
      },
    },
  });
}

export async function keepAndroidCallActive(video: boolean) {
  if (Platform.OS !== "android") return;
  const channelId = await notifee.createChannel({
    id: "active-calls",
    name: "Active calls",
    importance: AndroidImportance.LOW,
  });
  const serviceTypes = [
    AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_MICROPHONE,
  ];
  if (video)
    serviceTypes.push(
      AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_CAMERA,
    );
  await notifee.displayNotification({
    id: "foundation.active-call",
    title: video ? "Video call in progress" : "Audio call in progress",
    android: {
      channelId,
      category: AndroidCategory.CALL,
      ongoing: true,
      asForegroundService: true,
      foregroundServiceTypes: serviceTypes,
      pressAction: { id: "resume-call", launchActivity: "default" },
    },
  });
}

export async function stopAndroidCallService() {
  if (Platform.OS === "android") await notifee.stopForegroundService();
}

export function registerPushHandlers() {
  if (Platform.OS === "android" && config.calls) {
    notifee.registerForegroundService(() => new Promise<void>(() => {}));
  }
  notifee.onBackgroundEvent((event) => onNotificationEvent(event, true));
  if (!config.firebase) return;
  setBackgroundMessageHandler(getMessaging(), (message) =>
    handleMessage(message, false),
  );
}

async function registration(
  client: SessionClient,
  generation: number,
  token: string,
  kind: "FCM" | "APNS_VOIP",
) {
  const key = generation + ":" + kind;
  const former = ids.get(key);
  if (former?.token === token) return;
  let deviceIdentifier = await AsyncStorage.getItem(deviceKey);
  if (!deviceIdentifier) {
    deviceIdentifier = Crypto.randomUUID();
    await AsyncStorage.setItem(deviceKey, deviceIdentifier);
  }
  const saved = await client.request(api.registerPush, {
    generation,
    body: {
      token,
      deviceType: Platform.OS === "ios" ? "IOS" : "ANDROID",
      pushType: kind,
      ...(kind === "APNS_VOIP" ? { pollsCallStatus: true } : {}),
      ...(kind === "FCM"
        ? {
            deviceIdentifier,
            deviceName:
              config.appName +
              (Platform.OS === "ios" ? " on iOS" : " on Android"),
          }
        : {}),
    },
  });
  ids.set(key, { token, id: saved.id });
  if (former && former.id !== saved.id)
    await client.request(api.removePush, {
      generation,
      params: { id: former.id },
    });
}

export async function unregisterPush(
  client: SessionClient,
  generation: number,
) {
  // Start remote cleanup while the old session is still available. Keep logout
  // responsive when the network is unavailable.
  const records = [...ids.entries()].filter(([key]) =>
    key.startsWith(generation + ":"),
  );
  records.forEach(([key]) => ids.delete(key));
  const remote = (async () => {
    const known = new Set(records.map(([, value]) => value.id));
    if (records.length < 2) {
      const tokens = await Promise.allSettled([
        config.firebase ? getToken(getMessaging()) : Promise.resolve(null),
        iosCalls?.token() ?? Promise.resolve(null),
      ]);
      if (
        tokens.some((result) => result.status === "fulfilled" && result.value)
      ) {
        const registered = await client.request(api.pushTokens, { generation });
        for (const entry of registered) {
          const result = tokens[entry.pushType === "APNS_VOIP" ? 1 : 0];
          if (result?.status === "fulfilled" && result.value === entry.token)
            known.add(entry.id);
        }
      }
    }
    await Promise.allSettled(
      [...known].map((id) =>
        client.request(api.removePush, { generation, params: { id } }),
      ),
    );
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    remote.catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 2000);
    }),
  ]);
  if (timer) clearTimeout(timer);
}

export function usePush(
  onRoute: (route: string) => void,
  onCall: (action: CallAction) => Promise<void>,
  navigationReady: boolean,
) {
  const { client, generation, user } = useSession();
  const owner = user?.id;
  const callbacks = useRef({ onRoute, onCall });
  callbacks.current = { onRoute, onCall };
  const ready = useRef(navigationReady);
  ready.current = navigationReady;

  useEffect(() => {
    let alive = true;
    let draining = false;
    let again = false;
    const run = async () => {
      if (!owner || !alive || !ready.current) return;
      if (Platform.OS === "android" && AppState.currentState !== "active")
        return;
      if (draining) {
        again = true;
        return;
      }
      draining = true;
      try {
        const allKeys = await AsyncStorage.getAllKeys();
        const keys = allKeys.filter((key) => key.startsWith(queuePrefix));
        const stored = keys.length ? await AsyncStorage.multiGet(keys) : [];
        const native = (await iosCalls?.drain()) ?? [];
        for (const [key, raw] of stored) {
          if (!alive) break;
          try {
            if (!raw) continue;
            const item = JSON.parse(raw) as {
              account: string;
              event: CallEvent;
            };
            if (item.account !== owner) continue;
            if (item.event.action === "route")
              callbacks.current.onRoute(item.event.id);
            else await callbacks.current.onCall(item.event);
          } catch {
            // A stale event must not block later actions.
          } finally {
            await AsyncStorage.removeItem(key);
          }
        }
        for (const event of native) {
          if (alive)
            await callbacks.current
              .onCall({ ...event, system: true })
              .catch(() => undefined);
        }
        for (const key of allKeys) {
          if (!alive) break;
          if (key.startsWith(expiryPrefix))
            await expireInvite(key.slice(expiryPrefix.length), owner);
        }
      } catch {
        // Delivery is best effort. The next foreground poll checks server state.
      } finally {
        draining = false;
        if (again) {
          again = false;
          void run();
        }
      }
    };
    notifyListeners = () => void run();
    const secureRegistration = (token: string, kind: "FCM" | "APNS_VOIP") => {
      if (alive && owner)
        void registration(client, generation, token, kind).catch(
          () => undefined,
        );
    };
    let voipPoll: ReturnType<typeof setTimeout> | undefined;
    let checkingVoip = false;
    const reconcileVoip = async () => {
      if (!alive || !owner || !iosCalls?.ringing || checkingVoip) return;
      clearTimeout(voipPoll);
      checkingVoip = true;
      let ringing: string[] = [];
      try {
        ringing = await iosCalls.ringing();
        await Promise.all(
          ringing.map(async (id) => {
            try {
              const call = await client.request(api.callStatus, {
                generation,
                params: { id },
              });
              if (alive && call.status !== "RINGING") await dismissIncoming(id);
            } catch (error) {
              if (
                alive &&
                error instanceof ApiError &&
                [401, 403, 404].includes(error.status)
              )
                await dismissIncoming(id);
            }
          }),
        );
      } finally {
        checkingVoip = false;
        if (alive && ringing.length)
          voipPoll = setTimeout(syncVoipStatus, 1500);
      }
    };
    const syncVoipStatus = () => void reconcileVoip().catch(() => undefined);
    const syncVoip = () => {
      syncVoipStatus();
      void iosCalls
        ?.token()
        .then((token) => {
          if (token) secureRegistration(token, "APNS_VOIP");
        })
        .catch(() => undefined);
      void run();
    };
    const nativeListener = iosCalls?.addListener("onChange", syncVoip);
    const foreground = notifee.onForegroundEvent((event) => {
      void onNotificationEvent(event).catch(() => undefined);
    });
    const resume = AppState.addEventListener("change", (status) => {
      if (status === "active") syncVoip();
    });
    const stop: Array<() => void> = [];
    if (owner) {
      void AsyncStorage.setItem(accountKey, owner)
        .then(async () => {
          if (!alive) return;
          syncVoip();
          const opened = await notifee.getInitialNotification();
          if (opened && alive)
            await onNotificationEvent({
              type: EventType.PRESS,
              detail: opened,
            });
          if (!config.firebase || !alive) return;
          const messaging = getMessaging();
          const route = (
            message: FirebaseMessagingTypes.RemoteMessage | null,
          ) => {
            if (alive && typeof message?.data?.route === "string")
              void enqueue(
                { action: "route", id: message.data.route },
                owner,
              ).catch(() => undefined);
          };
          stop.push(
            onMessage(messaging, (message) => handleMessage(message, true)),
            onTokenRefresh(messaging, (token) =>
              secureRegistration(token, "FCM"),
            ),
            onNotificationOpenedApp(messaging, route),
          );
          void getInitialNotification(messaging)
            .then(route)
            .catch(() => undefined);
          if (Platform.OS === "ios") {
            await requestPermission(messaging);
            if (!messaging.isDeviceRegisteredForRemoteMessages)
              await registerDeviceForRemoteMessages(messaging);
          } else await notifee.requestPermission();
          if (alive) secureRegistration(await getToken(messaging), "FCM");
        })
        .catch(() => undefined);
    } else {
      displayed.clear();
      void AsyncStorage.removeItem(accountKey).catch(() => undefined);
    }
    return () => {
      alive = false;
      notifyListeners = undefined;
      clearTimeout(voipPoll);
      nativeListener?.remove();
      foreground();
      resume.remove();
      stop.forEach((unsubscribe) => unsubscribe());
      if (owner) {
        displayed.clear();
        expiry.forEach(clearTimeout);
        expiry.clear();
        void iosCalls?.reset().catch(() => undefined);
        void notifee.cancelAllNotifications().catch(() => undefined);
      }
    };
  }, [client, generation, owner]);
  useEffect(() => {
    if (navigationReady) notifyListeners?.();
  }, [navigationReady]);
}

export function presentCall(call: Call) {
  return showIncoming(
    call.id,
    call.caller?.name ?? "Incoming call",
    call.isVideo,
    undefined,
    call.ringExpiresAt,
  );
}
