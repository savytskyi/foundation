import { beforeEach, expect, jest, test } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import {
  CredentialsScreen,
  ForgotPasswordScreen,
  ResetPasswordScreen,
  VerifyEmailScreen,
  VerifyPhoneScreen,
  WelcomeScreen,
} from "../src/features/auth";
import { config } from "../src/config";
import { appleNativeAvailable, googleCredential } from "../src/native/social";
import { api } from "../src/api/operations";
import { ApiError } from "../src/session/client";
import { Alert, Platform } from "react-native";
import { Button as MockButton } from "../src/ui/components";

const mockRequest = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockAccount = {
  id: "customer",
  name: "Customer",
  email: "customer@example.com",
  emailVerified: false,
};
let mockUser: typeof mockAccount | undefined;
const mockNavigate = jest.fn();
const mockReset = jest.fn();
const mockRetire = jest.fn();
const mockUpdate = jest.fn();
const mockValidate = jest.fn(async () => undefined);
beforeEach(() => {
  jest.clearAllMocks();
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ native: false, web: false });
  mockUser = undefined;
});
const mockSignIn = jest.fn();
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate, reset: mockReset }),
}));
jest.mock("../src/config", () => ({
  config: { phone: true },
  privacyAvailable: false,
}));
jest.mock("../src/features/privacy", () => ({
  usePrivacy: () => ({ authFields: () => ({}) }),
}));
jest.mock("../src/features/verification-webview", () => ({
  LegalDocument: ({ kind }: { kind: string }) => {
    const { Text } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return <Text>{kind === "terms" ? "Hosted terms" : "Hosted privacy"}</Text>;
  },
  HumanVerification: ({ done }: { done: (token: string) => void }) => (
    <MockButton
      label="Confirm challenge"
      onPress={() => done("fixture-turnstile")}
    />
  ),
}));
jest.mock("../src/native/social", () => ({
  appleCredential: jest.fn(),
  appleNativeAvailable: jest.fn(),
  facebookCredential: jest.fn(),
  googleCredential: jest.fn(),
}));
jest.mock("../src/native/analytics", () => ({ recordLogin: jest.fn() }));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({
    generation: 0,
    user: mockUser,
    client: {
      request: mockRequest,
      signIn: mockSignIn,
      retire: mockRetire,
      updateUser: mockUpdate,
      validate: mockValidate,
    },
  }),
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return { SafeAreaView: View };
});

function show(element: React.ReactNode, queryApple = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, staleTime: Infinity } },
  });
  if (!queryApple) client.setQueryData(["apple-capability"], false);
  return render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
}

test("registration shows errors for invalid input and requires the terms checkbox", () => {
  show(<CredentialsScreen signup />);
  fireEvent.press(screen.getByTestId("auth-submit"));
  expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
  expect(screen.getByText("Use between 8 and 72 characters.")).toBeTruthy();
  expect(
    screen.getByText(
      "Accept the Terms of Service and Privacy Policy to continue.",
    ),
  ).toBeTruthy();
  expect(mockSignIn).not.toHaveBeenCalled();
});

test("an unconfigured Apple integration never requests provider capability", async () => {
  show(<CredentialsScreen signup={false} />, true);
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(mockRequest).not.toHaveBeenCalled();
});

test("signed-out registration can open both documents without changing assent", () => {
  show(<CredentialsScreen signup />);
  const consent = () =>
    screen.getByRole("checkbox", {
      name: "I agree to the Terms of Service and Privacy Policy",
    });
  fireEvent.press(screen.getByRole("button", { name: "Terms of Service" }));
  expect(screen.getByText("Hosted terms")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Close document" }));
  fireEvent.press(screen.getByRole("button", { name: "Privacy Policy" }));
  expect(screen.getByText("Hosted privacy")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Close document" }));
  expect(consent()).not.toBeChecked();
});

test("phone country search uses the app's English labels", () => {
  show(<CredentialsScreen signup={false} />);
  fireEvent.press(screen.getByRole("button", { name: "Phone" }));
  fireEvent.press(screen.getByRole("button", { name: /^US/ }));
  fireEvent.changeText(screen.getByLabelText("Search"), "Slovenia");
  fireEvent.press(screen.getByRole("button", { name: /Slovenia/ }));
  expect(screen.getByRole("button", { name: /^SI/ })).toBeTruthy();
});

test("welcome keeps optional sign-in providers hidden and opens the email forms", () => {
  show(<WelcomeScreen />);
  expect(screen.queryByText("Continue with Apple")).toBeNull();
  expect(screen.queryByText("Continue with Google")).toBeNull();
  expect(screen.queryByText("Continue with Facebook")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: /sign in/i }));
  expect(mockNavigate).toHaveBeenCalledWith("Login");
});

