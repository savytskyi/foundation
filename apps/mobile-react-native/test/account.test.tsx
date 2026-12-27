import { beforeEach, expect, jest, test } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert, Platform } from "react-native";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { api } from "../src/api/operations";
import type { User } from "../src/api/models";
import {
  DeleteAccountScreen,
  ProfileScreen,
  EditProfileScreen,
  FAQScreen,
  SettingsScreen,
  SupportScreen,
} from "../src/features/account";
import { ApiError, SessionClient } from "../src/session/client";
import type { ReactNode } from "react";

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockClient: SessionClient;
const customer: User = {
  id: "customer",
  name: "Customer",
  email: "customer@example.com",
  emailVerified: true,
};
const requests: {
  path: string;
  method: string | undefined;
  body: unknown;
  auth: string | null;
}[] = [];
let response: (request: (typeof requests)[number]) => Response;

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    canGoBack: () => true,
    goBack: mockGoBack,
  }),
}));
jest.mock("../src/config", () => ({ privacyAvailable: true }));
jest.mock("../src/native/push", () => ({
  unregisterPush: jest.fn(async () => undefined),
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));
const mockPickPhoto = jest.fn<() => Promise<unknown>>();
const mockResize = jest.fn();
const mockSaveImage = jest.fn<
  (options: unknown) => Promise<{ base64: string }>
>(async () => ({ base64: "fixture-image" }));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: () => mockPickPhoto(),
}));
jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: {
    manipulate: () => ({
      resize: mockResize,
      renderAsync: async () => ({ saveAsync: mockSaveImage }),
    }),
  },
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  requests.length = 0;
  response = () =>
    Response.json({ error: "Unexpected request" }, { status: 500 });
  mockClient = new SessionClient(
    "https://foundation.example",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, options) => {
      const request = {
        path: new URL(url).pathname,
        method: options?.method,
        body: options?.body ? JSON.parse(String(options.body)) : undefined,
        auth: new Headers(options?.headers).get("authorization"),
      };
      requests.push(request);
      return response(request);
    },
  );
  await mockClient.signIn(
    { user: customer, access: "customer-token", refresh: "refresh" },
    0,
  );
});

function show(screen: ReactNode) {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={cache}>{screen}</QueryClientProvider>,
  );
}

test("a bug report validates input, retains it on a server failure, and returns after retry", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<SupportScreen bug />);
    fireEvent.press(screen.getByRole("button", { name: "Send bug report" }));
    expect(screen.getByText("Use between 1 and 200 characters.")).toBeTruthy();
    expect(requests).toHaveLength(0);

    const subject = "Profile update fails";
    const detail = "Open profile and change the name.";
    fireEvent.changeText(screen.getByLabelText("Bug title"), subject);
    fireEvent.changeText(screen.getByLabelText("Steps to reproduce"), detail);
    response = () =>
      Response.json({ error: "Try again later" }, { status: 503 });
    fireEvent.press(screen.getByRole("button", { name: "Send bug report" }));
    expect(await screen.findByText("Try again later")).toBeTruthy();
    expect(screen.getByDisplayValue(subject)).toBeTruthy();

    response = () => Response.json({ message: "sent", requestId: "ticket" });
    fireEvent.press(screen.getByRole("button", { name: "Send bug report" }));
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Bug report sent."));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      path: api.support.path,
      method: "POST",
      auth: "Bearer customer-token",
      body: {
        title: subject,
        description: detail,
        isBugReport: true,
        email: customer.email,
      },
    });
  } finally {
    alert.mockRestore();
  }
});

