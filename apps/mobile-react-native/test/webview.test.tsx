import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import {
  HumanVerification,
  LegalDocument,
} from "../src/features/verification-webview";
import { documents } from "../src/api/operations";

jest.mock("../src/config", () => ({
  config: { origin: "https://api.example.com/foundation/v2" },
}));
jest.mock("react-native-webview", () => ({
  WebView: (props: object) => {
    const { View } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return <View testID="embedded-page" {...props} />;
  },
}));
const base = "https://api.example.com/foundation/v2";

test("the verification bridge accepts tokens from the expected page and allowlists challenge frames", () => {
  const done = jest.fn();
  const close = jest.fn();
  render(<HumanVerification done={done} close={close} />);
  const web = screen.getByTestId("embedded-page");
  const url = base + documents.turnstile;
  expect(
    web.props.onShouldStartLoadWithRequest({ url, isTopFrame: true }),
  ).toBe(true);
  expect(
    web.props.onShouldStartLoadWithRequest({
      url: "https://challenges.cloudflare.com/widget",
      isTopFrame: false,
    }),
  ).toBe(true);
  expect(
    web.props.onShouldStartLoadWithRequest({
      url: "https://challenges.cloudflare.com.evil.example/widget",
      isTopFrame: false,
    }),
  ).toBe(false);
  fireEvent(web, "message", {
    nativeEvent: { url: "https://other.example.com", data: "fixture-token" },
  });
  fireEvent(web, "message", { nativeEvent: { url, data: "invalid token" } });
  expect(done).not.toHaveBeenCalled();
  fireEvent(web, "message", { nativeEvent: { url, data: "fixture-token" } });
  expect(done).toHaveBeenCalledWith("fixture-token");
  fireEvent.press(screen.getByRole("button", { name: "Close" }));
  expect(close).toHaveBeenCalled();
});

test("legal documents disable scripts and retry top-level HTTP errors", () => {
  render(<LegalDocument kind="privacy" />);
  const web = screen.getByTestId("embedded-page");
  expect(web.props.source).toEqual({ uri: base + documents.privacy });
  expect(web.props.javaScriptEnabled).toBe(false);
  fireEvent(web, "httpError", { nativeEvent: { url: base + "/image.png" } });
  expect(screen.queryByText("Could not load this document.")).toBeNull();
  fireEvent(web, "httpError", {
    nativeEvent: { url: base + documents.privacy },
  });
  expect(screen.getByText("Could not load this document.")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  fireEvent(screen.getByTestId("embedded-page"), "loadEnd");
  expect(screen.queryByText("Loading document…")).toBeNull();
});

test.each(["httpError", "error"])(
  "verification reports a main-page %s and remains dismissible",
  (event) => {
    const close = jest.fn();
    const done = jest.fn();
    render(<HumanVerification close={close} done={done} />);
    const web = screen.getByTestId("embedded-page");
    fireEvent(web, "loadEnd");
    expect(screen.queryByText("Loading verification…")).toBeNull();
    fireEvent(web, "httpError", {
      nativeEvent: { url: "https://challenges.cloudflare.com/resource" },
    });
    expect(screen.getByTestId("embedded-page")).toBeTruthy();
    fireEvent(web, event, { nativeEvent: { url: base + documents.turnstile } });
    expect(screen.queryByTestId("embedded-page")).toBeNull();
    expect(
      screen.getByText("Human verification is currently unavailable."),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  },
);