test("email sign-in keeps the form after refusal and commits the next successful session", async () => {
  mockRequest.mockRejectedValueOnce(new ApiError("Invalid credentials", 401));
  const result = { user: mockAccount, access: "access", refresh: "refresh" };
  mockRequest.mockResolvedValueOnce(result);
  show(<CredentialsScreen signup={false} />);
  fireEvent.changeText(
    screen.getByLabelText("Email"),
    " customer@example.com ",
  );
  fireEvent.changeText(screen.getByLabelText("Password"), "password-fixture");
  fireEvent.press(screen.getByTestId("auth-submit"));
  expect(await screen.findByText("Invalid credentials")).toBeTruthy();
  expect(mockSignIn).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId("auth-submit"));
  await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith(result, 0));
  expect(mockRequest).toHaveBeenLastCalledWith(
    api.login,
    expect.objectContaining({
      body: { email: "customer@example.com", password: "password-fixture" },
    }),
  );
});

test("password reset requests disclose no account existence and send the trimmed address", async () => {
  show(<ForgotPasswordScreen />);
  fireEvent.press(screen.getByRole("button", { name: "Send reset link" }));
  expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
  fireEvent.changeText(
    screen.getByLabelText("Email"),
    " customer@example.com ",
  );
  fireEvent.press(screen.getByRole("button", { name: "Send reset link" }));
  expect(
    await screen.findByText(/If an account exists for customer@example.com/),
  ).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(api.forgotPassword, {
    body: { email: "customer@example.com" },
  });
});

test("reset validates matching passwords and retires the authenticated session after success", async () => {
  mockUser = mockAccount;
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(
      <ResetPasswordScreen params={{ uid: "customer", token: "mail-token" }} />,
    );
    fireEvent.changeText(
      screen.getByLabelText("New password"),
      "fresh-password",
    );
    fireEvent.changeText(
      screen.getByLabelText("Confirm password"),
      "other-password",
    );
    fireEvent.press(screen.getByRole("button", { name: "Reset password" }));
    expect(screen.getByText("Passwords must match.")).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    fireEvent.changeText(
      screen.getByLabelText("Confirm password"),
      "fresh-password",
    );
    fireEvent.press(screen.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(mockRetire).toHaveBeenCalledWith(0));
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Login" }],
    });
    expect(mockRequest).toHaveBeenCalledWith(api.resetPassword, {
      generation: 0,
      params: { uid: "customer", token: "mail-token" },
      body: { password: "fresh-password" },
    });
  } finally {
    alert.mockRestore();
  }
});

test("email verification refreshes the current user only when the link represents their account", async () => {
  mockUser = mockAccount;
  const user = { ...mockAccount, emailVerified: true };
  mockRequest.mockResolvedValue({ success: true, user });
  show(<VerifyEmailScreen token="mail-token" />);
  expect(await screen.findByText("Email verified")).toBeTruthy();
  expect(mockUpdate).toHaveBeenCalledWith(user, 0);
  expect(mockValidate).toHaveBeenCalledWith(0);
  expect(mockRequest).toHaveBeenCalledWith(api.verifyEmail, {
    generation: 0,
    query: { token: "mail-token" },
  });
});

test("pending email verification can resend and reports the result", async () => {
  mockUser = mockAccount;
  show(<VerifyEmailScreen />);
  fireEvent.press(screen.getByRole("button", { name: "Resend verification" }));
  expect(await screen.findByText("Verification email sent.")).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(api.resendEmail, { generation: 0 });
  fireEvent.press(screen.getByRole("button", { name: /verified.*refresh/i }));
  await waitFor(() => expect(mockValidate).toHaveBeenCalledWith(0));
});

