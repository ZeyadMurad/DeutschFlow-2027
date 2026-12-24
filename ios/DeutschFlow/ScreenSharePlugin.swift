import Foundation
import ReplayKit
import UIKit

/// Native iOS ReplayKit coordinator bridge for DeutschFlow.
///
/// Requirements to compile and run on physical iPhone/iPad hardware:
/// 1. macOS with Xcode 15+ and a valid Apple Developer signing team.
/// 2. App Group entitlement ("group.com.deutschflow.live.screenshare") enabled on
///    BOTH the main app target and the BroadcastUploadExtension target.
/// 3. WebRTC.xcframework linked into the BroadcastUploadExtension target so
///    SampleHandler.swift encodes CMSampleBuffer frames over the scoped
///    "screen:<ownerUserId>" companion WebSocket to /ws/live.
///
/// Note: Regular Safari / iOS Chrome web pages cannot capture the entire device
/// screen; Apple requires an installed native app containing a Broadcast Upload Extension.
final class DeutschFlowScreenShareCoordinator {

    static let appGroupId = "group.com.deutschflow.live.screenshare"
    static let broadcastExtensionBundleId = "com.deutschflow.live.BroadcastUploadExtension"

    private let sharedDefaults = UserDefaults(suiteName: appGroupId)
    private var stateObserverTimer: Timer?

    func getCapabilities() -> [String: Any] {
        let canBroadcast = RPScreenRecorder.shared().isAvailable
        return [
            "available": canBroadcast,
            "platform": "ios-native",
            "supportsBackgroundApps": true,
            "supportsSystemAudio": false,
            "reason": canBroadcast ? NSNull() : "replaykit_unavailable"
        ]
    }

    func prepareAndPresentBroadcastPicker(
        params: [String: Any],
        presentingViewController: UIViewController,
        completion: @escaping ([String: Any]) -> Void
    ) {
        guard RPScreenRecorder.shared().isAvailable else {
            completion(["ok": false, "reason": "unsupported"])
            return
        }
        guard let wsUrl = params["wsUrl"] as? String,
              let token = params["token"] as? String,
              let ownerUserId = params["ownerUserId"] as? String,
              let publisherPeerId = params["publisherPeerId"] as? String,
              let roomId = params["roomId"] as? String,
              wsUrl.hasPrefix("wss://deutschflow-304k.onrender.com/") else {
            completion(["ok": false, "reason": "unauthorized"])
            return
        }

        let title = (params["title"] as? String) ?? "Screen"
        let iceData = (try? JSONSerialization.data(withJSONObject: params["iceServers"] ?? [])) ?? Data("[]".utf8)
        let iceJson = String(data: iceData, encoding: .utf8) ?? "[]"

        sharedDefaults?.set([
            "wsUrl": wsUrl,
            "token": token,
            "roomId": roomId,
            "ownerUserId": ownerUserId,
            "publisherPeerId": publisherPeerId,
            "title": String(title.prefix(90)),
            "iceServersJson": iceJson,
            "stopRequested": false,
            "status": "requesting_consent"
        ], forKey: "df_broadcast_session")
        sharedDefaults?.synchronize()

        DispatchQueue.main.async {
            let picker = RPSystemBroadcastPickerView(frame: CGRect(x: -100, y: -100, width: 44, height: 44))
            picker.preferredExtension = Self.broadcastExtensionBundleId
            picker.showsMicrophoneButton = false // WebView keeps existing microphone engine untouched
            presentingViewController.view.addSubview(picker)

            for subview in picker.subviews {
                if let button = subview as? UIButton {
                    button.sendActions(for: .allTouchEvents)
                    break
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                picker.removeFromSuperview()
            }
            completion(["ok": true])
        }
    }

    func requestStop() {
        if var dict = sharedDefaults?.dictionary(forKey: "df_broadcast_session") {
            dict["stopRequested"] = true
            sharedDefaults?.set(dict, forKey: "df_broadcast_session")
            sharedDefaults?.synchronize()
        }
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(),
            CFNotificationName("com.deutschflow.live.STOP_BROADCAST" as CFString),
            nil,
            nil,
            true
        )
    }

    func startObservingStatus(onChange: @escaping (String) -> Void) {
        stateObserverTimer?.invalidate()
        var lastStatus = ""
        stateObserverTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let dict = self?.sharedDefaults?.dictionary(forKey: "df_broadcast_session"),
                  let status = dict["status"] as? String,
                  status != lastStatus else { return }
            lastStatus = status
            onChange(status)
        }
    }

    func stopObservingStatus() {
        stateObserverTimer?.invalidate()
        stateObserverTimer = nil
    }
}
