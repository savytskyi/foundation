import { useNavigation, useRoute } from "@react-navigation/native";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import PagerView from "react-native-pager-view";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "../api/operations";
import { config } from "../config";
import { Avatar, SettingsScreen, useLogout } from "../features/account";
import { ActionsScreen, HomeScreen } from "../features/home";
import { useSession } from "../session/provider";
import { Button, Copy, Failure, Row } from "../ui/components";
import { layout, useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";
import type { AppNavigation } from "./types";

type Tab = "Home" | "Actions" | "Settings";
const tabs: Tab[] = config.actions
  ? ["Home", "Actions", "Settings"]
  : ["Home", "Settings"];
const mainEntries = [
  ["Home", "Home", "H"],
  ["Actions", "Actions", "A"],
  ["Settings", "Settings", "S"],
  ["Profile", "Profile", "P"],
  ["Chat", "Chat", "C"],
  ["Subscriptions", "Subscriptions", "B"],
  ["Store", "Store", "T"],
] as const;
const FrameContext = createContext<{
  compact: boolean;
  toggle: () => void;
}>({ compact: false, toggle: () => undefined });

export function FrameProvider({ children }: { children: ReactNode }) {
  const [compact, setCompact] = useState(false);
  return (
    <FrameContext.Provider
      value={{ compact, toggle: () => setCompact((value) => !value) }}
    >
      {children}
    </FrameContext.Provider>
  );
}

function Sidebar({
  compact,
  select,
  active,
}: {
  compact?: boolean;
  select: () => void;
  active: string;
}) {
  const { user } = useSession();
  const theme = useTheme();
  const nav = useNavigation<AppNavigation>();
  const logout = useLogout();
  return (
    <ScrollView contentContainerStyle={{ padding: compact ? 7 : 12, gap: 6 }}>
      {user && (
        <View
          style={{
            alignItems: compact ? "center" : "flex-start",
            gap: 6,
            paddingVertical: 8,
          }}
        >
          <Avatar person={user} size={compact ? 36 : 52} />
          {!compact && (
            <>
              <Copy>{user.name}</Copy>
              <Copy size="small" tone="muted">
                {user.email ?? user.phoneNumber}
              </Copy>
            </>
          )}
        </View>
      )}
      {mainEntries
        .filter(([route]) =>
          route === "Actions"
            ? config.actions
            : route === "Chat"
              ? config.chat
              : route === "Store" || route === "Subscriptions"
                ? config.billing
                : true,
        )
        .map(([route, label, initial]) =>
          compact ? (
            <Pressable
              key={route}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active === route }}
              style={{
                minHeight: 48,
                borderRadius: 8,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor:
                  active === route ? theme.accent : "transparent",
              }}
              onPress={() => {
                select();
                nav.navigate(route);
              }}
            >
              <Text
                style={{ color: theme.text, fontSize: 16, fontWeight: "700" }}
              >
                {initial}
              </Text>
            </Pressable>
          ) : (
            <Row
              key={route}
              title={label}
              selected={active === route}
              onPress={() => {
                select();
                nav.navigate(route);
              }}
            />
          ),
        )}
      {compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log out"
          onPress={logout.confirm}
          style={{
            minHeight: 48,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: theme.text, fontSize: 18 }}>↪</Text>
        </Pressable>
      ) : (
        <Button
          kind="secondary"
          label="Log out"
          busy={logout.busy}
          onPress={logout.confirm}
        />
      )}
      {logout.error !== undefined && <Failure error={logout.error} />}
    </ScrollView>
  );
}

function Banner() {
  const { client, generation, user } = useSession();
  const action = useAction();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [sent, setSent] = useState(false);
  if (!user?.email || user.emailVerified) return null;
  return (
    <View
      style={{
        padding: 10,
        paddingHorizontal: 16,
        backgroundColor: theme.accent,
        gap: 6,
      }}
    >
      <View
        style={{
          flexDirection: width >= 980 ? "row" : "column",
          alignItems: width >= 980 ? "center" : "flex-start",
          gap: 8,
        }}
      >
        <Copy size="small">
          {sent
            ? "Verification email sent."
            : "Verify your email address to keep your account up to date."}
        </Copy>
        <Button
          kind="text"
          label="Resend email"
          busy={action.busy}
          onPress={() =>
            void action.run(async () => {
              await client.request(api.resendEmail, { generation });
              setSent(true);
            })
          }
        />
      </View>
      {action.error !== undefined && <Failure error={action.error} />}
    </View>
  );
}

