import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, useWindowDimensions, View } from "react-native";
import { Frame, FrameProvider, TabsScreen } from "../src/navigation/shell";
import { ActionsScreen, GalleryScreen, HomeScreen } from "../src/features/home";
import { config } from "../src/config";
import { api } from "../src/api/operations";
import { ApiError } from "../src/session/client";

const mockNavigate = jest.fn();
const mockBack = jest.fn();
let mockCanGoBack = false;
const mockRequest = jest.fn<
  (operation: unknown, options: unknown) => Promise<{ message?: string }>
>(async () => ({ message: "Test queued" }));
const mockPage = jest.fn();
let mockWidth = 390;
let mockVerified = true;
jest.mock("react-native", () => {
  const actual =
    jest.requireActual<typeof import("react-native")>("react-native");
  return Object.create(actual, {
    useWindowDimensions: {
      value: jest.fn(() => ({
        width: mockWidth,
        height: 850,
        scale: 2,
        fontScale: 1,
      })),
    },
  });
});
jest.mock("react-native-pager-view", () => {
  const react = jest.requireActual<typeof import("react")>("react");
  const { View: NativeView } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    __esModule: true,
    default: react.forwardRef(function Pager(props: object, ref) {
      react.useImperativeHandle(ref, () => ({
        setPage: (...args: unknown[]) => mockPage(...args),
        setPageWithoutAnimation: jest.fn(),
      }));
      return <NativeView testID="pager" {...props} />;
    }),
  };
});
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    canGoBack: () => mockCanGoBack,
    goBack: mockBack,
  }),
  useRoute: () => ({ name: "Home", key: "Home" }),
}));
jest.mock("../src/config", () => ({
  config: { appName: "Foundation", actions: true, chat: true, billing: true },
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({
    user: {
      id: "customer",
      name: "Customer",
      email: "customer@example.com",
      emailVerified: mockVerified,
    },
    generation: 1,
    client: { request: mockRequest },
  }),
}));
jest.mock("../src/features/account", () => ({
  Avatar: () => null,
  SettingsScreen: () => null,
  useLogout: () => ({ confirm: jest.fn() }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(config, { chat: true, billing: true });
  mockWidth = 390;
  mockCanGoBack = false;
  mockVerified = true;
});

test("phone tab selection follows native swipes; the drawer opens a destination", () => {
  render(
    <FrameProvider>
      <TabsScreen entry="Home" />
    </FrameProvider>,
  );
  expect(screen.getByText("Welcome, Customer")).toBeTruthy();
  fireEvent.press(screen.getByRole("tab", { name: "Actions" }));
  expect(mockPage).toHaveBeenCalledWith(1);
  fireEvent(screen.getByTestId("pager"), "pageSelected", {
    nativeEvent: { position: 1 },
  });
  expect(screen.getByRole("tab", { name: "Actions" })).toHaveProp(
    "accessibilityState",
    { selected: true },
  );
  fireEvent.press(screen.getByRole("button", { name: "Menu" }));
  fireEvent.press(screen.getByRole("button", { name: "Profile" }));
  expect(mockNavigate).toHaveBeenCalledWith("Profile");
  expect(screen.queryByRole("button", { name: "Dismiss menu" })).toBeNull();
});

test("wide navigation collapses accessibly and hides disabled features", () => {
  mockWidth = 1050;
  Object.assign(config, { chat: false, billing: false });
  render(
    <FrameProvider>
      <TabsScreen entry="Home" />
    </FrameProvider>,
  );
  expect(useWindowDimensions).toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Chat" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Subscriptions/ })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Home" })).toBeNull();
  expect(screen.getByRole("button", { name: "Settings" })).toHaveProp(
    "accessibilityLabel",
    "Settings",
  );
  fireEvent.press(screen.getByRole("button", { name: "Collapse menu" }));
  expect(screen.getByRole("button", { name: "Expand menu" })).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Settings" }));
  expect(mockNavigate).toHaveBeenCalledWith("Settings");
});

test("the verification banner submits a resend from an account route", async () => {
  mockVerified = false;
  render(
    <Frame title="Home" account>
      <View />
    </Frame>,
  );
  fireEvent.press(screen.getByRole("button", { name: "Resend email" }));
  expect(await screen.findByText("Verification email sent.")).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(api.resendEmail, { generation: 1 });
});

test("the debug gallery exposes working fields, switches, and sample actions", () => {
  render(<GalleryScreen />);
  fireEvent.changeText(screen.getByLabelText("Text"), "Sample");
  expect(screen.getByDisplayValue("Sample")).toBeTruthy();
  fireEvent(screen.getByLabelText("Sample switch"), "valueChange", true);
  expect(screen.getByLabelText("Sample switch")).toHaveProp("value", true);
  fireEvent.press(screen.getByRole("button", { name: "Primary" }));
  expect(screen.getByText("Sample action completed.")).toBeTruthy();
});

