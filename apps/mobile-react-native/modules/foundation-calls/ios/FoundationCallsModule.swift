import AVFoundation
import CallKit
import ExpoModulesCore
import LiveKitWebRTC
import PushKit
import UIKit

private final class IncomingCalls: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
  static let shared = IncomingCalls()

  private lazy var provider: CXProvider = {
    let configuration = CXProviderConfiguration()
    configuration.supportsVideo = true
    configuration.maximumCallGroups = 1
    configuration.maximumCallsPerCallGroup = 1
    configuration.supportedHandleTypes = [.generic]
    let provider = CXProvider(configuration: configuration)
    provider.setDelegate(self, queue: .main)
    return provider
  }()
  private var registry: PKPushRegistry?
  private var shown: [UUID: String] = [:]
  private var answered: Set<UUID> = []
  private var pendingAnswers: [UUID: CXAnswerCallAction] = [:]
  private var expiry: [UUID: DispatchWorkItem] = [:]
  private var events: [[String: String]] = []
  private var ringingTask: UIBackgroundTaskIdentifier = .invalid
  private var systemAudioActive = false
  private var audioWaiters: [UUID: Promise] = [:]
  fileprivate var token: String?
  fileprivate var onChange: (() -> Void)?

  func start() {
    guard registry == nil else { return }
    _ = provider
    let value = PKPushRegistry(queue: .main)
    value.delegate = self
    registry = value
    value.desiredPushTypes = [.voIP]
  }

  func drain() -> [[String: String]] {
    let queued = events
    events.removeAll()
    return queued
  }

  func ringing() -> [String] {
    shown.filter { !answered.contains($0.key) && pendingAnswers[$0.key] == nil }.map { $0.value }
  }

  private func keepRingingTask() {
    guard ringingTask == .invalid else { return }
    ringingTask = UIApplication.shared.beginBackgroundTask(withName: "Incoming call status") { [weak self] in
      guard let self else { return }
      for id in self.ringing() {
        if let uuid = UUID(uuidString: id) { self.close(uuid, reason: .unanswered) }
      }
      self.endRingingTask()
    }
  }

  private func endRingingTask() {
    guard ringingTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(ringingTask)
    ringingTask = .invalid
  }

  func reset() {
    for uuid in Array(shown.keys) { close(uuid, reason: .remoteEnded) }
    events.removeAll()
  }

  func show(id: String, name: String, video: Bool, expiresAt: Double?, completion: @escaping (Bool) -> Void) {
    guard let uuid = UUID(uuidString: id) else { completion(false); return }
    guard shown[uuid] == nil else { completion(true); return }
    shown[uuid] = id
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: name)
    update.localizedCallerName = name
    update.hasVideo = video
    update.supportsDTMF = false
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
      DispatchQueue.main.async {
        guard let self else { completion(false); return }
        if error != nil {
          self.remove(uuid)
        } else if self.shown[uuid] != nil {
          self.keepRingingTask()
          let remaining = expiresAt.map { max(0, $0 / 1000 - Date().timeIntervalSince1970) } ?? 30
          let timeout = DispatchWorkItem { [weak self] in
            guard let self, self.shown[uuid] != nil, !self.answered.contains(uuid) else { return }
            self.close(uuid, reason: .unanswered)
          }
          self.expiry[uuid] = timeout
          DispatchQueue.main.asyncAfter(deadline: .now() + remaining, execute: timeout)
          self.signalChange()
        }
        completion(error == nil)
      }
    }
  }

  func dismiss(_ id: String) {
    guard let uuid = UUID(uuidString: id) else { return }
    close(uuid, reason: .remoteEnded)
  }

  private func close(_ uuid: UUID, reason: CXCallEndedReason) {
    guard shown[uuid] != nil else { return }
    provider.reportCall(with: uuid, endedAt: Date(), reason: reason)
    remove(uuid)
  }

  private func remove(_ uuid: UUID) {
    expiry.removeValue(forKey: uuid)?.cancel()
    shown.removeValue(forKey: uuid)
    answered.remove(uuid)
    pendingAnswers.removeValue(forKey: uuid)?.fail()
    audioWaiters.removeValue(forKey: uuid)?.resolve(false)
    if shown.keys.allSatisfy({ answered.contains($0) }) { endRingingTask() }
  }

  private func enqueue(_ event: String, _ id: String) {
    events.append(["action": event, "id": id])
    signalChange()
  }

  private func signalChange() {
    NotificationCenter.default.post(name: Notification.Name("FoundationCallAction"), object: nil)
    onChange?()
  }

  func providerDidReset(_ provider: CXProvider) {
    for (uuid, id) in shown { enqueue(answered.contains(uuid) ? "end" : "decline", id) }
    for uuid in Array(shown.keys) { remove(uuid) }
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    let uuid = action.callUUID
    guard let id = shown[uuid], pendingAnswers[uuid] == nil else { action.fail(); return }
    expiry.removeValue(forKey: uuid)?.cancel()
    pendingAnswers[uuid] = action
    enqueue("accept", id)
  }

  func resolveAnswer(_ id: String, accepted: Bool) -> Bool {
    guard let uuid = UUID(uuidString: id) else { return false }
    guard let action = pendingAnswers.removeValue(forKey: uuid) else { return false }
    if accepted {
      answered.insert(uuid)
      LKRTCAudioSession.sharedInstance().useManualAudio = true
      action.fulfill()
      if shown.keys.allSatisfy({ answered.contains($0) }) { endRingingTask() }
    } else {
      action.fail()
      close(uuid, reason: .failed)
    }
    return accepted
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    guard let answer = action as? CXAnswerCallAction,
          pendingAnswers.removeValue(forKey: answer.callUUID) != nil,
          let id = shown[answer.callUUID] else { return }
    close(answer.callUUID, reason: .failed)
    enqueue("end", id)
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    let rtc = LKRTCAudioSession.sharedInstance()
    rtc.audioSessionDidActivate(audioSession)
    rtc.isAudioEnabled = true
    systemAudioActive = true
    for (uuid, promise) in audioWaiters {
      promise.resolve(answered.contains(uuid))
    }
    audioWaiters.removeAll()
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    systemAudioActive = false
    let rtc = LKRTCAudioSession.sharedInstance()
    rtc.isAudioEnabled = false
    rtc.audioSessionDidDeactivate(audioSession)
    rtc.useManualAudio = false
  }

  func waitForAudio(_ id: String, promise: Promise) {
    guard let uuid = UUID(uuidString: id), answered.contains(uuid) else {
      promise.resolve(nil)
      return
    }
    if systemAudioActive { promise.resolve(true); return }
    audioWaiters.removeValue(forKey: uuid)?.resolve(false)
    audioWaiters[uuid] = promise
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
      self?.audioWaiters.removeValue(forKey: uuid)?.resolve(false)
    }
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard let id = shown[action.callUUID] else { action.fulfill(); return }
    let event = answered.contains(action.callUUID) ? "end" : "decline"
    remove(action.callUUID)
    action.fulfill()
    enqueue(event, id)
  }

  func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    onChange?()
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    token = nil
    onChange?()
  }

  func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
                    for type: PKPushType, completion: @escaping () -> Void) {
    let data = payload.dictionaryPayload
    let extra = data["extra"] as? [String: String] ?? [:]
    let suppliedId = extra["callId"] ?? data["id"] as? String
    let id = suppliedId.flatMap { UUID(uuidString: $0) == nil ? nil : $0 } ?? UUID().uuidString
    let terminal = extra["type"] == "call_end"
    if terminal, let uuid = UUID(uuidString: id), shown[uuid] != nil {
      dismiss(id)
      completion()
      return
    }
    // Report immediately to CallKit before validating an invite over the network.
    show(id: id,
         name: data["nameCaller"] as? String ?? "Incoming call",
         video: extra["isVideo"] == "true",
         expiresAt: extra["ringExpiresAt"].flatMap(Double.init)) { [weak self] _ in
      if terminal { self?.dismiss(id) }
      completion()
    }
  }
}

