import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StripeProvider, useStripe } from "@stripe/stripe-react-native";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Linking, Platform, StatusBar, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { config } from "./config";
import {
  DeleteAccountScreen,
  EditProfileScreen,
  FAQScreen,
  ProfileScreen,
  SupportScreen,
} from "./features/account";
import {
  CredentialsScreen,
  ForgotPasswordScreen,
  ResetPasswordScreen,
  VerifyEmailScreen,
  VerifyPhoneScreen,
  WelcomeScreen,
} from "./features/auth";
import {
  AddPaymentScreen,
  BillingProvider,
  PaymentsScreen,
  StoreScreen,
  SubscriptionsScreen,
} from "./features/billing";
import { CallScreen, useIncomingCalls } from "./features/calls";
import { ChatScreen } from "./features/chat";
import { stripeReturnUrl } from "./features/checkout";
import { GalleryScreen } from "./features/home";
import { PrivacyProvider, PrivacyScreen, usePrivacy } from "./features/privacy";
import { LegalDocument } from "./features/verification-webview";
import { trackScreen } from "./native/analytics";
import { setupTelemetry } from "./native/telemetry";
import {
  enabled,
  matchPath,
  parseIncoming,
  requiresAccount,
} from "./navigation/paths";
import { Frame, FrameProvider, TabsScreen } from "./navigation/shell";
import { navigation, type Routes } from "./navigation/types";
import { SessionProvider, useSession } from "./session/provider";
import { Copy, Failure, Loading, Page } from "./ui/components";
import { layout, useTheme } from "./ui/theme";

const Stack = createNativeStackNavigator<Routes>();
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15_000 } },
});
setupTelemetry();

function Screen({
  title,
  children,
  account = false,
}: {
  title: string;
  children: ReactNode;
  account?: boolean;
}) {
  const { user } = useSession();
  if (account && !user) return <Loading />;
  return (
    <Frame title={title} account={account}>
      {children}
    </Frame>
  );
}

