import Flutter
import UIKit
import PushKit
import flutter_callkit_incoming

// iOS 27 closes apps at launch that do not use scenes.
class SceneDelegate: FlutterSceneDelegate {}

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate, PKPushRegistryDelegate {
  private var voipRegistry: PKPushRegistry?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    setupVoipPushRegistry()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
  }

  private func setupVoipPushRegistry() {
    let registry = PKPushRegistry(queue: DispatchQueue.main)
    registry.delegate = self
    registry.desiredPushTypes = [.voIP]
    voipRegistry = registry
  }

  func pushRegistry(_ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType) {
    let deviceToken = credentials.token.map { String(format: "%02x", $0) }.joined()
    SwiftFlutterCallkitIncomingPlugin.sharedInstance?.setDevicePushTokenVoIP(deviceToken)
  }

  func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType) {
    handleVoipPush(payload.dictionaryPayload)
  }

  func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    handleVoipPush(payload.dictionaryPayload)
    completion()
  }

  private func handleVoipPush(_ payload: [AnyHashable: Any]) {
    let dataPayload = payload["call"] as? [String: Any] ?? payload as? [String: Any] ?? [:]
    let extra = dataPayload["extra"] as? [String: Any] ?? [:]
    let callData = flutter_callkit_incoming.Data(args: dataPayload)

    if let eventType = extra["type"] as? String, eventType == "call_end" {
      SwiftFlutterCallkitIncomingPlugin.sharedInstance?.endCall(callData)
      return
    }

    // PushKit requires a CallKit report even when delivery arrives after expiry.
    // The plugin ends the report on its timer, so give expired pushes one millisecond.
    if let rawDeadline = extra["ringExpiresAt"],
       let deadline = Double(String(describing: rawDeadline)),
       deadline.isFinite {
      let remaining = deadline - Date().timeIntervalSince1970 * 1000
      callData.duration = Int(min(Double(Int32.max), max(1, remaining)))
    }
    SwiftFlutterCallkitIncomingPlugin.sharedInstance?.showCallkitIncoming(callData, fromPushKit: true)
  }
}
