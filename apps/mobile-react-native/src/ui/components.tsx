import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ScrollViewProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorMessage } from "../session/client";
import { layout, useTheme } from "./theme";

export function Copy({
  children,
  tone = "normal",
  size = "body",
}: {
  children?: ReactNode;
  tone?: "normal" | "muted" | "danger" | "success";
  size?: "title" | "headline" | "body" | "small";
}) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole={
        size === "title" || size === "headline" ? "header" : undefined
      }
      style={[
        styles[size],
        { color: tone === "normal" ? theme.text : theme[tone] },
      ]}
    >
      {children}
    </Text>
  );
}

export function Button({
  label,
  accessibilityLabel,
  testID,
  onPress,
  busy,
  disabled,
  kind = "primary",
}: {
  label: string;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  kind?: "primary" | "secondary" | "text" | "danger";
}) {
  const theme = useTheme();
  const filled = kind === "primary";
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: filled
            ? theme.primary
            : kind === "secondary"
              ? theme.mutedSurface
              : "transparent",
          borderColor:
            kind === "danger"
              ? theme.danger
              : kind === "secondary"
                ? theme.border
                : "transparent",
          opacity: disabled || busy ? 0.65 : pressed ? 0.78 : 1,
        },
      ]}
    >
      {busy && (
        <ActivityIndicator color={filled ? theme.onPrimary : theme.primary} />
      )}
      <Text
        style={{
          color: filled
            ? theme.onPrimary
            : kind === "danger"
              ? theme.danger
              : theme.primary,
          fontSize: 15,
          fontWeight: "700",
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Field({
  label,
  error,
  password,
  multiline,
  ...input
}: TextInputProps & {
  label: string;
  error?: string;
  password?: boolean;
}) {
  const theme = useTheme();
  const [reveal, setReveal] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 14, fontWeight: "600", color: theme.text }}>
        {label}
      </Text>
      <View
        style={[
          styles.input,
          {
            backgroundColor: theme.surface,
            borderColor: error
              ? theme.danger
              : focused
                ? theme.primary
                : theme.border,
          },
        ]}
      >
        <TextInput
          {...input}
          accessibilityLabel={label}
          multiline={multiline}
          secureTextEntry={password && !reveal}
          placeholderTextColor={theme.muted}
          onFocus={(event) => {
            setFocused(true);
            input.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            input.onBlur?.(event);
          }}
          style={[
            {
              color: theme.text,
              flex: 1,
              fontSize: 16,
              minHeight: multiline ? 108 : 48,
              paddingHorizontal: 13,
              paddingVertical: 10,
              textAlignVertical: multiline ? "top" : "center",
            },
            input.style,
          ]}
        />
        {password && (
          <Button
            kind="text"
            label={reveal ? "Hide" : "Show"}
            onPress={() => setReveal(!reveal)}
          />
        )}
      </View>
      {error && (
        <Copy size="small" tone="danger">
          {error}
        </Copy>
      )}
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Row({
  title,
  detail,
  onPress,
  danger,
  selected,
}: {
  title: string;
  detail?: string | null;
  onPress?: () => void;
  danger?: boolean;
  selected?: boolean;
}) {
  const theme = useTheme();
  const content = (
    <>
      <View style={{ flex: 1, gap: 4 }}>
        <Copy tone={danger ? "danger" : "normal"}>{title}</Copy>
        {detail ? (
          <Copy tone="muted" size="small">
            {detail}
          </Copy>
        ) : null}
      </View>
      {onPress && (
        <Text aria-hidden style={{ color: theme.muted, fontSize: 24 }}>
          ›
        </Text>
      )}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? title + ", " + detail : title}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed || selected ? theme.accent : "transparent" },
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.row}>{content}</View>
  );
}

export function Page({
  children,
  form = false,
  refreshControl,
}: {
  children: ReactNode;
  form?: boolean;
  refreshControl?: ScrollViewProps["refreshControl"];
}) {
  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
        contentContainerStyle={[
          styles.page,
          { maxWidth: form ? layout.form : layout.content },
        ]}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.row}
    >
      <View
        style={[
          styles.check,
          {
            borderColor: theme.primary,
            backgroundColor: checked ? theme.primary : "transparent",
          },
        ]}
      >
        {checked && (
          <Text
            aria-hidden
            style={{ color: theme.onPrimary, fontWeight: "800" }}
          >
            ✓
          </Text>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Copy>{label}</Copy>
      </View>
    </Pressable>
  );
}

export function Dialog({
  title,
  children,
  close,
  bottom,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  bottom?: boolean;
}) {
  const theme = useTheme();
  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <SafeAreaView
        style={[
          styles.modal,
          {
            backgroundColor: theme.overlay,
            justifyContent: bottom ? "flex-end" : "center",
          },
        ]}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ width: "100%", maxWidth: layout.form }}
        >
          <Card>
            <Copy size="headline">{title}</Copy>
            {children}
          </Card>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  const theme = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={styles.loading}>
      <ActivityIndicator color={theme.primary} />
      <Copy tone="muted">{label}</Copy>
    </View>
  );
}

export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <Card>
      <Copy tone="danger">
        {typeof error === "string" ? error : errorMessage(error)}
      </Copy>
      {retry && <Button label="Try again" kind="secondary" onPress={retry} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    width: "100%",
    alignSelf: "center",
    padding: 20,
    paddingBottom: 32,
    gap: layout.gap,
  },
  title: { fontSize: 32, fontWeight: "700", letterSpacing: -0.5 },
  headline: { fontSize: 22, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 20 },
  button: {
    minHeight: layout.touch,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 9,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  row: {
    minHeight: layout.touch,
    padding: 11,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    borderRadius: 8,
  },
  input: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 10,
    alignItems: "center",
  },
  card: { borderWidth: 1, borderRadius: layout.radius, padding: 16, gap: 12 },
  check: {
    width: 23,
    height: 23,
    borderRadius: 5,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  modal: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  loading: { padding: 24, gap: 12, alignItems: "center" },
});