public final class FoundationCallsSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication,
                          didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    if Bundle.main.object(forInfoDictionaryKey: "FoundationVoipEnabled") as? Bool == true {
      IncomingCalls.shared.start()
    }
    return true
  }
}

public final class FoundationCallsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FoundationCalls")
    Events("onChange")
    OnStartObserving {
      DispatchQueue.main.async {
        IncomingCalls.shared.onChange = { [weak self] in self?.sendEvent("onChange", [:]) }
      }
    }
    OnStopObserving { DispatchQueue.main.async { IncomingCalls.shared.onChange = nil } }
    AsyncFunction("token") { IncomingCalls.shared.token }.runOnQueue(.main)
    AsyncFunction("drain") { IncomingCalls.shared.drain() }.runOnQueue(.main)
    AsyncFunction("ringing") { IncomingCalls.shared.ringing() }.runOnQueue(.main)
    AsyncFunction("show") { (id: String, name: String, video: Bool, expiresAt: Double?, promise: Promise) in
      IncomingCalls.shared.show(id: id, name: name, video: video, expiresAt: expiresAt) { shown in
        promise.resolve(shown)
      }
    }.runOnQueue(.main)
    AsyncFunction("dismiss") { (id: String) in IncomingCalls.shared.dismiss(id) }.runOnQueue(.main)
    AsyncFunction("reset") { IncomingCalls.shared.reset() }.runOnQueue(.main)
    AsyncFunction("resolveAnswer") { (id: String, accepted: Bool) in
      IncomingCalls.shared.resolveAnswer(id, accepted: accepted)
    }.runOnQueue(.main)
    AsyncFunction("waitForAudio") { (id: String, promise: Promise) in
      IncomingCalls.shared.waitForAudio(id, promise: promise)
    }.runOnQueue(.main)
  }
}
