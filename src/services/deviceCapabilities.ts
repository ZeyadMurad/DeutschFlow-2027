// DeutschFlow Intelligent Device & Screen-Capture Capability Service.
//
// Truthful UX-only detection layer (never used for backend authorization):
// - Separates runtime capability probing from UI rendering.
// - Never misclassifies wide Android tablets as desktop browsers just because width > 768.
// - Never treats a bare window.Capacitor global as proof of the DeutschFlow native plugin.
// - Never invents APK URLs or passes tokens/secrets through deep links.

import {
  detectScreenCaptureCapabilities,
  type ScreenCaptureCapabilities,
} from './audioDeviceManager';
import {
  isDeutschFlowNativeBridgeVerified,
  type NativeScreenShareCapabilities,
} from './nativeScreenShare';

export type DeviceCapabilityState =
  | 'full_device_capture_available'
  | 'native_android_bridge_available'
  | 'web_display_capture_available'
  | 'native_android_app_openable'
  | 'platform_unknown';

export interface DeviceCapabilitySnapshot {
  state: DeviceCapabilityState;
  /** True when the user can immediately start a real live screen broadcast inside this runtime. */
  canCaptureNow: boolean;
  /** True when this runtime is the verified DeutschFlow Android/iOS native shell. */
  hasVerifiedNativeBridge: boolean;
  /** True when runtime signals indicate an Android OS device (including wide tablets). */
  isAndroidOs: boolean;
  /** True when runtime signals indicate an iOS/iPadOS device. */
  isIosOs: boolean;
  /** True when running inside a regular Android web browser where OS capture needs the native app. */
  needsAndroidNativeAppForFullScreen: boolean;
  /** Underlying web getDisplayMedia feature-detection result. */
  webCaps: ScreenCaptureCapabilities;
  /** Underlying verified native plugin capability result. */
  nativeCaps: NativeScreenShareCapabilities;
}

export const ANDROID_PACKAGE_ID = 'com.deutschflow.live';
export const ANDROID_APP_SCHEME = 'deutschflow';
export const NATIVE_HANDOFF_ROOM_PARAM = 'df_room';
export const NATIVE_HANDOFF_SHARE_PARAM = 'df_native_share';
const HANDOFF_DISMISS_KEY = 'df_android_share_handoff_dismissed_v1';
const SAFE_ROOM_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function detectAndroidRuntime(): boolean {
  if (typeof navigator === 'undefined') return false;
  // Prefer Client Hints platform when available (survives desktop-mode hints better on Chromium).
  const uaDataPlatform = (
    navigator as Navigator & { userAgentData?: { platform?: string } }
  ).userAgentData?.platform;
  if (typeof uaDataPlatform === 'string' && uaDataPlatform.toLowerCase() === 'android') {
    return true;
  }
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return true;
  return false;
}

function detectIosRuntime(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports MacIntel UA with multi-touch.
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
}

export function buildDeviceCapabilitySnapshot(
  nativeCaps: NativeScreenShareCapabilities,
  webCapsInput?: ScreenCaptureCapabilities
): DeviceCapabilitySnapshot {
  const webCaps = webCapsInput || detectScreenCaptureCapabilities();
  const hasVerifiedNativeBridge =
    isDeutschFlowNativeBridgeVerified() && Boolean(nativeCaps?.available);
  const isAndroidOs = detectAndroidRuntime() || nativeCaps?.platform === 'android-native';
  const isIosOs = !isAndroidOs && (detectIosRuntime() || nativeCaps?.platform === 'ios-native');

  if (hasVerifiedNativeBridge && nativeCaps.platform === 'android-native') {
    return {
      state: 'native_android_bridge_available',
      canCaptureNow: true,
      hasVerifiedNativeBridge: true,
      isAndroidOs: true,
      isIosOs: false,
      needsAndroidNativeAppForFullScreen: false,
      webCaps,
      nativeCaps,
    };
  }

  if (hasVerifiedNativeBridge) {
    return {
      state: 'full_device_capture_available',
      canCaptureNow: true,
      hasVerifiedNativeBridge: true,
      isAndroidOs,
      isIosOs,
      needsAndroidNativeAppForFullScreen: false,
      webCaps,
      nativeCaps,
    };
  }

  if (webCaps.supported) {
    return {
      state: 'web_display_capture_available',
      canCaptureNow: true,
      hasVerifiedNativeBridge: false,
      isAndroidOs,
      isIosOs,
      needsAndroidNativeAppForFullScreen: false,
      webCaps,
      nativeCaps,
    };
  }

  if (isAndroidOs) {
    return {
      state: 'native_android_app_openable',
      canCaptureNow: false,
      hasVerifiedNativeBridge: false,
      isAndroidOs: true,
      isIosOs: false,
      needsAndroidNativeAppForFullScreen: true,
      webCaps,
      nativeCaps,
    };
  }

  return {
    state: 'platform_unknown',
    canCaptureNow: false,
    hasVerifiedNativeBridge: false,
    isAndroidOs: false,
    isIosOs,
    needsAndroidNativeAppForFullScreen: false,
    webCaps,
    nativeCaps,
  };
}

