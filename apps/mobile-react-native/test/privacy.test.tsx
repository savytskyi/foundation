import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { AppState } from "react-native";
import { api } from "../src/api/operations";
import {
  PrivacyProvider,
  PrivacyScreen,
  usePrivacy,
} from "../src/features/privacy";
import { SessionClient } from "../src/session/client";
import { Copy } from "../src/ui/components";

let mockClient: SessionClient;
const mockApply = jest
  .fn<(...args: unknown[]) => Promise<void>>()
  .mockResolvedValue(undefined);
let context: ReturnType<typeof usePrivacy>;
const requests: { path: string; body: unknown }[] = [];

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "sandbox-campaign" }));
jest.mock("../src/native/analytics", () => ({
  applyAnalytics: (...args: unknown[]) => mockApply(...args),
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));

beforeEach(async () => {
  jest
    .spyOn(AppState, "addEventListener")
    .mockReturnValue({ remove: jest.fn() });
  await AsyncStorage.clear();
  mockApply.mockClear();
  requests.length = 0;
  mockClient = new SessionClient(
    "https://foundation.example",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, options) => {
      const path = new URL(url).pathname;
      const body = JSON.parse(String(options?.body));
      requests.push({ path, body });
      return Response.json(
        path === api.updateConsent.path
          ? { consent: body }
          : { attribution: body.attribution },
      );
    },
  );
});

afterEach(() => {
  jest.restoreAllMocks();
});

function Probe() {
  context = usePrivacy();
  return <Copy>{context.ready ? "Ready" : "Loading"}</Copy>;
}

function tree() {
  return (
    <PrivacyProvider>
      <Probe />
    </PrivacyProvider>
  );
}

test("visitor campaigns need consent and do not send marketing IDs with analytics-only consent", async () => {
  await mockClient.restore();
  render(tree());
  await screen.findByText("Ready");
  await act(async () => {
    context.capture(
      "foundation-rn://home?utm_source=newsletter&gclid=ad-123&email=alice%40example.com",
    );
  });
  expect(context.authFields(true)).toEqual({});
  await act(async () => {
    await context.save({ analytics: true, marketing: false });
  });
  expect(context.authFields(true)).toEqual({
    consent: { analytics: true, marketing: false },
    attribution: {
      utmSource: "newsletter",
      initialUtmSource: "newsletter",
      latestUtmSource: "newsletter",
      sessionId: "sandbox-campaign",
    },
  });
  await act(async () => {
    await context.save({ analytics: false, marketing: false });
  });
  expect(context.authFields(true)).toEqual({
    consent: { analytics: false, marketing: false },
  });
  expect(requests).toEqual([]);
});

test("backend consent filters cached attribution and a new account starts with a separate scope", async () => {
  await AsyncStorage.setItem(
    "foundation.privacy.first.attribution",
    JSON.stringify({
      initialGclid: "old-marketing",
      appsflyerId: "old-id",
      latestUtmSource: "newsletter",
      sessionId: "old",
    }),
  );
  await mockClient.signIn(
    {
      access: "first",
      refresh: "first",
      user: {
        id: "first",
        name: "First",
        emailVerified: true,
        consent: { analytics: true, marketing: false },
      },
    },
    0,
  );
  const component = render(tree());
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: api.attribution.path,
      body: {
        attribution: { latestUtmSource: "newsletter", sessionId: "old" },
      },
    }),
  );
  await mockClient.signIn(
    {
      access: "second",
      refresh: "second",
      user: {
        id: "second",
        name: "Second",
        emailVerified: true,
        consent: { analytics: false, marketing: false },
      },
    },
    1,
  );
  component.rerender(tree());
  await waitFor(() =>
    expect(mockApply).toHaveBeenLastCalledWith(
      {
        analytics: false,
        marketing: false,
      },
      "second",
      expect.any(Function),
    ),
  );
  expect(context.billingFields()).toEqual({});
  expect(context.authFields(true)).toEqual({});
});

