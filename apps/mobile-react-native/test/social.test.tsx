import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { Platform } from "react-native";
import {
  appleCredential,
  facebookCredential,
  googleCredential,
} from "../src/native/social";

const mockLogin =
  jest.fn<(...args: unknown[]) => Promise<{ isCancelled: boolean }>>();
const mockAuthenticationToken =
  jest.fn<() => Promise<{ authenticationToken: string } | null>>();
const mockAccessToken =
  jest.fn<() => Promise<{ accessToken: string } | null>>();
const mockBrowser =
  jest.fn<(...args: string[]) => Promise<{ type: string; url?: string }>>();
const mockGoogle =
  jest.fn<() => Promise<{ type: string; data?: { idToken: string | null } }>>();
const mockApple = jest.fn<() => Promise<unknown>>();
const mockPlayServices = jest.fn(async () => true);
const originalPlatform = Platform.OS;

jest.mock("expo-crypto", () => ({
  randomUUID: () => "nonce-fixture",
  digestStringAsync: async (_algorithm: string, value: string) =>
    "hash:" + value,
  CryptoDigestAlgorithm: { SHA256: "SHA256" },
}));
jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (...args: string[]) => mockBrowser(...args),
}));
jest.mock("expo-apple-authentication", () => ({
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  signInAsync: () => mockApple(),
  isAvailableAsync: async () => true,
}));
jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: jest.fn(),
    signIn: () => mockGoogle(),
    hasPlayServices: () => mockPlayServices(),
  },
  isSuccessResponse: (value: { type: string }) => value.type === "success",
}));
jest.mock("react-native-fbsdk-next", () => ({
  LoginManager: {
    logOut: jest.fn(),
    logInWithPermissions: (...args: unknown[]) => mockLogin(...args),
  },
  AuthenticationToken: {
    getAuthenticationTokenIOS: () => mockAuthenticationToken(),
  },
  AccessToken: { getCurrentAccessToken: () => mockAccessToken() },
}));
jest.mock("../src/config", () => ({
  config: {
    googleWebClientId: "web-client",
    appleServiceId: "service",
    appleRedirectUri: "https://api.example.com/api/auth/apple/callback",
    androidPackage: "com.example.mobile",
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
});
afterEach(() => {
  Platform.OS = originalPlatform;
});

test("iOS sends Meta a hashed nonce and exchanges the Limited Login credential with Foundation", async () => {
  Platform.OS = "ios";
  mockLogin.mockResolvedValueOnce({ isCancelled: false });
  mockAuthenticationToken.mockResolvedValueOnce({
    authenticationToken: "meta-identity-token",
  });
  await expect(facebookCredential()).resolves.toEqual({
    authToken: "meta-identity-token",
    nonce: "nonce-fixturenonce-fixture",
  });
  expect(mockLogin).toHaveBeenCalledWith(
    ["public_profile", "email"],
    "limited",
    "hash:nonce-fixturenonce-fixture",
  );
  expect(mockAccessToken).not.toHaveBeenCalled();
});

test("Android preserves Meta Graph login and cancellation bypasses credential lookup", async () => {
  Platform.OS = "android";
  mockLogin
    .mockResolvedValueOnce({ isCancelled: true })
    .mockResolvedValueOnce({ isCancelled: false });
  mockAccessToken.mockResolvedValueOnce({ accessToken: "graph-token" });
  await expect(facebookCredential()).resolves.toBeUndefined();
  expect(mockAccessToken).not.toHaveBeenCalled();
  await expect(facebookCredential()).resolves.toEqual({
    authToken: "graph-token",
  });
  expect(mockLogin).toHaveBeenLastCalledWith(
    ["public_profile", "email"],
    "enabled",
    undefined,
  );
});

test("Android Apple binds the package to the nonce and rejects a crossed browser callback", async () => {
  Platform.OS = "android";
  const nonce = "com.example.mobile:nonce-fixturenonce-fixture";
  mockBrowser
    .mockResolvedValueOnce({
      type: "success",
      url: "signinwithapple://callback?id_token=token&state=wrong",
    })
    .mockResolvedValueOnce({
      type: "success",
      url:
        "signinwithapple://callback?id_token=token&state=" +
        encodeURIComponent("android:" + nonce),
    });
  await expect(appleCredential()).rejects.toThrow("invalid sign-in response");
  await expect(appleCredential()).resolves.toEqual({
    authToken: "token",
    nonce,
  });
  const url = new URL(mockBrowser.mock.calls[0]![0]!);
  expect(url.searchParams.get("nonce")).toBe("hash:" + nonce);
  expect(url.searchParams.get("response_mode")).toBe("form_post");
});

test("native Apple supports cancellation and preserves the first sign-in name", async () => {
  Platform.OS = "ios";
  mockApple
    .mockRejectedValueOnce({ code: "ERR_REQUEST_CANCELED" })
    .mockResolvedValueOnce({
      identityToken: "token",
      fullName: { givenName: "Ada", familyName: "Lovelace" },
    });
  await expect(appleCredential()).resolves.toBeUndefined();
  await expect(appleCredential()).resolves.toEqual({
    authToken: "token",
    name: "Ada Lovelace",
    nonce: "nonce-fixturenonce-fixture",
  });
});

test("Google checks Play Services on Android, handles cancellation and requires the identity token", async () => {
  Platform.OS = "android";
  mockGoogle
    .mockResolvedValueOnce({ type: "cancelled" })
    .mockResolvedValueOnce({ type: "success", data: { idToken: null } })
    .mockResolvedValueOnce({
      type: "success",
      data: { idToken: "google-token" },
    });
  await expect(googleCredential()).resolves.toBeUndefined();
  await expect(googleCredential()).rejects.toThrow("identity token");
  await expect(googleCredential()).resolves.toEqual({
    authToken: "google-token",
  });
  expect(mockPlayServices).toHaveBeenCalledTimes(3);
});