test("a transient verification failure can retry the same link", async () => {
  mockRequest
    .mockRejectedValueOnce(new Error("Service unavailable"))
    .mockResolvedValueOnce({ success: true });
  show(<VerifyEmailScreen token="same-link" />);
  fireEvent.press(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Email verified")).toBeTruthy();
  expect(mockRequest.mock.calls).toEqual(
    Array.from({ length: 2 }, () => [
      api.verifyEmail,
      { generation: 0, query: { token: "same-link" } },
    ]),
  );
});

test("phone verification gates resending by time and requires a fresh challenge", async () => {
  jest.useFakeTimers();
  try {
    const phone = "+14155550123";
    show(
      <VerifyPhoneScreen
        params={{ phone, isRegistration: "true", name: "Customer" }}
      />,
    );
    fireEvent.press(screen.getByRole("button", { name: "Verify phone" }));
    expect(screen.getByText("Enter 4 to 10 digits.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Resend in/ })).toBeDisabled();
    act(() => jest.advanceTimersByTime(60_000));
    fireEvent.press(screen.getByRole("button", { name: "Resend code" }));
    fireEvent.press(screen.getByRole("button", { name: "Confirm challenge" }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(api.phoneRequest, {
        generation: 0,
        body: { phoneNumber: phone, turnstileToken: "fixture-turnstile" },
      }),
    );
    expect(screen.getByRole("button", { name: /Resend in/ })).toBeDisabled();
    mockRequest.mockResolvedValueOnce({ user: mockAccount });
    fireEvent.changeText(screen.getByLabelText("Verification code"), "123456");
    fireEvent.press(screen.getByRole("button", { name: "Verify phone" }));
    await waitFor(() => expect(mockSignIn).toHaveBeenCalled());
    expect(mockRequest).toHaveBeenLastCalledWith(api.phoneVerify, {
      generation: 0,
      body: {
        phoneNumber: phone,
        verificationCode: "123456",
        name: "Customer",
      },
    });
  } finally {
    jest.useRealTimers();
  }
});

test("phone registration collects a fresh challenge after SMS failure and preserves the verified name", async () => {
  show(<CredentialsScreen signup />);
  fireEvent.press(screen.getByRole("button", { name: "Phone" }));
  fireEvent.changeText(screen.getByLabelText("Full name"), " Customer ");
  fireEvent.press(
    screen.getByRole("checkbox", {
      name: "I agree to the Terms of Service and Privacy Policy",
    }),
  );
  fireEvent.press(screen.getByTestId("auth-submit"));
  expect(screen.getByText("Enter a valid phone number.")).toBeTruthy();
  expect(mockRequest).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText("Phone number"), "4155550123");
  mockRequest.mockRejectedValueOnce(
    new ApiError("SMS temporarily unavailable", 503),
  );
  fireEvent.press(screen.getByTestId("auth-submit"));
  fireEvent.press(screen.getByRole("button", { name: "Confirm challenge" }));
  expect(await screen.findByText("SMS temporarily unavailable")).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "Verify you are human" }));
  fireEvent.press(screen.getByRole("button", { name: "Confirm challenge" }));
  fireEvent.press(screen.getByTestId("auth-submit"));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith("VerifyPhone", {
      phone: "+14155550123",
      name: "Customer",
      isRegistration: "true",
    }),
  );
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(mockRequest).toHaveBeenLastCalledWith(api.phoneRequest, {
    generation: 0,
    body: { phoneNumber: "+14155550123", turnstileToken: "fixture-turnstile" },
  });
});

test("email registration rejects mismatched passwords and submits trimmed identity", async () => {
  const identity = { user: mockAccount, access: "new", refresh: "new" };
  mockRequest.mockResolvedValueOnce(identity);
  show(<CredentialsScreen signup />);
  fireEvent.changeText(screen.getByLabelText("Full name"), " Customer ");
  fireEvent.changeText(
    screen.getByLabelText("Email"),
    " customer@example.com ",
  );
  fireEvent.changeText(screen.getByLabelText("Password"), "password-fixture");
  fireEvent.changeText(
    screen.getByLabelText("Confirm password"),
    "another-password",
  );
  fireEvent.press(
    screen.getByRole("checkbox", {
      name: "I agree to the Terms of Service and Privacy Policy",
    }),
  );
  fireEvent.press(screen.getByTestId("auth-submit"));
  expect(screen.getByText("Passwords must match.")).toBeTruthy();
  expect(mockRequest).not.toHaveBeenCalled();
  fireEvent.changeText(
    screen.getByLabelText("Confirm password"),
    "password-fixture",
  );
  fireEvent.press(screen.getByTestId("auth-submit"));
  await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith(identity, 0));
  expect(mockRequest).toHaveBeenCalledWith(api.register, {
    generation: 0,
    body: {
      name: "Customer",
      email: "customer@example.com",
      password: "password-fixture",
    },
  });
});

