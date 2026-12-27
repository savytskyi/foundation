const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const entry = path.join(__dirname, "index.ts");
config.resolver.useWatchman = false;
config.resolver.resolveRequest = (context, name, platform) => {
  // Native dependencies can be hoisted above the mobile workspace. Resolve
  // React from the app so every renderer and dependency uses its Expo pin.
  if (name === "react" || name.startsWith("react/")) {
    return context.resolveRequest(
      { ...context, originModulePath: entry },
      name,
      platform,
    );
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
