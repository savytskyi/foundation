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
import { Icon, type IconName } from "./icon";
import { layout, useTheme } from "./theme";

export function Copy({
  children,
  tone = "normal",
  size = "body",
}: {
  children?: ReactNode;
  tone?:
    "normal" | "muted" | "danger" | "success" | "onFeature" | "featureMuted";
  size?: "display" | "title" | "headline" | "body" | "label" | "small";
}) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole={
        size === "display" || size === "title" || size === "headline"
          ? "header"
          : undefined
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
  icon,
  iconOnly,
  kind = "primary",
}: {
  label: string;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  iconOnly?: boolean;
  kind?: "primary" | "secondary" | "text" | "danger";
}) {
  const theme = useTheme();
  const filled = kind === "primary";
  const tint = filled
    ? theme.onPrimary
    : kind === "danger"
      ? theme.danger
      : theme.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? (iconOnly ? label : undefined)}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        iconOnly && styles.iconButton,
        {
          backgroundColor: filled
            ? theme.primary
            : kind === "secondary"
              ? theme.mutedSurface
              : iconOnly && pressed
                ? theme.accent
                : iconOnly
                  ? theme.surface
                  : "transparent",
          borderColor: kind === "danger" ? theme.danger : "transparent",
          opacity: disabled || busy ? 0.63 : pressed && !iconOnly ? 0.78 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={tint} />
      ) : (
        icon && <Icon name={icon} color={tint} size={20} />
      )}
      {!iconOnly && (
        <Text style={[styles.buttonLabel, { color: tint }]}>{label}</Text>
      )}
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
      <Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }}>
        {label}
      </Text>
      <View
        style={[
          styles.input,
          {
            backgroundColor: focused ? theme.surface : theme.mutedSurface,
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
              minHeight: multiline ? 108 : layout.touch,
              paddingHorizontal: 15,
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

export function FeaturePanel({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.feature, { backgroundColor: theme.feature }, style]}>
      <View aria-hidden pointerEvents="none" style={styles.orbit}>
        <View style={[styles.orbitRing, { width: 184 }]} />
        <View style={[styles.orbitRing, { width: 142 }]} />
        <View style={[styles.orbitRing, { width: 100 }]} />
      </View>
      {children}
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
  icon,
}: {
  title: string;
  detail?: string | null;
  onPress?: () => void;
  danger?: boolean;
  selected?: boolean;
  icon?: IconName;
}) {
  const theme = useTheme();
  const content = (
    <>
      {icon && (
        <View
          style={[
            styles.rowIcon,
            { backgroundColor: danger ? theme.mutedSurface : theme.accent },
          ]}
        >
          <Icon
            name={icon}
            color={danger ? theme.danger : theme.primary}
            size={18}
          />
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Copy
          size={onPress ? "label" : "body"}
          tone={danger ? "danger" : "normal"}
        >
          {title}
        </Copy>
        {detail ? (
          <Copy tone="muted" size="small">
            {detail}
          </Copy>
        ) : null}
      </View>
      {onPress && <Icon name="chevron-forward" color={theme.muted} size={16} />}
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
  spread = false,
  refreshControl,
}: {
  children: ReactNode;
  form?: boolean;
  spread?: boolean;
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
          spread && styles.spread,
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

export function Loading({
  label = "Loading…",
  onFeature = false,
}: {
  label?: string;
  onFeature?: boolean;
}) {
  const theme = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={styles.loading}>
      <ActivityIndicator color={onFeature ? theme.highlight : theme.primary} />
      <Copy tone={onFeature ? "featureMuted" : "muted"}>{label}</Copy>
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
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    gap: layout.gap,
  },
  spread: { flexGrow: 1, justifyContent: "space-between", gap: 24 },
  display: { fontSize: 42, fontWeight: "800", letterSpacing: -2 },
  title: { fontSize: 34, fontWeight: "800", letterSpacing: -1.35 },
  headline: { fontSize: 21, fontWeight: "700", letterSpacing: -0.45 },
  label: { fontSize: 15, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 13, lineHeight: 19 },
  button: {
    minHeight: layout.touch,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 9,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  iconButton: {
    width: layout.touch,
    paddingHorizontal: 0,
    borderRadius: layout.touch / 2,
  },
  row: {
    minHeight: layout.touch,
    paddingHorizontal: 8,
    paddingVertical: 8,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    borderRadius: 14,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 15,
    alignItems: "center",
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: layout.radius,
    padding: 18,
    gap: 12,
  },
  feature: {
    borderRadius: layout.radius + 4,
    padding: 22,
    gap: 10,
    overflow: "hidden",
  },
  orbit: {
    position: "absolute",
    right: -66,
    top: -50,
    width: 184,
    height: 184,
    alignItems: "center",
    justifyContent: "center",
  },
  orbitRing: {
    position: "absolute",
    aspectRatio: 1,
    borderRadius: 58,
    borderWidth: 1,
    borderColor: "#D9F58F3D",
    transform: [{ rotate: "32deg" }],
  },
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
