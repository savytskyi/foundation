import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { AppState, Switch, View } from "react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
import { api } from "../api/operations";
import { consent, type Consent } from "../api/models";
import { applyAnalytics } from "../native/analytics";
import { useSession } from "../session/provider";
import { Card, Copy, Failure, Page } from "../ui/components";
import { useTheme } from "../ui/theme";

const defaults: Consent = { analytics: false, marketing: false };
const choiceSchema = z.object({ choice: consent, pending: z.boolean() });
const fields = {
  utm_source: "UtmSource",
  utm_medium: "UtmMedium",
  utm_campaign: "UtmCampaign",
  utm_content: "UtmContent",
  utm_term: "UtmTerm",
  gclid: "Gclid",
  fbclid: "Fbclid",
  msclkid: "Msclkid",
};
type Campaign = Record<string, string>;
const campaignFields = new Set(
  Object.values(fields).flatMap((field) => [
    "initial" + field,
    "latest" + field,
    field[0]!.toLowerCase() + field.slice(1),
  ]),
);

function consentedCampaign(value: Campaign, choice: Consent): Campaign {
  const allowed = Object.fromEntries(
    Object.entries(value).filter(([field]) => {
      if (campaignFields.has(field)) {
        return /utm/i.test(field)
          ? choice.analytics || choice.marketing
          : choice.marketing;
      }
      return (
        choice.marketing &&
        ["appsflyerId", "appsflyerMediaSource", "appsflyerCampaign"].includes(
          field,
        )
      );
    }),
  );
  if (Object.keys(allowed).length && value.sessionId)
    allowed.sessionId = value.sessionId;
  return allowed;
}

type PrivacyState = {
  choice: Consent;
  ready: boolean;
  save: (value: Consent) => Promise<void>;
  capture: (url: string) => void;
  authFields: (allowConsent: boolean) => {
    consent?: Consent;
    attribution?: Campaign;
  };
  billingFields: () => { attribution?: Campaign };
};
const PrivacyContext = createContext<PrivacyState>({
  choice: defaults,
  ready: false,
  save: async () => undefined,
  capture: () => undefined,
  authFields: () => ({}),
  billingFields: () => ({}),
});

