// DeutschFlow Native Screen Share Bridge (Capacitor Android MediaProjection & iOS ReplayKit).
//
// Truthful runtime contract:
// - Inside the regular web browser (desktop/mobile Chrome/Safari), isNativeShell() is false
//   and getNativeScreenShareCapabilities() returns { available: false, platform: 'web' }.
// - Inside the DeutschFlow Capacitor Android app, the native Kotlin plugin
//   (DeutschFlowScreenSharePlugin + ScreenShareService) provides genuine OS-level
//   MediaProjection capture encoded over native libwebrtc to /ws/live.
// - Inside the DeutschFlow Capacitor iOS app, the native Swift plugin launches
//   ReplayKit Broadcast Upload Extension (RPSystemBroadcastPickerView).

export type NativeScreenPlatform = 'web' | 'android-native' | 'ios-native';

export interface NativeScreenShareCapabilities {
  available: boolean;
  platform: NativeScreenPlatform;
  /** True when the native OS API supports continuing broadcast after switching apps. */
  supportsBackgroundApps: boolean;
  /** True when OS-level system/internal audio capture is supported and wired. */
  supportsSystemAudio: boolean;
  /** Human-readable reason if unavailable inside a native shell. */
  reason?: string;
}

export interface NativeBroadcastParams {
  wsUrl: string;
  token: string;
  roomId: string;
  ownerUserId: string;
  publisherPeerId: string;
  title: string;
  iceServers: RTCIceServer[];
}

export interface NativeBroadcastStateEvent {
  state: 'requesting_consent' | 'starting' | 'live' | 'stopped' | 'cancelled' | 'denied' | 'error';
  message?: string;
}

interface DeutschFlowScreenSharePlugin {
  getCapabilities(): Promise<NativeScreenShareCapabilities>;
  startBroadcast(params: NativeBroadcastParams): Promise<{ ok: boolean; reason?: string; message?: string }>;
  stopBroadcast(): Promise<{ ok: boolean }>;
  addListener?(
    eventName: 'stateChange',
    listenerFunc: (event: NativeBroadcastStateEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    DeutschFlowScreenShare?: DeutschFlowScreenSharePlugin;
  };
}

function getPlugin(): DeutschFlowScreenSharePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  const plugin = cap.Plugins?.DeutschFlowScreenShare;
  if (
    !plugin ||
    typeof plugin.getCapabilities !== 'function' ||
    typeof plugin.startBroadcast !== 'function' ||
    typeof plugin.stopBroadcast !== 'function'
  ) {
    return null;
  }
  return plugin;
}

export function isDeutschFlowNativeBridgeVerified(): boolean {
  return Boolean(getPlugin());
}

export function isDeutschFlowNativeShell(): boolean {
  return isDeutschFlowNativeBridgeVerified();
}

export async function getNativeScreenShareCapabilities(): Promise<NativeScreenShareCapabilities> {
  const plugin = getPlugin();
  if (!plugin) {
    return {
      available: false,
      platform: 'web',
      supportsBackgroundApps: false,
      supportsSystemAudio: false,
    };
  }
  try {
    const res = await plugin.getCapabilities();
    return {
      available: Boolean(res?.available),
      platform:
        res?.platform === 'android-native'
          ? 'android-native'
          : res?.platform === 'ios-native'
            ? 'ios-native'
            : 'web',
      supportsBackgroundApps: Boolean(res?.supportsBackgroundApps),
      supportsSystemAudio: Boolean(res?.supportsSystemAudio),
      ...(res?.reason ? { reason: String(res.reason) } : {}),
    };
  } catch (err) {
    return {
      available: false,
      platform: 'web',
      supportsBackgroundApps: false,
      supportsSystemAudio: false,
      reason: err instanceof Error ? err.message : 'plugin_error',
    };
  }
}

export async function startNativeBroadcast(
  params: NativeBroadcastParams
): Promise<{ ok: boolean; reason?: string; message?: string }> {
  const plugin = getPlugin();
  if (!plugin) {
    return { ok: false, reason: 'unsupported' };
  }
  try {
    return await plugin.startBroadcast(params);
  } catch (err) {
    return {
      ok: false,
      reason: 'capture-failed',
      message: err instanceof Error ? err.message : 'native_start_failed',
    };
  }
}

export async function stopNativeBroadcast(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.stopBroadcast();
  } catch {
    // ignore cleanup error
  }
}

export function subscribeNativeBroadcastState(
  cb: (event: NativeBroadcastStateEvent) => void
): () => void {
  const plugin = getPlugin();
  if (!plugin?.addListener) return () => undefined;
  let removed = false;
  let removeFn: (() => Promise<void>) | null = null;
  void plugin
    .addListener('stateChange', (event) => {
      if (!removed && event?.state) cb(event);
    })
    .then((handle) => {
      removeFn = handle?.remove || null;
      if (removed && removeFn) void removeFn().catch(() => undefined);
    })
    .catch(() => undefined);
  return () => {
    removed = true;
    if (removeFn) void removeFn().catch(() => undefined);
  };
}
