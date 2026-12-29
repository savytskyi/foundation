import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Alert, Image, Platform, Text, View } from "react-native";
import { z } from "zod";
import type { User } from "../api/models";
import { api } from "../api/operations";
import { privacyAvailable } from "../config";
import type { AppNavigation } from "../navigation/types";
import { unregisterPush } from "../native/push";
import { ApiError } from "../session/client";
import { useSession } from "../session/provider";
import { useAccountQuery } from "../session/query";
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

export function Avatar({
  person,
  size = 58,
}: {
  person: Pick<User, "name" | "profilePhotoUrl">;
  size?: number;
}) {
  const theme = useTheme();
  const [failedUrl, setFailedUrl] = useState<string>();
  const uri = person.profilePhotoUrl;
  const initials =
    person.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "•";
  return uri && uri !== failedUrl ? (
    <Image
      accessibilityLabel="Profile photo"
      source={{ uri }}
      onError={() => setFailedUrl(uri)}
      style={{ width: size, height: size, borderRadius: size / 2 }}
    />
  ) : (
    <View
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: theme.accent,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <Text
        style={{
          color: theme.primary,
          fontSize: Math.floor(size / 3),
          fontWeight: "700",
        }}
      >
        {initials}
      </Text>
    </View>
  );
}

export function useLogout() {
  const { client, generation } = useSession();
  const action = useAction();
  const confirm = () =>
    Alert.alert(
      "Log out?",
      "You can sign in to this account again at any time.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Log out",
          style: "destructive",
          onPress: () =>
            void action.run(async () => {
              await unregisterPush(client, generation);
              await client.retire(generation, true);
            }),
        },
      ],
    );
  return { confirm, busy: action.busy, error: action.error };
}

