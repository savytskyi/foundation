export function metaSdk(): typeof import("react-native-fbsdk-next") {
  // Loading the SDK's JavaScript creates a native event emitter. Defer that
  // until sign-in or marketing is enabled so optional builds can start.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("react-native-fbsdk-next");
}
