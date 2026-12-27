const fs = require("node:fs/promises");
const path = require("node:path");
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withXcodeProject,
} = require("expo/config-plugins");

const exclusions = [
  '<exclude domain="sharedpref" path="SecureStore"/>',
  '<exclude domain="sharedpref" path="appsflyer-data"/>',
  '<exclude domain="sharedpref" path="appsflyer-purchase-data"/>',
  '<exclude domain="database" path="afpurchases.db"/>',
].join("\n");

module.exports = function withMobileManifest(config, { calls }) {
  config = withXcodeProject(config, (result) => {
    // The display name is Foundation, which is also a system Swift module.
    const project = result.modResults;
    const target = project.getFirstTarget().firstTarget;
    const list =
      project.pbxXCConfigurationList()[target.buildConfigurationList];
    const configurations = project.pbxXCBuildConfigurationSection();
    for (const { value } of list.buildConfigurations) {
      configurations[value].buildSettings.PRODUCT_MODULE_NAME =
        "FoundationMobile";
    }
    return result;
  });

  config = withAndroidManifest(config, (result) => {
    const manifest = result.modResults.manifest;
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(
      result.modResults,
    );
    app.$["android:fullBackupContent"] = "@xml/foundation_backup_rules";
    app.$["android:dataExtractionRules"] =
      "@xml/foundation_data_extraction_rules";
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      app,
      "EXDevMenuShowFloatingActionButton",
      "false",
    );
    if (calls) {
      for (const permission of manifest["uses-permission"] ?? []) {
        if (
          [
            "android.permission.CAMERA",
            "android.permission.RECORD_AUDIO",
          ].includes(permission.$["android:name"]) &&
          permission.$["tools:node"] === "remove"
        )
          delete permission.$["tools:node"];
      }
      app.service ??= [];
      app.service.push({
        $: {
          "android:name": "app.notifee.core.ForegroundService",
          "android:foregroundServiceType": "microphone|camera",
          "android:exported": "false",
          "tools:replace": "android:foregroundServiceType",
        },
      });
    }
    const overrides = new Set(
      (app.$["tools:replace"] ?? "").split(",").filter(Boolean),
    );
    overrides.add("android:fullBackupContent");
    overrides.add("android:dataExtractionRules");
    app.$["tools:replace"] = Array.from(overrides).join(",");
    return result;
  });

  return withDangerousMod(config, [
    "android",
    async (result) => {
      const dir = path.join(
        result.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml",
      );
      await fs.mkdir(dir, { recursive: true });
      await Promise.all([
        fs.writeFile(
          path.join(dir, "foundation_backup_rules.xml"),
          `<full-backup-content>\n${exclusions}\n</full-backup-content>\n`,
        ),
        fs.writeFile(
          path.join(dir, "foundation_data_extraction_rules.xml"),
          `<data-extraction-rules>\n<cloud-backup>\n${exclusions}\n</cloud-backup>\n<device-transfer>\n${exclusions}\n</device-transfer>\n</data-extraction-rules>\n`,
        ),
      ]);
      return result;
    },
  ]);
};