export function SettingsScreen() {
  const nav = useNavigation<AppNavigation>();
  const { user } = useSession();
  const logout = useLogout();
  const theme = useTheme();
  return (
    <Page>
      {user && (
        <Card
          style={{ backgroundColor: theme.accent, borderColor: theme.accent }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <Avatar person={user} />
            <View style={{ flex: 1 }}>
              <Copy size="headline">{user.name}</Copy>
              <Copy tone="muted">{user.email ?? user.phoneNumber}</Copy>
            </View>
          </View>
          <Row
            title="View profile"
            icon="person-outline"
            onPress={() => nav.navigate("Profile")}
          />
        </Card>
      )}
      <Card>
        <Copy size="headline">Account</Copy>
        <Row
          title="Edit profile"
          icon="create-outline"
          onPress={() => nav.navigate("EditProfile")}
        />
        <Row
          title="Privacy settings"
          icon="shield-checkmark-outline"
          onPress={() => nav.navigate("PrivacyPolicy")}
        />
        {privacyAvailable && (
          <Row
            title="Privacy choices"
            icon="options-outline"
            onPress={() => nav.navigate("PrivacyChoices")}
          />
        )}
      </Card>
      <Card>
        <Copy size="headline">Help</Copy>
        <Row
          title="Frequently asked questions"
          icon="help-circle-outline"
          onPress={() => nav.navigate("FAQ")}
        />
        <Row
          title="Contact support"
          icon="chatbubble-ellipses-outline"
          onPress={() => nav.navigate("Support")}
        />
        <Row
          title="Report a bug"
          icon="bug-outline"
          onPress={() => nav.navigate("BugReport")}
        />
      </Card>
      <Card>
        <Copy size="headline">Legal</Copy>
        <Row
          title="Terms of service"
          icon="document-text-outline"
          onPress={() => nav.navigate("Terms")}
        />
        <Row
          title="Privacy policy"
          icon="lock-closed-outline"
          onPress={() => nav.navigate("PrivacyPolicy")}
        />
      </Card>
      <Card>
        <Row
          title={logout.busy ? "Logging out…" : "Log out"}
          icon="log-out-outline"
          onPress={logout.busy ? undefined : logout.confirm}
        />
        <Row
          title="Delete account"
          icon="trash-outline"
          danger
          onPress={() => nav.navigate("DeleteAccount")}
        />
        {logout.error !== undefined && <Failure error={logout.error} />}
      </Card>
    </Page>
  );
}

function dateOnly(date: Date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function localBirthday(value?: string | null) {
  if (!value) return undefined;
  const parts = value.slice(0, 10).split("-").map(Number);
  const [year, month, day] = parts;
  if (!year || !month || !day) return;
  const date = new Date(year, month - 1, day);
  return dateOnly(date) === value.slice(0, 10) ? date : undefined;
}

export function ProfileScreen() {
  const nav = useNavigation<AppNavigation>();
  const theme = useTheme();
  const { client, generation, user } = useSession();
  const profile = useQuery({
    queryKey: ["account", generation, "profile"],
    enabled: Boolean(user),
    queryFn: () => client.validate(generation),
    retry: false,
  });
  if (!user && profile.isPending) return <Loading />;
  if (!user)
    return (
      <Page>
        <Failure
          error={profile.error ?? "No profile found."}
          retry={() => void profile.refetch()}
        />
      </Page>
    );
  return (
    <Page>
      <Card
        style={{ backgroundColor: theme.accent, borderColor: theme.accent }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Avatar person={user} size={66} />
          <View style={{ flex: 1 }}>
            <Copy size="title">{user.name}</Copy>
          </View>
        </View>
        <Button
          label="Edit profile photo"
          icon="camera-outline"
          kind="text"
          onPress={() => nav.navigate("EditProfile")}
        />
      </Card>
      <Card>
        {user.email && (
          <Row
            title={user.email}
            icon="mail-outline"
            detail={user.emailVerified ? "Verified email" : "Verify email"}
            onPress={
              user.emailVerified
                ? undefined
                : () => nav.navigate("AccountVerifyEmail")
            }
          />
        )}
        {user.email && (
          <Row
            title="Email verified"
            icon="shield-checkmark-outline"
            detail={user.emailVerified ? "Yes" : "No"}
          />
        )}
        {user.emailVerified && user.emailVerifiedAt && (
          <Row
            title="Verified on"
            icon="calendar-outline"
            detail={new Date(user.emailVerifiedAt).toLocaleString()}
          />
        )}
        {user.phoneNumber && <Row title="Phone" detail={user.phoneNumber} />}
        {user.bio ? (
          <Row title="Bio" icon="document-text-outline" detail={user.bio} />
        ) : null}
        {user.birthdate && (
          <Row
            title="Birthday"
            detail={localBirthday(user.birthdate)?.toLocaleDateString()}
          />
        )}
        <Button
          label="Edit profile"
          onPress={() => nav.navigate("EditProfile")}
        />
      </Card>
      {profile.isError && (
        <Failure error={profile.error} retry={() => void profile.refetch()} />
      )}
    </Page>
  );
}

export function EditProfileScreen() {
  const { user } = useSession();
  return user ? <EditProfileForm initial={user} /> : <Loading />;
}

function EditProfileForm({ initial }: { initial: User }) {
  const nav = useNavigation<AppNavigation>();
  const { user, client, generation } = useSession();
  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email ?? "");
  const [bio, setBio] = useState(initial.bio ?? "");
  const [birthday, setBirthday] = useState(localBirthday(initial.birthdate));
  const [attempted, setAttempted] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [passwordDialog, setPasswordDialog] = useState(false);
  const [password, setPassword] = useState("");
  const [photoSaved, setPhotoSaved] = useState(false);
  const save = useAction();
  const photo = useAction();
  const emailError =
    (initial.email && !email.trim()) ||
    (email.trim() && !z.email().safeParse(email.trim()).success)
      ? "Enter a valid email address."
      : undefined;
  const nameError =
    !name.trim() || name.trim().length > 100
      ? "Enter a name of up to 100 characters."
      : undefined;
  const earliest = new Date(1900, 0, 1);
  const today = new Date();
  const start =
    birthday ??
    new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  const [draftDate, setDraftDate] = useState(start);
  const [manualDate, setManualDate] = useState("");
  const [manualError, setManualError] = useState(false);

  async function submit(secret?: string) {
    setAttempted(true);
    if (emailError || nameError || bio.length > 500) return;
    await save.run(async () => {
      const changed =
        email.trim() &&
        email.trim().toLowerCase() !== (initial.email ?? "").toLowerCase();
      if (changed) {
        try {
          await client.request(api.requestEmailUpdate, {
            generation,
            body: {
              newEmail: email.trim(),
              ...(secret ? { password: secret } : {}),
            },
          });
        } catch (error) {
          if (
            error instanceof ApiError &&
            error.code === "PASSWORD_REQUIRED" &&
            !secret
          ) {
            setPasswordDialog(true);
            return;
          }
          throw error;
        }
      }
      await client.request(api.updateProfile, {
        generation,
        body: {
          name: name.trim(),
          bio: bio.trim(),
          ...(birthday
            ? { birthdate: dateOnly(birthday) + "T00:00:00.000Z" }
            : {}),
        },
      });
      await client.validate(generation);
      if (changed)
        Alert.alert(
          "Check your new email address",
          "Open the verification link to finish changing your email.",
        );
      if (nav.canGoBack()) nav.goBack();
      else nav.navigate("Profile");
    });
  }

  return (
    <Page form>
      <Copy size="title">Edit profile</Copy>
      <Card>
        <Avatar person={user ?? initial} size={64} />
        <Button
          label="Change photo"
          icon="camera-outline"
          kind="secondary"
          busy={photo.busy}
          disabled={save.busy}
          onPress={() =>
            void photo.run(async () => {
              const picked = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
              });
              const asset = picked.assets?.[0];
              if (picked.canceled || !asset) return;
              const editor = ImageManipulator.manipulate(asset.uri);
              if (Math.max(asset.width, asset.height) > 1024) {
                editor.resize(
                  asset.width >= asset.height
                    ? { width: 1024 }
                    : { height: 1024 },
                );
              }
              const image = await editor.renderAsync();
              const result = await image.saveAsync({
                format: SaveFormat.JPEG,
                compress: 0.85,
                base64: true,
              });
              if (!result.base64)
                throw new ApiError("Could not read the selected image.", 0);
              await client.request(api.uploadPhoto, {
                generation,
                body: { imageBase64: result.base64 },
              });
              await client.validate(generation);
              setPhotoSaved(true);
            })
          }
        />
        {photoSaved && <Copy tone="success">Profile photo updated.</Copy>}
        {photo.error !== undefined && <Failure error={photo.error} />}
      </Card>
      <Field
        label="Full name"
        autoComplete="name"
        value={name}
        onChangeText={setName}
        maxLength={100}
        error={attempted ? nameError : undefined}
      />
      <Field
        label="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        value={email}
        onChangeText={setEmail}
        error={attempted ? emailError : undefined}
      />
      <Field
        label="Bio"
        multiline
        value={bio}
        onChangeText={setBio}
        maxLength={500}
      />
      <Copy size="small" tone="muted">
        {bio.length} / 500
      </Copy>
      <Row
        title="Birthday"
        detail={birthday?.toLocaleDateString() ?? "Optional"}
        onPress={() => {
          setDraftDate(start);
          setManualDate("");
          setManualError(false);
          setCalendar(true);
        }}
      />
      {save.error !== undefined && <Failure error={save.error} />}
      <Button
        label="Save changes"
        busy={save.busy}
        disabled={photo.busy}
        onPress={() => void submit()}
      />
      {calendar && (
        <Dialog title="Birthday" close={() => setCalendar(false)}>
          {Platform.OS === "ios" ? (
            <DateTimePicker
              value={draftDate}
              minimumDate={earliest}
              maximumDate={today}
              mode="date"
              display="spinner"
              onChange={(_, date) => {
                if (date) {
                  setDraftDate(date);
                  setManualDate("");
                }
              }}
            />
          ) : (
            <Button
              label="Open calendar"
              kind="secondary"
              onPress={() =>
                DateTimePickerAndroid.open({
                  value: draftDate,
                  minimumDate: earliest,
                  maximumDate: today,
                  mode: "date",
                  onChange: (_, date) => {
                    if (date) {
                      setDraftDate(date);
                      setManualDate(dateOnly(date));
                    }
                  },
                })
              }
            />
          )}
          <Field
            label="Date (YYYY-MM-DD)"
            placeholder={dateOnly(draftDate)}
            value={manualDate}
            onChangeText={setManualDate}
            error={
              manualError
                ? "Enter a valid date between 1900 and today."
                : undefined
            }
          />
          <Button
            label="Set birthday"
            onPress={() => {
              const date = manualDate ? localBirthday(manualDate) : draftDate;
              if (
                !date ||
                date < earliest ||
                date > today ||
                (manualDate && !/^\d{4}-\d{2}-\d{2}$/.test(manualDate))
              ) {
                setManualError(true);
                return;
              }
              setBirthday(date);
              setCalendar(false);
            }}
          />
          <Button
            label="Cancel"
            kind="text"
            onPress={() => setCalendar(false)}
          />
        </Dialog>
      )}
      {passwordDialog && (
        <Dialog
          title="Confirm your password"
          close={() => {
            setPasswordDialog(false);
            setPassword("");
          }}
        >
          <Field
            label="Password"
            password
            value={password}
            onChangeText={setPassword}
          />
          <Button
            label="Continue"
            disabled={!password}
            onPress={() => {
              setPasswordDialog(false);
              setPassword("");
              void submit(password);
            }}
          />
          <Button
            label="Cancel"
            kind="secondary"
            onPress={() => {
              setPasswordDialog(false);
              setPassword("");
            }}
          />
        </Dialog>
      )}
    </Page>
  );
}

