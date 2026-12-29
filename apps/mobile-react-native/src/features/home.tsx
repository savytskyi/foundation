import { useNavigation } from "@react-navigation/native";
import { useState } from "react";
import {
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  View,
  useWindowDimensions,
} from "react-native";
import { api } from "../api/operations";
import { config } from "../config";
import type { AppNavigation } from "../navigation/types";
import { useSession } from "../session/provider";
import {
  Button,
  Card,
  Check,
  Copy,
  Dialog,
  Failure,
  FeaturePanel,
  Field,
  Loading,
  Page,
  Row,
} from "../ui/components";
import { Icon, type IconName } from "../ui/icon";
import { useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";

function HomeTile({
  title,
  detail,
  icon,
  onPress,
  warm,
}: {
  title: string;
  detail: string;
  icon: IconName;
  onPress: () => void;
  warm?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title + ", " + detail}
      onPress={onPress}
      style={({ pressed }) => [
        homeStyles.tile,
        {
          backgroundColor: warm ? theme.accentWarm : theme.surface,
          borderColor: theme.border,
          opacity: pressed ? 0.76 : 1,
        },
      ]}
    >
      <View style={homeStyles.tileTop}>
        <View
          style={[
            homeStyles.tileIcon,
            { backgroundColor: warm ? theme.surface : theme.accent },
          ]}
        >
          <Icon name={icon} color={theme.primary} />
        </View>
        <Icon name="arrow-forward-outline" color={theme.muted} size={17} />
      </View>
      <View style={{ gap: 4 }}>
        <Copy size="headline">{title}</Copy>
        <Copy tone="muted" size="small">
          {detail}
        </Copy>
      </View>
    </Pressable>
  );
}

export function HomeScreen() {
  const { user } = useSession();
  const nav = useNavigation<AppNavigation>();
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = width >= 390 && fontScale <= 1.25;

  return (
    <Page>
      <FeaturePanel style={homeStyles.hero}>
        <View
          style={[homeStyles.heroIcon, { backgroundColor: theme.highlight }]}
        >
          <Icon name="layers-outline" color={theme.onHighlight} size={24} />
        </View>
        <Copy size="title" tone="onFeature">
          {user?.name ? "Welcome, " + user.name : "Welcome"}
        </Copy>
        <Copy tone="featureMuted" size="small">
          Your account and services in one place.
        </Copy>
      </FeaturePanel>
      {config.chat && (
        <HomeTile
          title="Chat"
          detail="Open your conversation"
          icon="chatbubble-ellipses-outline"
          onPress={() => nav.navigate("Chat")}
        />
      )}
      {config.billing && (
        <View style={columns ? homeStyles.tileRow : homeStyles.tileStack}>
          <HomeTile
            title="Subscriptions"
            detail="View your plan and subscription options"
            icon="layers-outline"
            onPress={() => nav.navigate("Subscriptions")}
          />
          <HomeTile
            title="Store"
            detail="Browse products, credits and premium access"
            icon="bag-handle-outline"
            warm
            onPress={() => nav.navigate("Store")}
          />
        </View>
      )}
    </Page>
  );
}

