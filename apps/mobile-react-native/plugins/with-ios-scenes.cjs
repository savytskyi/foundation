const {
  withAppDelegate,
  withInfoPlist,
  withPodfile,
} = require("expo/config-plugins");

const sceneDelegate = `
// Foundation scene and cold CallKit startup.
extension AppDelegate {
  @objc func startForCallAction(_ notification: Notification) {
    guard window == nil, let factory = reactNativeFactory else { return }
    // CallKit actions can arrive while there is no connected window scene.
    let backgroundWindow = UIWindow(frame: .zero)
    window = backgroundWindow
    factory.startReactNative(withModuleName: "main", in: backgroundWindow)
  }
}

@objc(FoundationSceneDelegate)
final class FoundationSceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
             options: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene,
          let app = UIApplication.shared.delegate as? AppDelegate else { return }
    let sceneWindow = UIWindow(windowScene: windowScene)
    let backgroundRoot = app.window?.rootViewController
    app.window?.rootViewController = nil
    window = sceneWindow
    app.window = sceneWindow
    var launchOptions: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let url = options.urlContexts.first?.url {
      launchOptions[.url] = url
    }
    if let activity = options.userActivities.first {
      launchOptions[.userActivityDictionary] = [
        "UIApplicationLaunchOptionsUserActivityKey": activity
      ]
    }
    if let backgroundRoot {
      sceneWindow.rootViewController = backgroundRoot
      sceneWindow.makeKeyAndVisible()
    } else {
      app.reactNativeFactory?.startReactNative(withModuleName: "main", in: sceneWindow,
                                               launchOptions: launchOptions)
    }
    self.scene(scene, openURLContexts: options.urlContexts)
    for activity in options.userActivities {
      self.scene(scene, continue: activity)
    }
  }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    let application = UIApplication.shared
    guard let app = application.delegate as? AppDelegate else { return }
    for context in contexts {
      var options: [UIApplication.OpenURLOptionsKey: Any] = [
        .openInPlace: context.options.openInPlace
      ]
      options[.sourceApplication] = context.options.sourceApplication
      options[.annotation] = context.options.annotation
      _ = app.application(application, open: context.url, options: options)
    }
  }

  func scene(_ scene: UIScene, continue activity: NSUserActivity) {
    let application = UIApplication.shared
    _ = (application.delegate as? AppDelegate)?.application(
      application, continue: activity, restorationHandler: { _ in })
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    let application = UIApplication.shared
    (application.delegate as? AppDelegate)?.applicationDidBecomeActive(application)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    let application = UIApplication.shared
    (application.delegate as? AppDelegate)?.applicationWillResignActive(application)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    let application = UIApplication.shared
    (application.delegate as? AppDelegate)?.applicationWillEnterForeground(application)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    let application = UIApplication.shared
    (application.delegate as? AppDelegate)?.applicationDidEnterBackground(application)
  }
}
`;

const legacyWindow =
  / {4}window = UIWindow\(frame: UIScreen\.main\.bounds\)\r?\n/;
const legacyStart =
  / {4}factory\.startReactNative\(\s*withModuleName: "main",\s*in: window,\s*launchOptions: launchOptions\)\r?\n/;
const superLaunch =
  "    return super.application(application, didFinishLaunchingWithOptions: launchOptions)";
const listenForCall = `    NotificationCenter.default.addObserver(
      self, selector: #selector(startForCallAction(_:)),
      name: Notification.Name("FoundationCallAction"), object: nil
    )
`;
const podsHook = "  post_install do |installer|";
const podsDeploymentTarget = `
    # Xcode 27 rejects dependency targets below the supported iOS SDK range.
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |configuration|
        settings = configuration.build_settings
        version = settings["IPHONEOS_DEPLOYMENT_TARGET"]
        if version && version.match?(/\\A[0-9.]+\\z/) && Gem::Version.new(version) < Gem::Version.new("15.1")
          settings["IPHONEOS_DEPLOYMENT_TARGET"] = "15.1"
        end
      end
    end`;

module.exports = function withIosScenes(config) {
  config = withInfoPlist(config, (result) => {
    result.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Foundation",
            UISceneDelegateClassName: "FoundationSceneDelegate",
          },
        ],
      },
    };
    return result;
  });
  config = withAppDelegate(config, (result) => {
    const { contents, language } = result.modResults;
    if (contents.includes("// Foundation scene and cold CallKit startup."))
      return result;
    const existingScene = contents.indexOf("\n@objc(FoundationSceneDelegate)");
    if (existingScene !== -1 && contents.includes(superLaunch)) {
      result.modResults.contents =
        contents
          .slice(0, existingScene)
          .replace(superLaunch, listenForCall + superLaunch) + sceneDelegate;
      return result;
    }
    if (
      language !== "swift" ||
      !legacyWindow.test(contents) ||
      !legacyStart.test(contents) ||
      !contents.includes(superLaunch)
    ) {
      throw new Error(
        "Review the Expo AppDelegate template before applying Foundation iOS scenes.",
      );
    }
    result.modResults.contents =
      contents
        .replace(legacyWindow, "")
        .replace(legacyStart, "")
        .replace(superLaunch, listenForCall + superLaunch) + sceneDelegate;
    return result;
  });
  return withPodfile(config, (result) => {
    const { contents } = result.modResults;
    if (contents.includes("Xcode 27 rejects dependency targets")) return result;
    if (!contents.includes(podsHook))
      throw new Error(
        "Review the Expo Podfile template before setting the deployment target.",
      );
    result.modResults.contents = contents.replace(
      podsHook,
      podsHook + podsDeploymentTarget,
    );
    return result;
  });
};