export function DeleteAccountScreen() {
  const nav = useNavigation<AppNavigation>();
  const { client, generation, user } = useSession();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  return (
    <Page form>
      <Copy size="title">Delete account</Copy>
      <Card>
        <Copy tone="danger" size="headline">
          This action is permanent
        </Copy>
        <Copy>
          Your profile and access to your account will be removed. Manage any
          active App Store or Google Play subscriptions directly in the store.
        </Copy>
      </Card>
      <Field
        label="Password"
        password
        value={password}
        onChangeText={setPassword}
      />
      <Copy size="small" tone="muted">
        {user?.hasPassword === true
          ? "Enter your current password to delete this account."
          : user?.hasPassword === false
            ? "You can leave this blank because your account has no password."
            : "Enter your password if you have one. Accounts using only phone or social sign-in can leave this blank."}
      </Copy>
      <Field
        label="Type DELETE to confirm"
        autoCapitalize="characters"
        value={confirmation}
        onChangeText={setConfirmation}
      />
      <Check
        label="I understand the consequences of deleting my account"
        checked={understood}
        onChange={setUnderstood}
      />
      {action.error !== undefined && <Failure error={action.error} />}
      <Button
        label="Delete account"
        kind="danger"
        disabled={!understood || confirmation.trim() !== "DELETE"}
        busy={action.busy}
        onPress={() => setConfirm(true)}
      />
      <Button
        label="Cancel"
        kind="secondary"
        onPress={() =>
          nav.canGoBack() ? nav.goBack() : nav.navigate("Settings")
        }
      />
      {confirm && (
        <Dialog title="Delete your account?" close={() => setConfirm(false)}>
          <Copy>This permanently deletes your account.</Copy>
          <Button
            label="Delete my account"
            kind="danger"
            onPress={() => {
              setConfirm(false);
              void action.run(async () => {
                const result = await client.request(api.deleteAccount, {
                  generation,
                  body: password ? { password } : {},
                });
                await client.retire(generation);
                const stores = result.activeStoreSubscriptions.map((store) =>
                  store === "APPLE" ? "the App Store" : "Google Play",
                );
                Alert.alert(
                  "Account deleted",
                  stores.length
                    ? "Cancel your active subscriptions in " +
                        stores.join(" and ") +
                        "."
                    : undefined,
                );
              });
            }}
          />
          <Button
            label="Cancel"
            kind="secondary"
            onPress={() => setConfirm(false)}
          />
        </Dialog>
      )}
    </Page>
  );
}