const homeStyles = StyleSheet.create({
  hero: { paddingTop: 24, paddingBottom: 24, gap: 9 },
  heroIcon: {
    width: 45,
    height: 45,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  tile: {
    flex: 1,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  tileTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tileIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  tileRow: { flexDirection: "row", gap: 12 },
  tileStack: { gap: 12 },
});

export function ActionsScreen() {
  const { client, generation } = useSession();
  const nav = useNavigation<AppNavigation>();
  const action = useAction();
  const [notice, setNotice] = useState("");
  return (
    <Page>
      {config.actions && (
        <Card>
          <Copy tone="muted">Sample actions will appear here.</Copy>
        </Card>
      )}
      {__DEV__ && (
        <Card>
          <Copy size="headline">Development tools</Copy>
          <Button
            label="Send delayed test notification"
            busy={action.busy}
            onPress={() =>
              void action.run(async () => {
                setNotice("");
                const response = await client.request(api.debugPush, {
                  generation,
                  body: {
                    title: "Test notification",
                    body: "Open the Foundation Actions screen",
                    route: "/actions",
                  },
                });
                setNotice(response?.message ?? "Test notification scheduled.");
              })
            }
          />
          {notice && <Copy tone="success">{notice}</Copy>}
          {action.error !== undefined && <Failure error={action.error} />}
          <Button
            label="UI elements"
            kind="secondary"
            onPress={() => nav.navigate("Gallery")}
          />
        </Card>
      )}
    </Page>
  );
}

export function GalleryScreen() {
  const theme = useTheme();
  const [text, setText] = useState("");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [radio, setRadio] = useState("First");
  const [progress, setProgress] = useState(50);
  const [selection, setSelection] = useState("Option A");
  const [overlay, setOverlay] = useState<"dialog" | "sheet" | "select">();
  const [notice, setNotice] = useState("");
  const notify = () => setNotice("Sample action completed.");
  return (
    <Page>
      <Copy size="title">UI elements</Copy>
      <Card>
        <Copy size="headline">Typography and color</Copy>
        <Copy>Body text</Copy>
        <Copy size="small" tone="muted">
          Secondary text
        </Copy>
        <View style={{ flexDirection: "row", height: 24, gap: 8 }}>
          {[
            theme.primary,
            theme.accent,
            theme.success,
            theme.danger,
            theme.muted,
          ].map((color) => (
            <View
              key={color}
              style={{ backgroundColor: color, flex: 1, borderRadius: 4 }}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Copy size="headline">Buttons</Copy>
        <Button label="Primary" onPress={notify} />
        <Button label="Secondary" kind="secondary" onPress={notify} />
        <Button label="Text button" kind="text" onPress={notify} />
        <Button label="Disabled" disabled onPress={notify} />
        <Button label="Add" onPress={notify} />
        {notice && <Copy tone="success">{notice}</Copy>}
      </Card>
      <Card>
        <Copy size="headline">Inputs</Copy>
        <Field label="Text" value={text} onChangeText={setText} />
        <Field
          label="Password"
          password
          value={password}
          onChangeText={setPassword}
        />
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <Copy>Switch</Copy>
          <Switch
            accessibilityLabel="Sample switch"
            value={enabled}
            onValueChange={setEnabled}
          />
        </View>
        <Check label="Checkbox" checked={checked} onChange={setChecked} />
        {["First", "Second"].map((item) => (
          <Row
            key={item}
            title={item}
            selected={item === radio}
            onPress={() => setRadio(item)}
          />
        ))}
        <Row
          title="Select an option"
          detail={selection}
          onPress={() => setOverlay("select")}
        />
      </Card>
      <Card>
        <Copy size="headline">Progress and feedback</Copy>
        <Loading label="Loading sample" />
        <View
          accessible
          accessibilityLabel="Sample progress"
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: progress }}
          style={{ height: 6, backgroundColor: theme.border, borderRadius: 3 }}
        >
          <View
            style={{
              width: `${progress}%`,
              backgroundColor: theme.primary,
              height: 6,
              borderRadius: 3,
            }}
          />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            label="Decrease"
            kind="secondary"
            onPress={() => setProgress(Math.max(0, progress - 10))}
          />
          <Button
            label="Increase"
            kind="secondary"
            onPress={() => setProgress(Math.min(100, progress + 10))}
          />
        </View>
        <Button
          label="Show dialog"
          kind="secondary"
          onPress={() => setOverlay("dialog")}
        />
        <Button
          label="Show bottom sheet"
          kind="secondary"
          onPress={() => setOverlay("sheet")}
        />
        <Row
          title="Sample list item"
          detail="Message and secondary text"
          onPress={() => Alert.alert("List item selected")}
        />
      </Card>
      {overlay && (
        <Dialog
          title={
            overlay === "select"
              ? "Select an option"
              : overlay === "sheet"
                ? "Sample bottom sheet"
                : "Sample dialog"
          }
          bottom={overlay === "sheet"}
          close={() => setOverlay(undefined)}
        >
          {overlay === "select" ? (
            ["Option A", "Option B", "Option C"].map((item) => (
              <Row
                key={item}
                title={item}
                selected={item === selection}
                onPress={() => {
                  setSelection(item);
                  setOverlay(undefined);
                }}
              />
            ))
          ) : (
            <>
              <Copy>Choose OK to confirm the sample action.</Copy>
              <Button
                label="OK"
                onPress={() => {
                  setOverlay(undefined);
                  notify();
                }}
              />
            </>
          )}
          <Button
            label="Cancel"
            kind="secondary"
            onPress={() => setOverlay(undefined)}
          />
        </Dialog>
      )}
    </Page>
  );
}