test("FAQ retries transport errors, decodes the legacy response, and toggles an answer", async () => {
  response = () =>
    Response.json({ error: "Offline for maintenance" }, { status: 503 });
  show(<FAQScreen />);
  expect(await screen.findByText("Offline for maintenance")).toBeTruthy();
  response = () =>
    Response.json({
      faqs: [
        {
          id: "one",
          question: "Can I restore purchases?",
          answer: "Open Subscriptions.",
        },
      ],
    });
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  const question = await screen.findByRole("button", {
    name: "Can I restore purchases?",
  });
  expect(screen.queryByText("Open Subscriptions.")).toBeNull();
  fireEvent.press(question);
  expect(screen.getByText("Open Subscriptions.")).toBeTruthy();
  fireEvent.press(question);
  expect(screen.queryByText("Open Subscriptions.")).toBeNull();
});

test("saving a profile refreshes the session before returning", async () => {
  const updated = { ...customer, name: "Updated Customer", bio: "New bio" };
  response = ({ path }) => {
    if (path === api.updateProfile.path) return Response.json(updated);
    if (path === api.me.path) return Response.json(updated);
    throw new ApiError("Unexpected path", 500);
  };
  show(<EditProfileScreen />);
  fireEvent.changeText(screen.getByLabelText("Full name"), updated.name);
  fireEvent.changeText(screen.getByLabelText("Bio"), updated.bio);
  fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  expect(requests.map(({ path }) => path)).toEqual([
    api.updateProfile.path,
    api.me.path,
  ]);
  expect(requests[0]?.body).toMatchObject({
    name: updated.name,
    bio: updated.bio,
  });
  expect(mockClient.snapshot().user).toMatchObject(updated);
});

test("settings confirms logout, revokes the token, and retires account state", async () => {
  response = () => new Response(null, { status: 204 });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<SettingsScreen />);
    fireEvent.press(screen.getByRole("button", { name: "Log out" }));
    expect(mockClient.snapshot().user?.id).toBe(customer.id);
    const buttons = alert.mock.calls[0]?.[2];
    await act(async () => {
      buttons?.find((button) => button.style === "destructive")?.onPress?.();
    });
    await waitFor(() => expect(mockClient.snapshot().user).toBeUndefined());
    expect(requests[0]).toMatchObject({
      path: api.logout.path,
      auth: "Bearer customer-token",
      body: { refreshToken: "refresh" },
    });
  } finally {
    alert.mockRestore();
  }
});

test("account deletion is confirmed explicitly and warns about an active store subscription", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    response = () => Response.json({ activeStoreSubscriptions: ["APPLE"] });
    show(<DeleteAccountScreen />);
    const button = screen.getByRole("button", { name: "Delete account" });
    expect(button).toBeDisabled();
    fireEvent.changeText(screen.getByLabelText("Password"), "password-fixture");
    fireEvent.changeText(
      screen.getByLabelText("Type DELETE to confirm"),
      "DELETE",
    );
    fireEvent.press(
      screen.getByRole("checkbox", {
        name: "I understand the consequences of deleting my account",
      }),
    );
    fireEvent.press(button);
    expect(screen.getByText("Delete your account?")).toBeTruthy();
    expect(requests).toHaveLength(0);
    fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(mockClient.snapshot().user).toBeUndefined());
    expect(requests[0]).toMatchObject({
      path: api.deleteAccount.path,
      method: "DELETE",
      body: { password: "password-fixture" },
    });
    expect(alert).toHaveBeenCalledWith(
      "Account deleted",
      "Cancel your active subscriptions in the App Store.",
    );
  } finally {
    alert.mockRestore();
  }
});

test("profile keeps the cached account available when a refresh fails", async () => {
  response = () =>
    Response.json({ error: "Offline for maintenance" }, { status: 503 });
  show(<ProfileScreen />);
  expect(screen.getByText(customer.name)).toBeTruthy();
  expect(await screen.findByText("Offline for maintenance")).toBeTruthy();
  expect(screen.getByText(customer.name)).toBeTruthy();
});