/**
 * Subscribe to app/webview resume events so capability detection refreshes cleanly
 * after returning from background, OS settings, or app installation — without
 * touching audio connections or restarting active capture.
 */
export function subscribeDeviceCapabilityChanges(onRefresh: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }
  const onVis = () => {
    if (document.visibilityState === 'visible') onRefresh();
  };
  window.addEventListener('focus', onRefresh);
  window.addEventListener('pageshow', onRefresh);
  document.addEventListener('visibilitychange', onVis);
  return () => {
    window.removeEventListener('focus', onRefresh);
    window.removeEventListener('pageshow', onRefresh);
    document.removeEventListener('visibilitychange', onVis);
  };
}

export function sanitizeRoomIdForHandoff(roomId: string | undefined | null): string | null {
  if (!roomId || typeof roomId !== 'string') return null;
  const trimmed = roomId.trim();
  return SAFE_ROOM_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Builds a minimal, secret-free Android deep link targeting the exact DeutschFlow room.
 * NEVER includes access tokens, session cookies, publisher secrets, or credentials.
 */
export function buildAndroidAppDeepLink(
  roomId?: string | null,
  opts?: { requestShare?: boolean }
): { customSchemeUrl: string; intentUrl: string } {
  const safeRoomId = sanitizeRoomIdForHandoff(roomId);
  const qs = new URLSearchParams();
  if (safeRoomId) qs.set('roomId', safeRoomId);
  if (opts?.requestShare !== false) qs.set('share', 'request');
  const query = qs.toString();
  const pathWithQuery = query ? `live/room?${query}` : 'live/room';
  const customSchemeUrl = `${ANDROID_APP_SCHEME}://${pathWithQuery}`;
  // Android Intent URI targets com.deutschflow.live explicitly without relying on UA guesses.
  const intentUrl = `intent://${pathWithQuery}#Intent;scheme=${ANDROID_APP_SCHEME};package=${ANDROID_PACKAGE_ID};end`;
  return { customSchemeUrl, intentUrl };
}

/**
 * Safely attempts to open the installed DeutschFlow Android app from the browser.
 * If the OS does not background the browser within `fallbackMs`, resolves `{ opened: false }`
 * while keeping the browser room, audio, and viewing experience completely intact.
 */
export function attemptOpenAndroidApp(
  roomId?: string | null,
  opts?: { fallbackMs?: number; fallbackApkUrl?: string | null }
): Promise<{ opened: boolean }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({ opened: false });
  }
  const { customSchemeUrl, intentUrl } = buildAndroidAppDeepLink(roomId, { requestShare: true });
  const fallbackMs = Math.max(800, Math.min(3500, opts?.fallbackMs ?? 1500));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (opened: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('blur', onBlur);
      resolve({ opened });
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') finish(true);
    };
    const onHide = () => finish(true);
    const onBlur = () => {
      // Short confirmation delay so transient browser chrome focus doesn't falsely report launch.
      window.setTimeout(() => {
        if (document.visibilityState === 'hidden' || !document.hasFocus()) {
          finish(true);
        }
      }, 150);
    };

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('blur', onBlur);
    const timer = window.setTimeout(() => finish(false), fallbackMs);

    try {
      // Chromium on Android supports intent:// natively; fall back to custom scheme on other browsers.
      const ua = navigator.userAgent || '';
      const isChromiumAndroid = /android/i.test(ua) && /chrome|chromium|edga|brave|opr/i.test(ua);
      const targetUrl = isChromiumAndroid ? intentUrl : customSchemeUrl;
      const anchor = document.createElement('a');
      anchor.href = targetUrl;
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch {
      finish(false);
    }
  });
}

/**
 * Capture a safe, secret-free room handoff destination from the current URL
 * (written by MainActivity.kt when opened via deutschflow:// or https App Link)
 * and immediately strip the transient `df_native_share` flag from the address bar.
 */
export function captureNativeHandoffFromUrl(
  consumeShareFlag = true
): { roomId: string | null; requestSharePicker: boolean } {
  if (typeof window === 'undefined') {
    return { roomId: null, requestSharePicker: false };
  }
  try {
    const url = new URL(window.location.href);
    const rawRoom = url.searchParams.get(NATIVE_HANDOFF_ROOM_PARAM);
    const roomId = sanitizeRoomIdForHandoff(rawRoom);
    const requestSharePicker = url.searchParams.get(NATIVE_HANDOFF_SHARE_PARAM) === '1';
    if (consumeShareFlag && (rawRoom !== null || url.searchParams.has(NATIVE_HANDOFF_SHARE_PARAM))) {
      url.searchParams.delete(NATIVE_HANDOFF_ROOM_PARAM);
      url.searchParams.delete(NATIVE_HANDOFF_SHARE_PARAM);
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', next);
    }
    return { roomId, requestSharePicker };
  } catch {
    return { roomId: null, requestSharePicker: false };
  }
}

export function isHandoffDismissedForSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(HANDOFF_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissHandoffForSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(HANDOFF_DISMISS_KEY, '1');
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function clearHandoffDismissedForSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(HANDOFF_DISMISS_KEY);
  } catch {
    // ignore
  }
}
