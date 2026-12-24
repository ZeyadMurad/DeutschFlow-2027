// Headphone, USB headset, Bluetooth HFP/profile detection, safe microphone constraint
// builder, device selection, and built-in pre-join / in-room Mic & Speaker self-test.

import type { AudioRouteKind } from './audioDiagnostics';

export interface AudioDeviceInfoItem {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  routeKind: AudioRouteKind;
}

export interface AudioDevicesSnapshot {
  inputs: AudioDeviceInfoItem[];
  outputs: AudioDeviceInfoItem[];
  outputSelectionSupported: boolean;
  detectedRoute: AudioRouteKind;
}

export function isOutputSelectionSupported(): boolean {
  if (typeof document === 'undefined' || typeof HTMLAudioElement === 'undefined') return false;
  return typeof (HTMLAudioElement.prototype as HTMLAudioElement & { setSinkId?: unknown }).setSinkId === 'function';
}

export function classifyAudioDeviceLabel(label: string): AudioRouteKind {
  const s = (label || '').toLowerCase();
  if (!s) return 'speaker';
  if (
    /\b(bluetooth|airpods|buds|wf-|wh-|jbl|bose|beats|sony|freebuds|hands-free|hfp|a2dp|wireless|earbuds)\b/i.test(
      s
    )
  ) {
    return 'bluetooth';
  }
  if (/\b(usb|dac|yeti|shure|focusrite|rode|logitech|jabra|plantronics|poly|sennheiser)\b/i.test(s)) {
    return 'usb';
  }
  if (/\b(headset|headphone|earphone|wired|aux|3\.5|jack|line|external)\b/i.test(s)) {
    return 'wired';
  }
  return 'speaker';
}