test("dashboard cards link to separate services and actions report notification scheduling and errors", async () => {
  const view = render(<HomeScreen />);
  for (const [label, route] of [
    ["Chat", "Chat"],
    ["Subscriptions", "Subscriptions"],
    ["Store", "Store"],
  ] as const) {
    fireEvent.press(screen.getByRole("button", { name: new RegExp(label) }));
    expect(mockNavigate).toHaveBeenLastCalledWith(route);
  }
  view.unmount();
  render(<ActionsScreen />);
  expect(screen.getByText("Sample actions will appear here.")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "UI elements" }));
  expect(mockNavigate).toHaveBeenLastCalledWith("Gallery");
  mockRequest.mockResolvedValueOnce({});
  fireEvent.press(
    screen.getByRole("button", { name: "Send delayed test notification" }),
  );
  expect(await screen.findByText("Test notification scheduled.")).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(api.debugPush, {
    generation: 1,
    body: {
      title: "Test notification",
      body: "Open the Foundation Actions screen",
      route: "/actions",
    },
  });
  mockRequest.mockRejectedValueOnce(
    new ApiError("Notification limit reached", 429),
  );
  fireEvent.press(
    screen.getByRole("button", { name: "Send delayed test notification" }),
  );
  expect(await screen.findByText("Notification limit reached")).toBeTruthy();
  expect(screen.queryByText("Test notification scheduled.")).toBeNull();
});

test("gallery inputs, selection sheets, confirmations and progress expose their accessible state", () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    render(<GalleryScreen />);
    fireEvent.changeText(screen.getByLabelText("Password"), "password");
    expect(screen.getByDisplayValue("password")).toHaveProp(
      "secureTextEntry",
      true,
    );
    const checkbox = () => screen.getByRole("checkbox", { name: "Checkbox" });
    fireEvent.press(checkbox());
    expect(checkbox()).toHaveProp("accessibilityState", { checked: true });
    fireEvent.press(screen.getByRole("button", { name: "Second" }));
    expect(screen.getByRole("button", { name: "Second" })).toHaveProp(
      "accessibilityState",
      { selected: true },
    );
    fireEvent.press(screen.getByRole("button", { name: /Select an option/ }));
    fireEvent.press(screen.getByRole("button", { name: "Option C" }));
    expect(screen.getByText("Option C")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Increase" }));
    expect(screen.getByRole("progressbar")).toHaveProp("accessibilityValue", {
      min: 0,
      max: 100,
      now: 60,
    });
    fireEvent.press(screen.getByRole("button", { name: "Decrease" }));
    expect(screen.getByRole("progressbar")).toHaveProp("accessibilityValue", {
      min: 0,
      max: 100,
      now: 50,
    });
    fireEvent.press(screen.getByRole("button", { name: "Show dialog" }));
    fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Sample dialog")).toBeNull();
    expect(screen.queryByText("Sample action completed.")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "Show bottom sheet" }));
    fireEvent.press(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByText("Sample bottom sheet")).toBeNull();
    expect(screen.getByText("Sample action completed.")).toBeTruthy();
    fireEvent.press(screen.getByText("Sample list item"));
    expect(alert).toHaveBeenCalledWith("List item selected");
  } finally {
    alert.mockRestore();
  }
});

test("Back uses stack history, or falls back to Home and Welcome according to route access", () => {
  const view = render(
    <Frame title="Profile" account>
      <View />
    </Frame>,
  );
  const back = () =>
    fireEvent.press(screen.getByRole("button", { name: "Back" }));
  back();
  expect(mockNavigate).toHaveBeenLastCalledWith("Home");
  mockCanGoBack = true;
  back();
  expect(mockBack).toHaveBeenCalledTimes(1);
  view.rerender(
    <Frame title="Sign in">
      <View />
    </Frame>,
  );
  mockCanGoBack = false;
  back();
  expect(mockNavigate).toHaveBeenLastCalledWith("Welcome");
});

test("drawer dismiss controls preserve the selected tab and do not navigate", () => {
  render(
    <FrameProvider>
      <TabsScreen entry="Home" />
    </FrameProvider>,
  );
  const open = () =>
    fireEvent.press(screen.getByRole("button", { name: "Menu" }));
  open();
  fireEvent.press(screen.getByRole("button", { name: "Close menu" }));
  expect(screen.queryByRole("button", { name: "Dismiss menu" })).toBeNull();
  open();
  fireEvent.press(
    screen.getByLabelText("Dismiss menu", { includeHiddenElements: true }),
  );
  expect(screen.queryByRole("button", { name: "Close menu" })).toBeNull();
  expect(
    screen.getByRole("tab", { name: "Home", selected: true }),
  ).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();
});