function AppNavigation() {
  const theme = useTheme();
  const { client, generation, status, user } = useSession();
  const [ready, setReady] = useState(false);
  const [screenName, setScreenName] = useState<string>();
  const signedIn = Boolean(user);
  const state = useRef({ signedIn, status });
  state.current = { signedIn, status };
  const lastAccount = useRef<string | undefined>(undefined);
  const pending = useRef<{ input: string; local: boolean } | undefined>(
    undefined,
  );
  const protectedTarget = useRef<{ input: string; local: boolean } | undefined>(
    undefined,
  );
  const privacy = usePrivacy();
  useEffect(() => {
    if (status === "ready" && privacy.ready && screenName)
      void trackScreen(user?.id, screenName);
  }, [screenName, status, privacy.ready, user?.id]);
  const capture = useRef(privacy.capture);
  capture.current = privacy.capture;
  const { handleURLCallback } = useStripe();
  const stripeCallback = useRef(handleURLCallback);
  stripeCallback.current = handleURLCallback;

  const open = useCallback((input: string, local = false) => {
    const normalized = parseIncoming(input, config, local);
    if (!normalized) return;
    if (!navigation.isReady() || state.current.status !== "ready") {
      pending.current = { input, local };
      return;
    }
    const target = matchPath(normalized);
    const { name, params } = target;
    if (
      name === "Root" ||
      (name !== "Unknown" && !enabled(name, config, __DEV__))
    )
      return;
    if (!state.current.signedIn && requiresAccount(name)) {
      protectedTarget.current = { input, local };
      navigation.resetRoot({ index: 0, routes: [{ name: "Welcome" }] });
      return;
    }
    if (
      state.current.signedIn &&
      !requiresAccount(name) &&
      name !== "ResetPassword" &&
      name !== "VerifyEmail"
    )
      return;
    if (name === "Unknown") {
      navigation.navigate("Unknown");
    } else if (name === "ResetPassword") {
      if (params?.uid && params.token)
        navigation.navigate(name, { uid: params.uid, token: params.token });
    } else if (name === "VerifyEmail") {
      navigation.navigate(name, { token: params?.token });
    } else if (name !== "VerifyPhone") {
      navigation.navigate(name);
    }
  }, []);

  const incomingCall = useIncomingCalls(
    (route) => open(route, true),
    ready && status === "ready",
  );

  useEffect(() => {
    let alive = true;
    const accept = async (url: string) => {
      if (
        config.stripeKey &&
        Platform.OS === "ios" &&
        (url === stripeReturnUrl ||
          url.startsWith(stripeReturnUrl + "?") ||
          url.startsWith(stripeReturnUrl + "#"))
      ) {
        await stripeCallback.current(url).catch(() => false);
        return;
      }
      capture.current(url);
      open(url);
    };
    void Linking.getInitialURL()
      .then((url) => {
        if (url && alive) void accept(url);
      })
      .catch(() => undefined);
    const subscription = Linking.addEventListener(
      "url",
      ({ url }) => void accept(url),
    );
    return () => {
      alive = false;
      subscription.remove();
    };
  }, [open]);

  useEffect(() => {
    if (!ready || status !== "ready") return;
    const before = lastAccount.current;
    const account = user?.id;
    const mountedRoute = navigation.getCurrentRoute()?.name;
    lastAccount.current = account;

    if (before && before !== account) {
      queryClient.removeQueries({
        predicate: (query) =>
          query.queryKey[0] === "account" && query.queryKey[1] !== generation,
      });
      protectedTarget.current = undefined;
      pending.current = undefined;
      navigation.resetRoot({
        index: 0,
        routes: [
          {
            name: account
              ? "Home"
              : mountedRoute === "Login"
                ? "Login"
                : "Welcome",
          },
        ],
      });
    } else if (account && !before) {
      const target = protectedTarget.current;
      protectedTarget.current = undefined;
      navigation.resetRoot({ index: 0, routes: [{ name: "Home" }] });
      if (target) open(target.input, target.local);
    }
    if (pending.current) {
      const { input, local } = pending.current;
      pending.current = undefined;
      open(input, local);
    }
  }, [generation, open, ready, status, user?.id]);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (value) =>
      focusManager.setFocused(value === "active"),
    );
    return () => listener.remove();
  }, []);

  const navTheme = theme.dark ? DarkTheme : DefaultTheme;
  return (
    <NavigationContainer
      ref={navigation}
      onReady={() => {
        setReady(true);
        setScreenName(navigation.getCurrentRoute()?.name);
      }}
      onStateChange={() => setScreenName(navigation.getCurrentRoute()?.name)}
      theme={{
        ...navTheme,
        colors: {
          ...navTheme.colors,
          background: theme.background,
          primary: theme.primary,
          text: theme.text,
        },
      }}
    >
      <StatusBar barStyle={theme.dark ? "light-content" : "dark-content"} />
      <Stack.Navigator
        initialRouteName={user ? "Home" : "Welcome"}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.background },
        }}
      >
        <Stack.Screen name="Welcome">
          {() => (
            <Screen title={config.appName}>
              <WelcomeScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="Login">
          {() => (
            <Screen title="">
              <CredentialsScreen signup={false} />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="Signup">
          {() => (
            <Screen title="">
              <CredentialsScreen signup />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="ForgotPassword">
          {() => (
            <Screen title="">
              <ForgotPasswordScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="ResetPassword">
          {({ route }) => (
            <Screen title="">
              <ResetPasswordScreen
                params={route.params ?? { uid: "", token: "" }}
              />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="VerifyEmail">
          {({ route }) => (
            <Screen title="Verify email">
              <VerifyEmailScreen token={route.params?.token} />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="VerifyPhone">
          {({ route }) => (
            <Screen title="Verify phone">
              <VerifyPhoneScreen params={route.params ?? {}} />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="AuthPrivacy">
          {() => (
            <Screen title="Privacy choices">
              <PrivacyScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="Home">
          {() => <TabsScreen entry="Home" />}
        </Stack.Screen>
        <Stack.Screen name="Actions">
          {() => <TabsScreen entry="Actions" />}
        </Stack.Screen>
        <Stack.Screen name="Settings">
          {() => <TabsScreen entry="Settings" />}
        </Stack.Screen>
        {config.chat && (
          <Stack.Screen name="Chat">
            {() => (
              <Screen title="Chat" account>
                <ChatScreen />
              </Screen>
            )}
          </Stack.Screen>
        )}
        {config.calls && (
          <Stack.Screen name="Call">
            {({ route }) => <CallScreen call={route.params?.call} />}
          </Stack.Screen>
        )}
        <Stack.Screen name="Profile">
          {() => (
            <Screen title="Profile" account>
              <ProfileScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="EditProfile">
          {() => (
            <Screen title="Edit profile" account>
              <EditProfileScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="FAQ">
          {() => (
            <Screen title="Frequently asked questions" account>
              <FAQScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="Support">
          {() => (
            <Screen title="Contact support" account>
              <SupportScreen bug={false} />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="BugReport">
          {() => (
            <Screen title="Report a bug" account>
              <SupportScreen bug />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="Terms">
          {() => (
            <Screen title="Terms of service" account>
              <LegalDocument kind="terms" />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="PrivacyPolicy">
          {() => (
            <Screen title="Privacy policy" account>
              <LegalDocument kind="privacy" />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="PrivacyChoices">
          {() => (
            <Screen title="Privacy choices" account>
              <PrivacyScreen />
            </Screen>
          )}
        </Stack.Screen>
        <Stack.Screen name="DeleteAccount">
          {() => (
            <Screen title="Delete account" account>
              <DeleteAccountScreen />
            </Screen>
          )}
        </Stack.Screen>
        {config.billing && (
          <Stack.Group>
            <Stack.Screen name="Subscriptions">
              {() => (
                <Screen title="Subscriptions" account>
                  <SubscriptionsScreen />
                </Screen>
              )}
            </Stack.Screen>
            <Stack.Screen name="Store">
              {() => (
                <Screen title="Store" account>
                  <StoreScreen />
                </Screen>
              )}
            </Stack.Screen>
            <Stack.Screen name="Payments">
              {() => (
                <Screen title="Payment methods" account>
                  <PaymentsScreen />
                </Screen>
              )}
            </Stack.Screen>
            <Stack.Screen name="AddPayment">
              {() => (
                <Screen title="Add payment method" account>
                  <AddPaymentScreen />
                </Screen>
              )}
            </Stack.Screen>
          </Stack.Group>
        )}
        <Stack.Screen name="AccountVerifyEmail">
          {({ route }) => (
            <Screen title="Verify email" account>
              <VerifyEmailScreen token={route.params?.token} />
            </Screen>
          )}
        </Stack.Screen>
        {__DEV__ && (
          <Stack.Screen name="Gallery">
            {() => (
              <Screen title="UI elements" account>
                <GalleryScreen />
              </Screen>
            )}
          </Stack.Screen>
        )}
        <Stack.Screen name="Unknown">
          {() => (
            <Screen title="Page unavailable">
              <Page>
                <Copy>This page could not be found.</Copy>
              </Page>
            </Screen>
          )}
        </Stack.Screen>
      </Stack.Navigator>
      {incomingCall}
      {status !== "ready" && (
        <SafeAreaView
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: theme.background,
          }}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              padding: 20,
              width: "100%",
              maxWidth: layout.form,
              alignSelf: "center",
            }}
          >
            {status === "loading" ? (
              <Loading label="Restoring your session…" />
            ) : (
              <Failure
                error="Could not restore your session."
                retry={() => void client.restore()}
              />
            )}
          </View>
        </SafeAreaView>
      )}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <QueryClientProvider client={queryClient}>
          <PrivacyProvider>
            <StripeProvider
              publishableKey={config.stripeKey ?? ""}
              urlScheme={config.scheme}
            >
              <BillingProvider>
                <FrameProvider>
                  <AppNavigation />
                </FrameProvider>
              </BillingProvider>
            </StripeProvider>
          </PrivacyProvider>
        </QueryClientProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
