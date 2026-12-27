import { expect, jest, test } from "@jest/globals";
import { registerRootComponent } from "expo";
import { registerGlobals } from "@livekit/react-native";
import App from "../src/App";
import { registerPushHandlers } from "../src/native/push";
import "../index";

jest.mock("expo", () => ({ registerRootComponent: jest.fn() }));
jest.mock("@livekit/react-native", () => ({ registerGlobals: jest.fn() }));
jest.mock("../src/App", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/native/push", () => ({ registerPushHandlers: jest.fn() }));

test("the native entry point prepares media and background push before mounting Foundation", () => {
  expect(registerGlobals).toHaveBeenCalledTimes(1);
  expect(registerPushHandlers).toHaveBeenCalledTimes(1);
  expect(registerRootComponent).toHaveBeenCalledWith(App);
  const mounted = jest.mocked(registerRootComponent).mock
    .invocationCallOrder[0]!;
  expect(jest.mocked(registerGlobals).mock.invocationCallOrder[0]).toBeLessThan(
    mounted,
  );
  expect(
    jest.mocked(registerPushHandlers).mock.invocationCallOrder[0],
  ).toBeLessThan(mounted);
});
