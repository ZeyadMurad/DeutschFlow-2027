import ReplayKit
import Foundation
import CoreMedia
import CoreVideo

/// ReplayKit Broadcast Upload Extension for full-device iPhone / iPad screen sharing.
///
/// Important build requirement:
/// Apple restricts ReplayKit Broadcast Upload Extensions to <= 50 MB RAM and requires
/// compilation/signing on macOS with Xcode + Apple Developer Program + App Group
/// "group.com.deutschflow.live.screenshare".
///
/// Attach WebRTC.xcframework (Google/Stream iOS release) to this target and wire
/// `onVideoSampleBuffer` into RTCVideoSource / RTCCVPixelBuffer using the exact same
/// scoped WebSocket ("screen:<ownerUserId>") protocol implemented in
/// android/app/src/main/java/com/deutschflow/live/ScreenShareService.kt.
class SampleHandler: RPBroadcastSampleHandler {

    private let appGroupId = "group.com.deutschflow.live.screenshare"
    private let sharedDefaults: UserDefaults?
    private var stopObserverRegistered = false
    private var wsTask: URLSessionWebSocketTask?
    private var urlSession: URLSession?
    private var clientStartId: Int64 = 0

    override init() {
        self.sharedDefaults = UserDefaults(suiteName: appGroupId)
        super.init()
    }

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard let session = sharedDefaults?.dictionary(forKey: "df_broadcast_session"),
              let wsUrlStr = session["wsUrl"] as? String,
              let wsUrl = URL(string: wsUrlStr),
              let token = session["token"] as? String,
              wsUrlStr.hasPrefix("wss://deutschflow-304k.onrender.com/") else {
            let err = NSError(
                domain: "com.deutschflow.live.broadcast",
                code: 401,
                userInfo: [NSLocalizedDescriptionKey: "افتح غرفة DeutschFlow واطلب إذن مشاركة الشاشة أولاً."]
            )
            finishBroadcastWithError(err)
            return
        }

        registerDarwinStopObserver()
        clientStartId = Int64(Date().timeIntervalSince1970 * 1000)

        let title = (session["title"] as? String) ?? "Screen"
        let config = URLSessionConfiguration.ephemeral
        let sessionObj = URLSession(configuration: config)
        self.urlSession = sessionObj
        let task = sessionObj.webSocketTask(with: wsUrl)
        self.wsTask = task
        task.resume()

        sendJSON(["type": "join", "token": token])
        sendJSON([
            "type": "screen_share_start",
            "mode": "screen",
            "title": String(title.prefix(90)),
            "clientStartId": clientStartId
        ])
        updateStatus("live")
        receiveLoop()
    }

    override func broadcastPaused() {
        updateStatus("paused")
    }

    override func broadcastResumed() {
        updateStatus("live")
    }

    override func broadcastFinished() {
        cleanupSession(finalStatus: "stopped")
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        if let dict = sharedDefaults?.dictionary(forKey: "df_broadcast_session"),
           (dict["stopRequested"] as? Bool) == true {
            let err = NSError(
                domain: "com.deutschflow.live.broadcast",
                code: 0,
                userInfo: [NSLocalizedDescriptionKey: "تم إيقاف مشاركة الشاشة."]
            )
            cleanupSession(finalStatus: "stopped")
            finishBroadcastWithError(err)
            return
        }

        // Strict audio preservation: ignore audioApp & audioMic buffers completely so
        // the WebView microphone/speaker engine stays untouched with zero echo.
        guard sampleBufferType == .video,
              CMSampleBufferGetImageBuffer(sampleBuffer) != nil else {
            return
        }

        // Forward CVPixelBuffer to WebRTC.xcframework RTCVideoSource / RTCCVPixelBuffer
        // once linked in Xcode (see NATIVE_BUILD_GUIDE.md).
    }

    private func receiveLoop() {
        wsTask?.receive { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let message):
                if case .string(let text) = message,
                   let data = text.data(using: .utf8),
                   let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                    let type = (obj["type"] as? String) ?? ""
                    if type == "screen_share_force_stopped" || type == "room_ended" {
                        self.cleanupSession(finalStatus: "stopped")
                        self.finishBroadcastWithError(
                            NSError(
                                domain: "com.deutschflow.live.broadcast",
                                code: 403,
                                userInfo: [NSLocalizedDescriptionKey: "أوقف المضيف مشاركة الشاشة."]
                            )
                        )
                        return
                    }
                    if type == "screen_share_permission", (obj["approved"] as? Bool) == false {
                        self.cleanupSession(finalStatus: "stopped")
                        self.finishBroadcastWithError(
                            NSError(
                                domain: "com.deutschflow.live.broadcast",
                                code: 403,
                                userInfo: [NSLocalizedDescriptionKey: "تم سحب إذن مشاركة الشاشة."]
                            )
                        )
                        return
                    }
                }
                self.receiveLoop()
            case .failure:
                self.cleanupSession(finalStatus: "error")
            }
        }
    }

    private func sendJSON(_ obj: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              let text = String(data: data, encoding: .utf8) else { return }
        wsTask?.send(.string(text)) { _ in }
    }

    private func updateStatus(_ status: String) {
        if var dict = sharedDefaults?.dictionary(forKey: "df_broadcast_session") {
            dict["status"] = status
            sharedDefaults?.set(dict, forKey: "df_broadcast_session")
            sharedDefaults?.synchronize()
        }
    }

    private func registerDarwinStopObserver() {
        guard !stopObserverRegistered else { return }
        stopObserverRegistered = true
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(
            center,
            observer,
            { _, observerPtr, _, _, _ in
                guard let ptr = observerPtr else { return }
                let handler = Unmanaged<SampleHandler>.fromOpaque(ptr).takeUnretainedValue()
                handler.cleanupSession(finalStatus: "stopped")
            },
            "com.deutschflow.live.STOP_BROADCAST" as CFString,
            nil,
            .deliverImmediately
        )
    }

    private func cleanupSession(finalStatus: String) {
        updateStatus(finalStatus)
        sendJSON(["type": "screen_share_stop", "clientStartId": clientStartId])
        wsTask?.cancel(with: .normalClosure, reason: nil)
        wsTask = nil
        urlSession?.invalidateAndCancel()
        urlSession = nil
        if stopObserverRegistered {
            CFNotificationCenterRemoveObserver(
                CFNotificationCenterGetDarwinNotifyCenter(),
                Unmanaged.passUnretained(self).toOpaque(),
                CFNotificationName("com.deutschflow.live.STOP_BROADCAST" as CFString),
                nil
            )
            stopObserverRegistered = false
        }
    }
}
