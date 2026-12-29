import { useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";
import { useEffect, useState } from "react";
import { Alert, FlatList, Platform, StyleSheet, View } from "react-native";
import { z } from "zod";
import { api } from "../api/operations";
import { config, privacyAvailable } from "../config";
import type { AppNavigation, Routes } from "../navigation/types";
import { recordLogin } from "../native/analytics";
import {
  appleCredential,
  appleNativeAvailable,
  facebookCredential,
  googleCredential,
} from "../native/social";
import { ApiError } from "../session/client";
import { useSession } from "../session/provider";
import {
  Button,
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
import { Icon } from "../ui/icon";
import { useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";
import { HumanVerification, LegalDocument } from "./verification-webview";
import { usePrivacy } from "./privacy";
import countriesByName from "./phone-country-names.json";

const emailSchema = z.email();
const validEmail = (email: string) =>
  emailSchema.safeParse(email.trim()).success;
const newPasswordError = (password: string) =>
  password.length < 8 || password.length > 72
    ? "Use between 8 and 72 characters."
    : undefined;

function SocialButtons() {
  const { client, generation } = useSession();
  const privacy = usePrivacy();
  const action = useAction();
  const apple = useQuery({
    queryKey: ["apple-capability"],
    enabled:
      Platform.OS === "ios"
        ? config.appleIos
        : Platform.OS === "android" &&
          Boolean(config.appleServiceId && config.appleRedirectUri),
    queryFn: async () => {
      if (Platform.OS === "ios" && !(await appleNativeAvailable()))
        return false;
      const capability = await client.request(api.appleAvailability);
      return Platform.OS === "ios" ? capability.native : capability.web;
    },
    retry: false,
  });
  const google =
    config.googleWebClientId && (Platform.OS === "android" || config.googleIos);
  const providers = [
    {
      label: "Continue with Google",
      enabled: google,
      credentials: googleCredential,
      operation: api.google,
    },
    {
      label: "Continue with Apple",
      enabled: apple.data,
      credentials: appleCredential,
      operation: api.apple,
    },
    {
      label: "Continue with Facebook",
      enabled: config.facebook,
      credentials: facebookCredential,
      operation: api.facebook,
    },
  ];
  return (
    <>
      {action.error !== undefined && <Failure error={action.error} />}
      {providers
        .filter((provider) => provider.enabled)
        .map((provider) => (
          <Button
            key={provider.label}
            label={provider.label}
            kind="secondary"
            disabled={action.busy}
            onPress={() =>
              void action.run(async () => {
                const credentials = await provider.credentials();
                if (!credentials) return;
                const value = await client.request(provider.operation, {
                  generation,
                  body: { ...credentials, ...privacy.authFields(true) },
                });
                recordLogin(
                  value.user.id,
                  provider.operation.path.split("/").at(-1) ?? "social",
                );
                await client.signIn(value, generation);
              })
            }
          />
        ))}
    </>
  );
}

export function WelcomeScreen() {
  const nav = useNavigation<AppNavigation>();
  const theme = useTheme();
  return (
    <Page form spread>
      <FeaturePanel
        style={{
          flexGrow: 1,
          minHeight: 300,
          justifyContent: "space-between",
          gap: 30,
          padding: 26,
        }}
      >
        <View
          style={{
            width: 58,
            height: 58,
            backgroundColor: theme.highlight,
            borderRadius: 19,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="layers-outline" size={32} color={theme.onHighlight} />
        </View>
        <View pointerEvents="none" aria-hidden style={welcomeArt.stack}>
          <View style={[welcomeArt.slab, welcomeArt.bottom]} />
          <View style={[welcomeArt.slab, welcomeArt.middle]} />
          <View style={[welcomeArt.slab, welcomeArt.top]} />
        </View>
        <View style={{ gap: 12 }}>
          <Copy size="display" tone="onFeature">
            {config.appName}
          </Copy>
          <Copy tone="featureMuted">
            Sign in to your account or create one to get started.
          </Copy>
        </View>
      </FeaturePanel>
      <View style={{ gap: 10 }}>
        <SocialButtons />
        <Button
          label={
            config.phone ? "Sign in with email or phone" : "Sign in with email"
          }
          onPress={() => nav.navigate("Login")}
        />
        <Button
          label="Create an account"
          kind="secondary"
          onPress={() => nav.navigate("Signup")}
        />
        {privacyAvailable && (
          <Button
            label="Privacy choices"
            kind="text"
            onPress={() => nav.navigate("AuthPrivacy")}
          />
        )}
      </View>
    </Page>
  );
}

const welcomeArt = StyleSheet.create({
  stack: { alignSelf: "center", height: 154, width: 184 },
  slab: {
    position: "absolute",
    left: 28,
    width: 128,
    height: 128,
    borderRadius: 28,
    borderWidth: 1.5,
    transform: [{ scaleY: 0.62 }, { rotate: "45deg" }],
  },
  bottom: { top: 46, backgroundColor: "#253F31", borderColor: "#507953" },
  middle: { top: 24, backgroundColor: "#355641", borderColor: "#7AA66B" },
  top: { top: 2, backgroundColor: "#567354", borderColor: "#D9F58F" },
});

const countries = getCountries();

function CountryPicker({
  selected,
  choose,
  close,
}: {
  selected: CountryCode;
  choose: (value: CountryCode) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const names: Partial<Record<CountryCode, string>> = countriesByName;
  const list = countries.filter((country) => {
    const search = query.trim().toLowerCase();
    return (
      country.toLowerCase().includes(search) ||
      names[country]?.toLowerCase().includes(search) ||
      ("+" + getCountryCallingCode(country)).includes(search)
    );
  });
  return (
    <Dialog title="Country or region" close={close}>
      <Field label="Search" value={query} onChangeText={setQuery} />
      <View style={{ height: 245 }}>
        <FlatList
          keyboardShouldPersistTaps="handled"
          data={list}
          keyExtractor={(country) => country}
          renderItem={({ item }) => (
            <Row
              title={names[item] ?? item}
              detail={"+" + getCountryCallingCode(item)}
              selected={item === selected}
              onPress={() => choose(item)}
            />
          )}
        />
      </View>
      <Button label="Cancel" kind="secondary" onPress={close} />
    </Dialog>
  );
}

export function CredentialsScreen({ signup }: { signup: boolean }) {
  const nav = useNavigation<AppNavigation>();
  const { client, generation } = useSession();
  const privacy = usePrivacy();
  const action = useAction();
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [terms, setTerms] = useState(false);
  const [document, setDocument] = useState<"terms" | "privacy">();
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState<CountryCode>("US");
  const [picking, setPicking] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const [token, setToken] = useState("");
  const [expires, setExpires] = useState(0);
  const [submitAfterChallenge, setSubmitAfterChallenge] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const emailError = validEmail(email)
    ? undefined
    : "Enter a valid email address.";
  const nameError =
    name.trim() && name.trim().length <= 150
      ? undefined
      : "Enter a name of up to 150 characters.";
  const passwordError = signup
    ? newPasswordError(password)
    : password
      ? undefined
      : "Enter your password.";
  const matchError =
    password === confirmation ? undefined : "Passwords must match.";
  const normalized = parsePhoneNumberFromString(phone, country);
  const phoneNumber = normalized?.number;
  const phoneError =
    phoneNumber && /^\+[1-9]\d{6,14}$/.test(phoneNumber)
      ? undefined
      : "Enter a valid phone number.";
  const label = signup ? "Create account" : "Sign in";

  function requestCode(phoneNumber: string, turnstileToken: string) {
    setToken("");
    void action.run(async () => {
      await client.request(api.phoneRequest, {
        generation,
        body: { phoneNumber, turnstileToken },
      });
      nav.navigate("VerifyPhone", {
        phone: phoneNumber,
        name: signup ? name.trim() : undefined,
        isRegistration: String(signup),
      });
    });
  }

  function submit() {
    setAttempted(true);
    if (signup && (nameError || !terms)) return;
    if (mode === "phone") {
      if (phoneError || !phoneNumber) return;
      if (!token || Date.now() >= expires) {
        setToken("");
        setSubmitAfterChallenge(true);
        setChallenge(true);
        return;
      }
      requestCode(phoneNumber, token);
      return;
    }
    if (emailError || passwordError || (signup && matchError)) return;
    void action.run(async () => {
      const value = await client.request(signup ? api.register : api.login, {
        generation,
        body: {
          email: email.trim(),
          password,
          ...(signup ? { name: name.trim() } : {}),
          ...privacy.authFields(signup),
        },
      });
      recordLogin(value.user.id, "email");
      await client.signIn(value, generation);
    });
  }

  return (
    <Page form>
      <Copy size="title">{signup ? "Create your account" : "Sign in"}</Copy>
      {config.phone && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              label="Email"
              kind={mode === "email" ? "primary" : "secondary"}
              onPress={() => {
                setMode("email");
                setToken("");
                setAttempted(false);
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Phone"
              kind={mode === "phone" ? "primary" : "secondary"}
              onPress={() => {
                setMode("phone");
                setToken("");
                setAttempted(false);
              }}
            />
          </View>
        </View>
      )}
      {signup && (
        <Field
          label="Full name"
          autoComplete="name"
          value={name}
          onChangeText={setName}
          error={attempted ? nameError : undefined}
        />
      )}
      {mode === "email" ? (
        <>
          <Field
            label="Email"
            testID="auth-email"
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
            error={attempted ? emailError : undefined}
          />
          <Field
            label="Password"
            testID="auth-password"
            password
            autoComplete={signup ? "new-password" : "current-password"}
            value={password}
            onChangeText={setPassword}
            error={attempted ? passwordError : undefined}
          />
          {signup ? (
            <Field
              label="Confirm password"
              password
              value={confirmation}
              onChangeText={setConfirmation}
              error={attempted ? matchError : undefined}
            />
          ) : (
            <Button
              label="Forgot password?"
              kind="text"
              onPress={() => nav.navigate("ForgotPassword")}
            />
          )}
        </>
      ) : (
        <>
          <Row
            title={country + "  +" + getCountryCallingCode(country)}
            onPress={() => setPicking(true)}
          />
          <Field
            label="Phone number"
            autoComplete="tel"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={(text) => {
              setPhone(text);
              setToken("");
            }}
            error={attempted ? phoneError : undefined}
          />
          <Button
            label={token ? "Verification complete" : "Verify you are human"}
            kind="secondary"
            disabled={!!token || action.busy}
            onPress={() => {
              setSubmitAfterChallenge(false);
              setChallenge(true);
            }}
          />
        </>
      )}
      {signup && (
        <>
          <Check
            label="I agree to the Terms of Service and Privacy Policy"
            checked={terms}
            onChange={setTerms}
          />
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <Button
              kind="text"
              label="Terms of Service"
              onPress={() => setDocument("terms")}
            />
            <Button
              kind="text"
              label="Privacy Policy"
              onPress={() => setDocument("privacy")}
            />
          </View>
        </>
      )}
      {attempted && signup && !terms && (
        <Copy tone="danger" size="small">
          Accept the Terms of Service and Privacy Policy to continue.
        </Copy>
      )}
      {action.error !== undefined && <Failure error={action.error} />}
      <Button
        testID="auth-submit"
        label={mode === "phone" ? "Send verification code" : label}
        busy={action.busy}
        onPress={submit}
      />
      <SocialButtons />
      <Button
        label={
          signup
            ? "Already have an account? Sign in"
            : "Need an account? Sign up"
        }
        kind="text"
        onPress={() => nav.navigate(signup ? "Login" : "Signup")}
      />
      {picking && (
        <CountryPicker
          selected={country}
          close={() => setPicking(false)}
          choose={(value) => {
            setCountry(value);
            setToken("");
            setPicking(false);
          }}
        />
      )}
      {document && (
        <Dialog
          title={document === "terms" ? "Terms of Service" : "Privacy Policy"}
          close={() => setDocument(undefined)}
        >
          <View style={{ height: 320 }}>
            <LegalDocument kind={document} />
          </View>
          <Button
            label="Close document"
            kind="secondary"
            onPress={() => setDocument(undefined)}
          />
        </Dialog>
      )}
      {challenge && (
        <HumanVerification
          close={() => setChallenge(false)}
          done={(value) => {
            setChallenge(false);
            if (
              submitAfterChallenge &&
              phoneNumber &&
              !phoneError &&
              (!signup || (!nameError && terms))
            ) {
              requestCode(phoneNumber, value);
            } else {
              setToken(value);
              setExpires(Date.now() + 5 * 60_000);
            }
          }}
        />
      )}
    </Page>
  );
}

export function VerifyPhoneScreen({
  params,
}: {
  params: Routes["VerifyPhone"];
}) {
  const nav = useNavigation<AppNavigation>();
  const { client, generation } = useSession();
  const privacy = usePrivacy();
  const action = useAction();
  const [code, setCode] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const [deadline, setDeadline] = useState(() => Date.now() + 60_000);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const phoneNumber = params.phone ?? "";
  const valid = /^\d{4,10}$/.test(code.trim());
  const register = params.isRegistration === "true";
  return (
    <Page form>
      <Copy size="title">Verify your phone</Copy>
      <Copy tone="muted">
        {phoneNumber
          ? "Enter the code sent to " + phoneNumber + "."
          : "The phone number is missing. Return to sign in and request a new code."}
      </Copy>
      <Field
        label="Verification code"
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        value={code}
        maxLength={10}
        onChangeText={setCode}
        error={attempted && !valid ? "Enter 4 to 10 digits." : undefined}
      />
      {action.error !== undefined && <Failure error={action.error} />}
      <Button
        label="Verify phone"
        busy={action.busy}
        disabled={!phoneNumber}
        onPress={() => {
          setAttempted(true);
          if (valid)
            void action.run(async () => {
              const value = await client.request(api.phoneVerify, {
                generation,
                body: {
                  phoneNumber,
                  verificationCode: code.trim(),
                  ...(register && params.name ? { name: params.name } : {}),
                  ...privacy.authFields(true),
                },
              });
              recordLogin(value.user.id, "phone");
              await client.signIn(value, generation);
            });
        }}
      />
      <Button
        label={remaining ? "Resend in " + remaining + " s" : "Resend code"}
        kind="secondary"
        disabled={!!remaining || !phoneNumber || action.busy}
        onPress={() => setChallenge(true)}
      />
      <Button
        label="Back to sign in"
        kind="text"
        onPress={() => nav.navigate("Login")}
      />
      {challenge && (
        <HumanVerification
          close={() => setChallenge(false)}
          done={(turnstileToken) => {
            setChallenge(false);
            void action.run(async () => {
              await client.request(api.phoneRequest, {
                generation,
                body: { phoneNumber, turnstileToken },
              });
              setDeadline(Date.now() + 60_000);
            });
          }}
        />
      )}
    </Page>
  );
}

export function ForgotPasswordScreen() {
  const nav = useNavigation<AppNavigation>();
  const { client } = useSession();
  const [email, setEmail] = useState("");
  const [attempt, setAttempt] = useState(false);
  const [sent, setSent] = useState(false);
  const action = useAction();
  return (
    <Page form>
      <Copy size="title">
        {sent ? "Check your inbox" : "Reset your password"}
      </Copy>
      {sent ? (
        <Copy>
          If an account exists for {email.trim()}, you’ll receive a reset link.
        </Copy>
      ) : (
        <>
          <Copy tone="muted">
            Enter the email address associated with your account.
          </Copy>
          <Field
            label="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
            error={
              attempt && !validEmail(email)
                ? "Enter a valid email address."
                : undefined
            }
          />
          {action.error !== undefined && <Failure error={action.error} />}
          <Button
            label="Send reset link"
            busy={action.busy}
            onPress={() => {
              setAttempt(true);
              if (validEmail(email))
                void action.run(async () => {
                  await client.request(api.forgotPassword, {
                    body: { email: email.trim() },
                  });
                  setSent(true);
                });
            }}
          />
        </>
      )}
      <Button
        label="Back to sign in"
        kind="text"
        onPress={() => nav.navigate("Login")}
      />
    </Page>
  );
}

export function ResetPasswordScreen({
  params,
}: {
  params: Routes["ResetPassword"];
}) {
  const nav = useNavigation<AppNavigation>();
  const { client, generation, user } = useSession();
  const action = useAction();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [attempt, setAttempt] = useState(false);
  const lengthError = newPasswordError(password);
  const matchError =
    password === confirmation ? undefined : "Passwords must match.";
  return (
    <Page form>
      <Copy size="title">Choose a new password</Copy>
      {!params.uid || !params.token ? (
        <Failure error="This reset link is invalid." />
      ) : (
        <>
          <Field
            label="New password"
            password
            autoComplete="new-password"
            value={password}
            onChangeText={setPassword}
            error={attempt ? lengthError : undefined}
          />
          <Field
            label="Confirm password"
            password
            value={confirmation}
            onChangeText={setConfirmation}
            error={attempt ? matchError : undefined}
          />
          {action.error !== undefined && <Failure error={action.error} />}
          <Button
            label="Reset password"
            busy={action.busy}
            onPress={() => {
              setAttempt(true);
              if (lengthError || matchError) return;
              void action.run(async () => {
                await client.request(api.resetPassword, {
                  generation,
                  params,
                  body: { password },
                });
                nav.reset({ index: 0, routes: [{ name: "Login" }] });
                if (user) await client.retire(generation);
                Alert.alert(
                  "Password updated",
                  "Sign in with your new password.",
                );
              });
            }}
          />
        </>
      )}
      <Button
        label="Back to sign in"
        kind="text"
        onPress={() => nav.navigate(user ? "Home" : "Login")}
      />
    </Page>
  );
}

export function VerifyEmailScreen({ token }: { token?: string }) {
  const nav = useNavigation<AppNavigation>();
  const { client, generation, user } = useSession();
  const resend = useAction();
  const refresh = useAction();
  const [sent, setSent] = useState(false);
  const verify = useQuery({
    queryKey: ["verifyEmail", generation, token],
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      const result = await client.request(api.verifyEmail, {
        generation,
        query: { token },
      });
      if (!result.success)
        throw new ApiError(
          "This verification link is invalid or expired.",
          400,
        );
      if (user && result.user?.id === user.id)
        await client.updateUser(result.user, generation);
      if (user) void client.validate(generation).catch(() => undefined);
      return true;
    },
  });
  const expired =
    verify.error instanceof ApiError &&
    [400, 404, 410].includes(verify.error.status);
  const exit = user ? "Home" : "Welcome";
  useEffect(() => {
    if (!token || !verify.data) return;
    const timer = setTimeout(() => nav.navigate(exit), 2000);
    return () => clearTimeout(timer);
  }, [nav, exit, token, verify.data]);
  if (token && verify.isPending)
    return <Loading label="Verifying your email…" />;
  const resendButton = user?.email && !user.emailVerified && (
    <>
      <Button
        label="Resend verification"
        busy={resend.busy}
        onPress={() =>
          void resend.run(async () => {
            setSent(false);
            await client.request(api.resendEmail, { generation });
            setSent(true);
          })
        }
      />
      {sent && <Copy tone="success">Verification email sent.</Copy>}
      {resend.error !== undefined && <Failure error={resend.error} />}
    </>
  );
  return (
    <Page form>
      {token && verify.isError ? (
        <>
          <Copy size="title">Verification failed</Copy>
          <Failure
            error={verify.error}
            retry={expired ? undefined : () => void verify.refetch()}
          />
          {expired && (
            <>
              <Copy>Request a new verification email to continue.</Copy>
              {resendButton}
            </>
          )}
        </>
      ) : token || user?.emailVerified ? (
        <>
          <Copy size="title">Email verified</Copy>
          <Copy tone="success">Your email address is verified.</Copy>
        </>
      ) : (
        <>
          <Copy size="title">Check your inbox</Copy>
          <Copy>
            Open the verification link
            {user?.email ? " sent to " + user.email : " in your email"}.
          </Copy>
          {user && (
            <Button
              label="I’ve verified – refresh"
              busy={refresh.busy}
              onPress={() =>
                void refresh.run(async () => {
                  await client.validate(generation);
                })
              }
            />
          )}
          {refresh.error !== undefined && <Failure error={refresh.error} />}
          {resendButton}
        </>
      )}
      <Button
        label={user ? "Go to Home" : "Back to welcome"}
        onPress={() => nav.navigate(exit)}
      />
    </Page>
  );
}
