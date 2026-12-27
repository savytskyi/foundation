import { useNavigation } from "@react-navigation/native";
import { useState } from "react";
import { Alert, Switch, View } from "react-native";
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
  Field,
  Loading,
  Page,
  Row,
} from "../ui/components";
import { useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";

export function HomeScreen() {
  const { user } = useSession();
  const nav = useNavigation<AppNavigation>();
  return (
    <Page>
      <Copy size="title">
        {user?.name ? "Welcome, " + user.name : "Welcome"}
      </Copy>
      <Copy tone="muted">Your account and services in one place.</Copy>
      {config.chat && (
        <Card>
          <Row
            title="Chat"
            detail="Open your conversation"
            onPress={() => nav.navigate("Chat")}
          />
        </Card>
      )}
      {config.billing && (
        <>
          <Card>
            <Row
              title="Subscriptions"
              detail="View your plan and subscription options"
              onPress={() => nav.navigate("Subscriptions")}
            />
          </Card>
          <Card>
            <Row
              title="Store"
              detail="Browse products, credits and premium access"
              onPress={() => nav.navigate("Store")}
            />
          </Card>
        </>
      )}
    </Page>
  );
}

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
