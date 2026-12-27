import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import {
  GoogleSignin,
  isSuccessResponse,
} from "@react-native-google-signin/google-signin";
import { Platform } from "react-native";
import { config } from "../config";
import { metaSdk } from "./meta";
import { ApiError } from "../session/client";

export async function googleCredential() {
  GoogleSignin.configure({ webClientId: config.googleWebClientId });
  if (Platform.OS === "android")
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const result = await GoogleSignin.signIn();
  if (!isSuccessResponse(result)) return;
  if (!result.data.idToken)
    throw new ApiError("Google did not return an identity token.", 0);
  return { authToken: result.data.idToken };
}

export async function appleCredential() {
  const nonce = Crypto.randomUUID() + Crypto.randomUUID();
  if (Platform.OS === "ios") {
    const hash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      nonce,
    );
    try {
      const result = await AppleAuthentication.signInAsync({
        nonce: hash,
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!result.identityToken)
        throw new ApiError("Apple did not return an identity token.", 0);
      const name = [result.fullName?.givenName, result.fullName?.familyName]
        .filter(Boolean)
        .join(" ");
      return {
        authToken: result.identityToken,
        nonce,
        ...(name ? { name } : {}),
      };
    } catch (error) {
      if (
        typeof error === "object" &&
        error &&
        "code" in error &&
        error.code === "ERR_REQUEST_CANCELED"
      )
        return;
      throw error;
    }
  }
  if (!config.appleServiceId || !config.appleRedirectUri) return;
  const callbackNonce = config.androidPackage + ":" + nonce;
  const state = "android:" + callbackNonce;
  const hash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    callbackNonce,
  );
  const parameters = new URLSearchParams({
    client_id: config.appleServiceId,
    redirect_uri: config.appleRedirectUri,
    scope: "name email",
    response_type: "code id_token",
    response_mode: "form_post",
    state,
    nonce: hash,
  });
  const result = await WebBrowser.openAuthSessionAsync(
    "https://appleid.apple.com/auth/authorize?" + parameters,
    "signinwithapple://callback",
  );
  if (result.type !== "success") return;
  const callback = new URL(result.url);
  const authToken = callback.searchParams.get("id_token");
  if (
    callback.protocol !== "signinwithapple:" ||
    callback.hostname !== "callback" ||
    callback.searchParams.get("state") !== state ||
    !authToken
  ) {
    throw new ApiError("Apple returned an invalid sign-in response.", 0);
  }
  return { authToken, nonce: callbackNonce };
}

export async function facebookCredential() {
  const { LoginManager, AccessToken, AuthenticationToken } = metaSdk();
  // Read credentials from this attempt instead of a prior Facebook account.
  LoginManager.logOut();
  const limited = Platform.OS === "ios";
  const nonce = limited ? Crypto.randomUUID() + Crypto.randomUUID() : undefined;
  const hashedNonce = nonce
    ? await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce)
    : undefined;
  const result = await LoginManager.logInWithPermissions(
    ["public_profile", "email"],
    limited ? "limited" : "enabled",
    hashedNonce,
  );
  if (result.isCancelled) return;
  if (nonce) {
    const credential = await AuthenticationToken.getAuthenticationTokenIOS();
    if (!credential?.authenticationToken)
      throw new ApiError("Facebook did not return an identity token.", 0);
    return { authToken: credential.authenticationToken, nonce };
  }
  const access = await AccessToken.getCurrentAccessToken();
  if (!access?.accessToken)
    throw new ApiError("Facebook did not return a supported access token.", 0);
  return { authToken: access.accessToken };
}

export const appleNativeAvailable = AppleAuthentication.isAvailableAsync;