function valueOf(raw: unknown) {
  return typeof raw === "string" && raw.length <= 256 && !/[\r\n@]/.test(raw)
    ? raw.trim()
    : "";
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const { client, generation, status, user } = useSession();
  const owner = user?.id;
  const key = "foundation.privacy." + (owner ?? "visitor");
  const campaignKey = key + ".attribution";
  const [record, setRecord] = useState<{
    key: string;
    choice: Consent;
    pending: boolean;
  }>();
  const current = useRef(record);
  const campaign = useRef<Campaign>({});
  const visitorLink = useRef<URLSearchParams | undefined>(undefined);
  const scope = useRef(key);
  const previousOwner = useRef(owner);
  const queued = useRef(Promise.resolve());
  const choice = record?.key === key ? record.choice : defaults;
  const ready = record?.key === key && status === "ready";
  scope.current = key;

  function persistCampaign(value: Campaign) {
    campaign.current = value;
    void AsyncStorage.setItem(campaignKey, JSON.stringify(value)).catch(
      () => undefined,
    );
  }

  function addCampaign(params: URLSearchParams, consentChoice: Consent) {
    if (!consentChoice.analytics && !consentChoice.marketing) return;
    const value = { ...campaign.current };
    for (const [source, target] of Object.entries(fields)) {
      if (!consentChoice.marketing && !source.startsWith("utm_")) continue;
      const incoming = valueOf(params.get(source));
      const latest = valueOf(params.get("latest_" + source)) || incoming;
      const plain = target[0]!.toLowerCase() + target.slice(1);
      if (incoming && !value["initial" + target])
        value["initial" + target] = incoming;
      if (latest) {
        value["latest" + target] = latest;
        value[plain] = latest;
      }
    }
    if (Object.keys(value).length) {
      value.sessionId ??= Crypto.randomUUID();
      persistCampaign(value);
    }
  }

  const capture = (url: string) => {
    try {
      const incoming = new URL(url).searchParams;
      const safe = new URLSearchParams();
      for (const field of Object.keys(fields)) {
        for (const name of [field, "latest_" + field]) {
          const value = valueOf(incoming.get(name));
          if (value) safe.set(name, value);
        }
      }
      if (!safe.toString()) return;
      visitorLink.current = safe;
      if (ready) addCampaign(safe, choice);
      if (ready && owner && current.current)
        void sync(current.current).catch(() => undefined);
    } catch {
      /* Invalid links do not supply attribution. */
    }
  };

  function update(next: NonNullable<typeof record>) {
    current.current = next;
    setRecord(next);
  }

  const sync = useCallback(
    (next: { key: string; choice: Consent; pending: boolean }) => {
      const task = queued.current.then(async () => {
        if (scope.current !== next.key || current.current !== next || !owner)
          return;
        if (next.pending) {
          await client.request(api.updateConsent, {
            generation,
            body: next.choice,
          });
          if (current.current !== next || scope.current !== next.key) return;
          const synced = { ...next, pending: false };
          await AsyncStorage.setItem(next.key, JSON.stringify(synced));
          if (current.current === next && scope.current === next.key)
            update(synced);
        }
        if (
          Object.keys(campaign.current).length &&
          scope.current === next.key
        ) {
          await client.request(api.attribution, {
            generation,
            body: { attribution: campaign.current },
          });
        }
      });
      queued.current = task.catch(() => undefined);
      return task;
    },
    [client, generation, owner],
  );

  useEffect(() => {
    if (status !== "ready") return;
    let active = true;
    campaign.current = {};
    if (previousOwner.current && previousOwner.current !== owner)
      visitorLink.current = undefined;
    previousOwner.current = owner;
    void Promise.all([
      AsyncStorage.getItem(key),
      AsyncStorage.getItem(campaignKey),
    ])
      .then(([stored, attribution]) => {
        if (!active) return;
        const cache = choiceSchema.safeParse(
          stored ? JSON.parse(stored) : null,
        );
        const cachedCampaign = z
          .record(z.string(), z.string())
          .safeParse(attribution ? JSON.parse(attribution) : null);
        const visitorChoice =
          current.current?.key.endsWith(".visitor") && current.current.pending
            ? current.current.choice
            : undefined;
        const serverConsent = client.snapshot().user?.consent;
        const initial =
          cache.success && (cache.data.pending || !owner)
            ? cache.data
            : {
                choice:
                  serverConsent ??
                  (owner ? visitorChoice : undefined) ??
                  defaults,
                pending: Boolean(owner && !serverConsent && visitorChoice),
              };
        const filtered = consentedCampaign(
          cachedCampaign.data ?? {},
          initial.choice,
        );
        if (cachedCampaign.success || Object.keys(filtered).length)
          persistCampaign(filtered);
        if (visitorLink.current)
          addCampaign(visitorLink.current, initial.choice);
        if (owner && visitorChoice) {
          void AsyncStorage.multiRemove([
            "foundation.privacy.visitor",
            "foundation.privacy.visitor.attribution",
          ]).catch(() => undefined);
        }
        const next = { key, ...initial };
        update(next);
        void sync(next).catch(() => undefined);
      })
      .catch(() => {
        if (active) update({ key, choice: defaults, pending: false });
      });
    return () => {
      active = false;
    };
    // Read the latest server consent when the account scope changes.
  }, [key, campaignKey, owner, status, sync, client]);

  useEffect(() => {
    if (!ready) {
      void applyAnalytics(defaults, undefined, () => undefined);
      return;
    }
    void applyAnalytics(choice, owner, (data) => {
      if (scope.current !== key || !current.current?.choice.marketing) return;
      const value = { ...campaign.current };
      for (const [input, output] of [
        ["appsflyerId", "appsflyerId"],
        ["media_source", "appsflyerMediaSource"],
        ["campaign", "appsflyerCampaign"],
      ]) {
        if (!input || !output) continue;
        const text = valueOf(data[input]);
        if (text) value[output] = text;
      }
      if (!Object.keys(value).length) return;
      persistCampaign(value);
      if (current.current) void sync(current.current).catch(() => undefined);
    });
  }, [ready, choice, owner, key, sync]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && current.current?.key === key)
        void sync(current.current).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [key, sync]);

  const context = useMemo<PrivacyState>(
    () => ({
      choice,
      ready,
      capture,
      async save(value) {
        const next = { key, choice: value, pending: true };
        update(next);
        persistCampaign(consentedCampaign(campaign.current, value));
        if (!value.analytics && !value.marketing)
          visitorLink.current = undefined;
        if (visitorLink.current) addCampaign(visitorLink.current, value);
        await AsyncStorage.setItem(key, JSON.stringify(next));
        await sync(next);
      },
      authFields(allowConsent) {
        return {
          ...(allowConsent && ready && !owner && record?.pending
            ? { consent: choice }
            : {}),
          ...(ready && !owner && Object.keys(campaign.current).length
            ? { attribution: { ...campaign.current } }
            : {}),
        };
      },
      billingFields() {
        return ready && owner && Object.keys(campaign.current).length
          ? { attribution: { ...campaign.current } }
          : {};
      },
    }),
    [choice, ready, key, owner, record, sync],
  );
  return (
    <PrivacyContext.Provider value={context}>
      {children}
    </PrivacyContext.Provider>
  );
}

export const usePrivacy = () => useContext(PrivacyContext);

export function PrivacyScreen() {
  const { ready, choice, save } = usePrivacy();
  const theme = useTheme();
  const [feedback, setFeedback] = useState<"saved" | "pending">();
  return (
    <Page form>
      <Copy size="title">Privacy choices</Copy>
      <Copy tone="muted">
        Choose which optional information you want to share. You can update
        these settings at any time.
      </Copy>
      <Card>
        {(
          [
            [
              "analytics",
              "Analytics",
              "Help improve the app by sharing information about how you use it.",
            ],
            [
              "marketing",
              "Marketing",
              "Allow campaign measurement and marketing attribution.",
            ],
          ] as const
        ).map(([field, label, detail]) => (
          <View
            key={field}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 52,
            }}
          >
            <View style={{ flex: 1 }}>
              <Copy>{label}</Copy>
              <Copy size="small" tone="muted">
                {detail}
              </Copy>
            </View>
            <Switch
              accessibilityLabel={label}
              disabled={!ready}
              value={choice[field]}
              trackColor={{ true: theme.primary }}
              onValueChange={(value) => {
                void save({ ...choice, [field]: value }).then(
                  () => setFeedback("saved"),
                  () => setFeedback("pending"),
                );
              }}
            />
          </View>
        ))}
      </Card>
      {feedback === "saved" && (
        <Copy tone="success">Privacy choices saved.</Copy>
      )}
      {feedback === "pending" && (
        <Failure error="Your choices are active on this device. Could not synchronize them yet." />
      )}
    </Page>
  );
}