export function Frame({
  title,
  account,
  tab,
  children,
}: {
  title: string;
  account?: boolean;
  tab?: Tab;
  children: ReactNode;
}) {
  const theme = useTheme();
  const route = useRoute();
  const nav = useNavigation<AppNavigation>();
  const { width } = useWindowDimensions();
  const { compact, toggle } = useContext(FrameContext);
  const [drawer, setDrawer] = useState(false);
  const wide = account && width >= layout.tablet;
  const drawerGesture = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        gesture.x0 < 25 &&
        gesture.dx > 18 &&
        gesture.dx > Math.abs(gesture.dy) * 2,
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx > 45) setDrawer(true);
      },
    }),
  ).current;
  function goBack() {
    if (nav.canGoBack()) nav.goBack();
    else if (account) nav.navigate("Home");
    else nav.navigate("Welcome");
  }
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background }}
      edges={["top", "bottom", "left", "right"]}
    >
      <View
        style={{ flexDirection: "row", flex: 1 }}
        {...(account && !wide ? drawerGesture.panHandlers : {})}
      >
        {wide && (
          <View
            style={{
              width: compact ? 66 : 224,
              backgroundColor: theme.surface,
              borderRightWidth: 1,
              borderColor: theme.border,
            }}
          >
            <Button
              label={compact ? "›" : "Collapse menu"}
              accessibilityLabel={compact ? "Expand menu" : "Collapse menu"}
              kind="text"
              onPress={toggle}
            />
            <Sidebar
              compact={compact}
              select={() => undefined}
              active={tab ?? route.name}
            />
          </View>
        )}
        <View style={{ flex: 1 }}>
          {route.name !== "Welcome" && (
            <View
              style={{
                minHeight: 54,
                flexDirection: "row",
                gap: 8,
                alignItems: "center",
                paddingHorizontal: 12,
                backgroundColor: theme.surface,
                borderBottomWidth: 1,
                borderColor: theme.border,
              }}
            >
              {tab && account && !wide ? (
                <Button
                  label="Menu"
                  kind="text"
                  onPress={() => setDrawer(true)}
                />
              ) : !tab && route.name !== "Welcome" ? (
                <Button label="Back" kind="text" onPress={goBack} />
              ) : null}
              <View style={{ flex: 1 }}>
                <Copy size="headline">{title}</Copy>
              </View>
            </View>
          )}
          {account && <Banner key={route.key} />}
          {children}
        </View>
      </View>
      {drawer && !wide && (
        <Modal
          transparent
          animationType="none"
          onRequestClose={() => setDrawer(false)}
        >
          <View style={{ flex: 1, backgroundColor: theme.overlay }}>
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel="Dismiss menu"
              onPress={() => setDrawer(false)}
            />
            <SafeAreaView
              accessibilityViewIsModal
              style={{
                flex: 1,
                width: Math.min(width - 48, 340),
                backgroundColor: theme.surface,
              }}
            >
              <View
                style={{
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Copy size="headline">{config.appName}</Copy>
                </View>
                <Button
                  kind="text"
                  label="Close menu"
                  onPress={() => setDrawer(false)}
                />
              </View>
              <Sidebar
                select={() => setDrawer(false)}
                active={tab ?? route.name}
              />
            </SafeAreaView>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

function tabContent(tab: Tab) {
  switch (tab) {
    case "Home":
      return <HomeScreen />;
    case "Actions":
      return <ActionsScreen />;
    case "Settings":
      return <SettingsScreen />;
  }
}

export function TabsScreen({ entry }: { entry: Tab }) {
  const { width } = useWindowDimensions();
  const theme = useTheme();
  const nav = useNavigation<AppNavigation>();
  const visibleTabs =
    entry === "Actions" && !config.actions
      ? (["Home", "Actions", "Settings"] as Tab[])
      : tabs;
  const [index, setIndex] = useState(() => visibleTabs.indexOf(entry));
  const pager = useRef<PagerView>(null);

  useEffect(() => {
    const next = visibleTabs.indexOf(entry);
    setIndex(next);
    pager.current?.setPageWithoutAnimation(next);
  }, [entry]);

  const selected = visibleTabs[index] ?? entry;
  useEffect(() => {
    if (width >= layout.tablet && selected !== entry) nav.navigate(selected);
  }, [width, selected, entry, nav]);
  const wide = width >= layout.tablet;
  return (
    <Frame title={selected} account tab={selected}>
      {wide ? (
        tabContent(entry)
      ) : (
        <>
          <PagerView
            ref={pager}
            style={{ flex: 1 }}
            initialPage={index}
            onPageSelected={(event) => setIndex(event.nativeEvent.position)}
          >
            {visibleTabs.map((tab) => (
              <View
                key={tab}
                collapsable={false}
                style={{ flex: 1 }}
                accessibilityElementsHidden={tab !== selected}
                importantForAccessibility={
                  tab === selected ? "auto" : "no-hide-descendants"
                }
              >
                {tabContent(tab)}
              </View>
            ))}
          </PagerView>
          <View
            style={{
              flexDirection: "row",
              backgroundColor: theme.surface,
              borderTopWidth: 1,
              borderColor: theme.border,
            }}
          >
            {visibleTabs.map((tab, position) => (
              <Pressable
                key={tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: position === index }}
                onPress={() => pager.current?.setPage(position)}
                style={{
                  flex: 1,
                  minHeight: 50,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 6,
                  paddingVertical: 8,
                  backgroundColor:
                    position === index ? theme.accent : theme.surface,
                }}
              >
                <Text
                  style={{
                    color: position === index ? theme.primary : theme.muted,
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  {tab}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </Frame>
  );
}