test("an offline choice takes effect locally and retries on foregrounding", async () => {
  const account = { id: "ada", name: "Ada", emailVerified: true };
  await mockClient.signIn(
    { access: "access", refresh: "refresh", user: account },
    0,
  );
  let foreground: (state: "active" | "background") => void = () => undefined;
  const remove = jest.fn();
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, listener) => {
      foreground = listener;
      return { remove };
    });
  const request = jest.spyOn(mockClient, "request");
  request.mockRejectedValueOnce(new Error("offline"));
  try {
    const view = render(
      <PrivacyProvider>
        <PrivacyScreen />
        <Probe />
      </PrivacyProvider>,
    );
    await screen.findByText("Ready");
    fireEvent(screen.getByLabelText("Marketing"), "valueChange", true);
    expect(await screen.findByText(/Could not synchronize/)).toBeTruthy();
    expect(screen.getByLabelText("Marketing")).toHaveProp("value", true);
    expect(screen.getByLabelText("Analytics")).toHaveProp("value", false);
    expect(
      JSON.parse((await AsyncStorage.getItem("foundation.privacy.ada"))!),
    ).toMatchObject({
      choice: { analytics: false, marketing: true },
      pending: true,
    });
    act(() => foreground("background"));
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => foreground("active"));
    expect(requests).toEqual([
      {
        path: api.updateConsent.path,
        body: { analytics: false, marketing: true },
      },
    ]);
    expect(
      JSON.parse((await AsyncStorage.getItem("foundation.privacy.ada"))!)
        .pending,
    ).toBe(false);
    fireEvent(screen.getByLabelText("Analytics"), "valueChange", true);
    expect(await screen.findByText("Privacy choices saved.")).toBeTruthy();
    view.unmount();
    expect(remove).toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

test("consented install attribution moves to the account, and late SDK callbacks cannot cross account scope", async () => {
  await mockClient.restore();
  const view = render(tree());
  await screen.findByText("Ready");
  await act(async () => {
    context.capture(
      "foundation-rn://home?utm_source=first&latest_utm_source=second&gclid=ad",
    );
    await context.save({ analytics: false, marketing: true });
  });
  expect(context.authFields(false)).toEqual({
    attribution: {
      utmSource: "second",
      initialUtmSource: "first",
      latestUtmSource: "second",
      gclid: "ad",
      initialGclid: "ad",
      latestGclid: "ad",
      sessionId: "sandbox-campaign",
    },
  });
  await mockClient.signIn(
    {
      access: "access",
      refresh: "refresh",
      user: { id: "ada", name: "Ada", emailVerified: true },
    },
    0,
  );
  await act(async () => {
    view.rerender(tree());
  });
  await waitFor(() =>
    expect(requests).toContainEqual({
      path: api.updateConsent.path,
      body: { analytics: false, marketing: true },
    }),
  );
  expect(await AsyncStorage.getItem("foundation.privacy.visitor")).toBeNull();
  const sdkCallback = mockApply.mock.calls.at(-1)?.[2] as (
    data: Record<string, unknown>,
  ) => void;
  await act(async () =>
    sdkCallback({
      appsflyerId: "install",
      media_source: "paid",
      campaign: "reject@example.com",
    }),
  );
  expect(context.billingFields().attribution).toMatchObject({
    appsflyerId: "install",
    appsflyerMediaSource: "paid",
  });
  expect(context.billingFields().attribution).not.toHaveProperty(
    "appsflyerCampaign",
  );
  expect(requests.at(-1)?.body).toMatchObject({
    attribution: { appsflyerId: "install" },
  });
  await mockClient.signIn(
    {
      access: "next",
      refresh: "next",
      user: { id: "ben", name: "Ben", emailVerified: true },
    },
    1,
  );
  await act(async () => {
    view.rerender(tree());
  });
  await waitFor(() =>
    expect(mockApply).toHaveBeenLastCalledWith(
      { analytics: false, marketing: false },
      "ben",
      expect.any(Function),
    ),
  );
  const count = requests.length;
  await act(async () => sdkCallback({ appsflyerId: "late" }));
  expect(context.billingFields()).toEqual({});
  expect(requests).toHaveLength(count);
});
