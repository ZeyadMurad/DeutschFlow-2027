# DeutschFlow Native Mobile Screen Sharing — Build & Installation Guide

## Why a Native Shell Is Required
- **Android Chrome / WebView**: `navigator.mediaDevices.getDisplayMedia()` is **not exposed** for full-device screen capture on Android web browsers. Full-device screen broadcasting across apps requires Android's native `MediaProjection` + `FOREGROUND_SERVICE_MEDIA_PROJECTION` + `libwebrtc` pipeline (`android/`).
- **iOS / iPadOS Safari**: Web pages cannot broadcast the entire device screen. Full-device broadcasting requires a native iOS app with a **ReplayKit Broadcast Upload Extension** (`ios/`).
- **Desktop (Chrome, Edge, Firefox, Safari)**: Works directly in the browser via `getDisplayMedia()` and interoperates live with native Android/iOS presenters in the exact same DeutschFlow room.

## Architecture (Audio-Safe Companion Transport)
- The native shell wraps the exact live site (`https://deutschflow-304k.onrender.com/`) inside a hardware-accelerated WebView, keeping your **existing microphone, speaker playback, whiteboard, seats, host controls, and UI** untouched.
- When an authorized presenter taps **مشاركة شاشة الجهاز / التبويب** inside the native app:
  1. The app requests a short-lived, strictly scoped `screen_publisher` token via `POST /api/live/rooms/:id/screen-share/native-token`.
  2. Android displays its official OS `MediaProjection` consent prompt.
  3. `ScreenShareService` starts a **video-only** foreground service (Android 14+ compliant) and opens an isolated companion WebSocket (`screen:<ownerUserId>`) to `/ws/live`.
  4. Native `libwebrtc` (`io.getstream:stream-webrtc-android:1.3.10`) pushes one VP8/H.264 video stream directly to every viewer in the same room — zero audio tracks, zero echo, zero mic interruption.
  5. Desktop and mobile-browser viewers automatically subscribe to `screen:<ownerUserId>` as receive-only video and render it on the existing stage under the presenter's real name and host controls.

## 1. Android APK (Ready to Build via GitHub Actions or Android Studio)

### Option A — Download Cloud-Built APK from GitHub Actions (No Local Tools Needed)
1. Open the GitHub repository → **Actions** tab.
2. Select the latest **Build DeutschFlow Android APK** workflow run.
3. Under **Artifacts**, download `deutschflow-android-debug-apk`.
4. Extract `app-debug.apk`, transfer it to your Android phone or tablet (Android 7.0+ / API 24+, tested design target Android 14+ / API 34), allow **Install from unknown sources**, and install.

### Option B — Build Signed Release APK / AAB Locally
```bash
cd android
gradle assembleRelease   # or: gradle bundleRelease
```
Configure `signingConfigs.release` in `android/app/build.gradle` using your Play Store keystore **stored outside git** (never commit `.jks` or passwords).

### Permissions Declared (`android/app/src/main/AndroidManifest.xml`)
- `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`
- `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `CAMERA` (forwarded only to `https://deutschflow-304k.onrender.com` for room audio/cam)
- `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`
- `POST_NOTIFICATIONS` (for the ongoing notification with **إيقاف المشاركة** button)

## 2. iOS / iPadOS ReplayKit Scaffold (`ios/`)
Building and signing the iOS app **requires macOS + Xcode 15+ + an Apple Developer account**. It cannot be compiled on Linux CI or inside this web container.

Required setup steps on macOS:
1. Create an Xcode iOS App project with bundle ID `com.deutschflow.live` hosting a `WKWebView` pointing to `https://deutschflow-304k.onrender.com/` and register `DeutschFlowScreenShareCoordinator`.
2. Add a **Broadcast Upload Extension** target with bundle ID `com.deutschflow.live.BroadcastUploadExtension` and copy `ios/BroadcastUploadExtension/SampleHandler.swift` and `Info.plist`.
3. Enable the **App Groups** capability (`group.com.deutschflow.live.screenshare`) on **both** targets.
4. Link `WebRTC.xcframework` into the Broadcast Upload Extension target and pass incoming `CMSampleBuffer` video frames in `SampleHandler.processSampleBuffer(...)` into `RTCVideoSource` (respecting ReplayKit's 50 MB extension RAM cap).
5. Sign both targets with your Apple Developer Team and deploy via TestFlight / App Store.