test("birthday input rejects nonexistent dates and sends a calendar date without timezone drift", async () => {
  response = ({ path }) =>
    path === api.me.path
      ? Response.json(customer)
      : new Response(null, { status: 204 });
  show(<EditProfileScreen />);
  fireEvent.press(screen.getByRole("button", { name: /Birthday/ }));
  fireEvent.changeText(
    screen.getByLabelText("Date (YYYY-MM-DD)"),
    "2001-02-29",
  );
  fireEvent.press(screen.getByRole("button", { name: "Set birthday" }));
  expect(
    screen.getByText("Enter a valid date between 1900 and today."),
  ).toBeTruthy();
  fireEvent.changeText(
    screen.getByLabelText("Date (YYYY-MM-DD)"),
    "2000-02-29",
  );
  fireEvent.press(screen.getByRole("button", { name: "Set birthday" }));
  fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
  expect(requests[0]?.body).toMatchObject({
    birthdate: "2000-02-29T00:00:00.000Z",
  });
});

test("email change requests reauthentication and keeps the existing session email until verification", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    response = ({ path, body }) => {
      if (path === api.me.path) return Response.json(customer);
      if (
        path === api.requestEmailUpdate.path &&
        !(body as { password?: string }).password
      )
        return Response.json(
          { error: "Password required", code: "PASSWORD_REQUIRED" },
          { status: 400 },
        );
      return new Response(null, { status: 204 });
    };
    show(<EditProfileScreen />);
    fireEvent.changeText(screen.getByLabelText("Email"), "new@example.com");
    fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Confirm your password")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Password"), "password-fixture");
    fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(
      requests
        .filter(({ path }) => path === api.requestEmailUpdate.path)
        .map(({ body }) => body),
    ).toEqual([
      { newEmail: "new@example.com" },
      { newEmail: "new@example.com", password: "password-fixture" },
    ]);
    expect(mockClient.snapshot().user?.email).toBe(customer.email);
    expect(alert).toHaveBeenCalledWith(
      "Check your new email address",
      expect.any(String),
    );
  } finally {
    alert.mockRestore();
  }
});

test("photo selection cancellation makes no request and large images resize before account-scoped upload", async () => {
  mockPickPhoto
    .mockResolvedValueOnce({ canceled: true })
    .mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///avatar.jpg", width: 1400, height: 1900 }],
    });
  const updated = {
    ...customer,
    profilePhotoUrl: "https://api.example.com/avatar.jpg",
  };
  response = ({ path }) =>
    path === api.me.path
      ? Response.json(updated)
      : new Response(null, { status: 204 });
  show(<EditProfileScreen />);
  fireEvent.press(screen.getByRole("button", { name: "Change photo" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Change photo" })).toBeEnabled(),
  );
  expect(requests).toHaveLength(0);
  fireEvent.press(screen.getByRole("button", { name: "Change photo" }));
  expect(await screen.findByText("Profile photo updated.")).toBeTruthy();
  expect(mockResize).toHaveBeenCalledWith({ height: 1024 });
  expect(mockSaveImage).toHaveBeenCalledWith({
    format: "jpeg",
    compress: 0.85,
    base64: true,
  });
  expect(requests[0]).toMatchObject({
    path: api.uploadPhoto.path,
    body: { imageBase64: "fixture-image" },
    auth: "Bearer customer-token",
  });
  expect(mockClient.snapshot().user?.profilePhotoUrl).toBe(
    updated.profilePhotoUrl,
  );
});

test("settings links keep account, support, legal and deletion destinations distinct", () => {
  show(<SettingsScreen />);
  const destinations = [
    ["View profile", "Profile"],
    ["Edit profile", "EditProfile"],
    ["Privacy choices", "PrivacyChoices"],
    ["Frequently asked questions", "FAQ"],
    ["Contact support", "Support"],
    ["Report a bug", "BugReport"],
    ["Terms of service", "Terms"],
    ["Delete account", "DeleteAccount"],
  ];
  for (const [label, route] of destinations) {
    fireEvent.press(screen.getByText(label!));
    expect(mockNavigate).toHaveBeenLastCalledWith(route);
  }
  for (const entry of screen.getAllByText(/Privacy (policy|settings)/)) {
    fireEvent.press(entry);
    expect(mockNavigate).toHaveBeenLastCalledWith("PrivacyPolicy");
  }
  expect(requests).toHaveLength(0);
});