export function FAQScreen() {
  const query = useAccountQuery(api.faqs);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <Page>
      {query.isPending && <Loading />}
      {query.isError && (
        <Failure error={query.error} retry={() => void query.refetch()} />
      )}
      {query.data?.length === 0 && (
        <Copy tone="muted">No frequently asked questions yet.</Copy>
      )}
      {query.data?.map((faq) => (
        <Card key={faq.id}>
          <Row
            title={faq.question}
            selected={!!expanded[faq.id]}
            onPress={() =>
              setExpanded({ ...expanded, [faq.id]: !expanded[faq.id] })
            }
          />
          {expanded[faq.id] && <Copy>{faq.answer}</Copy>}
        </Card>
      ))}
    </Page>
  );
}

export function SupportScreen({ bug }: { bug: boolean }) {
  const nav = useNavigation<AppNavigation>();
  const { client, generation, user } = useSession();
  const action = useAction();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState(user?.email ?? "");
  const [attempt, setAttempt] = useState(false);
  const titleError =
    !title.trim() || title.trim().length > 200
      ? "Use between 1 and 200 characters."
      : undefined;
  const descriptionError =
    description.trim().length < 10 || description.trim().length > 5000
      ? "Use between 10 and 5,000 characters."
      : undefined;
  const emailError =
    email.trim() && !z.email().safeParse(email.trim()).success
      ? "Enter a valid email address."
      : undefined;
  return (
    <Page form>
      <Copy size="title">{bug ? "Report a bug" : "Contact support"}</Copy>
      <Field
        label={bug ? "Bug title" : "Subject"}
        value={title}
        onChangeText={setTitle}
        error={attempt ? titleError : undefined}
      />
      <Field
        label="Email (optional)"
        keyboardType="email-address"
        autoCapitalize="none"
        value={email}
        onChangeText={setEmail}
        error={attempt ? emailError : undefined}
      />
      <Field
        label={bug ? "Steps to reproduce" : "How can we help?"}
        multiline
        value={description}
        onChangeText={setDescription}
        error={attempt ? descriptionError : undefined}
      />
      <Card>
        <Copy size="small" tone="muted">
          {bug
            ? "Include what you expected to happen, what happened, and the device you were using."
            : "Describe what you need help with and include any context that will help us respond."}
        </Copy>
      </Card>
      {action.error !== undefined && <Failure error={action.error} />}
      <Button
        label={bug ? "Send bug report" : "Send support request"}
        busy={action.busy}
        onPress={() => {
          setAttempt(true);
          if (titleError || descriptionError || emailError) return;
          void action.run(async () => {
            await client.request(api.support, {
              generation,
              body: {
                title: title.trim(),
                description: description.trim(),
                isBugReport: bug,
                ...(email.trim() ? { email: email.trim() } : {}),
              },
            });
            if (nav.canGoBack()) nav.goBack();
            else nav.navigate("Home");
            Alert.alert(bug ? "Bug report sent." : "Support request sent.");
          });
        }}
      />
    </Page>
  );
}
