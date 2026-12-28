import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import PubNub from "pubnub";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  View,
} from "react-native";
import { message, type ChatConfig, type Message } from "../api/models";
import { api } from "../api/operations";
import { config } from "../config";
import type { AppNavigation } from "../navigation/types";
import { ApiError } from "../session/client";
import { useSession } from "../session/provider";
import { useAccountQuery } from "../session/query";
import { Button, Copy, Failure, Field, Loading } from "../ui/components";
import { useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";
import { beginCall } from "./calls";

const pageSize = 50;

export function mergeMessages(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    byId.set(item.id, {
      ...item,
      isRead: item.isRead || (byId.get(item.id)?.isRead ?? false),
    });
  }
  return [...byId.values()].sort(
    (a, b) =>
      Date.parse(a.timestamp) - Date.parse(b.timestamp) ||
      a.id.localeCompare(b.id),
  );
}

export function ChatScreen() {
  const { client, generation, user } = useSession();
  const { data: settings } = useAccountQuery(api.chatConfig);
  const room = useAccountQuery(api.defaultRoom);
  const history = useQuery({
    queryKey: ["account", generation, "messages", room.data?.id],
    enabled: Boolean(room.data?.id && user),
    queryFn: () =>
      client.request(api.messages, {
        generation,
        params: { id: room.data!.id },
        query: { limit: pageSize },
      }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (room.isError || history.isError)
    return (
      <Failure
        error={room.error ?? history.error}
        retry={() => {
          if (room.isError) void room.refetch();
          else void history.refetch();
        }}
      />
    );
  if (!user || !room.data || !history.data)
    return <Loading label="Loading conversation…" />;
  return (
    <Conversation
      key={room.data.id}
      roomId={room.data.id}
      participant={
        room.data.participants.find((person) => person.id !== user.id)?.id
      }
      initial={history.data}
      settings={settings}
    />
  );
}

function Conversation({
  roomId,
  participant,
  initial,
  settings,
}: {
  roomId: string;
  participant?: string;
  initial: Message[];
  settings?: ChatConfig;
}) {
  const nav = useNavigation<AppNavigation>();
  const focused = useIsFocused();
  const { client, generation, user } = useSession();
  const theme = useTheme();
  const calls = useAccountQuery(api.callConfig, {}, config.calls);
  const send = useAction();
  const call = useAction();
  const [list, setList] = useState(initial);
  const entries = useRef(initial);
  const httpCursor = useRef(initial.at(-1));
  const pendingSend = useRef<
    { content: string; requestId: string } | undefined
  >(undefined);
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  const listRef = useRef<FlatList<Message>>(null);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const userId = user?.id;
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => listener.remove();
  }, []);

  function append(values: Message[]) {
    const before = entries.current;
    entries.current = mergeMessages(before, values);
    setList(entries.current);
    return entries.current.length > before.length;
  }

  useEffect(() => {
    if (!foreground || !focused || !userId) return;
    let active = true;
    let inFlight = false;
    let realtime: PubNub | undefined;
    const read = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        for (let page = 0; active && page < 10; page++) {
          const previous = httpCursor.current;
          const batch = await client.request(api.messages, {
            generation,
            params: { id: roomId },
            query: {
              limit: pageSize,
              after: previous?.timestamp,
              afterId: previous?.id,
            },
          });
          if (!active) return;
          const latest = batch.at(-1);
          if (latest) httpCursor.current = latest;
          if (batch.length) append(batch);
          if (
            !previous ||
            batch.length < pageSize ||
            latest?.id === previous.id
          )
            break;
        }
        const unread = entries.current.filter(
          (item) => item.senderId === userId && !item.isRead,
        );
        for (let offset = 0; active && offset < unread.length; offset += 100) {
          const updates = await client.request(api.messages, {
            generation,
            params: { id: roomId },
            query: {
              readIds: unread
                .slice(offset, offset + 100)
                .map((item) => item.id)
                .join(","),
            },
          });
          if (active && updates.length) append(updates);
        }
      } catch {
        // Preserve the last successful history and try on the next poll.
      } finally {
        inFlight = false;
      }
    };
    const interval = setInterval(
      () => void read(),
      settings?.pollIntervalMs ?? 5000,
    );
    void read();
    if (settings?.provider === "pubnub" && settings.pubnub) {
      try {
        const { subscribeKey, uuid, authKey, origin } = settings.pubnub;
        // The API uses an absolute URL. The SDK supplies its own HTTPS scheme.
        const host = origin
          ? new URL(origin.includes("://") ? origin : "https://" + origin).host
          : undefined;
        realtime = new PubNub({
          subscribeKey,
          userId: uuid,
          ...(host ? { origin: host } : {}),
        });
        realtime.setToken(authKey);
        realtime.addListener({
          message: (event) => {
            if (!active || event.channel !== "room." + roomId) return;
            const candidate = message.safeParse(event.message);
            if (
              candidate.success &&
              append([candidate.data]) &&
              candidate.data.senderId !== userId
            ) {
              void client
                .request(api.readMessages, {
                  generation,
                  params: { id: roomId },
                })
                .catch(() => undefined);
            }
          },
          status: (event) => {
            if (
              event.category === "PNConnectedCategory" ||
              event.category === "PNReconnectedCategory"
            ) {
              void read();
            }
          },
        });
        realtime.subscribe({ channels: ["room." + roomId] });
      } catch {
        // HTTP polling is already active.
      }
    }
    return () => {
      active = false;
      clearInterval(interval);
      realtime?.destroy();
    };
  }, [client, focused, foreground, generation, roomId, settings, userId]);

  function updateDraft(text: string) {
    draftRef.current = text;
    setDraft(text);
  }

  const startCall = (video: boolean) =>
    void call.run(async () => {
      if (!participant)
        throw new ApiError(
          "There is no other participant in this conversation.",
          0,
        );
      try {
        nav.navigate("Call", {
          call: await beginCall(client, generation, participant, video),
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === "CALL_PERMISSION") {
          Alert.alert("Allow call permissions", error.message, [
            { text: "Cancel", style: "cancel" },
            {
              text: "Open settings",
              onPress: () => void Linking.openSettings(),
            },
          ]);
        } else throw error;
      }
    });
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {calls.data?.enabled &&
        (calls.data.supportsAudio || calls.data.supportsVideo) && (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              padding: 8,
              gap: 8,
            }}
          >
            {calls.data.supportsAudio && (
              <Button
                kind="secondary"
                label="Audio call"
                disabled={call.busy}
                onPress={() => startCall(false)}
              />
            )}
            {calls.data.supportsVideo && (
              <Button
                kind="secondary"
                label="Video call"
                disabled={call.busy}
                onPress={() => startCall(true)}
              />
            )}
          </View>
        )}
      {call.error !== undefined && <Failure error={call.error} />}
      <FlatList
        ref={listRef}
        data={list}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        onContentSizeChange={() => {
          if (list.length) listRef.current?.scrollToEnd({ animated: false });
        }}
        ListEmptyComponent={
          <Copy tone="muted">
            No messages yet. Send a message to start the conversation.
          </Copy>
        }
        renderItem={({ item }) => {
          const own = item.senderId === userId;
          return (
            <View
              style={{
                alignSelf: own ? "flex-end" : "flex-start",
                maxWidth: "75%",
                borderRadius: 16,
                backgroundColor: own ? theme.accent : theme.surface,
                padding: 12,
                gap: 4,
              }}
            >
              <Copy>{item.content}</Copy>
              <Copy size="small" tone="muted">
                {new Date(item.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {own && item.isRead ? " · Read" : ""}
              </Copy>
            </View>
          );
        }}
      />
      {send.error !== undefined && <Failure error={send.error} />}
      <View style={{ padding: 12, gap: 8, backgroundColor: theme.surface }}>
        <Field
          label="Message"
          value={draft}
          onChangeText={updateDraft}
          multiline
          maxLength={5000}
          style={{ minHeight: 48, maxHeight: 120 }}
        />
        <View
          style={{
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: 8,
          }}
        >
          <Button
            label="Send"
            busy={send.busy}
            disabled={!draft.trim()}
            onPress={() =>
              void send.run(async () => {
                const content = draftRef.current.trim();
                if (!content) return;
                const requestId =
                  pendingSend.current?.content === content
                    ? pendingSend.current.requestId
                    : Crypto.randomUUID();
                pendingSend.current = { content, requestId };
                updateDraft("");
                try {
                  const result = await client.request(api.sendMessage, {
                    generation,
                    params: { id: roomId },
                    body: { content, requestId },
                  });
                  pendingSend.current = undefined;
                  append([result]);
                } catch (error) {
                  if (
                    error instanceof ApiError &&
                    [400, 403, 404, 409, 422].includes(error.status)
                  )
                    pendingSend.current = undefined;
                  if (!draftRef.current) updateDraft(content);
                  throw error;
                }
              })
            }
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