test("profile exposes verification and editing with cached phone, biography and date", async () => {
  const account = {
    ...customer,
    emailVerified: false,
    phoneNumber: "+14155550123",
    birthdate: "2000-02-29",
    bio: "Hello",
    profilePhotoUrl: "https://example.com/avatar.jpg",
  };
  await mockClient.updateUser(account, 1);
  response = () => Response.json(account);
  show(<ProfileScreen />);
  expect(screen.getByText("+14155550123")).toBeTruthy();
  expect(screen.getByText("Hello")).toBeTruthy();
  expect(screen.getByText(/2000/)).toBeTruthy();
  fireEvent.press(screen.getByText("Verify email"));
  expect(mockNavigate).toHaveBeenLastCalledWith("AccountVerifyEmail");
  fireEvent.press(screen.getByText("Edit profile"));
  expect(mockNavigate).toHaveBeenLastCalledWith("EditProfile");
});

test("support can omit an email after rejecting an invalid email", async () => {
  response = () => Response.json({ message: "Accepted", requestId: "ticket" });
  show(<SupportScreen bug={false} />);
  fireEvent.changeText(
    screen.getByLabelText("Subject"),
    "  Account question  ",
  );
  fireEvent.changeText(
    screen.getByLabelText("How can we help?"),
    "Where can I update my information?",
  );
  fireEvent.changeText(screen.getByLabelText(/Email/), "invalid");
  fireEvent.press(screen.getByRole("button", { name: "Send support request" }));
  expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
  expect(requests).toHaveLength(0);
  fireEvent.changeText(screen.getByLabelText(/Email/), "");
  fireEvent.press(screen.getByRole("button", { name: "Send support request" }));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  expect(requests[0]?.body).toEqual({
    title: "Account question",
    description: "Where can I update my information?",
    isBugReport: false,
  });
});

test("delete confirmation can be canceled and a server rejection leaves the session active", async () => {
  response = () =>
    Response.json({ error: "Password does not match" }, { status: 403 });
  show(<DeleteAccountScreen />);
  fireEvent.changeText(
    screen.getByLabelText("Type DELETE to confirm"),
    "DELETE",
  );
  fireEvent.press(screen.getByRole("checkbox", { name: /I understand/ }));
  const deleteAccount = () =>
    fireEvent.press(screen.getByRole("button", { name: "Delete account" }));
  deleteAccount();
  fireEvent.press(screen.getAllByRole("button", { name: "Cancel" }).at(-1)!);
  expect(screen.queryByText("Delete your account?")).toBeNull();
  expect(requests).toHaveLength(0);
  deleteAccount();
  fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
  expect(await screen.findByText("Password does not match")).toBeTruthy();
  expect(requests[0]?.body).toEqual({});
  expect(mockClient.snapshot().user?.id).toBe(customer.id);
});

test("native Android birthday selection submits the selected local day", async () => {
  const previous = Platform.OS;
  try {
    Platform.OS = "android";
    response = ({ path }) =>
      path === api.me.path
        ? Response.json(customer)
        : new Response(null, { status: 204 });
    show(<EditProfileScreen />);
    fireEvent.press(screen.getByRole("button", { name: /Birthday/ }));
    fireEvent.press(screen.getByRole("button", { name: /calendar/i }));
    const onChange = jest.mocked(DateTimePickerAndroid.open).mock.lastCall?.[0]
      ?.onChange;
    expect(onChange).toBeDefined();
    const date = new Date(1999, 11, 31);
    act(() =>
      onChange?.(
        {
          type: "set",
          nativeEvent: { timestamp: date.getTime(), utcOffset: 0 },
        },
        date,
      ),
    );
    expect(screen.getByDisplayValue("1999-12-31")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Set birthday" }));
    fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(requests[0]?.body).toMatchObject({
      birthdate: "1999-12-31T00:00:00.000Z",
    });
  } finally {
    Platform.OS = previous;
  }
});