test.each(["ios", "android"] as const)(
  "social provider visibility and sign-in on %s",
  async (platform) => {
    const original = { ...config };
    const os = Platform.OS;
    try {
      Platform.OS = platform;
      Object.assign(config, {
        appleIos: true,
        appleServiceId: "service",
        appleRedirectUri: "https://example.com/callback",
        googleWebClientId: "client",
        googleIos: false,
        facebook: true,
      });
      jest.mocked(appleNativeAvailable).mockResolvedValue(true);
      mockRequest.mockResolvedValueOnce({ native: true, web: true });
      show(<WelcomeScreen />, true);
      expect(await screen.findByText("Continue with Apple")).toBeTruthy();
      expect(mockRequest).toHaveBeenCalledWith(api.appleAvailability);
      if (platform === "ios") {
        expect(appleNativeAvailable).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Continue with Google")).toBeNull();
      } else {
        expect(appleNativeAvailable).not.toHaveBeenCalled();
        const google = () =>
          screen.getByRole("button", { name: "Continue with Google" });
        jest.mocked(googleCredential).mockResolvedValueOnce(undefined);
        await act(async () => fireEvent.press(google()));
        expect(mockRequest).toHaveBeenCalledTimes(1);
        const credentials = { authToken: "native-id" };
        jest.mocked(googleCredential).mockResolvedValue(credentials);
        mockRequest.mockRejectedValueOnce(
          new ApiError("Google account is unavailable", 403),
        );
        fireEvent.press(google());
        expect(
          await screen.findByText("Google account is unavailable"),
        ).toBeTruthy();
        expect(mockSignIn).not.toHaveBeenCalled();
        const identity = {
          user: mockAccount,
          access: "native",
          refresh: "native",
        };
        mockRequest.mockResolvedValueOnce(identity);
        fireEvent.press(google());
        await waitFor(() =>
          expect(mockSignIn).toHaveBeenCalledWith(identity, 0),
        );
        expect(mockRequest).toHaveBeenLastCalledWith(api.google, {
          generation: 0,
          body: credentials,
        });
      }
      expect(
        screen.getByRole("button", { name: "Continue with Facebook" }),
      ).toBeEnabled();
      fireEvent.press(
        screen.getByRole("button", { name: "Create an account" }),
      );
      expect(mockNavigate).toHaveBeenCalledWith("Signup");
    } finally {
      Platform.OS = os;
      config.appleIos = original.appleIos;
      config.appleServiceId = original.appleServiceId;
      config.appleRedirectUri = original.appleRedirectUri;
      config.googleWebClientId = original.googleWebClientId;
      config.googleIos = original.googleIos;
      config.facebook = original.facebook;
    }
  },
);

test("switching away from phone entry resets its validation and opens account recovery", () => {
  show(<CredentialsScreen signup={false} />);
  fireEvent.press(screen.getByRole("button", { name: "Phone" }));
  fireEvent.press(screen.getByTestId("auth-submit"));
  expect(screen.getByText("Enter a valid phone number.")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Email" }));
  expect(screen.queryByText("Enter a valid email address.")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "Forgot password?" }));
  expect(mockNavigate).toHaveBeenLastCalledWith("ForgotPassword");
  fireEvent.press(screen.getByRole("button", { name: /Need an account/ }));
  expect(mockNavigate).toHaveBeenLastCalledWith("Signup");
  expect(mockRequest).not.toHaveBeenCalled();
});

test("incomplete password and phone links leave the user a path back to sign-in", () => {
  const view = render(<ResetPasswordScreen params={{ uid: "", token: "" }} />);
  expect(screen.getByText("This reset link is invalid.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "Back to sign in" }));
  expect(mockNavigate).toHaveBeenCalledWith("Login");
  view.unmount();
  render(<VerifyPhoneScreen params={{}} />);
  expect(screen.getByText(/phone number is missing/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Verify phone" })).toBeDisabled();
  fireEvent.press(screen.getByRole("button", { name: "Back to sign in" }));
  expect(mockNavigate).toHaveBeenCalledTimes(2);
  expect(mockRequest).not.toHaveBeenCalled();
});

test("expired email verification is recoverable and a valid signed-out link returns to welcome", async () => {
  jest.useFakeTimers();
  try {
    mockRequest.mockResolvedValueOnce({ success: false });
    const view = show(<VerifyEmailScreen token="expired" />);
    expect(
      await screen.findByText("This verification link is invalid or expired."),
    ).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(2000));
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole("button", { name: "Back to welcome" }));
    expect(mockNavigate).toHaveBeenCalledWith("Welcome");
    view.unmount();
    mockRequest.mockResolvedValueOnce({ success: true, user: mockAccount });
    show(<VerifyEmailScreen token="valid" />);
    expect(await screen.findByText("Email verified")).toBeTruthy();
    expect(mockUpdate).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTimeAsync(2000));
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockNavigate).toHaveBeenLastCalledWith("Welcome");
  } finally {
    jest.useRealTimers();
  }
});