export async function enumerateAudioDevices(): Promise<AudioDevicesSnapshot> {
  const outputSupported = isOutputSelectionSupported();
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return {
      inputs: [],
      outputs: [],
      outputSelectionSupported: outputSupported,
      detectedRoute: 'speaker',
    };
  }
  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfoItem[] = [];
    const outputs: AudioDeviceInfoItem[] = [];
    for (const d of raw) {
      if (d.kind === 'audioinput') {
        const routeKind = classifyAudioDeviceLabel(d.label);
        inputs.push({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${inputs.length + 1}`,
          kind: 'audioinput',
          routeKind,
        });
      } else if (d.kind === 'audiooutput' && outputSupported) {
        const routeKind = classifyAudioDeviceLabel(d.label);
        outputs.push({
          deviceId: d.deviceId,
          label: d.label || `Speaker ${outputs.length + 1}`,
          kind: 'audiooutput',
          routeKind,
        });
      }
    }
    const detectedRoute =
      outputs.find((d) => d.routeKind !== 'speaker')?.routeKind ||
      inputs.find((d) => d.routeKind !== 'speaker')?.routeKind ||
      'speaker';
    return {
      inputs,
      outputs,
      outputSelectionSupported: outputSupported,
      detectedRoute,
    };
  } catch {
    return {
      inputs: [],
      outputs: [],
      outputSelectionSupported: outputSupported,
      detectedRoute: 'speaker',
    };
  }
}

/**
 * Capability-aware microphone constraint builder:
 * - Queries navigator.mediaDevices.getSupportedConstraints() instead of blindly forcing keys.
 * - Never stacks duplicate legacy googAutoGainControl2/googEchoCancellation2 on top of W3C AEC/AGC
 *   (which causes Android / Bluetooth HFP progressive gain pumping & attenuation).
 * - Relaxes sampleRate/latency on Bluetooth HFP/SCO headsets whose profile negotiates 16kHz/8kHz.
 */
export function buildSafeMicConstraints(opts: {
  deviceId?: string;
  isBluetooth?: boolean;
  relaxed?: boolean;
}): MediaTrackConstraints {
  const supported =
    typeof navigator !== 'undefined' && navigator.mediaDevices?.getSupportedConstraints
      ? navigator.mediaDevices.getSupportedConstraints()
      : ({} as MediaTrackSupportedConstraints);

  if (opts.relaxed) {
    const base: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (opts.deviceId && opts.deviceId !== 'default') {
      base.deviceId = { ideal: opts.deviceId };
    }
    return base;
  }

  const c: MediaTrackConstraints & Record<string, unknown> = {};
  if (opts.deviceId && opts.deviceId !== 'default') {
    c.deviceId = { exact: opts.deviceId };
  }
  if (supported.echoCancellation !== false) {
    c.echoCancellation = { ideal: true };
  }
  if (supported.noiseSuppression !== false) {
    c.noiseSuppression = { ideal: true };
  }
  // On Bluetooth HFP, OS/headset hardware already applies aggressive voice-band AGC;
  // keeping AGC optional prevents double-compression / progressive ducking.
  if (supported.autoGainControl !== false) {
    c.autoGainControl = opts.isBluetooth ? { ideal: false } : { ideal: true };
  }
  if (supported.channelCount) {
    c.channelCount = { ideal: 1 };
  }
  if (!opts.isBluetooth && supported.sampleRate) {
    c.sampleRate = { ideal: 48000 };
  }
  if (!opts.isBluetooth && supported.sampleSize) {
    c.sampleSize = { ideal: 16 };
  }
  if ('voiceIsolation' in supported && (supported as Record<string, boolean>).voiceIsolation) {
    c.voiceIsolation = true;
  }
  return c;
}

export async function acquireSafeMicStream(opts: {
  deviceId?: string;
  routeHint?: AudioRouteKind;
} = {}): Promise<{ stream: MediaStream; routeKind: AudioRouteKind; label: string }> {
  const devices = await enumerateAudioDevices();
  const matched = opts.deviceId
    ? devices.inputs.find((d) => d.deviceId === opts.deviceId)
    : devices.inputs.find((d) => d.deviceId === 'default') || devices.inputs[0];
  const isBt = opts.routeHint === 'bluetooth' || matched?.routeKind === 'bluetooth';

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: buildSafeMicConstraints({ deviceId: opts.deviceId, isBluetooth: isBt, relaxed: false }),
      video: false,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') {
      throw err;
    }
    // OverconstrainedError / NotReadableError fallback without exact deviceId or strict sampleRate
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: buildSafeMicConstraints({ deviceId: opts.deviceId, isBluetooth: true, relaxed: true }),
        video: false,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
  }

  const track = stream.getAudioTracks()[0];
  const settings = track?.getSettings?.() || {};
  const label = track?.label || matched?.label || '';
  const detected = classifyAudioDeviceLabel(label);
  const routeKind: AudioRouteKind =
    detected !== 'speaker'
      ? detected
      : opts.routeHint && opts.routeHint !== 'speaker'
        ? opts.routeHint
        : settings.sampleRate && settings.sampleRate <= 16000
          ? 'bluetooth'
          : 'speaker';

  return { stream, routeKind, label };
}

/**
 * Self-contained Mic + Speaker verification harness used both before joining a room
 * and inside the in-room Audio Settings sheet. Properly shuts down its test stream
 * and AudioContext when stopped so it never competes with active call audio.
 */
export interface AudioSelfTestController {
  stop: () => void;
  playTestTone: (outputDeviceId?: string) => Promise<boolean>;
}

export async function startAudioSelfTest(opts: {
  inputDeviceId?: string;
  outputDeviceId?: string;
  onLevel: (level: number) => void;
  onError?: (reason: string) => void;
}): Promise<AudioSelfTestController> {
  let disposed = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let meterTimer: number | null = null;

  const stop = () => {
    if (disposed) return;
    disposed = true;
    if (meterTimer !== null) {
      window.clearInterval(meterTimer);
      meterTimer = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
    ctx = null;
    opts.onLevel(0);
  };

  try {
    const acquired = await acquireSafeMicStream({ deviceId: opts.inputDeviceId });
    if (disposed) {
      acquired.stream.getTracks().forEach((t) => t.stop());
      return { stop, playTestTone: async () => false };
    }
    stream = acquired.stream;

    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      ctx = new Ctx({ latencyHint: 'interactive' });
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      meterTimer = window.setInterval(() => {
        if (disposed) return;
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          peak = Math.max(peak, Math.abs(data[i] - 128));
        }
        opts.onLevel(Math.min(1, peak / 58));
      }, 90);
    }
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    opts.onError?.(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'permission'
        : name === 'NotFoundError'
          ? 'no-device'
          : 'unavailable'
    );
  }

  const playTestTone = async (outputDeviceId?: string): Promise<boolean> => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return false;
      const toneCtx = ctx && ctx.state !== 'closed' ? ctx : new Ctx({ latencyHint: 'interactive' });
      if (toneCtx.state === 'suspended') {
        await toneCtx.resume();
      }
      const sinkId = outputDeviceId || opts.outputDeviceId || '';
      const hasSinkApi =
        sinkId &&
        isOutputSelectionSupported() &&
        typeof (toneCtx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
          'function';

      if (hasSinkApi) {
        try {
          await (toneCtx as AudioContext & { setSinkId: (id: string) => Promise<void> }).setSinkId(sinkId);
        } catch {
          // Fallback cleanly to default OS sink if device unavailable
        }
      }

      // Gentle warm 2-note chime (C5 -> G5) at safe comfort level
      const now = toneCtx.currentTime;
      const playNote = (freq: number, start: number, dur: number) => {
        const osc = toneCtx.createOscillator();
        const gain = toneCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(toneCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };
      playNote(523.25, now + 0.02, 0.22);
      playNote(783.99, now + 0.24, 0.28);

      if (toneCtx !== ctx) {
        window.setTimeout(() => {
          if (toneCtx.state !== 'closed') {
            void toneCtx.close().catch(() => undefined);
          }
        }, 700);
      }
      return true;
    } catch {
      return false;
    }
  };

  return { stop, playTestTone };
}

// ---------------------------------------------------------------------------
// Video camera enumeration, safe acquisition & screen-capture capabilities
// ---------------------------------------------------------------------------

export interface VideoDeviceInfoItem {
  deviceId: string;
  label: string;
  facing: 'user' | 'environment' | 'unknown';
}

export interface VideoDevicesSnapshot {
  cameras: VideoDeviceInfoItem[];
  hasFrontAndRear: boolean;
}

export type CameraAcquireFailureReason =
  | 'permission'
  | 'no-device'
  | 'in-use'
  | 'unsupported'
  | 'unavailable';

export interface ScreenCaptureCapabilities {
  isSecureContext: boolean;
  hasGetDisplayMedia: boolean;
  isMobileOrTablet: boolean;
  isAndroid: boolean;
  isIOS: boolean;
  isInIframe: boolean;
  displayCaptureAllowedByPolicy: boolean;
  supportsSystemAudioCapture: boolean;
  supported: boolean;
  reasonCode:
    | 'supported'
    | 'insecure-context'
    | 'iframe-blocked'
    | 'policy-blocked'
    | 'android-unsupported'
    | 'ios-unsupported'
    | 'browser-unsupported';
}

function classifyCameraFacing(label: string): 'user' | 'environment' | 'unknown' {
  const s = (label || '').toLowerCase();
  if (!s) return 'unknown';
  if (/\b(front|user|selfie|facetime|integrated|webcam)\b/i.test(s)) return 'user';
  if (/\b(back|rear|environment|world|external|main camera)\b/i.test(s)) return 'environment';
  return 'unknown';
}

export async function enumerateVideoDevices(): Promise<VideoDevicesSnapshot> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], hasFrontAndRear: false };
  }
  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const cameras: VideoDeviceInfoItem[] = [];
    for (const d of raw) {
      if (d.kind === 'videoinput') {
        cameras.push({
          deviceId: d.deviceId,
          label: d.label || `Camera ${cameras.length + 1}`,
          facing: classifyCameraFacing(d.label),
        });
      }
    }
    const hasFront = cameras.some((c) => c.facing === 'user');
    const hasRear = cameras.some((c) => c.facing === 'environment');
    return {
      cameras,
      hasFrontAndRear: (hasFront && hasRear) || cameras.length >= 2,
    };
  } catch {
    return { cameras: [], hasFrontAndRear: false };
  }
}

export function isLikelyLowEndMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;
  const mem =
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory!
      : 4;
  return isMobile && (cores <= 4 || mem <= 3);
}

export function buildSafeCameraConstraints(opts: {
  deviceId?: string;
  facingMode?: 'user' | 'environment';
  width?: number;
  height?: number;
  frameRate?: number;
  relaxed?: boolean;
}): MediaTrackConstraints {
  const lowEnd = isLikelyLowEndMobile();
  const idealWidth = opts.width ?? (lowEnd ? 640 : 960);
  const idealHeight = opts.height ?? (lowEnd ? 360 : 540);
  const idealFps = opts.frameRate ?? (lowEnd ? 18 : 24);

  if (opts.relaxed) {
    const base: MediaTrackConstraints = {
      width: { ideal: 640 },
      height: { ideal: 360 },
      frameRate: { ideal: 18, max: 24 },
    };
    if (opts.deviceId) base.deviceId = { ideal: opts.deviceId };
    else if (opts.facingMode) base.facingMode = { ideal: opts.facingMode };
    return base;
  }

  const c: MediaTrackConstraints = {
    width: { ideal: idealWidth, max: lowEnd ? 960 : 1280 },
    height: { ideal: idealHeight, max: lowEnd ? 540 : 720 },
    frameRate: { ideal: idealFps, max: 30 },
  };
  if (opts.deviceId) {
    c.deviceId = { exact: opts.deviceId };
  } else if (opts.facingMode) {
    c.facingMode = { ideal: opts.facingMode };
  } else {
    c.facingMode = { ideal: 'user' };
  }
  return c;
}

export function classifyCameraError(err: unknown): CameraAcquireFailureReason {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'permission';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'no-device';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'in-use';
  }
  if (name === 'TypeError' || name === 'NotSupportedError') {
    return 'unsupported';
  }
  return 'unavailable';
}

/**
 * Acquire camera video track ONLY (video: ..., audio: false) so the active microphone
 * stream and WebRTC voice sender are never disrupted, recreated, or muted.
 */
export async function acquireSafeCameraStream(opts: {
  deviceId?: string;
  facingMode?: 'user' | 'environment';
  width?: number;
  height?: number;
  frameRate?: number;
} = {}): Promise<{ stream: MediaStream; label: string; deviceId: string; facing: 'user' | 'environment' | 'unknown' }> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function' ||
    (typeof window !== 'undefined' && !window.isSecureContext)
  ) {
    throw new DOMException('Camera API requires a secure HTTPS context.', 'NotSupportedError');
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: buildSafeCameraConstraints({ ...opts, relaxed: false }),
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError' || name === 'NotReadableError') {
      throw err;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: buildSafeCameraConstraints({ ...opts, relaxed: true }),
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
  }

  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings?.() || {};
  const label = track?.label || '';
  const facing: 'user' | 'environment' | 'unknown' =
    settings.facingMode === 'user' || settings.facingMode === 'environment'
      ? settings.facingMode
      : opts.facingMode || classifyCameraFacing(label);
  return {
    stream,
    label,
    deviceId: settings.deviceId || opts.deviceId || '',
    facing,
  };
}

export function detectScreenCaptureCapabilities(): ScreenCaptureCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isSecureContext: false,
      hasGetDisplayMedia: false,
      isMobileOrTablet: false,
      isAndroid: false,
      isIOS: false,
      isInIframe: false,
      displayCaptureAllowedByPolicy: false,
      supportsSystemAudioCapture: false,
      supported: false,
      reasonCode: 'browser-unsupported',
    };
  }
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isMobileOrTablet = isAndroid || isIOS || /Mobile|Tablet/i.test(ua);
  const isSecureContext = Boolean(window.isSecureContext);
  const hasGetDisplayMedia = Boolean(
    navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  let displayCaptureAllowedByPolicy = true;
  try {
    const permPolicy = (
      document as Document & {
        permissionsPolicy?: { allowsFeature?: (f: string) => boolean };
        featurePolicy?: { allowsFeature?: (f: string) => boolean };
      }
    ).permissionsPolicy ||
      (document as Document & { featurePolicy?: { allowsFeature?: (f: string) => boolean } }).featurePolicy;
    if (permPolicy && typeof permPolicy.allowsFeature === 'function') {
      displayCaptureAllowedByPolicy = permPolicy.allowsFeature('display-capture');
    }
  } catch {
    // default true if policy API unavailable
  }

  const supported =
    isSecureContext && hasGetDisplayMedia && displayCaptureAllowedByPolicy;
  const reasonCode: ScreenCaptureCapabilities['reasonCode'] = supported
    ? 'supported'
    : !isSecureContext
      ? 'insecure-context'
      : !displayCaptureAllowedByPolicy
        ? isInIframe
          ? 'iframe-blocked'
          : 'policy-blocked'
        : isAndroid
          ? 'android-unsupported'
          : isIOS
            ? 'ios-unsupported'
            : 'browser-unsupported';

  return {
    isSecureContext,
    hasGetDisplayMedia,
    isMobileOrTablet,
    isAndroid,
    isIOS,
    isInIframe,
    displayCaptureAllowedByPolicy,
    supportsSystemAudioCapture: supported && !isMobileOrTablet,
    supported,
    reasonCode,
  };
}

