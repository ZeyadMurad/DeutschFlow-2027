// DeutschFlow Live Community — Production-Grade WebRTC Audio & Screen Share Engine.
//
// Audio architecture:
// 1. Primary: Low-latency fullband Opus WebRTC mesh (48kHz, minptime=10ms, ptime=20ms,
//    in-band FEC, adaptive DTX on poor/critical links, hardware AEC/NS/AGC matched to
//    capability & Bluetooth/wired device profile, with zero WebAudio output hooks during P2P
//    so OS hardware AEC cancels speaker-to-mic echo natively).
// 2. NAT Traversal: Dynamic server-authenticated STUN + TURN credentials via
//    GET /api/live/ice-servers (zero secrets in frontend bundle), plus UDP/TCP/TLS fallback.
// 3. Fallback: Off-main-thread AudioWorklet 24kHz u-law/PCM16 WebSocket relay activated ONLY
//    after a 2.6s ICE grace window if strict carrier NAT blocks P2P, and muted immediately
//    once WebRTC RTP audio is verified flowing.
// 4. Adaptive QoS: Real RTCPeerConnection.getStats() telemetry with hysteresis protects
//    Priority-1 speech intelligibility by throttling screen video & snapshots before voice.

import { fetchLiveIceServers, type LiveRoom, type SharedVocabItem, type StageInviteInfo } from './liveCommunityApi';
import {
  acquireSafeCameraStream,
  acquireSafeMicStream,
  classifyCameraError,
  enumerateAudioDevices,
  enumerateVideoDevices,
  isLikelyLowEndMobile,
  type AudioDevicesSnapshot,
  type CameraAcquireFailureReason,
  type VideoDevicesSnapshot,
} from './audioDeviceManager';
import {
  AudioDiagnosticsCollector,
  budgetForTier,
  emptyNetworkStats,
  type AudioDiagnosticCategory,
  type AudioDiagnosticEventType,
  type AudioDiagnosticReport,
  type AudioDiagnosticSeverity,
  type AudioRouteKind,
  type NetworkQualityTier,
  type NetworkStatsSnapshot,
  type PresentationBudget,
} from './audioDiagnostics';
import { createPcmWorkletCapture, type PcmCaptureHandle } from './audioWorkletCapture';

export type LiveAudioConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'closed'
  | 'failed';

export interface LivePeerInfo {
  userId: string;
  name: string;
  username?: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator?: boolean;
  micMuted?: boolean;
  cameraEnabled?: boolean;
  cameraLocked?: boolean;
  cameraFacing?: 'user' | 'environment' | 'unknown';
  /** Canonical hall seat held by this participant (e.g. "R1S3"), if any. */
  seatId?: string;
  cameraMeta?: { streamId: string; trackId: string; mid?: string } | null;
  avatarV?: number;
  personaId?: string;
  live: boolean;
}

export interface CameraInviteInfo {
  inviteId: number;
  roomId: string;
  roomTitle: string;
  byUserId: string;
  byName: string;
  cooldownSeconds?: number;
}

export interface RoomRecordingState {
  recordingId: string;
  status: 'consent_pending' | 'recording' | 'paused' | 'processing' | 'ready' | 'failed';
  hostUserId: string;
  hostName: string;
  startedAt?: number;
  policy: string;
  consents: Record<string, 'pending' | 'accepted' | 'declined'>;
}

export interface SpeakingQueueItem {
  id: number;
  userId: string;
  name: string;
  username?: string;
  germanLevel?: string;
  note?: string;
}

export interface RoomChatPayload {
  from: string;
  name: string;
  username?: string;
  text: string;
  at: string;
}

export interface RoomNewsState {
  title: string;
  audioUrl: string;
  segments: Array<{ tSec: number; endSec?: number; textDe: string }>;
  playing: boolean;
  timeSec: number;
  updatedAt: number;
}

export interface RoomBoardMediaState {
  kind: 'board' | 'video' | 'pdf' | 'pptx' | 'docx' | 'text' | 'image' | 'news' | 'screen';
  playing?: boolean;
  timeSec?: number;
  durationSec?: number;
  title?: string;
  updatedAt: number;
}

export interface ActiveScreenShare {
  sharerUserId: string;
  /** Companion WebRTC peer ID ("screen:<uid>") when broadcast from a native mobile shell; equals sharerUserId for browser shares. */
  publisherPeerId?: string;
  sharerName: string;
  sharerUsername?: string;
  mode: 'screen' | 'file';
  title: string;
  startedAt: number;
  clientStartId?: number;
  mediaMeta?: { streamId: string; trackId: string; mid?: string } | null;
  screenMeta?: { streamId: string; trackId: string; mid?: string } | null;
  lastFrame?: string;
  lastSeq?: number;
  lastLabel?: string;
  newsState?: RoomNewsState | null;
  mediaState?: RoomBoardMediaState | null;
}

export interface ScreenShareRequest {
  userId: string;
  name: string;
  username?: string;
  role: 'host' | 'speaker' | 'listener';
  requestedAt: number;
}

/** One occupied hall seat in the authoritative registry snapshot. */
export interface SeatOccupantInfo {
  seatId: string;
  userId: string;
  name: string;
  personaId?: string;
}

export interface SeatClaimResult {
  ok: boolean;
  seatId?: string;
  code?: string;
  message?: string;
  seats?: SeatOccupantInfo[];
}

export interface LiveAudioHandlers {
  onJoined?: (state: {
    you: {
      userId: string;
      role: 'host' | 'speaker' | 'listener';
      isModerator?: boolean;
      screenShareApproved?: boolean;
    };
    participants: LivePeerInfo[];
    queue: SpeakingQueueItem[];
    recentChat?: RoomChatPayload[];
    screenShare?: ActiveScreenShare | null;
    screenShareLocked?: boolean;
    screenRequests?: ScreenShareRequest[];
    cameraAllLocked?: boolean;
    lockedCameraUserIds?: string[];
    recording?: RoomRecordingState | null;
    seats?: SeatOccupantInfo[];
    yourSeatId?: string;
  }) => void;
  onPresence?: (participants: LivePeerInfo[]) => void;
  /** Authoritative hall-seat occupancy snapshot (§5 seat registry). */
  onSeatState?: (seats: SeatOccupantInfo[]) => void;
  /** Result of an atomic seat claim (conflicts arrive here with a fresh snapshot). */
  onSeatClaimResult?: (info: SeatClaimResult) => void;
  onChat?: (msg: RoomChatPayload) => void;
  onQueue?: (items: SpeakingQueueItem[]) => void;
  onQueueUpdate?: (info: { by: string; name: string }) => void;
  onRoleChange?: (userId: string, role: 'host' | 'speaker' | 'listener', isModerator?: boolean) => void;
  onModeratorChange?: (userId: string, isModerator: boolean) => void;
  onTokenRefresh?: (info: { role: 'host' | 'speaker' | 'listener'; isModerator: boolean }) => void;
  onRoomUpdated?: (room: LiveRoom) => void;
  onVocabNew?: (item: SharedVocabItem) => void;
  onRequestResult?: (info: { status: 'approved' | 'declined' | 'cancelled'; roomId?: string }) => void;
  onMicState?: (userId: string, muted: boolean) => void;
  onMuteRequest?: (byName: string) => void;
  onRemoved?: (reason: string) => void;
  onRoomEnded?: (reason: string) => void;
  onHandRaised?: (userId: string, name: string, note?: string) => void;
  onError?: (message: string, code?: string) => void;
  onPeerAudio?: (userId: string, stream: MediaStream) => void;
  onPeerMediaAudio?: (userId: string, stream: MediaStream | null) => void;
  onPeerScreenStream?: (userId: string, stream: MediaStream | null) => void;
  onPeerGone?: (userId: string) => void;
  onPeerFailed?: (userId: string) => void;
  onPlaybackBlocked?: (blocked: boolean) => void;
  onConnectionState?: (state: LiveAudioConnectionState) => void;
  onDevicesChanged?: (snapshot: AudioDevicesSnapshot) => void;
  onVideoDevicesChanged?: (snapshot: VideoDevicesSnapshot) => void;
  onRouteChanged?: (route: AudioRouteKind) => void;
  onNetworkStats?: (stats: NetworkStatsSnapshot, budget: PresentationBudget) => void;
  onLiveInvitation?: (info: { invitationId: string; from: string; senderId: string }) => void;
  onLiveInvitationResult?: (info: { result: string; roomId?: string }) => void;
  onLiveClassSession?: (info: { roomId: string; title: string }) => void;
  onStageInvite?: (info: StageInviteInfo) => void;
  onStageInviteResult?: (info: {
    inviteId: number;
    targetUserId: string;
    targetName: string;
    decision: 'accepted' | 'declined';
  }) => void;
  onScreenShareState?: (info: {
    share: ActiveScreenShare | null;
    locked: boolean;
    stoppedByHost?: boolean;
    stoppedUserId?: string;
  }) => void;
  onScreenSharePermission?: (info: { approved: boolean; reason?: string; by?: string }) => void;
  onScreenShareRequestStatus?: (status: 'idle' | 'pending') => void;
  onScreenShareRequests?: (requests: ScreenShareRequest[], latest?: ScreenShareRequest) => void;
  onScreenShareForceStopped?: (info: { byHost: boolean; by?: string }) => void;
  onScreenShareBusy?: (info: { sharerUserId: string; sharerName: string; title?: string }) => void;
  onNewsState?: (info: {
    from: string;
    state?: RoomNewsState | null;
    tick?: { playing: boolean; timeSec: number; updatedAt: number };
  }) => void;
  onMediaState?: (info: { from: string; state: RoomBoardMediaState | null }) => void;
  onStageResync?: () => void;
  onScreenFrame?: (info: { from: string; seq: number; dataUrl: string; label?: string }) => void;
  onLocalCameraStream?: (stream: MediaStream | null) => void;
  onPeerCameraStream?: (userId: string, stream: MediaStream | null) => void;
  onCameraState?: (info: { userId: string; enabled: boolean; facing?: string; locked?: boolean }) => void;
  onCameraLockState?: (info: { allLocked?: boolean; targetUserId?: string; locked: boolean; by?: string }) => void;
  onCameraForceStopped?: (info: { byHost: boolean; by?: string }) => void;
  onCameraInvite?: (info: CameraInviteInfo) => void;
  onCameraInviteResult?: (info: {
    inviteId: number;
    targetUserId: string;
    targetName: string;
    decision: 'accepted' | 'declined';
  }) => void;
  onRecordingState?: (state: RoomRecordingState | null) => void;
}

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function wsUrl(wsPath: string): string {
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return `${proto}${window.location.host}${wsPath}`;
}

/**
 * Tune Opus fmtp parameters for conference/studio voice & media clarity:
 * - minptime=10;ptime=20: low-latency frame packetization
 * - useinbandfec=1: packet-loss error correction
 * - usedtx: 0 on healthy networks (keeps consonant attacks intact), 1 on poor/critical networks (saves uplink)
 * - maxaveragebitrate & maxplaybackrate tuned adaptively without starving speech
 */
export function tuneOpusSdp(
  sdp: string,
  opts: { lowBandwidth?: boolean; dtx?: boolean } = {}
): string {
  try {
    const lines = sdp.split('\r\n');
    let opusPt = '';
    for (const line of lines) {
      const m = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/2)?/i.exec(line);
      if (m) {
        opusPt = m[1];
        break;
      }
    }
    if (!opusPt) return sdp;

    const desired: Record<string, string> = {
      minptime: '10',
      ptime: '20',
      useinbandfec: '1',
      usedtx: opts.dtx || opts.lowBandwidth ? '1' : '0',
      maxaveragebitrate: opts.lowBandwidth ? '32000' : '64000',
      maxplaybackrate: '48000',
      'sprop-maxcapturerate': '48000',
    };

    let fmtpReplaced = false;
    const out = lines.map((line) => {
      const prefix = `a=fmtp:${opusPt} `;
      if (!line.startsWith(prefix)) return line;
      fmtpReplaced = true;
      const existing = line.slice(prefix.length).trim();
      const map = new Map<string, string>();
      if (existing) {
        for (const part of existing.split(';')) {
          const clean = part.trim();
          if (!clean) continue;
          const eq = clean.indexOf('=');
          if (eq > 0) map.set(clean.slice(0, eq).trim(), clean.slice(eq + 1).trim());
        }
      }
      for (const [k, v] of Object.entries(desired)) {
        map.set(k, v);
      }
      map.delete('stereo');
      const joined = [...map.entries()].map(([k, v]) => `${k}=${v}`).join(';');
      return `${prefix}${joined}`;
    });

    if (!fmtpReplaced) {
      const idx = out.findIndex((l) => l.startsWith(`a=rtpmap:${opusPt} `));
      if (idx >= 0) {
        const params = Object.entries(desired)
          .map(([k, v]) => `${k}=${v}`)
          .join(';');
        out.splice(idx + 1, 0, `a=fmtp:${opusPt} ${params}`);
      }
    }
    return out.join('\r\n');
  } catch {
    return sdp;
  }
}

// ---------------------------------------------------------------------------
// 16-bit PCM & G.711 u-law codecs (24kHz) for WS relay fallback
// ---------------------------------------------------------------------------

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

const MULAW_DECODE = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  MULAW_DECODE[i] = (sign ? -sample : sample) / 32768;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function encodePcm16(samples: ArrayLike<number>): string {
  const out = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const s = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    const v = s & 0xffff;
    out[i * 2] = v & 0xff;
    out[i * 2 + 1] = (v >> 8) & 0xff;
  }
  return bytesToBase64(out);
}

export function encodeMulaw(samples: ArrayLike<number>): string {
  const out = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    let s = Math.round(clamped * 32767);
    let sign = 0;
    if (s < 0) {
      sign = 0x80;
      s = -s;
    }
    if (s > MULAW_CLIP) s = MULAW_CLIP;
    s += MULAW_BIAS;
    let exp = 7;
    for (let mask = 0x4000; (s & mask) === 0 && exp > 0; mask >>= 1) {
      exp -= 1;
    }
    const mant = (s >> (exp + 3)) & 0x0f;
    out[i] = (~(sign | (exp << 4) | mant)) & 0xff;
  }
  return bytesToBase64(out);
}

export function decodePcm16(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.length / 2);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const raw = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    const signed = (raw << 16) >> 16;
    out[i] = signed / 32768;
  }
  return out;
}

interface PeerCtx {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  needsNegotiation: boolean;
  pendingIceRestart: boolean;
  iceRestartAttempts: number;
  restarted: boolean;
  disconnectTimer: number | null;
  createdAt: number;
  micSender: RTCRtpSender | null;
  mediaAudioSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
  cameraSender: RTCRtpSender | null;
}

interface PrevPeerStats {
  voiceBytesIn: number;
  voicePacketsIn: number;
  voicePacketsLost: number;
  concealedSamples: number;
  totalSamples: number;
  outboundAudioBytes: number;
  outboundVideoBytes: number;
  outboundPacketsSent: number;
  outboundRetrans: number;
  videoBytesIn: number;
  videoFramesDropped: number;
  videoActiveAt: number;
  mediaBytesIn: number;
  mediaEnergy: number;
  mediaActiveAt: number;
  statsAt: number;
}

const TARGET_RELAY_SR = 24000;
const RELAY_FRAME_SAMPLES = 480; // 20ms @ 24kHz
const RELAY_GRACE_MS = 5000;
const STATS_POLL_MS = 1500;

export class LiveAudioSession {
  private ws: WebSocket | null = null;
  private handlers: LiveAudioHandlers = {};
  private peers = new Map<string, PeerCtx>();
  private remoteStreams = new Map<string, MediaStream>();
  private remoteMediaAudioStreams = new Map<string, MediaStream>();
  private remoteScreenStreams = new Map<string, MediaStream>();
  private localCameraStream: MediaStream | null = null;
  private remoteCameraStreams = new Map<string, MediaStream>();
  private peerCameraMeta = new Map<string, { streamId: string; trackId: string; mid?: string }>();
  private peerScreenMeta = new Map<string, { streamId: string; trackId: string; mid?: string }>();
  private peerCameraEnabled = new Set<string>();
  private cameraEnabled = false;
  private cameraLocked = false;
  private cameraAllLocked = false;
  private lockedCameraUserIds = new Set<string>();
  private cameraFacing: 'user' | 'environment' | 'unknown' = 'user';
  private preferredCameraDeviceId = '';
  private cameraSwitchInFlight = false;
  private roomRecordingState: RoomRecordingState | null = null;
  private participantsSnapshot: LivePeerInfo[] = [];
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private mediaAudioTrack: MediaStreamTrack | null = null;
  private mediaAudioStream: MediaStream | null = null;
  private screenShareApproved = false;
  private screenMode: 'screen' | 'file' | null = null;
  private screenFrameTimer: number | null = null;
  private screenCaptureCanvas: HTMLCanvasElement | null = null;
  private screenCaptureVideo: HTMLVideoElement | null = null;
  private screenFrameSeq = 0;
  private localShareStartId = 0;
  private localShareStartAtMs = 0;
  private activeSharerUserId = '';
  private activePublisherPeerId = '';
  private micEnabled = false;
  private roomId = '';
  private userId = '';
  private role: 'host' | 'speaker' | 'listener' = 'listener';
  private isModerator = false;
  private currentJoinToken = '';
  private currentWsPath = '';
  private pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private relayWatchdog: number | null = null;
  private iceRefreshTimer: number | null = null;
  private reconnectAttempts = 0;
  private closedByUser = false;
  private localPersonaId = '';

  // Dynamic server ICE/TURN configuration
  private iceServers: RTCIceServer[] = ICE_SERVERS;
  private hasServerTurn = false;

  // Device & Bluetooth management
  private preferredInputDeviceId = '';
  private preferredOutputDeviceId = '';
  private currentRouteKind: AudioRouteKind = 'speaker';
  private deviceChangeDebounce: number | null = null;
  private deviceChangeListener: (() => void) | null = null;
  private micRecoverInFlight = false;

  // Diagnostics + Adaptive Network QoS (with hysteresis)
  private diagnostics = new AudioDiagnosticsCollector();
  private prevPeerStats = new Map<string, PrevPeerStats>();
  private currentTier: NetworkQualityTier = 'good';
  private badWindowStreak = 0;
  private goodWindowStreak = 0;
  private lastTierChangeAt = 0;
  private networkStats: NetworkStatsSnapshot = emptyNetworkStats();
  private presentationBudget: PresentationBudget = budgetForTier('good', false);
  private rtcVerifiedVoicePeers = new Set<string>();
  private rtcVerifiedMediaPeers = new Set<string>();
  private rtcVerifiedVideoPeers = new Set<string>();
  private lastVoiceRtpAt = new Map<string, number>();
  private camSelfHealAttempts = 0;
  private camSelfHealLastAt = 0;

  // Passive Analyser AudioContext (strictly never wired to destination so OS AEC cancels echo)
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private captureSource: MediaStreamAudioSourceNode | null = null;
  private remoteAnalysers = new Map<string, { streamId: string; src: MediaStreamAudioSourceNode; analyser: AnalyserNode }>();
  private remoteSpeakingUntil = new Map<string, number>();

  // Isolated Voice WS PCM fallback capture (AudioWorklet off main thread, spins up only if P2P blocked)
  private relayCtx: AudioContext | null = null;
  private relaySource: MediaStreamAudioSourceNode | null = null;
  private relayWorklet: PcmCaptureHandle | null = null;
  private relayNeeded = false;
  private pcmHangover = 0;
  private pcmWasGated = true;

  // Board / Slide Media Audio WS PCM fallback capture
  private mediaRelayNeeded = false;
  private mediaCaptureCtx: AudioContext | null = null;
  private mediaCaptureOwnsCtx = false;
  private mediaCaptureSource: MediaStreamAudioSourceNode | null = null;
  private mediaCaptureWorklet: PcmCaptureHandle | null = null;
  private mediaPcmDownBuf: number[] = [];
  private mediaPcmFracPos = 0;
  private mediaPcmPrevSample = 0;
  private mediaPcmNextTime = new Map<string, number>();
  private lastExternalMediaAt = 0;
  private peerMediaMeta = new Map<string, { streamId: string; trackId: string; mid?: string }>();
  private trackStreamIdMap = new Map<string, string>();
  private trackMidMap = new Map<string, string>();
  private peerMediaElementPlaying = new Map<string, boolean>();
  private pendingMediaQueue: Array<{ from: string; sr: number; fmt: 'pcm16' | 'ulaw'; d: string }> = [];
  private pendingVoiceQueue: Array<{ from: string; sr: number; fmt: 'pcm16' | 'ulaw'; d: string }> = [];
  private reportInFlight = false;

  // Shared Broadcast Playback AudioContext (WS fallback + autoplay-blocked media fallback only)
  private playbackCtx: AudioContext | null = null;
  private playbackVoiceInput: AudioNode | null = null;
  private playbackMediaInput: AudioNode | null = null;
  private pcmNextTime = new Map<string, number>();
  private fallbackMediaOutputs = new Map<
    string,
    { streamId: string; source: MediaStreamAudioSourceNode; gain: GainNode }
  >();

  constructor(handlers: LiveAudioHandlers) {
    this.handlers = handlers;
  }

  get currentRole(): 'host' | 'speaker' | 'listener' {
    return this.role;
  }

  get currentIsModerator(): boolean {
    return this.role === 'host' || this.isModerator;
  }

  get isMicEnabled(): boolean {
    return this.micEnabled;
  }

  get isScreenApproved(): boolean {
    return this.role === 'host' || this.screenShareApproved;
  }

  get isScreenSharing(): boolean {
    return Boolean(this.screenStream);
  }

  get isWsOpen(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  get isCameraEnabled(): boolean {
    return this.cameraEnabled;
  }

  get isCameraLocked(): boolean {
    return this.role !== 'host' && (this.cameraLocked || this.cameraAllLocked);
  }

  get isAllCamerasLocked(): boolean {
    return this.cameraAllLocked;
  }

  get currentCameraFacing(): 'user' | 'environment' | 'unknown' {
    return this.cameraFacing;
  }

  get selectedCameraId(): string {
    return this.preferredCameraDeviceId;
  }

  get recordingState(): RoomRecordingState | null {
    return this.roomRecordingState;
  }

  getLocalCameraStream(): MediaStream | null {
    return this.localCameraStream;
  }

  getLocalVoiceStream(): MediaStream | null {
    return this.localStream;
  }

  getLocalMediaAudioStream(): MediaStream | null {
    return this.mediaAudioStream;
  }

  getRemoteCameraStream(userId: string): MediaStream | null {
    return this.remoteCameraStreams.get(userId) || null;
  }

  getAllRemoteCameraStreams(): Array<[string, MediaStream]> {
    return [...this.remoteCameraStreams.entries()];
  }

  getAllRemoteMediaAudioStreams(): Array<[string, MediaStream]> {
    return [...this.remoteMediaAudioStreams.entries()];
  }

  getAllRemoteScreenStreams(): Array<[string, MediaStream]> {
    return [...this.remoteScreenStreams.entries()];
  }

  get myId(): string {
    return this.userId;
  }

  get routeKind(): AudioRouteKind {
    return this.currentRouteKind;
  }

  get selectedInputId(): string {
    return this.preferredInputDeviceId;
  }

  get selectedOutputId(): string {
    return this.preferredOutputDeviceId;
  }

  getNetworkStats(): NetworkStatsSnapshot {
    return this.networkStats;
  }

  getPresentationBudget(): PresentationBudget {
    return this.presentationBudget;
  }

  getDiagnosticReport(): AudioDiagnosticReport {
    return this.diagnostics.buildReport();
  }

  recordDiagnostic(
    type: AudioDiagnosticEventType,
    category: AudioDiagnosticCategory,
    severity: AudioDiagnosticSeverity,
    detail: string,
    metrics?: Record<string, number | string | boolean>
  ): void {
    this.diagnostics.record(type, category, severity, detail, metrics);
  }

  setAudiencePersona(personaId: string): void {
    const pid = String(personaId || '').trim().slice(0, 32);
    if (!pid) return;
    this.localPersonaId = pid;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.wsSend({ type: 'set_persona', personaId: pid });
    }
  }

  /**
   * Atomically claim a canonical hall seat (§5). Server is the sole authority.
   * personaId (deterministic seat->persona binding) is sent BEFORE the claim so
   * the seat_state broadcast that follows the claim already carries the exact
   * persona the picker previewed — no flash of a stale persona.
   */
  claimSeat(seatId: string, personaId?: string): void {
    const sid = String(seatId || '').trim().slice(0, 12);
    if (!sid) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const pid = String(personaId || this.localPersonaId || '').trim().slice(0, 32);
      if (pid) {
        this.localPersonaId = pid;
        this.wsSend({ type: 'set_persona', personaId: pid });
      }
      this.wsSend({ type: 'seat_claim', seatId: sid });
    }
  }

  /** Release the currently held hall seat (picker cancel, explicit unseat). */
  releaseSeat(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.wsSend({ type: 'seat_release' });
    }
  }

  getRemoteStream(userId: string): MediaStream | null {
    return this.remoteStreams.get(userId) || null;
  }

  getRemoteMediaAudioStream(userId: string): MediaStream | null {
    return this.remoteMediaAudioStreams.get(userId) || null;
  }

  getRemoteScreenStream(userId: string): MediaStream | null {
    return this.remoteScreenStreams.get(userId) || null;
  }

  getAllRemoteStreams(): Array<[string, MediaStream]> {
    return [...this.remoteStreams.entries()];
  }

  async listVideoDevices(): Promise<VideoDevicesSnapshot> {
    return await enumerateVideoDevices();
  }

  get connectionState(): LiveAudioConnectionState {
    if (!this.ws) return 'idle';
    if (this.ws.readyState === WebSocket.OPEN) return 'connected';
    if (this.closedByUser) return 'closed';
    return this.ws.readyState === WebSocket.CONNECTING ? 'connecting' : 'reconnecting';
  }

  async listDevices(): Promise<AudioDevicesSnapshot> {
    const snap = await enumerateAudioDevices();
    if (snap.detectedRoute !== this.currentRouteKind && !this.localStream) {
      this.currentRouteKind = snap.detectedRoute;
      this.diagnostics.updateRouteKind(snap.detectedRoute);
      this.handlers.onRouteChanged?.(snap.detectedRoute);
    }
    return snap;
  }

  async setInputDevice(deviceId: string): Promise<{ ok: boolean; reason?: string }> {
    this.preferredInputDeviceId = deviceId || '';
    this.diagnostics.record(
      'device_changed_input',
      'device_routing',
      'info',
      `Input device selected: ${deviceId || 'default'}`
    );
    if (this.role === 'listener' || !this.micEnabled) {
      return { ok: true };
    }
    return await this.swapMicrophoneTrack(this.preferredInputDeviceId);
  }

  setOutputDevice(deviceId: string): void {
    this.preferredOutputDeviceId = deviceId || '';
    this.diagnostics.record(
      'device_changed_output',
      'device_routing',
      'info',
      `Output sink selected: ${deviceId || 'default'}`
    );
  }

  /** Unlock/resume playback AudioContext inside a user gesture handler. */
  async resumePlayback(): Promise<boolean> {
    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        if (!Ctx) return true;
        this.playbackCtx = new Ctx({ latencyHint: 'interactive' });
        this.playbackVoiceInput = null;
        this.playbackMediaInput = null;
      }
      if (this.playbackCtx.state === 'suspended') {
        await this.playbackCtx.resume();
      }
      const running = this.playbackCtx.state === 'running';
      if (running) {
        this.handlers.onPlaybackBlocked?.(false);
        this.flushPendingAudioQueues();
      }
      return running;
    } catch {
      return false;
    }
  }

  /** Track whether the remote participant's HTML <audio> element for board media is actually playing unmuted. */
  setMediaElementPlaying(userId: string, playing: boolean): void {
    if (!userId) return;
    if (playing) {
      this.peerMediaElementPlaying.set(userId, true);
    } else {
      this.peerMediaElementPlaying.delete(userId);
      this.rtcVerifiedMediaPeers.delete(userId);
    }
  }

  /** Mark WebRTC remote voice <audio> element as actively playing so WS PCM fallback stays silent. */
  noteVoicePlaybackActive(userId: string): void {
    if (!userId) return;
    this.lastVoiceRtpAt.set(userId, Date.now());
    this.rtcVerifiedVoicePeers.add(userId);
  }

  private flushPendingAudioQueues(): void {
    if (!this.playbackCtx || this.playbackCtx.state !== 'running') return;
    const vq = this.pendingVoiceQueue.splice(0);
    for (const item of vq) {
      this.handleAudioPcm(item.from, item.sr, item.d, item.fmt);
    }
    const mq = this.pendingMediaQueue.splice(0);
    for (const item of mq) {
      this.handleMediaAudioPcm(item.from, item.sr, item.d, item.fmt);
    }
  }

  /** Direct WebAudio playback fallback when an HTML <audio> element for board media is autoplay-blocked. */
  attachFallbackMediaOutput(userId: string, stream: MediaStream | null): void {
    const existing = this.fallbackMediaOutputs.get(userId);
    if (!stream || stream.getAudioTracks().length === 0) {
      if (existing) {
        try {
          existing.source.disconnect();
          existing.gain.disconnect();
        } catch {
          // ignore
        }
        this.fallbackMediaOutputs.delete(userId);
      }
      return;
    }
    if (existing && existing.streamId === stream.id) return;
    if (existing) {
      try {
        existing.source.disconnect();
        existing.gain.disconnect();
      } catch {
        // ignore
      }
      this.fallbackMediaOutputs.delete(userId);
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new Ctx({ latencyHint: 'interactive' });
        this.playbackVoiceInput = null;
        this.playbackMediaInput = null;
      }
      if (this.playbackCtx.state === 'suspended') {
        void this.playbackCtx.resume().catch(() => undefined);
      }
      const source = this.playbackCtx.createMediaStreamSource(stream);
      const gain = this.playbackCtx.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(this.getMediaPlaybackNode(this.playbackCtx));
      this.fallbackMediaOutputs.set(userId, { streamId: stream.id, source, gain });
    } catch {
      // ignore unsupported MediaStreamAudioSourceNode
    }
  }

  /** Local voice level (0..1) for the speaking-ring indicator. */
  localLevel(): number {
    if (!this.localAnalyser || !this.micEnabled || this.role === 'listener') return 0;
    const buf = new Uint8Array(this.localAnalyser.frequencyBinCount);
    this.localAnalyser.getByteTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      peak = Math.max(peak, Math.abs(buf[i] - 128));
    }
    return Math.min(1, peak / 64);
  }

  /** Lightweight map of remote peer IDs actively speaking (1.8s hold decay, zero audio routing). */
  getSpeakingPeers(): Record<string, boolean> {
    const now = Date.now();
    const out: Record<string, boolean> = {};
    const buf = new Uint8Array(128);

    // Ensure passive read-only analyser taps exist for live remote voice streams
    for (const [peerId, stream] of this.remoteStreams) {
      if (peerId === this.userId || peerId.startsWith('screen:')) continue;
      const liveTrack = stream.getAudioTracks().some((t) => t.readyState === 'live');
      if (!liveTrack) continue;
      let tap = this.remoteAnalysers.get(peerId);
      if (!tap || tap.streamId !== stream.id) {
        if (tap) {
          try {
            tap.src.disconnect();
            tap.analyser.disconnect();
          } catch {
            // ignore
          }
          this.remoteAnalysers.delete(peerId);
        }
        try {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (!this.audioCtx || this.audioCtx.state === 'closed') {
            if (Ctx) this.audioCtx = new Ctx();
          }
          if (this.audioCtx && this.audioCtx.state === 'running') {
            const src = this.audioCtx.createMediaStreamSource(stream);
            const analyser = this.audioCtx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser); // strictly read-only, never connected to destination
            tap = { streamId: stream.id, src, analyser };
            this.remoteAnalysers.set(peerId, tap);
          }
        } catch {
          // ignore if WebAudio tap unavailable
        }
      }
      if (tap) {
        try {
          tap.analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i] - 128);
            if (v > peak) peak = v;
          }
          if (peak > 8) {
            this.remoteSpeakingUntil.set(peerId, now + 1800);
          }
        } catch {
          // ignore
        }
      }
    }

    for (const [peerId, until] of this.remoteSpeakingUntil) {
      if (until > now) {
        out[peerId] = true;
      } else {
        this.remoteSpeakingUntil.delete(peerId);
      }
    }
    return out;
  }

  private async refreshIceServers(): Promise<void> {
    try {
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2400));
      const res = await Promise.race([fetchLiveIceServers(), timeout]);
      if (res && Array.isArray(res.iceServers) && res.iceServers.length > 0) {
        this.iceServers = res.iceServers;
        this.hasServerTurn = Boolean(res.hasTurn);
        this.networkStats = { ...this.networkStats, hasServerTurn: this.hasServerTurn };
        const refreshInMs = Math.max(300_000, ((res.ttlSeconds || 3600) - 300) * 1000);
        if (this.iceRefreshTimer !== null) window.clearTimeout(this.iceRefreshTimer);
        this.iceRefreshTimer = window.setTimeout(() => {
          if (!this.closedByUser) void this.refreshIceServers();
        }, refreshInMs);
        // Apply updated ICE config to existing peers seamlessly
        for (const ctx of this.peers.values()) {
          try {
            ctx.pc.setConfiguration({
              iceServers: this.iceServers,
              iceCandidatePoolSize: 6,
              bundlePolicy: 'max-bundle',
              rtcpMuxPolicy: 'require',
            });
          } catch {
            // ignore unsupported setConfiguration
          }
        }
      }
    } catch {
      // Keep STUN fallback cleanly if endpoint is temporarily unreachable
    }
  }

  /** Fetch authenticated ICE/TURN config and connect WebSocket signaling. */
  connect(params: { joinToken: string; wsPath: string; roomId: string }): void {
    const sameRoomOpen =
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      this.roomId === params.roomId &&
      !this.closedByUser;
    this.closedByUser = false;
    this.roomId = params.roomId;
    this.currentJoinToken = params.joinToken;
    this.currentWsPath = params.wsPath;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.attachDeviceChangeListener();
    // Avoid tearing down an already-healthy open WebSocket for the same room.
    if (sameRoomOpen) return;
    void this.connectWithIce();
  }

  private async connectWithIce(): Promise<void> {
    await this.refreshIceServers();
    if (!this.closedByUser && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
      this.openSocket();
    }
  }

  private attachDeviceChangeListener(): void {
    if (this.deviceChangeListener || typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
      return;
    }
    this.deviceChangeListener = () => {
      if (this.deviceChangeDebounce !== null) window.clearTimeout(this.deviceChangeDebounce);
      this.deviceChangeDebounce = window.setTimeout(() => {
        this.deviceChangeDebounce = null;
        void this.handleDeviceChange();
      }, 380);
    };
    navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeListener);
  }

  private async handleDeviceChange(): Promise<void> {
    if (this.closedByUser) return;
    const snap = await enumerateAudioDevices();
    this.handlers.onDevicesChanged?.(snap);
    const vSnap = await enumerateVideoDevices();
    this.handlers.onVideoDevicesChanged?.(vSnap);
    if (snap.detectedRoute !== this.currentRouteKind) {
      this.currentRouteKind = snap.detectedRoute;
      this.diagnostics.updateRouteKind(snap.detectedRoute);
      this.handlers.onRouteChanged?.(snap.detectedRoute);
    }

    if (this.cameraEnabled && this.localCameraStream) {
      const camTrack = this.localCameraStream.getVideoTracks()[0];
      const camEnded = !camTrack || camTrack.readyState === 'ended';
      const camDevId = camTrack?.getSettings?.().deviceId || '';
      const camStillPresent = !camDevId || vSnap.cameras.some((c) => c.deviceId === camDevId);
      if (camEnded || !camStillPresent) {
        this.disableCamera();
      }
    }

    if (this.role === 'listener' || !this.micEnabled) return;
    const activeTrack = this.localStream?.getAudioTracks()[0] || null;
    const trackEnded = !activeTrack || activeTrack.readyState === 'ended';
    const activeDevId = activeTrack?.getSettings?.().deviceId || '';
    const activeStillPresent =
      !activeDevId || snap.inputs.some((d) => d.deviceId === activeDevId);
    const newlyPluggedHeadset =
      snap.detectedRoute !== 'speaker' &&
      !this.preferredInputDeviceId &&
      snap.inputs.some((d) => d.routeKind === snap.detectedRoute && d.deviceId !== activeDevId);

    if (trackEnded || !activeStillPresent || newlyPluggedHeadset) {
      this.diagnostics.record(
        'track_interrupted',
        'device_routing',
        'warn',
        `Audio device changed (route=${snap.detectedRoute}, ended=${trackEnded})`
      );
      await this.swapMicrophoneTrack(this.preferredInputDeviceId);
    }
  }

  private openSocket(): void {
    if (!this.currentWsPath || !this.currentJoinToken) return;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setConnectionState(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');
    try {
      this.ws = new WebSocket(wsUrl(this.currentWsPath));
    } catch {
      this.handlers.onError?.('تعذر فتح قناة الإشارات — تحقق من الشبكة.');
      this.setConnectionState('failed');
      return;
    }
    this.ws.onopen = () => {
      this.wsSend({
        type: 'join',
        token: this.currentJoinToken,
        ...(this.localPersonaId ? { personaId: this.localPersonaId } : {}),
      });
    };
    this.ws.onmessage = (event) => {
      this.handleMessage(event.data);
    };
    this.ws.onclose = (event) => {
      this.stopPing();
      if (this.closedByUser) {
        this.setConnectionState('closed');
        return;
      }
      if (event.code === 1008) {
        this.handlers.onError?.('رمز الغرفة غير صالح أو انتهت صلاحيته.');
        this.setConnectionState('failed');
        return;
      }
      this.diagnostics.record('reconnecting', 'network_transmission', 'warn', `WS closed (code=${event.code})`);
      this.setConnectionState('reconnecting');
      this.scheduleAutoReconnect();
    };
    this.ws.onerror = () => {
      // close handler manages transitions
    };
  }

  private scheduleAutoReconnect(): void {
    if (this.closedByUser || this.reconnectTimer !== null) return;
    if (this.reconnectAttempts >= 24) {
      this.setConnectionState('failed');
      return;
    }
    const delay = Math.min(12000, 900 * Math.pow(1.45, Math.min(this.reconnectAttempts, 7)));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByUser) {
        this.openSocket();
      }
    }, delay);
  }

  /** Trigger smooth recovery after network change (Wi-Fi <-> mobile) or tab foregrounding. */
  async handleNetworkRecovery(): Promise<void> {
    if (this.closedByUser) return;
    this.diagnostics.record('reconnecting', 'network_transmission', 'info', 'Network/visibility resume check');
    if (this.playbackCtx && this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume().catch(() => undefined);
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => undefined);
    }
    for (const [peerId, ctx] of this.peers) {
      const ice = ctx.pc.iceConnectionState;
      if (ice === 'disconnected' || ice === 'failed') {
        this.requestIceRestart(peerId, ctx);
      }
    }
    if (this.role !== 'listener' && this.micEnabled) {
      const dead =
        !this.localStream || this.localStream.getAudioTracks().every((t) => t.readyState === 'ended');
      if (dead) {
        await this.swapMicrophoneTrack(this.preferredInputDeviceId);
      }
    }
    if (this.cameraEnabled && this.localCameraStream) {
      const camDead = this.localCameraStream.getVideoTracks().every((t) => t.readyState === 'ended');
      if (camDead) {
        // Never restart camera hardware silently without a user gesture; sync truthful state instead.
        this.disableCamera();
      }
    }
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.reconnectAttempts = 0;
      this.openSocket();
    }
  }

  private wireLocalTrackLifecycle(stream: MediaStream): void {
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (!this.micEnabled || this.closedByUser || this.role === 'listener') return;
        this.diagnostics.record(
          'track_interrupted',
          'mic_capture',
          'warn',
          'Active microphone track ended unexpectedly; attempting transparent recovery'
        );
        void this.swapMicrophoneTrack(this.preferredInputDeviceId);
      };
      track.onmute = () => {
        if (this.micEnabled && !this.closedByUser) {
          this.diagnostics.record('track_interrupted', 'mic_capture', 'warn', 'OS muted microphone track');
        }
      };
      track.onunmute = () => {
        if (this.micEnabled && !this.closedByUser) {
          this.diagnostics.record('track_recovered', 'mic_capture', 'info', 'Microphone track unmuted');
        }
      };
    }
  }

  /** Cleanly swap input microphone track via sender.replaceTrack without resetting RTCPeerConnections. */
  private async swapMicrophoneTrack(deviceId?: string): Promise<{ ok: boolean; reason?: string }> {
    if (this.micRecoverInFlight || this.role === 'listener') {
      return { ok: false, reason: 'busy' };
    }
    this.micRecoverInFlight = true;
    try {
      const acquired = await acquireSafeMicStream({
        deviceId: deviceId || undefined,
        routeHint: this.currentRouteKind,
      });
      const prevStream = this.localStream;
      this.localStream = acquired.stream;
      this.currentRouteKind = acquired.routeKind;
      this.diagnostics.updateRouteKind(acquired.routeKind);
      this.handlers.onRouteChanged?.(acquired.routeKind);
      this.wireLocalTrackLifecycle(acquired.stream);

      const newTrack = acquired.stream.getAudioTracks()[0];
      if (newTrack) {
        newTrack.enabled = this.micEnabled;
        if ('contentHint' in newTrack) {
          try {
            newTrack.contentHint = 'speech';
          } catch {
            // ignore
          }
        }
      }

      // Rebuild passive analyser & relay worklet cleanly for the new stream (zero RTCPeerConnection churn!)
      this.teardownPassiveAnalyserOnly();
      this.startAnalyserCapture();
      if (this.relayNeeded) {
        this.disconnectRelayNode();
        this.ensureRelayCaptureNode();
      }
      await this.publishLocalTracks();
      prevStream?.getTracks().forEach((t) => t.stop());

      this.diagnostics.record(
        'track_recovered',
        'mic_capture',
        'info',
        `Mic swapped cleanly (route=${acquired.routeKind})`
      );
      return { ok: true };
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      this.diagnostics.record(
        'track_interrupted',
        'mic_capture',
        'error',
        `Mic swap failed (${name || 'error'})`
      );
      return {
        ok: false,
        reason:
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'permission'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'no-device'
              : 'unavailable',
      };
    } finally {
      this.micRecoverInFlight = false;
    }
  }

  /** Request (or re-request) the microphone and publish it to all peers.
   *  Strictly refused client-side if role is still 'listener'. */
  async enableMic(): Promise<{ ok: boolean; reason?: string }> {
    if (this.role === 'listener') {
      this.micEnabled = false;
      return { ok: false, reason: 'unauthorized' };
    }
    try {
      const hasLiveLocal = Boolean(
        this.localStream && this.localStream.getAudioTracks().some((t) => t.readyState === 'live')
      );
      if (!hasLiveLocal) {
        const acquired = await acquireSafeMicStream({
          deviceId: this.preferredInputDeviceId || undefined,
          routeHint: this.currentRouteKind,
        });
        this.localStream = acquired.stream;
        this.currentRouteKind = acquired.routeKind;
        this.diagnostics.updateRouteKind(acquired.routeKind);
        this.handlers.onRouteChanged?.(acquired.routeKind);
        this.wireLocalTrackLifecycle(acquired.stream);
        this.diagnostics.record(
          'mic_initialized',
          'mic_capture',
          'info',
          `Mic initialized (route=${acquired.routeKind}, sr=${acquired.stream.getAudioTracks()[0]?.getSettings?.().sampleRate || 'auto'})`
        );
      }

      const roleAfterPrompt: string = this.role;
      if (roleAfterPrompt === 'listener') {
        await this.unpublishLocalTracks();
        return { ok: false, reason: 'unauthorized' };
      }

      this.micEnabled = true;
      this.localStream!.getAudioTracks().forEach((t) => {
        t.enabled = true;
        if ('contentHint' in t) {
          try {
            t.contentHint = 'speech';
          } catch {
            // ignore
          }
        }
      });

      this.startAnalyserCapture();
      if (this.relayNeeded) {
        this.ensureRelayCaptureNode();
      }
      await this.publishLocalTracks();
      this.wsSend({ type: 'mute_self', muted: false });
      this.diagnostics.record('mic_publishing', 'publish', 'info', 'Mic publishing active');
      this.diagnostics.record('mic_unmuted', 'mic_capture', 'info', 'Mic unmuted');
      return { ok: true };
    } catch (err) {
      this.micEnabled = false;
      const name = err instanceof DOMException ? err.name : '';
      this.diagnostics.record(
        'track_interrupted',
        'mic_capture',
        'error',
        `enableMic failed (${name || 'error'})`
      );
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        return { ok: false, reason: 'permission' };
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        return { ok: false, reason: 'no-device' };
      }
      return { ok: false, reason: 'unavailable' };
    }
  }

  /** Refresh microphone + stalled ICE transports cleanly without leaving the room. */
  async resyncAudio(): Promise<{ ok: boolean; reason?: string }> {
    await this.refreshIceServers();
    for (const [peerId, ctx] of this.peers) {
      if (peerId.startsWith('screen:')) continue;
      this.requestIceRestart(peerId, ctx);
    }
    if (this.role !== 'listener' && this.micEnabled) {
      this.teardownCaptureNodes();
      if (this.localStream) {
        this.localStream.getTracks().forEach((t) => t.stop());
        this.localStream = null;
      }
      return await this.enableMic();
    }
    await this.resumePlayback();
    return { ok: true };
  }

  disableMic(): void {
    this.micEnabled = false;
    this.pcmHangover = 0;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    this.wsSend({ type: 'mute_self', muted: true });
    this.diagnostics.record('mic_muted', 'mic_capture', 'info', 'Mic muted by user');
  }

  raiseHand(note?: string): void {
    this.wsSend({ type: 'hand_raise', note: note || '' });
  }

  sendChat(text: string): void {
    this.wsSend({ type: 'chat', text });
  }

  hostMuteRequest(target: string): void {
    this.wsSend({ type: 'mute_request', target });
  }

  hostRemove(target: string): void {
    this.wsSend({ type: 'remove', target });
  }

  hostEndRoom(): void {
    this.wsSend({ type: 'room_end' });
  }

  // ------------------------------------------------------------------
  // Camera video publishing, switching & lifecycle (isolated from audio!)
  // ------------------------------------------------------------------

  private adaptiveCameraDimensions(): { width: number; height: number; frameRate: number } {
    const lowEnd = isLikelyLowEndMobile();
    const activeVideoCount =
      this.remoteCameraStreams.size + (this.cameraEnabled ? 1 : 0) + (this.screenStream ? 1 : 0);
    if (this.currentTier === 'critical' || (lowEnd && activeVideoCount >= 4)) {
      return { width: 320, height: 180, frameRate: 12 };
    }
    if (this.currentTier === 'poor' || activeVideoCount >= 5) {
      return { width: 480, height: 270, frameRate: 15 };
    }
    if (this.currentTier === 'fair' || lowEnd || activeVideoCount >= 3) {
      return { width: 640, height: 360, frameRate: 20 };
    }
    return { width: 960, height: 540, frameRate: 24 };
  }

  async enableCamera(opts?: {
    deviceId?: string;
    facingMode?: 'user' | 'environment';
  }): Promise<{ ok: boolean; reason?: CameraAcquireFailureReason | 'locked' | 'unauthorized' }> {
    if (this.role === 'listener') {
      this.cameraEnabled = false;
      return { ok: false, reason: 'unauthorized' };
    }
    if (this.isCameraLocked) {
      this.cameraEnabled = false;
      return { ok: false, reason: 'locked' };
    }
    try {
      const dims = this.adaptiveCameraDimensions();
      const targetDeviceId = opts?.deviceId ?? (opts?.facingMode ? '' : this.preferredCameraDeviceId);
      const targetFacing =
        opts?.facingMode ?? (this.cameraFacing !== 'unknown' ? this.cameraFacing : 'user');

      const acquired = await acquireSafeCameraStream({
        deviceId: targetDeviceId || undefined,
        facingMode: targetDeviceId ? undefined : targetFacing,
        width: dims.width,
        height: dims.height,
        frameRate: dims.frameRate,
      });

      // Re-check role & lock right after browser permission prompt in case host changed them during prompt
      const roleAfterPrompt: string = this.role;
      if (roleAfterPrompt === 'listener' || this.isCameraLocked) {
        acquired.stream.getTracks().forEach((t) => t.stop());
        this.cameraEnabled = false;
        return { ok: false, reason: this.isCameraLocked ? 'locked' : 'unauthorized' };
      }

      const prev = this.localCameraStream;
      this.localCameraStream = acquired.stream;
      this.cameraEnabled = true;
      this.cameraFacing = acquired.facing !== 'unknown' ? acquired.facing : targetFacing;
      if (acquired.deviceId) {
        this.preferredCameraDeviceId = acquired.deviceId;
      }
      prev?.getTracks().forEach((t) => t.stop());

      const vTrack = acquired.stream.getVideoTracks()[0];
      if (vTrack) {
        if ('contentHint' in vTrack) {
          try {
            vTrack.contentHint = 'motion';
          } catch {
            // ignore
          }
        }
        vTrack.onended = () => {
          if (this.localCameraStream === acquired.stream && this.cameraEnabled && !this.closedByUser) {
            this.disableCamera();
          }
        };
      }

      this.diagnostics.record(
        'camera_capture_started',
        'publish',
        'info',
        `Camera capture started (${this.cameraFacing}, ${dims.width}x${dims.height}@${dims.frameRate}fps)`
      );

      this.handlers.onLocalCameraStream?.(acquired.stream);
      this.handlers.onCameraState?.({
        userId: this.userId,
        enabled: true,
        facing: this.cameraFacing,
        locked: false,
      });

      // CRITICAL: Send camera_state with streamId/trackId BEFORE publishCameraTrack() sends the SDP offer.
      // Same WebSocket TCP stream preserves strict FIFO ordering so server authorizes the speaker's video SDP!
      this.wsSend({
        type: 'camera_state',
        enabled: true,
        facing: this.cameraFacing,
        streamId: acquired.stream.id,
        trackId: vTrack?.id || '',
      });

      if (vTrack) {
        await this.publishCameraTrack(vTrack, acquired.stream);
        this.diagnostics.record(
          'camera_published',
          'publish',
          'info',
          `Camera track published to ${[...this.peers.keys()].filter((id) => !id.startsWith('screen:')).length} peer(s)`
        );
      }
      this.broadcastCameraTrackMeta();
      const snap = await enumerateVideoDevices();
      this.handlers.onVideoDevicesChanged?.(snap);
      return { ok: true };
    } catch (err) {
      this.cameraEnabled = false;
      this.wsSend({ type: 'camera_state', enabled: false, facing: this.cameraFacing });
      return { ok: false, reason: classifyCameraError(err) };
    }
  }

  disableCamera(): void {
    const hadCamera = Boolean(this.localCameraStream || this.cameraEnabled);
    this.cameraEnabled = false;
    if (this.localCameraStream) {
      this.localCameraStream.getTracks().forEach((t) => t.stop());
      this.localCameraStream = null;
    }
    this.handlers.onLocalCameraStream?.(null);
    if (this.userId) {
      this.handlers.onCameraState?.({
        userId: this.userId,
        enabled: false,
        facing: this.cameraFacing,
        locked: this.isCameraLocked,
      });
    }
    void this.unpublishCameraTrack();
    if (hadCamera) {
      this.wsSend({ type: 'camera_state', enabled: false, facing: this.cameraFacing });
      this.wsSend({ type: 'camera_track_meta', streamId: '', trackId: '', mid: '' });
      this.diagnostics.record('camera_stopped', 'publish', 'info', 'Camera stopped cleanly');
    }
  }

  async switchCamera(opts?: {
    deviceId?: string;
    facingMode?: 'user' | 'environment';
  }): Promise<{ ok: boolean; reason?: CameraAcquireFailureReason | 'locked' | 'unauthorized' }> {
    if (this.cameraSwitchInFlight) return { ok: false, reason: 'unavailable' };
    if (this.role === 'listener') return { ok: false, reason: 'unauthorized' };
    if (this.isCameraLocked) return { ok: false, reason: 'locked' };
    this.cameraSwitchInFlight = true;
    try {
      const nextFacing =
        opts?.facingMode ?? (this.cameraFacing === 'environment' ? 'user' : 'environment');
      const useDevice = opts?.deviceId ?? '';
      // On mobile browsers, stop current camera track first so the same physical ISP/hal
      // allows opening the opposite lens. NEVER touch microphone (this.localStream)!
      if (this.localCameraStream) {
        this.localCameraStream.getTracks().forEach((t) => t.stop());
        this.localCameraStream = null;
      }
      if (!useDevice) {
        this.preferredCameraDeviceId = '';
      }
      const res = await this.enableCamera({
        deviceId: useDevice || undefined,
        facingMode: useDevice ? undefined : nextFacing,
      });
      if (!res.ok) {
        this.disableCamera();
      }
      return res;
    } finally {
      this.cameraSwitchInFlight = false;
    }
  }

  private broadcastCameraTrackMeta(): void {
    if (!this.localCameraStream || !this.cameraEnabled) return;
    const track = this.localCameraStream.getVideoTracks()[0];
    if (!track) return;
    // Never broadcast a single peer's local `mid` globally — in multi-peer WebRTC meshes
    // each RTCPeerConnection assigns independent mids, while streamId & trackId are shared.
    this.wsSend({
      type: 'camera_track_meta',
      streamId: this.localCameraStream.id,
      trackId: track.id,
    });
  }

  // ------------------------------------------------------------------
  // Screen share permissions + stream publishing (isolated from voice mic!)
  // ------------------------------------------------------------------

  requestScreenShare(): void {
    this.wsSend({ type: 'screen_share_request' });
  }

  cancelScreenShareRequest(): void {
    this.wsSend({ type: 'screen_share_cancel_request' });
  }

  decideScreenShare(targetUserId: string, decision: 'approved' | 'declined'): void {
    this.wsSend({ type: 'screen_share_decide', targetUserId, decision });
  }

  forceStopScreenShare(targetUserId?: string, lockRoom?: boolean): void {
    const payload: Record<string, unknown> = { type: 'screen_share_force_stop' };
    if (targetUserId) payload.targetUserId = targetUserId;
    if (typeof lockRoom === 'boolean') payload.lockRoom = lockRoom;
    this.wsSend(payload);
  }

  async startScreenStream(
    stream: MediaStream,
    opts: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
  ): Promise<boolean> {
    if (this.role !== 'host' && !this.screenShareApproved) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stopLocalScreenOnly();
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) return false;
    if ('contentHint' in videoTrack) {
      try {
        videoTrack.contentHint = 'detail';
      } catch {
        // ignore
      }
    }
    this.screenStream = stream;
    this.screenMode = opts.mode;
    this.screenFrameSeq = 0;
    this.localShareStartId += 1;
    this.localShareStartAtMs = Date.now();
    const myStartId = this.localShareStartId;

    videoTrack.onended = () => {
      // Only stop if this ended track still belongs to the active screen share session
      if (this.localShareStartId === myStartId && this.screenStream === stream) {
        this.stopScreenShare();
      }
    };

    this.wsSend({
      type: 'screen_share_start',
      mode: opts.mode,
      title: opts.title.slice(0, 90),
      clientStartId: myStartId,
    });
    this.diagnostics.record(
      'screen_share_started',
      'presentation_overload',
      'info',
      `Presentation started (mode=${opts.mode})`
    );

    await this.publishScreenTrack(videoTrack, stream);
    this.broadcastScreenTrackMeta();
    const screenAudio = stream.getAudioTracks()[0] || null;
    if (screenAudio) {
      await this.setMediaAudioTrack(screenAudio);
    }

    if (opts.sendSnapshots !== false && opts.mode === 'screen') {
      this.startDisplaySnapshotFallback(videoTrack, opts.title);
    }
    return true;
  }

  private broadcastScreenTrackMeta(): void {
    const vTrack = this.screenStream?.getVideoTracks()[0];
    if (!vTrack || !this.screenStream) return;
    this.wsSend({
      type: 'screen_track_meta',
      streamId: this.screenStream.id,
      trackId: vTrack.id,
    });
  }

  /** Publish or clear the whiteboard video / presentation audio track across all room peers. */
  async setMediaAudioTrack(track: MediaStreamTrack | null): Promise<void> {
    if (!track) {
      this.mediaAudioTrack = null;
      this.mediaAudioStream = null;
      this.lastExternalMediaAt = 0;
      this.mediaPcmDownBuf = [];
      this.wsSend({ type: 'media_track_meta', streamId: '', trackId: '', mid: '' });
      this.disconnectMediaRelayCapture();
      await this.unpublishMediaAudioTrack();
      return;
    }
    if (this.role !== 'host' && !this.screenShareApproved) return;
    if ('contentHint' in track) {
      try {
        track.contentHint = 'music';
      } catch {
        // ignore
      }
    }
    this.mediaAudioTrack = track;
    this.mediaAudioStream = new MediaStream([track]);
    await this.publishMediaAudioTrack(track, this.mediaAudioStream);
    this.broadcastMediaTrackMeta();
    this.recomputeLocalRelayFlag();
    this.ensureMediaRelayCapture();
  }

  private broadcastMediaTrackMeta(): void {
    if (!this.mediaAudioTrack || !this.mediaAudioStream) return;
    this.wsSend({
      type: 'media_track_meta',
      streamId: this.mediaAudioStream.id,
      trackId: this.mediaAudioTrack.id,
    });
  }

  /** Direct in-context media PCM feed (called from ScreenShareStage inside its AudioWorklet/Node). */
  pushExternalMediaAudio(ch0: Float32Array, ch1: Float32Array | null, sampleRate: number): void {
    if ((this.role !== 'host' && !this.screenShareApproved) || !ch0.length) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.lastExternalMediaAt = Date.now();
    if (!this.shouldRunMediaRelay()) {
      this.mediaPcmDownBuf = [];
      return;
    }
    const len = ch0.length;
    const inSr = sampleRate || 48000;
    const step = inSr / TARGET_RELAY_SR;
    let pos = this.mediaPcmFracPos;
    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const m0 =
        idx === 0 ? this.mediaPcmPrevSample : ch1 ? (ch0[idx - 1] + ch1[idx - 1]) * 0.5 : ch0[idx - 1];
      const m1 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      const m2 =
        idx + 1 < len ? (ch1 ? (ch0[idx + 1] + ch1[idx + 1]) * 0.5 : ch0[idx + 1]) : m1;
      const smoothed = 0.25 * m0 + 0.5 * m1 + 0.25 * m2;
      const nextSmoothed = 0.25 * m1 + 0.5 * m2 + 0.25 * m2;
      this.mediaPcmDownBuf.push(smoothed + (nextSmoothed - smoothed) * frac * 0.5);
      pos += step;
    }
    this.mediaPcmFracPos = pos - len;
    this.mediaPcmPrevSample = ch1 ? (ch0[len - 1] + ch1[len - 1]) * 0.5 : ch0[len - 1];

    const useMulaw = this.currentTier === 'poor' || this.currentTier === 'critical';
    while (this.mediaPcmDownBuf.length >= RELAY_FRAME_SAMPLES) {
      const frame = this.mediaPcmDownBuf.splice(0, RELAY_FRAME_SAMPLES);
      let peak = 0;
      for (let i = 0; i < frame.length; i++) {
        const a = Math.abs(frame[i]);
        if (a > peak) peak = a;
      }
      if (peak <= 0.0002) continue;
      this.wsSend({
        type: 'media_pcm',
        sr: TARGET_RELAY_SR,
        fmt: useMulaw ? 'ulaw' : 'pcm16',
        d: useMulaw ? encodeMulaw(frame) : encodePcm16(frame),
      });
    }
  }

  pushScreenFrame(dataUrl: string, label?: string, force = false): void {
    if (!this.screenStream && this.role !== 'host' && !this.screenShareApproved) return;
    if (!force && this.presentationBudget.disableSnapshots && this.screenFrameSeq > 1) return;
    if (!dataUrl || dataUrl.length > 360_000) return;
    this.screenFrameSeq += 1;
    this.wsSend({
      type: 'screen_frame',
      seq: this.screenFrameSeq,
      d: dataUrl,
      label: label ? label.slice(0, 80) : '',
      ...(force ? { force: true } : {}),
    });
  }

  sendNewsState(
    state:
      | null
      | ({ full: true } & Omit<RoomNewsState, 'updatedAt'>)
      | { full?: false; playing: boolean; timeSec: number }
  ): void {
    if (!this.screenStream && this.role !== 'host' && !this.screenShareApproved) return;
    this.wsSend({
      type: 'news_state',
      state,
    });
  }

  sendMediaState(state: null | Omit<RoomBoardMediaState, 'updatedAt'>): void {
    if (!this.screenStream && this.role !== 'host' && !this.screenShareApproved) return;
    this.wsSend({
      type: 'media_state',
      state,
    });
  }

  /** Ask the current presenter (via server) to re-emit the stage composite. */
  nudgeStage(): void {
    this.wsSend({ type: 'stage_nudge' });
  }

  stopScreenShare(): void {
    const hadShare = Boolean(this.screenStream);
    const stoppedStartId = this.localShareStartId;
    this.stopLocalScreenOnly();
    void this.unpublishScreenTrack();
    // Voluntary stop keeps the host's approval — the presenter may re-open the
    // board / screen share freely (fix: "closed once → could never reopen").
    // Only the host's explicit force-stop / lock revokes approval (server-side).
    this.wsSend({ type: 'screen_share_stop', clientStartId: stoppedStartId });
    if (hadShare) {
      this.diagnostics.record('screen_share_stopped', 'presentation_overload', 'info', 'Screen share stopped');
    }
  }

  private startDisplaySnapshotFallback(track: MediaStreamTrack, title: string): void {
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = new MediaStream([track]);
      void video.play().catch(() => undefined);
      const canvas = document.createElement('canvas');
      this.screenCaptureVideo = video;
      this.screenCaptureCanvas = canvas;
      let encoding = false;

      const scheduleNext = (delayMs: number) => {
        if (!this.screenStream || track.readyState !== 'live') return;
        this.screenFrameTimer = window.setTimeout(() => {
          sendSnap();
        }, delayMs);
      };

      const sendSnap = () => {
        if (!this.screenStream || track.readyState !== 'live') return;
        const budget = this.presentationBudget;
        if (budget.disableSnapshots && this.screenFrameSeq > 1) {
          scheduleNext(budget.snapshotIntervalMs);
          return;
        }
        if (encoding) {
          scheduleNext(budget.snapshotIntervalMs);
          return;
        }
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        if (!vw || !vh) {
          scheduleNext(budget.snapshotIntervalMs);
          return;
        }
        const scale = Math.min(1, budget.maxWidth / vw, budget.maxHeight / vh);
        canvas.width = Math.max(320, Math.round(vw * scale));
        canvas.height = Math.max(180, Math.round(vh * scale));
        const g = canvas.getContext('2d');
        if (!g) {
          scheduleNext(budget.snapshotIntervalMs);
          return;
        }
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        encoding = true;
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(
            (blob) => {
              encoding = false;
              if (blob && this.screenStream) {
                const reader = new FileReader();
                reader.onloadend = () => {
                  if (typeof reader.result === 'string') {
                    this.pushScreenFrame(reader.result, title);
                  }
                };
                reader.readAsDataURL(blob);
              }
              scheduleNext(this.presentationBudget.snapshotIntervalMs);
            },
            'image/webp',
            budget.webpQuality
          );
        } else {
          encoding = false;
          this.pushScreenFrame(canvas.toDataURL('image/webp', budget.webpQuality), title);
          scheduleNext(budget.snapshotIntervalMs);
        }
      };

      window.setTimeout(sendSnap, 260);
    } catch {
      // canvas snapshot fallback optional
    }
  }

  private stopLocalScreenOnly(): void {
    if (this.screenFrameTimer !== null) {
      window.clearTimeout(this.screenFrameTimer);
      this.screenFrameTimer = null;
    }
    if (this.screenCaptureVideo) {
      try {
        this.screenCaptureVideo.pause();
        this.screenCaptureVideo.srcObject = null;
      } catch {
        // ignore
      }
      this.screenCaptureVideo = null;
    }
    this.screenCaptureCanvas = null;
    if (this.screenStream) {
      this.wsSend({ type: 'screen_track_meta', streamId: '', trackId: '', mid: '' });
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    if (this.mediaAudioTrack) {
      this.mediaAudioTrack = null;
      this.mediaAudioStream = null;
      this.disconnectMediaRelayCapture();
      void this.unpublishMediaAudioTrack();
    }
    this.screenMode = null;
  }

  /** Apply role transition locally and revoke publishing hardware/tracks when demoted to listener. */
  applyRoleChange(role: 'host' | 'speaker' | 'listener'): void {
    this.role = role;
    if (role === 'host') {
      this.isModerator = true;
      this.screenShareApproved = true;
    }
    if (role === 'listener') {
      void this.unpublishLocalTracks();
    }
  }

  leave(): void {
    this.stopScreenShare();
    this.closedByUser = true;
    this.wsSend({ type: 'leave' });
    this.teardown();
    this.setConnectionState('closed');
  }

  destroy(): void {
    this.stopLocalScreenOnly();
    this.closedByUser = true;
    this.teardown();
    this.setConnectionState('closed');
  }

  // ------------------------------------------------------------------
  // internals
  // ------------------------------------------------------------------

  private teardownPassiveAnalyserOnly(): void {
    try {
      this.captureSource?.disconnect();
      this.localAnalyser?.disconnect();
    } catch {
      // ignore
    }
    this.captureSource = null;
    this.localAnalyser = null;
  }

  private teardownCaptureNodes(): void {
    this.teardownPassiveAnalyserOnly();
    this.disconnectRelayNode();
    this.disconnectMediaRelayCapture();
  }

  private disconnectRelayNode(): void {
    try {
      this.relayWorklet?.dispose();
      this.relaySource?.disconnect();
      if (this.relayCtx && this.relayCtx.state !== 'closed') {
        void this.relayCtx.close().catch(() => undefined);
      }
    } catch {
      // ignore
    }
    this.relayWorklet = null;
    this.relaySource = null;
    this.relayCtx = null;
    this.pcmHangover = 0;
  }

  private disconnectMediaRelayCapture(): void {
    try {
      this.mediaCaptureWorklet?.dispose();
      this.mediaCaptureSource?.disconnect();
      if (this.mediaCaptureOwnsCtx && this.mediaCaptureCtx && this.mediaCaptureCtx.state !== 'closed') {
        void this.mediaCaptureCtx.close().catch(() => undefined);
      }
    } catch {
      // ignore
    }
    this.mediaCaptureWorklet = null;
    this.mediaCaptureSource = null;
    this.mediaCaptureCtx = null;
    this.mediaCaptureOwnsCtx = false;
    this.mediaPcmDownBuf = [];
    this.mediaPcmFracPos = 0;
    this.mediaPcmPrevSample = 0;
  }

  private teardown(): void {
    this.stopPing();
    this.stopLocalScreenOnly();
    if (this.deviceChangeDebounce !== null) {
      window.clearTimeout(this.deviceChangeDebounce);
      this.deviceChangeDebounce = null;
    }
    if (
      this.deviceChangeListener &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.removeEventListener
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeListener);
      this.deviceChangeListener = null;
    }
    if (this.iceRefreshTimer !== null) {
      window.clearTimeout(this.iceRefreshTimer);
      this.iceRefreshTimer = null;
    }
    if (this.relayWatchdog !== null) {
      window.clearInterval(this.relayWatchdog);
      this.relayWatchdog = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.peers.forEach((ctx) => {
      if (ctx.disconnectTimer !== null) window.clearTimeout(ctx.disconnectTimer);
      try {
        ctx.pc.close();
      } catch {
        // already closed
      }
    });
    this.peers.clear();
    this.prevPeerStats.clear();
    this.rtcVerifiedVoicePeers.clear();
    this.rtcVerifiedMediaPeers.clear();
    this.rtcVerifiedVideoPeers.clear();
    this.lastVoiceRtpAt.clear();
    this.remoteSpeakingUntil.clear();
    for (const [, tap] of this.remoteAnalysers) {
      try {
        tap.src.disconnect();
        tap.analyser.disconnect();
      } catch {
        // ignore
      }
    }
    this.remoteAnalysers.clear();
    this.camSelfHealAttempts = 0;
    this.camSelfHealLastAt = 0;
    this.remoteStreams.clear();
    this.remoteMediaAudioStreams.clear();
    this.remoteScreenStreams.clear();
    this.remoteCameraStreams.clear();
    this.peerMediaMeta.clear();
    this.peerCameraMeta.clear();
    this.peerScreenMeta.clear();
    this.peerCameraEnabled.clear();
    this.trackStreamIdMap.clear();
    this.trackMidMap.clear();
    this.peerMediaElementPlaying.clear();
    this.pendingMediaQueue = [];
    this.pendingVoiceQueue = [];
    this.mediaAudioTrack = null;
    this.mediaAudioStream = null;
    this.activeSharerUserId = '';
    this.activePublisherPeerId = '';
    this.pcmNextTime.clear();
    this.mediaPcmNextTime.clear();
    for (const entry of this.fallbackMediaOutputs.values()) {
      try {
        entry.source.disconnect();
        entry.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.fallbackMediaOutputs.clear();
    this.teardownCaptureNodes();
    if (this.localCameraStream) {
      this.localCameraStream.getTracks().forEach((t) => t.stop());
      this.localCameraStream = null;
    }
    this.cameraEnabled = false;
    this.cameraLocked = false;
    this.cameraAllLocked = false;
    this.lockedCameraUserIds.clear();
    this.roomRecordingState = null;
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.micEnabled = false;
    this.screenShareApproved = false;
    this.mediaRelayNeeded = false;
    try {
      this.audioCtx?.close();
    } catch {
      // already closed
    }
    try {
      this.playbackCtx?.close();
    } catch {
      // already closed
    }
    this.audioCtx = null;
    this.playbackCtx = null;
    this.playbackVoiceInput = null;
    this.playbackMediaInput = null;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // already closing
      }
      this.ws = null;
    }
  }

  private setConnectionState(state: LiveAudioConnectionState): void {
    this.handlers.onConnectionState?.(state);
  }

  private wsSend(msg: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // socket closing
      }
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.wsSend({ type: 'ping' });
    }, 15_000);
    if (this.relayWatchdog === null) {
      this.relayWatchdog = window.setInterval(() => {
        void this.inspectRtcStatsAndReport();
      }, STATS_POLL_MS);
    }
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  /**
   * Attach passive AnalyserNode ONLY (no destination output).
   * Preserves native OS hardware Echo Cancellation during WebRTC calls.
   */
  private startAnalyserCapture(): void {
    try {
      if (!this.localStream) return;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new Ctx({ latencyHint: 'interactive' });
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      if (!this.captureSource) {
        this.captureSource = this.audioCtx.createMediaStreamSource(this.localStream);
      }
      if (!this.localAnalyser) {
        this.localAnalyser = this.audioCtx.createAnalyser();
        this.localAnalyser.fftSize = 256;
        this.captureSource.connect(this.localAnalyser);
      }
    } catch {
      // WebRTC runs independently
    }
  }

  /** Off-main-thread AudioWorklet voice relay capture (spun up ONLY when strict NAT blocks P2P). */
  private ensureRelayCaptureNode(): void {
    if (!this.relayNeeded || this.role === 'listener' || !this.micEnabled || !this.localStream) return;
    if (this.relayWorklet) return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.relayCtx || this.relayCtx.state === 'closed') {
        this.relayCtx = new Ctx({ latencyHint: 'interactive' });
      }
      if (this.relayCtx.state === 'suspended') {
        void this.relayCtx.resume().catch(() => undefined);
      }
      const source = this.relayCtx.createMediaStreamSource(this.localStream);
      this.relaySource = source;
      void createPcmWorkletCapture({
        ctx: this.relayCtx,
        source,
        targetSr: TARGET_RELAY_SR,
        frameSamples: RELAY_FRAME_SAMPLES,
        highPass: true,
        onFrame: (frame, sr) => {
          if (this.role === 'listener' || !this.micEnabled || !this.relayNeeded) return;
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          let peak = 0;
          for (let i = 0; i < frame.length; i++) {
            const a = Math.abs(frame[i]);
            if (a > peak) peak = a;
          }
          if (peak > 0.003) {
            this.pcmHangover = 20;
          } else if (this.pcmHangover > 0) {
            this.pcmHangover -= 1;
          } else {
            this.pcmWasGated = true;
            return;
          }
          if (this.pcmWasGated) {
            this.pcmWasGated = false;
            const ramp = Math.min(64, frame.length);
            for (let i = 0; i < ramp; i++) {
              frame[i] *= 0.5 * (1 - Math.cos((Math.PI * i) / ramp));
            }
          }
          // Prefer compact u-law (50% less bandwidth than base64 PCM16) on fair/poor/critical links
          const useMulaw = this.currentTier !== 'excellent';
          this.wsSend({
            type: 'audio_pcm',
            sr,
            fmt: useMulaw ? 'ulaw' : 'pcm16',
            d: useMulaw ? encodeMulaw(frame) : encodePcm16(frame),
          });
        },
      }).then((handle) => {
        if (!this.relayNeeded || !this.micEnabled || this.closedByUser) {
          handle.dispose();
          return;
        }
        this.relayWorklet = handle;
      });
    } catch {
      // safe noop
    }
  }

  /** Capture native screen/tab audio via off-main-thread AudioWorklet when WS media relay is needed. */
  private ensureMediaRelayCapture(): void {
    if ((this.role !== 'host' && !this.screenShareApproved) || !this.mediaAudioTrack || !this.mediaAudioStream) {
      return;
    }
    if (!this.shouldRunMediaRelay()) return;
    if (this.mediaCaptureWorklet) return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;

      if (this.playbackCtx && this.playbackCtx.state === 'running') {
        this.mediaCaptureCtx = this.playbackCtx;
        this.mediaCaptureOwnsCtx = false;
      } else if (!this.mediaCaptureCtx || this.mediaCaptureCtx.state === 'closed') {
        this.mediaCaptureCtx = new Ctx({ latencyHint: 'interactive' });
        this.mediaCaptureOwnsCtx = true;
      }
      if (this.mediaCaptureCtx.state === 'suspended') {
        void this.mediaCaptureCtx.resume().catch(() => undefined);
      }

      const source = this.mediaCaptureCtx.createMediaStreamSource(this.mediaAudioStream);
      this.mediaCaptureSource = source;
      void createPcmWorkletCapture({
        ctx: this.mediaCaptureCtx,
        source,
        targetSr: TARGET_RELAY_SR,
        frameSamples: RELAY_FRAME_SAMPLES,
        highPass: false,
        onFrame: (frame, sr) => {
          if ((this.role !== 'host' && !this.screenShareApproved) || !this.mediaAudioTrack) return;
          if (Date.now() - this.lastExternalMediaAt < 1000) return;
          if (!this.shouldRunMediaRelay()) return;
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          let peak = 0;
          for (let i = 0; i < frame.length; i++) {
            const a = Math.abs(frame[i]);
            if (a > peak) peak = a;
          }
          if (peak <= 0.0002) return;
          const useMulaw = this.currentTier === 'poor' || this.currentTier === 'critical';
          this.wsSend({
            type: 'media_pcm',
            sr,
            fmt: useMulaw ? 'ulaw' : 'pcm16',
            d: useMulaw ? encodeMulaw(frame) : encodePcm16(frame),
          });
        },
      }).then((handle) => {
        if (!this.mediaAudioTrack || !this.shouldRunMediaRelay() || this.closedByUser) {
          handle.dispose();
          return;
        }
        this.mediaCaptureWorklet = handle;
      });
    } catch {
      // safe noop
    }
  }

  private shouldRunMediaRelay(): boolean {
    const hasActiveExternalMedia =
      Boolean(this.screenStream) && Date.now() - this.lastExternalMediaAt < 1500;
    if ((!this.mediaAudioTrack || !this.mediaAudioStream) && !hasActiveExternalMedia) {
      return false;
    }
    if (this.mediaRelayNeeded) return true;
    const others = this.participantsSnapshot.filter((p) => p.userId && p.userId !== this.userId);
    if (others.length === 0) return false;
    return others.some((p) => {
      const ctx = this.peers.get(p.userId);
      if (!ctx) return true;
      const ice = ctx.pc.iceConnectionState;
      return (ice !== 'connected' && ice !== 'completed') || !ctx.mediaAudioSender;
    });
  }

  /** Gentle neutral voice DSP chain (ONLY used on WS fallback; zero progressive volume pumping). */
  private getVoicePlaybackNode(ctx: AudioContext): AudioNode {
    if (this.playbackVoiceInput && this.playbackVoiceInput.context === ctx) {
      return this.playbackVoiceInput;
    }
    try {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 80;
      hp.Q.value = 0.7;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 12;
      comp.ratio.value = 1.8;
      comp.attack.value = 0.006;
      comp.release.value = 0.18;

      hp.connect(comp);
      comp.connect(ctx.destination);
      this.playbackVoiceInput = hp;
      return hp;
    } catch {
      return ctx.destination;
    }
  }

  private getMediaPlaybackNode(ctx: AudioContext): AudioNode {
    if (this.playbackMediaInput && this.playbackMediaInput.context === ctx) {
      return this.playbackMediaInput;
    }
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.knee.value = 8;
      comp.ratio.value = 3;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      comp.connect(ctx.destination);
      this.playbackMediaInput = comp;
      return comp;
    } catch {
      return ctx.destination;
    }
  }

  private decodeIncomingSamples(bytes: Uint8Array, fmt: 'pcm16' | 'ulaw'): Float32Array {
    if (fmt === 'pcm16' && bytes.length >= 2) {
      return decodePcm16(bytes);
    }
    const out = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      out[i] = MULAW_DECODE[bytes[i]];
    }
    return out;
  }

  private handleAudioPcm(from: string, sr: number, d: string, fmt: 'pcm16' | 'ulaw' = 'ulaw'): void {
    if (!from || from === this.userId || !d) return;
    // Strict anti-duplicate guard: NEVER play WS PCM if WebRTC voice RTP, active playback, or connected live track exists
    if (this.rtcVerifiedVoicePeers.has(from)) return;
    const lastRtp = this.lastVoiceRtpAt.get(from) || 0;
    if (lastRtp > 0 && Date.now() - lastRtp < 3500) return;
    const ctx = this.peers.get(from);
    if (ctx) {
      const ice = ctx.pc.iceConnectionState;
      const vStream = this.remoteStreams.get(from);
      const hasLiveVoice = Boolean(vStream && vStream.getAudioTracks().some((t) => t.readyState === 'live'));
      if (hasLiveVoice && (ctx.pc.connectionState === 'connected' || ice === 'connected' || ice === 'completed')) {
        return;
      }
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new Ctx({ latencyHint: 'interactive' });
        this.playbackVoiceInput = null;
        this.playbackMediaInput = null;
      }
      if (this.playbackCtx.state === 'suspended') {
        this.pendingVoiceQueue.push({ from, sr, fmt, d });
        if (this.pendingVoiceQueue.length > 10) this.pendingVoiceQueue.shift();
        this.handlers.onPlaybackBlocked?.(true);
        void this.playbackCtx
          .resume()
          .then(() => {
            const running = this.playbackCtx?.state === 'running';
            this.handlers.onPlaybackBlocked?.(!running);
            if (running) this.flushPendingAudioQueues();
          })
          .catch(() => {
            this.handlers.onPlaybackBlocked?.(true);
          });
        return;
      }

      const bytes = base64ToBytes(d);
      const samples = this.decodeIncomingSamples(bytes, fmt);
      if (samples.length === 0) return;

      let peak = 0;
      for (let i = 0; i < samples.length; i += 4) {
        const a = Math.abs(samples[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.04) {
        this.remoteSpeakingUntil.set(from, Date.now() + 1800);
      }

      const now = this.playbackCtx.currentTime;
      let nextAt = this.pcmNextTime.get(from) || 0;
      const isGap = nextAt < now + 0.005;
      if (isGap) {
        nextAt = now + 0.022;
        const ramp = Math.min(48, samples.length);
        for (let i = 0; i < ramp; i++) {
          samples[i] *= i / ramp;
        }
      } else if (nextAt > now + 0.11) {
        nextAt = now + 0.026;
        const ramp = Math.min(48, samples.length);
        for (let i = 0; i < ramp; i++) {
          samples[i] *= i / ramp;
        }
      }

      const buf = this.playbackCtx.createBuffer(1, samples.length, sr || TARGET_RELAY_SR);
      buf.getChannelData(0).set(samples);
      const src = this.playbackCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.getVoicePlaybackNode(this.playbackCtx));
      src.start(nextAt);
      this.pcmNextTime.set(from, nextAt + buf.duration);
    } catch {
      // ignore corrupted frame
    }
  }

  private handleMediaAudioPcm(from: string, sr: number, d: string, fmt: 'pcm16' | 'ulaw' = 'ulaw'): void {
    if (!from || from === this.userId || !d) return;
    if (this.rtcVerifiedMediaPeers.has(from)) {
      return;
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new Ctx({ latencyHint: 'interactive' });
        this.playbackVoiceInput = null;
        this.playbackMediaInput = null;
      }
      if (this.playbackCtx.state === 'suspended') {
        this.pendingMediaQueue.push({ from, sr, fmt, d });
        if (this.pendingMediaQueue.length > 14) this.pendingMediaQueue.shift();
        this.handlers.onPlaybackBlocked?.(true);
        void this.playbackCtx
          .resume()
          .then(() => {
            const running = this.playbackCtx?.state === 'running';
            this.handlers.onPlaybackBlocked?.(!running);
            if (running) this.flushPendingAudioQueues();
          })
          .catch(() => {
            this.handlers.onPlaybackBlocked?.(true);
          });
        return;
      }

      const bytes = base64ToBytes(d);
      const samples = this.decodeIncomingSamples(bytes, fmt);
      if (samples.length === 0) return;

      const now = this.playbackCtx.currentTime;
      let nextAt = this.mediaPcmNextTime.get(from) || 0;
      const isGap = nextAt < now + 0.008;
      if (isGap) {
        // Generous 95ms media jitter buffer prevents choppy underruns on mobile/Render WS
        nextAt = now + 0.095;
        const ramp = Math.min(64, samples.length);
        for (let i = 0; i < ramp; i++) {
          samples[i] *= i / ramp;
        }
      } else if (nextAt > now + 0.34) {
        // Smooth catch-up instead of harsh truncation
        nextAt = now + 0.11;
        const ramp = Math.min(64, samples.length);
        for (let i = 0; i < ramp; i++) {
          samples[i] *= i / ramp;
        }
      }

      const buf = this.playbackCtx.createBuffer(1, samples.length, sr || TARGET_RELAY_SR);
      buf.getChannelData(0).set(samples);
      const src = this.playbackCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.getMediaPlaybackNode(this.playbackCtx));
      src.start(nextAt);
      this.mediaPcmNextTime.set(from, nextAt + buf.duration);
    } catch {
      // ignore corrupted frame
    }
  }

  private recomputeLocalRelayFlag(): void {
    const others = this.participantsSnapshot.filter((p) => p.userId && p.userId !== this.userId);
    if (others.length === 0) {
      this.relayNeeded = false;
      this.mediaRelayNeeded = false;
      this.disconnectRelayNode();
      this.disconnectMediaRelayCapture();
      return;
    }
    const now = Date.now();
    const need = others.some((p) => {
      const ctx = this.peers.get(p.userId);
      if (!ctx) return false;
      if (now - ctx.createdAt < RELAY_GRACE_MS) return false;
      return ctx.pc.iceConnectionState !== 'connected' && ctx.pc.iceConnectionState !== 'completed';
    });
    this.relayNeeded = need;
    if (need && this.micEnabled && this.role !== 'listener') {
      this.ensureRelayCaptureNode();
    } else if (!need) {
      this.disconnectRelayNode();
    }

    if (this.shouldRunMediaRelay()) {
      this.ensureMediaRelayCapture();
    } else {
      this.disconnectMediaRelayCapture();
    }
  }

  private reportRtcPeers(): void {
    void this.inspectRtcStatsAndReport();
  }

  private evaluateNetworkTier(metrics: {
    rttMs: number;
    lossPct: number;
    jitterMs: number;
    availableOutKbps: number;
    connectedPeers: number;
    totalPeers: number;
  }): NetworkQualityTier {
    if (metrics.totalPeers > 0 && metrics.connectedPeers === 0) {
      return 'poor';
    }
    const { rttMs, lossPct, jitterMs, availableOutKbps } = metrics;
    if (
      lossPct >= 9 ||
      rttMs >= 550 ||
      jitterMs >= 65 ||
      (availableOutKbps > 0 && availableOutKbps < 110)
    ) {
      return 'critical';
    }
    if (
      lossPct >= 4.5 ||
      rttMs >= 330 ||
      jitterMs >= 38 ||
      (availableOutKbps > 0 && availableOutKbps < 260)
    ) {
      return 'poor';
    }
    if (
      lossPct >= 1.8 ||
      rttMs >= 190 ||
      jitterMs >= 24 ||
      (availableOutKbps > 0 && availableOutKbps < 600)
    ) {
      return 'fair';
    }
    if (rttMs > 0 && rttMs <= 85 && lossPct < 0.5 && jitterMs < 14) {
      return 'excellent';
    }
    return 'good';
  }

  private tierRank(t: NetworkQualityTier): number {
    switch (t) {
      case 'critical':
        return 0;
      case 'poor':
        return 1;
      case 'fair':
        return 2;
      case 'good':
        return 3;
      case 'excellent':
        return 4;
    }
  }

  private applyAdaptiveQuality(tier: NetworkQualityTier, allVideoRtcConnected: boolean): void {
    const rank = this.tierRank(tier);
    const curRank = this.tierRank(this.currentTier);
    const now = Date.now();

    if (rank < curRank) {
      this.badWindowStreak += 1;
      this.goodWindowStreak = 0;
      // Immediate step down if critical twice in a row (3s)
      if (this.badWindowStreak >= 2 || (tier === 'critical' && now - this.lastTierChangeAt > 3000)) {
        this.currentTier = tier;
        this.badWindowStreak = 0;
        this.lastTierChangeAt = now;
        this.diagnostics.record(
          'quality_degraded',
          'network_transmission',
          'warn',
          `Network adapted down to ${tier} (RTT=${this.networkStats.rttMs}ms, loss=${this.networkStats.lossPct}%)`
        );
        this.applySenderBitrateBudgets(tier);
        for (const [, ctx] of this.peers) {
          for (const r of ctx.pc.getReceivers()) {
            if (r.track?.kind === 'audio') this.configureLowLatencyReceiver(r, 'audio');
          }
        }
      }
    } else if (rank > curRank) {
      this.goodWindowStreak += 1;
      this.badWindowStreak = 0;
      // Hysteresis: 5 consecutive healthy intervals (~7.5s) and min 8s dwell before stepping up
      if (this.goodWindowStreak >= 5 && now - this.lastTierChangeAt >= 8000) {
        this.currentTier = tier;
        this.goodWindowStreak = 0;
        this.lastTierChangeAt = now;
        this.diagnostics.record(
          'quality_recovered',
          'network_transmission',
          'info',
          `Network recovered cleanly to ${tier}`
        );
        this.applySenderBitrateBudgets(tier);
        for (const [, ctx] of this.peers) {
          for (const r of ctx.pc.getReceivers()) {
            if (r.track?.kind === 'audio') this.configureLowLatencyReceiver(r, 'audio');
          }
        }
      }
    } else {
      this.badWindowStreak = 0;
      this.goodWindowStreak = 0;
    }

    const nextBudget = budgetForTier(this.currentTier, allVideoRtcConnected);
    this.presentationBudget = nextBudget;
  }

  private applySenderBitrateBudgets(tier: NetworkQualityTier): void {
    // Priority 1 protection: keep Opus speech healthy (never below 24kbps), throttle video/camera first!
    const voiceBitrate =
      tier === 'critical' ? 24_000 : tier === 'poor' ? 32_000 : tier === 'fair' ? 40_000 : 48_000;
    const screenBitrate =
      tier === 'critical'
        ? 160_000
        : tier === 'poor'
          ? 380_000
          : tier === 'fair'
            ? 850_000
            : 1_650_000;
    const screenFps =
      tier === 'critical' ? 5 : tier === 'poor' ? 10 : tier === 'fair' ? 15 : 24;

    const humanPeerCount = Math.max(
      1,
      [...this.peers.keys()].filter((id) => !id.startsWith('screen:')).length
    );
    const lowEnd = isLikelyLowEndMobile();
    const baseCamBitrate =
      tier === 'critical'
        ? 110_000
        : tier === 'poor'
          ? 240_000
          : tier === 'fair'
            ? 480_000
            : lowEnd
              ? 650_000
              : 950_000;
    const scaledCamBitrate = Math.max(
      95_000,
      Math.round(baseCamBitrate / (humanPeerCount >= 5 ? 1.8 : humanPeerCount >= 3 ? 1.35 : 1))
    );
    const camFps =
      tier === 'critical' ? 10 : tier === 'poor' ? 15 : tier === 'fair' || lowEnd ? 20 : 24;
    const camScaleDown =
      tier === 'critical' ? 2.5 : tier === 'poor' ? 1.75 : tier === 'fair' ? 1.25 : 1;

    let adaptedVideoCount = 0;
    for (const [peerId, ctx] of this.peers) {
      if (peerId.startsWith('screen:')) continue;
      if (ctx.micSender) {
        this.tuneAudioSenderBitrate(ctx.micSender, voiceBitrate);
      }
      if (ctx.screenSender) {
        this.tuneVideoSenderQuality(ctx.screenSender, screenBitrate, screenFps, 'maintain-resolution', 1);
        adaptedVideoCount += 1;
      }
      if (ctx.cameraSender) {
        this.tuneVideoSenderQuality(ctx.cameraSender, scaledCamBitrate, camFps, 'balanced', camScaleDown);
        adaptedVideoCount += 1;
      }
    }
    if (adaptedVideoCount > 0) {
      this.diagnostics.record(
        'video_bitrate_adapted',
        'network_transmission',
        tier === 'critical' || tier === 'poor' ? 'warn' : 'info',
        `Adapted video tier=${tier} cam=${Math.round(scaledCamBitrate / 1000)}kbps/${camFps}fps/÷${camScaleDown} scr=${Math.round(screenBitrate / 1000)}kbps/${screenFps}fps`
      );
    }
  }

  private async inspectRtcStatsAndReport(): Promise<void> {
    if (this.reportInFlight) return;
    this.reportInFlight = true;
    try {
      const now = Date.now();
      const connectedIds: string[] = [];
      const mediaConnectedIds: string[] = [];
      const videoConnectedIds: string[] = [];

      let maxRttMs = 0;
      let maxJitterMs = 0;
      let sumLossDelta = 0;
      let sumRecvDelta = 0;
      let sumConcealedDelta = 0;
      let sumSamplesDelta = 0;
      let sumPacketsLostTotal = 0;
      let sumPacketsRecvTotal = 0;
      let minAvailOutKbps = Number.POSITIVE_INFINITY;
      let sumSentDelta = 0;
      let sumRetransDelta = 0;
      let sumInAudioKbps = 0;
      let sumOutAudioKbps = 0;
      let sumInVideoKbps = 0;
      let sumOutVideoKbps = 0;
      let maxVideoFps = 0;
      let sumVideoDropped = 0;
      let maxVideoWidth = 0;
      let maxVideoHeight = 0;
      let usingTurn = false;
      let voiceConnectedPeersCount = 0;
      let voiceTotalPeersCount = 0;

      for (const [peerId, ctx] of this.peers) {
        const isScreenCompanion = peerId.startsWith('screen:');
        if (!isScreenCompanion) voiceTotalPeersCount += 1;
        const ice = ctx.pc.iceConnectionState;
        const voiceStream = this.remoteStreams.get(peerId);
        const mediaStream = this.remoteMediaAudioStreams.get(peerId);
        const audioReceivers = ctx.pc
          .getReceivers()
          .filter((r) => r.track?.kind === 'audio' && r.track.readyState === 'live');
        const hasVoiceTrack = Boolean(
          !isScreenCompanion &&
            ((voiceStream && voiceStream.getAudioTracks().some((t) => t.readyState === 'live')) ||
              (audioReceivers.length > 0 && !mediaStream) ||
              audioReceivers.length > 1)
        );

        let curVoiceBytesIn = 0;
        let curVoicePacketsIn = 0;
        let curVoicePacketsLost = 0;
        let curConcealed = 0;
        let curTotalSamples = 0;
        let curOutboundAudioBytes = 0;
        let curOutboundVideoBytes = 0;
        let curOutboundSent = 0;
        let curOutboundRetrans = 0;
        let curVideoBytesIn = 0;
        let curVideoDropped = 0;
        let curMediaBytesIn = 0;
        let curMediaEnergy = 0;
        let curMediaAudioLevel = 0;

        const mediaTrackId = mediaStream?.getAudioTracks().find((t) => t.readyState === 'live')?.id || '';
        const prev = this.prevPeerStats.get(peerId);
        const elapsedSec = prev && now > prev.statsAt ? Math.max(0.25, (now - prev.statsAt) / 1000) : STATS_POLL_MS / 1000;

        if (typeof ctx.pc.getStats === 'function') {
          try {
            const stats = await ctx.pc.getStats();
            let activePairId = '';
            const pairStats = new Map<string, { rtt?: number; availOut?: number; localId?: string; remoteId?: string }>();
            const localCandTypes = new Map<string, string>();

            stats.forEach((report) => {
              const r = report as unknown as Record<string, unknown>;
              if (report.type === 'transport' && typeof r.selectedCandidatePairId === 'string') {
                activePairId = r.selectedCandidatePairId;
              } else if (report.type === 'local-candidate' && typeof r.candidateType === 'string') {
                localCandTypes.set(report.id, r.candidateType);
              } else if (report.type === 'candidate-pair') {
                if (r.nominated && r.state === 'succeeded') {
                  if (!activePairId) activePairId = report.id;
                }
                pairStats.set(report.id, {
                  rtt: typeof r.currentRoundTripTime === 'number' ? r.currentRoundTripTime : undefined,
                  availOut: typeof r.availableOutgoingBitrate === 'number' ? r.availableOutgoingBitrate : undefined,
                  localId: typeof r.localCandidateId === 'string' ? r.localCandidateId : undefined,
                  remoteId: typeof r.remoteCandidateId === 'string' ? r.remoteCandidateId : undefined,
                });
              } else if (report.type === 'inbound-rtp') {
                if (r.kind === 'audio') {
                  const ti = String(r.trackIdentifier || '');
                  const bytes = Number(r.bytesReceived || 0);
                  const pkts = Number(r.packetsReceived || 0);
                  const lost = Number(r.packetsLost || 0);
                  const jit = Number(r.jitter || 0) * 1000;
                  maxJitterMs = Math.max(maxJitterMs, jit);
                  if (mediaTrackId && ti === mediaTrackId) {
                    curMediaBytesIn += bytes;
                    curMediaEnergy += Number(r.totalAudioEnergy || 0);
                    curMediaAudioLevel = Math.max(curMediaAudioLevel, Number(r.audioLevel || 0));
                  } else {
                    curVoiceBytesIn += bytes;
                    curVoicePacketsIn += pkts;
                    curVoicePacketsLost += lost;
                    curConcealed += Number(r.concealedSamples || 0);
                    curTotalSamples += Number(r.totalSamplesReceived || 0);
                  }
                } else if (r.kind === 'video') {
                  curVideoBytesIn += Number(r.bytesReceived || 0);
                  curVideoDropped += Number(r.framesDropped || 0);
                  const fps = Number(r.framesPerSecond || 0);
                  const fw = Number(r.frameWidth || 0);
                  const fh = Number(r.frameHeight || 0);
                  if (fps > maxVideoFps) maxVideoFps = fps;
                  if (fw > maxVideoWidth) maxVideoWidth = fw;
                  if (fh > maxVideoHeight) maxVideoHeight = fh;
                }
              } else if (report.type === 'remote-inbound-rtp') {
                const rttSec = Number(r.roundTripTime || 0);
                if (rttSec > 0) maxRttMs = Math.max(maxRttMs, Math.round(rttSec * 1000));
              } else if (report.type === 'outbound-rtp') {
                curOutboundSent += Number(r.packetsSent || 0);
                curOutboundRetrans += Number(r.retransmittedPacketsSent || 0);
                if (r.kind === 'audio') {
                  curOutboundAudioBytes += Number(r.bytesSent || 0);
                } else if (r.kind === 'video') {
                  curOutboundVideoBytes += Number(r.bytesSent || 0);
                  const fps = Number(r.framesPerSecond || 0);
                  if (fps > maxVideoFps) maxVideoFps = fps;
                }
              }
            });

            if (activePairId && pairStats.has(activePairId)) {
              const p = pairStats.get(activePairId)!;
              if (typeof p.rtt === 'number') {
                maxRttMs = Math.max(maxRttMs, Math.round(p.rtt * 1000));
              }
              if (typeof p.availOut === 'number' && p.availOut > 0) {
                minAvailOutKbps = Math.min(minAvailOutKbps, Math.round(p.availOut / 1000));
              }
              if (p.localId && localCandTypes.get(p.localId) === 'relay') {
                usingTurn = true;
              }
            }
          } catch {
            // stats temporarily unavailable
          }
        }

        const dVoiceBytes = prev ? Math.max(0, curVoiceBytesIn - prev.voiceBytesIn) : curVoiceBytesIn;
        const dVoicePkts = prev ? Math.max(0, curVoicePacketsIn - prev.voicePacketsIn) : curVoicePacketsIn;
        const dVoiceLost = prev ? Math.max(0, curVoicePacketsLost - prev.voicePacketsLost) : 0;
        const dConcealed = prev ? Math.max(0, curConcealed - prev.concealedSamples) : 0;
        const dSamples = prev ? Math.max(0, curTotalSamples - prev.totalSamples) : 0;
        const dOutAudioBytes = prev ? Math.max(0, curOutboundAudioBytes - prev.outboundAudioBytes) : 0;
        const dOutVideoBytes = prev ? Math.max(0, curOutboundVideoBytes - prev.outboundVideoBytes) : 0;
        const dSent = prev ? Math.max(0, curOutboundSent - prev.outboundPacketsSent) : 0;
        const dRetrans = prev ? Math.max(0, curOutboundRetrans - prev.outboundRetrans) : 0;
        const dVideoBytes = prev ? Math.max(0, curVideoBytesIn - prev.videoBytesIn) : curVideoBytesIn;
        const dVideoDropped = prev ? Math.max(0, curVideoDropped - prev.videoFramesDropped) : 0;

        if (!isScreenCompanion) {
          sumLossDelta += dVoiceLost;
          sumRecvDelta += dVoicePkts;
          sumConcealedDelta += dConcealed;
          sumSamplesDelta += dSamples;
          sumPacketsLostTotal += curVoicePacketsLost;
          sumPacketsRecvTotal += curVoicePacketsIn;
          sumInAudioKbps += prev ? (dVoiceBytes * 8) / 1000 / elapsedSec : 0;
          sumOutAudioKbps += prev ? (dOutAudioBytes * 8) / 1000 / elapsedSec : 0;
        }
        sumSentDelta += dSent;
        sumRetransDelta += dRetrans;
        sumInVideoKbps += prev ? (dVideoBytes * 8) / 1000 / elapsedSec : 0;
        sumOutVideoKbps += prev ? (dOutVideoBytes * 8) / 1000 / elapsedSec : 0;
        sumVideoDropped += dVideoDropped;

        const videoActiveAt = dVideoBytes > 400 ? now : prev?.videoActiveAt || 0;

        const mediaElPlaying = Boolean(this.peerMediaElementPlaying.get(peerId));
        const dMediaBytes = prev ? Math.max(0, curMediaBytesIn - prev.mediaBytesIn) : curMediaBytesIn;
        const dMediaEnergy = prev ? Math.max(0, curMediaEnergy - prev.mediaEnergy) : 0;
        const hasRealMediaAudio =
          dMediaEnergy > 0.0001 || curMediaAudioLevel > 0.0008 || dMediaBytes >= 1800;
        const mediaActiveAt =
          mediaElPlaying && hasRealMediaAudio ? now : prev?.mediaActiveAt || 0;

        this.prevPeerStats.set(peerId, {
          voiceBytesIn: curVoiceBytesIn,
          voicePacketsIn: curVoicePacketsIn,
          voicePacketsLost: curVoicePacketsLost,
          concealedSamples: curConcealed,
          totalSamples: curTotalSamples,
          outboundAudioBytes: curOutboundAudioBytes,
          outboundVideoBytes: curOutboundVideoBytes,
          outboundPacketsSent: curOutboundSent,
          outboundRetrans: curOutboundRetrans,
          videoBytesIn: curVideoBytesIn,
          videoFramesDropped: curVideoDropped,
          videoActiveAt,
          mediaBytesIn: curMediaBytesIn,
          mediaEnergy: curMediaEnergy,
          mediaActiveAt,
          statsAt: now,
        });

        const reportVideoPeerId = isScreenCompanion ? peerId.slice('screen:'.length) : peerId;
        if (ice === 'connected' || ice === 'completed') {
          if (!isScreenCompanion) {
            voiceConnectedPeersCount += 1;
            const voiceRtpActive = dVoiceBytes > 0 || dVoicePkts > 0 || curVoicePacketsIn > 0;
            if (hasVoiceTrack && (voiceRtpActive || curVoiceBytesIn > 0)) {
              connectedIds.push(peerId);
              this.rtcVerifiedVoicePeers.add(peerId);
              this.lastVoiceRtpAt.set(peerId, now);
            } else if (hasVoiceTrack) {
              // Peer may be intentionally muted (0 inbound RTP); still avoid redundant PCM overlap if ICE live
              connectedIds.push(peerId);
              this.rtcVerifiedVoicePeers.delete(peerId);
            } else {
              this.rtcVerifiedVoicePeers.delete(peerId);
            }

            if (mediaElPlaying && mediaActiveAt > 0 && now - mediaActiveAt < 4000) {
              this.rtcVerifiedMediaPeers.add(peerId);
              mediaConnectedIds.push(peerId);
            } else {
              this.rtcVerifiedMediaPeers.delete(peerId);
            }
          }

          if (videoActiveAt > 0 && now - videoActiveAt < 4000) {
            this.rtcVerifiedVideoPeers.add(peerId);
            if (!videoConnectedIds.includes(reportVideoPeerId)) {
              videoConnectedIds.push(reportVideoPeerId);
            }
          } else {
            this.rtcVerifiedVideoPeers.delete(peerId);
          }
        } else {
          this.rtcVerifiedVoicePeers.delete(peerId);
          this.rtcVerifiedMediaPeers.delete(peerId);
          this.rtcVerifiedVideoPeers.delete(peerId);
        }
      }

      const denom = sumRecvDelta + sumLossDelta;
      const lossPct = denom > 0 ? Number(((sumLossDelta / denom) * 100).toFixed(1)) : 0;
      const concealedPct =
        sumSamplesDelta > 0 ? Number(((sumConcealedDelta / sumSamplesDelta) * 100).toFixed(1)) : 0;
      const retransmitPct =
        sumSentDelta > 0 ? Number(((sumRetransDelta / sumSentDelta) * 100).toFixed(1)) : 0;
      const availOutKbps = Number.isFinite(minAvailOutKbps) ? minAvailOutKbps : 0;
      const jitterMs = Math.round(maxJitterMs);

      const evaluatedTier = this.evaluateNetworkTier({
        rttMs: maxRttMs,
        lossPct,
        jitterMs,
        availableOutKbps: availOutKbps,
        connectedPeers: voiceConnectedPeersCount,
        totalPeers: voiceTotalPeersCount,
      });

      const nonSelfOthers = this.participantsSnapshot.filter((p) => p.userId && p.userId !== this.userId);
      const allVideoRtcConnected =
        nonSelfOthers.length > 0 &&
        nonSelfOthers.every(
          (p) => this.rtcVerifiedVideoPeers.has(p.userId) || this.rtcVerifiedVideoPeers.has(`screen:${p.userId}`)
        );

      this.networkStats = {
        tier: this.currentTier,
        rttMs: maxRttMs,
        jitterMs,
        lossPct,
        concealedPct,
        availableOutKbps: availOutKbps,
        inAudioKbps: Math.round(sumInAudioKbps),
        outAudioKbps: Math.round(sumOutAudioKbps),
        inVideoKbps: Math.round(sumInVideoKbps),
        outVideoKbps: Math.round(sumOutVideoKbps),
        framesPerSecond: Math.round(maxVideoFps),
        framesDropped: sumVideoDropped,
        videoWidth: maxVideoWidth,
        videoHeight: maxVideoHeight,
        retransmitPct,
        packetsLostTotal: sumPacketsLostTotal,
        packetsReceivedTotal: sumPacketsRecvTotal,
        usingTurn,
        hasServerTurn: this.hasServerTurn,
        connectedPeers: voiceConnectedPeersCount,
        totalPeers: voiceTotalPeersCount,
        relayActive: this.relayNeeded || this.mediaRelayNeeded,
        updatedAt: now,
      };
      this.diagnostics.updateNetwork(this.networkStats);
      this.applyAdaptiveQuality(evaluatedTier, allVideoRtcConnected);
      this.networkStats.tier = this.currentTier;

      if (lossPct >= 5 || maxRttMs >= 400) {
        this.diagnostics.record(
          'stats_warning',
          'network_transmission',
          'warn',
          `Stats warning: RTT=${maxRttMs}ms, loss=${lossPct}%, jitter=${jitterMs}ms`,
          { rttMs: maxRttMs, lossPct, jitterMs }
        );
      }

      this.handlers.onNetworkStats?.(this.networkStats, this.presentationBudget);
      this.wsSend({ type: 'rtc_peers', connectedIds, mediaConnectedIds, videoConnectedIds });
      this.recomputeLocalRelayFlag();
    } finally {
      this.reportInFlight = false;
    }
  }

  private handleMessage(raw: unknown): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (String(msg.type || '')) {
      case 'joined': {
        const you = msg.you as {
          userId: string;
          role: 'host' | 'speaker' | 'listener';
          isModerator?: boolean;
          screenShareApproved?: boolean;
        };
        this.userId = you.userId;
        this.role = you.role;
        this.isModerator = you.role === 'host' || Boolean(you.isModerator);
        this.screenShareApproved = you.role === 'host' || Boolean(you.screenShareApproved);
        const wasReconnect = this.reconnectAttempts > 0 || this.peers.size > 0;
        this.reconnectAttempts = 0;
        const participants = (msg.participants || []) as LivePeerInfo[];
        this.participantsSnapshot = participants;
        const queue = (msg.queue || []) as SpeakingQueueItem[];
        const recentChat = (msg.recentChat || []) as RoomChatPayload[];
        const screenShare = (msg.screenShare || null) as ActiveScreenShare | null;
        const screenShareLocked = Boolean(msg.screenShareLocked);
        const screenRequests = (msg.screenRequests || []) as ScreenShareRequest[];
        const cameraAllLocked = Boolean(msg.cameraAllLocked);
        const lockedCameraUserIds = Array.isArray(msg.lockedCameraUserIds)
          ? (msg.lockedCameraUserIds as string[])
          : [];
        const recording = (msg.recording || null) as RoomRecordingState | null;

        this.cameraAllLocked = cameraAllLocked;
        this.lockedCameraUserIds = new Set(lockedCameraUserIds);
        this.cameraLocked = this.role !== 'host' && lockedCameraUserIds.includes(this.userId);
        this.roomRecordingState = recording;

        this.peerCameraEnabled.clear();
        for (const p of participants) {
          if (!p.userId) continue;
          if (p.cameraEnabled && !p.cameraLocked) {
            this.peerCameraEnabled.add(p.userId);
            if (p.cameraMeta) {
              this.peerCameraMeta.set(p.userId, p.cameraMeta);
            }
          } else {
            this.peerCameraMeta.delete(p.userId);
          }
        }

        this.setConnectionState('connected');
        this.diagnostics.record(
          wasReconnect ? 'reconnected' : 'room_connected',
          'network_transmission',
          'info',
          wasReconnect
            ? `Reconnected to room (role=${you.role}, peers=${participants.length}, turn=${this.hasServerTurn})`
            : `Connected to room (role=${you.role}, peers=${participants.length}, turn=${this.hasServerTurn})`
        );
        this.startPing();
        this.handlers.onJoined?.({
          you,
          participants,
          queue,
          recentChat,
          screenShare,
          screenShareLocked,
          screenRequests,
          cameraAllLocked,
          lockedCameraUserIds,
          recording,
          seats: (msg.seats || []) as SeatOccupantInfo[],
          yourSeatId: msg.yourSeatId ? String(msg.yourSeatId) : undefined,
        });
        this.activeSharerUserId = screenShare?.sharerUserId || '';
        this.activePublisherPeerId = screenShare?.publisherPeerId || screenShare?.sharerUserId || '';
        if (screenShare?.sharerUserId && screenShare.mediaMeta) {
          this.peerMediaMeta.set(screenShare.sharerUserId, screenShare.mediaMeta);
        }
        if (screenShare?.sharerUserId && screenShare.screenMeta) {
          this.peerScreenMeta.set(this.activePublisherPeerId, screenShare.screenMeta);
        }
        this.handlers.onScreenShareState?.({
          share: screenShare,
          locked: screenShareLocked,
        });
        if (recording) {
          this.handlers.onRecordingState?.(recording);
        }
        if (screenShare?.lastFrame) {
          this.handlers.onScreenFrame?.({
            from: screenShare.sharerUserId,
            seq: screenShare.lastSeq || 0,
            dataUrl: screenShare.lastFrame,
            label: screenShare.lastLabel || screenShare.title,
          });
        }
        if (you.role === 'host' && screenRequests.length > 0) {
          this.handlers.onScreenShareRequests?.(screenRequests);
        }
        // Re-sync local live media authorization & metadata with server after reconnect!
        // (Server resets micMuted=true & cameraEnabled=false on every fresh WS join.)
        if (wasReconnect) {
          if (
            this.role !== 'listener' &&
            this.micEnabled &&
            this.localStream?.getAudioTracks().some((t) => t.readyState === 'live')
          ) {
            this.wsSend({ type: 'mute_self', muted: false });
          }
          if (
            this.role !== 'listener' &&
            this.cameraEnabled &&
            !this.isCameraLocked &&
            this.localCameraStream?.getVideoTracks().some((t) => t.readyState === 'live')
          ) {
            const vTrack = this.localCameraStream.getVideoTracks()[0];
            this.wsSend({
              type: 'camera_state',
              enabled: true,
              facing: this.cameraFacing,
              streamId: this.localCameraStream.id,
              trackId: vTrack?.id || '',
            });
          } else if (this.cameraEnabled && this.isCameraLocked) {
            this.disableCamera();
          }
          if (this.screenStream && (this.role === 'host' || this.screenShareApproved)) {
            this.broadcastScreenTrackMeta();
            if (this.mediaAudioTrack) {
              this.broadcastMediaTrackMeta();
            }
          }
        }
        void this.syncPeers(participants);
        if (wasReconnect) {
          for (const [peerId, ctx] of this.peers) {
            const ice = ctx.pc.iceConnectionState;
            if (ice === 'disconnected' || ice === 'failed') {
              this.requestIceRestart(peerId, ctx);
            } else {
              this.syncReceiverStreams(peerId, ctx.pc);
            }
          }
        }
        this.recomputeLocalRelayFlag();
        break;
      }
      case 'token_refresh': {
        const nextToken = typeof msg.joinToken === 'string' ? msg.joinToken : '';
        const role = String(msg.role || this.role) as 'host' | 'speaker' | 'listener';
        const isModerator = role === 'host' || Boolean(msg.isModerator);
        if (nextToken) this.currentJoinToken = nextToken;
        this.applyRoleChange(role);
        this.isModerator = isModerator;
        this.handlers.onTokenRefresh?.({ role, isModerator });
        if (this.userId) {
          this.handlers.onRoleChange?.(this.userId, role, isModerator);
        }
        break;
      }
      case 'moderator_change': {
        const userId = String(msg.userId || '');
        const isModerator = Boolean(msg.isModerator);
        if (userId === this.userId) this.isModerator = this.role === 'host' || isModerator;
        this.handlers.onModeratorChange?.(userId, isModerator);
        break;
      }
      case 'relay_needed': {
        this.relayNeeded = Boolean(msg.needed);
        this.mediaRelayNeeded = Boolean(msg.mediaNeeded);
        if (this.relayNeeded && this.micEnabled && this.role !== 'listener') {
          this.ensureRelayCaptureNode();
        } else if (!this.relayNeeded) {
          this.disconnectRelayNode();
        }
        if (this.shouldRunMediaRelay()) {
          this.ensureMediaRelayCapture();
        } else {
          this.disconnectMediaRelayCapture();
        }
        break;
      }
      case 'audio_pcm': {
        const fmt = msg.fmt === 'pcm16' ? 'pcm16' : 'ulaw';
        this.handleAudioPcm(String(msg.from || ''), Number(msg.sr) || TARGET_RELAY_SR, String(msg.d || ''), fmt);
        break;
      }
      case 'media_pcm': {
        const fmt = msg.fmt === 'pcm16' ? 'pcm16' : 'ulaw';
        this.handleMediaAudioPcm(
          String(msg.from || ''),
          Number(msg.sr) || TARGET_RELAY_SR,
          String(msg.d || ''),
          fmt
        );
        break;
      }
      case 'media_track_meta': {
        const sharerId = String(msg.sharerUserId || '');
        const streamId = String(msg.streamId || '');
        const trackId = String(msg.trackId || '');
        const mid = msg.mid ? String(msg.mid) : undefined;
        if (sharerId) {
          if (streamId || trackId || mid) {
            this.peerMediaMeta.set(sharerId, { streamId, trackId, ...(mid ? { mid } : {}) });
          } else {
            this.peerMediaMeta.delete(sharerId);
          }
          const peer = this.peers.get(sharerId);
          if (peer) this.syncReceiverStreams(sharerId, peer.pc);
        }
        break;
      }
      case 'screen_track_meta': {
        const sharerId = String(msg.sharerUserId || '');
        const pubId = String(msg.publisherPeerId || sharerId);
        const streamId = String(msg.streamId || '');
        const trackId = String(msg.trackId || '');
        const mid = msg.mid ? String(msg.mid) : undefined;
        if (pubId) {
          if (streamId || trackId || mid) {
            this.peerScreenMeta.set(pubId, { streamId, trackId, ...(mid ? { mid } : {}) });
          } else {
            this.peerScreenMeta.delete(pubId);
          }
          const peer = this.peers.get(pubId);
          if (peer) this.syncReceiverStreams(pubId, peer.pc);
        }
        break;
      }
      case 'screen_share_state': {
        const share = (msg.share || null) as ActiveScreenShare | null;
        const locked = Boolean(msg.locked);
        const prevSharerId = this.activeSharerUserId;
        const prevPubId = this.activePublisherPeerId;
        this.activeSharerUserId = share?.sharerUserId || '';
        this.activePublisherPeerId = share?.publisherPeerId || share?.sharerUserId || '';
        if (!share) {
          // Guard against delayed share:null echo arriving right after a rapid reopen.
          const recentlyRestarted =
            Boolean(this.screenStream) && Date.now() - this.localShareStartAtMs < 1500;
          if (recentlyRestarted) {
            this.activeSharerUserId = prevSharerId || this.userId;
            this.activePublisherPeerId = prevPubId || prevSharerId || this.userId;
            break;
          }
          for (const [peerId] of [...this.peers]) {
            if (peerId.startsWith('screen:')) {
              this.closePeer(peerId);
            }
          }
          for (const [peerId] of this.remoteScreenStreams) {
            this.handlers.onPeerScreenStream?.(peerId, null);
          }
          for (const [peerId] of this.remoteMediaAudioStreams) {
            this.attachFallbackMediaOutput(peerId, null);
            this.handlers.onPeerMediaAudio?.(peerId, null);
          }
          this.remoteMediaAudioStreams.clear();
          this.remoteScreenStreams.clear();
          this.peerMediaMeta.clear();
          this.peerScreenMeta.clear();
          this.rtcVerifiedMediaPeers.clear();
          this.rtcVerifiedVideoPeers.clear();
          this.mediaPcmNextTime.clear();
          this.pendingMediaQueue = [];
          if (this.screenStream) {
            this.stopLocalScreenOnly();
            void this.unpublishScreenTrack();
          }
        } else {
          if (prevPubId && prevPubId.startsWith('screen:') && prevPubId !== this.activePublisherPeerId) {
            this.closePeer(prevPubId);
          }
          if (prevSharerId && prevSharerId !== share.sharerUserId) {
            // Presenter handoff: immediately clear previous presenter's streams & tags
            this.remoteScreenStreams.delete(prevSharerId);
            this.remoteMediaAudioStreams.delete(prevSharerId);
            this.peerMediaMeta.delete(prevSharerId);
            this.peerScreenMeta.delete(prevSharerId);
            if (prevPubId) this.peerScreenMeta.delete(prevPubId);
            this.attachFallbackMediaOutput(prevSharerId, null);
            this.handlers.onPeerScreenStream?.(prevSharerId, null);
            this.handlers.onPeerMediaAudio?.(prevSharerId, null);
          }
          if (share.sharerUserId && share.sharerUserId !== this.userId) {
            const sharerId = share.sharerUserId;
            const pubId = share.publisherPeerId || sharerId;
            if (share.mediaMeta) {
              this.peerMediaMeta.set(sharerId, share.mediaMeta);
            }
            if (share.screenMeta) {
              this.peerScreenMeta.set(pubId, share.screenMeta);
            }
            const peer = this.peers.get(pubId);
            if (peer) {
              this.syncReceiverStreams(pubId, peer.pc);
              window.setTimeout(() => {
                if (this.activePublisherPeerId !== pubId) return;
                const p = this.peers.get(pubId);
                if (p) this.syncReceiverStreams(pubId, p.pc);
              }, 350);
              window.setTimeout(() => {
                if (this.activePublisherPeerId !== pubId) return;
                const p = this.peers.get(pubId);
                if (p) this.syncReceiverStreams(pubId, p.pc);
              }, 900);
            }
          }
        }
        this.handlers.onScreenShareState?.({
          share,
          locked,
          stoppedByHost: Boolean(msg.stoppedByHost),
          stoppedUserId: msg.stoppedUserId ? String(msg.stoppedUserId) : undefined,
        });
        break;
      }
      case 'screen_share_permission': {
        const approved = Boolean(msg.approved);
        this.screenShareApproved = this.role === 'host' || approved;
        if (!this.screenShareApproved && this.screenStream) {
          this.stopLocalScreenOnly();
          void this.unpublishScreenTrack();
        }
        this.handlers.onScreenSharePermission?.({
          approved,
          reason: msg.reason ? String(msg.reason) : undefined,
          by: msg.by ? String(msg.by) : undefined,
        });
        break;
      }
      case 'screen_share_request_status': {
        const status = msg.status === 'pending' ? 'pending' : 'idle';
        this.handlers.onScreenShareRequestStatus?.(status);
        break;
      }
      case 'screen_share_requested': {
        const requests = (msg.requests || []) as ScreenShareRequest[];
        const latest = (msg.request || undefined) as ScreenShareRequest | undefined;
        this.handlers.onScreenShareRequests?.(requests, latest);
        break;
      }
      case 'screen_share_requests': {
        const requests = (msg.requests || []) as ScreenShareRequest[];
        this.handlers.onScreenShareRequests?.(requests);
        break;
      }
      case 'screen_share_force_stopped': {
        this.stopLocalScreenOnly();
        void this.unpublishScreenTrack();
        if (this.role !== 'host') {
          this.screenShareApproved = false;
        }
        this.handlers.onScreenShareForceStopped?.({
          byHost: msg.byHost !== false,
          by: msg.by ? String(msg.by) : undefined,
        });
        break;
      }
      case 'screen_share_busy': {
        // Race-safe lock: if this client optimistically started sharing and lost
        // the server lock, immediately release local capture & unpublish track.
        if (this.screenStream) {
          this.stopLocalScreenOnly();
          void this.unpublishScreenTrack();
        }
        this.handlers.onScreenShareBusy?.({
          sharerUserId: String(msg.sharerUserId || ''),
          sharerName: String(msg.sharerName || ''),
          title: msg.title ? String(msg.title) : undefined,
        });
        break;
      }
      case 'news_state': {
        this.handlers.onNewsState?.({
          from: String(msg.from || ''),
          state: msg.state === null ? null : (msg.state as RoomNewsState | undefined),
          tick: msg.tick as { playing: boolean; timeSec: number; updatedAt: number } | undefined,
        });
        break;
      }
      case 'media_state': {
        this.handlers.onMediaState?.({
          from: String(msg.from || ''),
          state: (msg.state || null) as RoomBoardMediaState | null,
        });
        break;
      }
      case 'stage_resync': {
        this.handlers.onStageResync?.();
        break;
      }
      case 'screen_frame': {
        this.handlers.onScreenFrame?.({
          from: String(msg.from || ''),
          seq: Number(msg.seq) || 0,
          dataUrl: String(msg.d || ''),
          label: msg.label ? String(msg.label) : undefined,
        });
        break;
      }
      case 'room_updated': {
        if (msg.room && typeof msg.room === 'object') {
          this.handlers.onRoomUpdated?.(msg.room as LiveRoom);
        }
        break;
      }
      case 'vocab_new': {
        if (msg.item && typeof msg.item === 'object') {
          this.handlers.onVocabNew?.(msg.item as SharedVocabItem);
        }
        break;
      }
      case 'request_result': {
        const status = String(msg.status || '') as 'approved' | 'declined' | 'cancelled';
        if (status === 'approved' || status === 'declined' || status === 'cancelled') {
          this.handlers.onRequestResult?.({
            status,
            roomId: msg.roomId ? String(msg.roomId) : undefined,
          });
        }
        break;
      }
      case 'presence': {
        const participants = (msg.participants || []) as LivePeerInfo[];
        this.participantsSnapshot = participants;
        const presentIds = new Set<string>();
        for (const p of participants) {
          if (!p.userId) continue;
          presentIds.add(p.userId);
          if (p.cameraEnabled && !p.cameraLocked) {
            this.peerCameraEnabled.add(p.userId);
            if (p.cameraMeta) {
              this.peerCameraMeta.set(p.userId, p.cameraMeta);
            }
          } else if (p.cameraEnabled === false || p.cameraLocked) {
            this.peerCameraEnabled.delete(p.userId);
            this.peerCameraMeta.delete(p.userId);
            if (this.remoteCameraStreams.has(p.userId)) {
              this.remoteCameraStreams.delete(p.userId);
              this.handlers.onPeerCameraStream?.(p.userId, null);
            }
          }
        }
        for (const uid of [...this.peerCameraEnabled]) {
          if (!presentIds.has(uid)) {
            this.peerCameraEnabled.delete(uid);
          }
        }
        this.handlers.onPresence?.(participants);
        void this.syncPeers(participants);
        this.recomputeLocalRelayFlag();
        break;
      }
      case 'seat_state': {
        const seats = (msg.seats || []) as SeatOccupantInfo[];
        this.handlers.onSeatState?.(seats);
        break;
      }
      case 'seat_claim_result': {
        this.handlers.onSeatClaimResult?.({
          ok: msg.ok === true,
          seatId: msg.seatId ? String(msg.seatId) : undefined,
          code: msg.code ? String(msg.code) : undefined,
          message: msg.message ? String(msg.message) : undefined,
          seats: (msg.seats || []) as SeatOccupantInfo[],
        });
        break;
      }
      case 'signal': {
        void this.handleSignal(String(msg.from || ''), msg.data as Record<string, unknown>);
        break;
      }
      case 'chat': {
        this.handlers.onChat?.(msg as unknown as RoomChatPayload);
        break;
      }
      case 'queue': {
        this.handlers.onQueue?.((msg.items || []) as SpeakingQueueItem[]);
        break;
      }
      case 'queue_update': {
        this.handlers.onQueueUpdate?.({ by: String(msg.by || ''), name: String(msg.name || '') });
        break;
      }
      case 'hand_raised': {
        this.handlers.onHandRaised?.(
          String(msg.userId || ''),
          String(msg.name || ''),
          msg.note ? String(msg.note) : undefined
        );
        break;
      }
      case 'role_change': {
        const userId = String(msg.userId || '');
        const role = String(msg.role || 'listener') as 'host' | 'speaker' | 'listener';
        if (userId === this.userId) this.applyRoleChange(role);
        this.handlers.onRoleChange?.(userId, role);
        break;
      }
      case 'mic_state': {
        this.handlers.onMicState?.(String(msg.userId || ''), msg.muted !== false);
        break;
      }
      case 'mute_request': {
        this.handlers.onMuteRequest?.(String(msg.by || ''));
        break;
      }
      case 'removed': {
        this.stopLocalScreenOnly();
        this.closedByUser = true;
        this.handlers.onRemoved?.(String(msg.reason || 'removed'));
        this.teardown();
        this.setConnectionState('closed');
        break;
      }
      case 'room_ended': {
        this.stopLocalScreenOnly();
        this.closedByUser = true;
        this.handlers.onRoomEnded?.(String(msg.reason || 'ended'));
        this.teardown();
        this.setConnectionState('closed');
        break;
      }
      case 'error': {
        const errCode = msg.code ? String(msg.code) : undefined;
        if (
          errCode === 'VIDEO_PUBLISH_UNAUTHORIZED' &&
          this.role !== 'listener' &&
          !this.isCameraLocked &&
          this.cameraEnabled &&
          this.localCameraStream?.getVideoTracks().some((t) => t.readyState === 'live')
        ) {
          const now = Date.now();
          if (now - this.camSelfHealLastAt > 5000) {
            this.camSelfHealAttempts = 0;
          }
          if (this.camSelfHealAttempts < 2) {
            this.camSelfHealAttempts += 1;
            this.camSelfHealLastAt = now;
            const track = this.localCameraStream.getVideoTracks()[0];
            this.wsSend({
              type: 'camera_state',
              enabled: true,
              facing: this.cameraFacing,
              streamId: this.localCameraStream.id,
              trackId: track?.id || '',
            });
            window.setTimeout(() => {
              if (!this.cameraEnabled || this.closedByUser) return;
              for (const [peerId, ctx] of this.peers) {
                if (peerId.startsWith('screen:') || !ctx.cameraSender) continue;
                this.requestNegotiation(peerId, ctx);
              }
            }, 80);
            break;
          }
        }
        this.handlers.onError?.(
          String(msg.message || 'خطأ غير متوقع.'),
          errCode
        );
        break;
      }
      case 'live_invitation': {
        this.handlers.onLiveInvitation?.({
          invitationId: String(msg.invitationId || ''),
          from: String(msg.from || ''),
          senderId: String(msg.senderId || ''),
        });
        break;
      }
      case 'live_invitation_result': {
        this.handlers.onLiveInvitationResult?.({
          result: String(msg.result || ''),
          roomId: msg.roomId ? String(msg.roomId) : undefined,
        });
        break;
      }
      case 'live_class_session': {
        this.handlers.onLiveClassSession?.({
          roomId: String(msg.roomId || ''),
          title: String(msg.title || ''),
        });
        break;
      }
      case 'stage_invite': {
        this.handlers.onStageInvite?.({
          inviteId: Number(msg.inviteId) || 0,
          roomId: String(msg.roomId || this.roomId),
          roomTitle: String(msg.roomTitle || ''),
          byUserId: String(msg.byUserId || ''),
          byName: String(msg.byName || ''),
        });
        break;
      }
      case 'stage_invite_result': {
        const decision = String(msg.decision || '') === 'accepted' ? 'accepted' : 'declined';
        this.handlers.onStageInviteResult?.({
          inviteId: Number(msg.inviteId) || 0,
          targetUserId: String(msg.targetUserId || ''),
          targetName: String(msg.targetName || ''),
          decision,
        });
        break;
      }
      case 'camera_state': {
        const uid = String(msg.userId || '');
        const enabled = Boolean(msg.enabled);
        const facing = msg.facing ? String(msg.facing) : undefined;
        const locked = typeof msg.locked === 'boolean' ? msg.locked : undefined;
        if (uid) {
          if (!enabled) {
            this.peerCameraEnabled.delete(uid);
            this.peerCameraMeta.delete(uid);
            if (this.remoteCameraStreams.has(uid)) {
              this.remoteCameraStreams.delete(uid);
              this.handlers.onPeerCameraStream?.(uid, null);
            }
          } else {
            this.peerCameraEnabled.add(uid);
            const cm = msg.cameraMeta as { streamId?: unknown; trackId?: unknown; mid?: unknown } | undefined;
            if (cm && typeof cm === 'object') {
              const streamId = String(cm.streamId || '');
              const trackId = String(cm.trackId || '');
              const mid = cm.mid ? String(cm.mid) : undefined;
              if (streamId || trackId || mid) {
                this.peerCameraMeta.set(uid, { streamId, trackId, ...(mid ? { mid } : {}) });
              }
            }
            const peer = this.peers.get(uid);
            if (peer) this.syncReceiverStreams(uid, peer.pc);
          }
          this.handlers.onCameraState?.({ userId: uid, enabled, facing, locked });
        }
        break;
      }
      case 'camera_track_meta': {
        const uid = String(msg.userId || '');
        const streamId = String(msg.streamId || '');
        const trackId = String(msg.trackId || '');
        const mid = msg.mid ? String(msg.mid) : undefined;
        if (uid) {
          if (streamId || trackId || mid) {
            this.peerCameraMeta.set(uid, { streamId, trackId, ...(mid ? { mid } : {}) });
          } else {
            this.peerCameraMeta.delete(uid);
          }
          const peer = this.peers.get(uid);
          if (peer) this.syncReceiverStreams(uid, peer.pc);
        }
        break;
      }
      case 'camera_invite': {
        this.handlers.onCameraInvite?.({
          inviteId: Number(msg.inviteId) || 0,
          roomId: String(msg.roomId || this.roomId),
          roomTitle: String(msg.roomTitle || ''),
          byUserId: String(msg.byUserId || ''),
          byName: String(msg.byName || ''),
          cooldownSeconds: Number(msg.cooldownSeconds) || undefined,
        });
        break;
      }
      case 'camera_invite_result': {
        const decision = String(msg.decision || '') === 'accepted' ? 'accepted' : 'declined';
        this.handlers.onCameraInviteResult?.({
          inviteId: Number(msg.inviteId) || 0,
          targetUserId: String(msg.targetUserId || ''),
          targetName: String(msg.targetName || ''),
          decision,
        });
        break;
      }
      case 'camera_force_stopped': {
        if (this.cameraEnabled || this.localCameraStream) {
          this.disableCamera();
        }
        this.handlers.onCameraForceStopped?.({
          byHost: msg.byHost !== false,
          by: msg.by ? String(msg.by) : undefined,
        });
        break;
      }
      case 'camera_lock_state': {
        const locked = Boolean(msg.locked);
        const allLocked = typeof msg.allLocked === 'boolean' ? msg.allLocked : undefined;
        const targetUserId = msg.targetUserId ? String(msg.targetUserId) : undefined;
        if (typeof allLocked === 'boolean') {
          this.cameraAllLocked = allLocked;
        }
        if (targetUserId) {
          if (locked) this.lockedCameraUserIds.add(targetUserId);
          else this.lockedCameraUserIds.delete(targetUserId);
          if (targetUserId === this.userId && this.role !== 'host') {
            this.cameraLocked = locked;
          }
        } else if (typeof allLocked === 'boolean' && this.role !== 'host') {
          this.cameraLocked = allLocked || this.lockedCameraUserIds.has(this.userId);
        }
        if (this.isCameraLocked && (this.cameraEnabled || this.localCameraStream)) {
          this.disableCamera();
        }
        this.handlers.onCameraLockState?.({
          allLocked,
          targetUserId,
          locked,
          by: msg.by ? String(msg.by) : undefined,
        });
        break;
      }
      case 'recording_state': {
        const rec = (msg.recording || null) as RoomRecordingState | null;
        this.roomRecordingState = rec;
        this.handlers.onRecordingState?.(rec);
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------------
  // WebRTC mesh — collision-safe perfect negotiation (Audio + Screen)
  // ------------------------------------------------------------------

  private async syncPeers(participants: LivePeerInfo[]): Promise<void> {
    const others = participants.filter((p) => p.userId && p.userId !== this.userId);
    const wanted = new Set(others.map((p) => p.userId));
    for (const [userId] of this.peers) {
      if (userId.startsWith('screen:')) {
        // Keep active native screen-share companion peer alive even though it is excluded from presence
        if (userId === this.activePublisherPeerId) continue;
      }
      if (!wanted.has(userId)) {
        this.closePeer(userId);
      }
    }
    for (const peer of others) {
      if (this.peers.has(peer.userId)) continue;
      this.createPeer(peer.userId);
    }
  }

  private configureLowLatencyReceiver(receiver: RTCRtpReceiver, kind: string): void {
    try {
      const r = receiver as RTCRtpReceiver & {
        playoutDelayHint?: number;
        jitterBufferTarget?: number;
      };
      if (kind === 'audio') {
        const lowQuality = this.currentTier === 'poor' || this.currentTier === 'critical';
        if ('playoutDelayHint' in r) r.playoutDelayHint = lowQuality ? 0.08 : 0.045;
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = lowQuality ? 80 : 45;
      }
    } catch {
      // unsupported browser API
    }
  }

  private tuneAudioSenderBitrate(sender: RTCRtpSender, maxBitrate = 48_000): void {
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = maxBitrate;
      (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).priority =
        'high';
      (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).networkPriority =
        'high';
      void sender.setParameters(params).catch(() => undefined);
    } catch {
      // ignore unsupported parameters
    }
  }

  private tuneVideoSenderQuality(
    sender: RTCRtpSender,
    maxBitrate = 1_650_000,
    maxFramerate = 24,
    degradationPreference: RTCDegradationPreference = 'maintain-resolution',
    scaleResolutionDownBy = 1
  ): void {
    try {
      const p = sender.getParameters();
      if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
      p.encodings[0].maxBitrate = maxBitrate;
      p.encodings[0].maxFramerate = maxFramerate;
      if (scaleResolutionDownBy >= 1) {
        p.encodings[0].scaleResolutionDownBy = scaleResolutionDownBy;
      }
      p.degradationPreference = degradationPreference;
      void sender.setParameters(p).catch(() => undefined);
    } catch {
      // ignore unsupported
    }
  }

  private createPeer(otherUserId: string): void {
    if (this.peers.has(otherUserId)) return;
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceCandidatePoolSize: 6,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    const isScreenCompanion = otherUserId.startsWith('screen:');
    const ctx: PeerCtx = {
      pc,
      polite: isScreenCompanion ? true : this.userId < otherUserId,
      makingOffer: false,
      ignoreOffer: false,
      needsNegotiation: false,
      pendingIceRestart: false,
      iceRestartAttempts: 0,
      restarted: false,
      disconnectTimer: null,
      createdAt: Date.now(),
      micSender: null,
      mediaAudioSender: null,
      screenSender: null,
      cameraSender: null,
    };
    this.peers.set(otherUserId, ctx);

    // Native screen-share companion peers ("screen:<ownerId>") are strictly receive-only video!
    // Never attach mic, camera, media audio, or browser screen tracks to them.
    if (!isScreenCompanion) {
      // Only authorized speakers/hosts initiate an outgoing mic transceiver.
      // Attach at most ONE live mic track to guarantee zero duplicate audio tracks.
      if (this.role !== 'listener') {
        const micTrack = this.localStream?.getAudioTracks().find((t) => t.readyState === 'live');
        if (micTrack && this.localStream) {
          const sender = pc.addTrack(micTrack, this.localStream);
          ctx.micSender = sender;
          this.tuneAudioSenderBitrate(sender, 48_000);
        } else {
          const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
          ctx.micSender = tr.sender;
        }
      }

      // Attach active board video / presentation audio track if currently presenting
      if ((this.role === 'host' || this.screenShareApproved) && this.mediaAudioTrack && this.mediaAudioStream) {
        const sender = pc.addTrack(this.mediaAudioTrack, this.mediaAudioStream);
        ctx.mediaAudioSender = sender;
        this.tuneAudioSenderBitrate(sender, 96_000);
      }

      // Attach active screen share track if this client is authorized & sharing
      if ((this.role === 'host' || this.screenShareApproved) && this.screenStream) {
        const vTrack = this.screenStream.getVideoTracks()[0];
        if (vTrack) {
          const sender = pc.addTrack(vTrack, this.screenStream);
          ctx.screenSender = sender;
          this.tuneVideoSenderQuality(sender, 1_650_000, 24, 'maintain-resolution');
        }
      }

      // Attach active local camera video track if enabled & not locked (distinct transceiver from screen!)
      if (this.cameraEnabled && !this.isCameraLocked && this.localCameraStream) {
        const camTrack = this.localCameraStream.getVideoTracks()[0];
        if (camTrack && camTrack.readyState === 'live') {
          const sender = pc.addTrack(camTrack, this.localCameraStream);
          ctx.cameraSender = sender;
          this.tuneVideoSenderQuality(sender, 800_000, 24, 'balanced');
        }
      }
    }

    pc.ontrack = (event) => {
      const track = event.track;
      const incomingStreamId = event.streams[0]?.id || '';
      if (incomingStreamId) {
        this.trackStreamIdMap.set(track.id, incomingStreamId);
      }
      if (event.transceiver?.mid) {
        this.trackMidMap.set(track.id, event.transceiver.mid);
      }
      this.configureLowLatencyReceiver(event.receiver, track.kind);
      if (track.kind === 'video') {
        this.syncReceiverStreams(otherUserId, pc);
        const mappedOwner = otherUserId.startsWith('screen:') ? otherUserId.slice('screen:'.length) : otherUserId;
        track.onended = () => {
          if (!otherUserId.startsWith('screen:')) {
            const camS = this.remoteCameraStreams.get(otherUserId);
            if (camS && camS.getVideoTracks().some((t) => t.id === track.id)) {
              this.remoteCameraStreams.delete(otherUserId);
              this.handlers.onPeerCameraStream?.(otherUserId, null);
            }
          }
          const scrS = this.remoteScreenStreams.get(mappedOwner);
          if (scrS && scrS.getVideoTracks().some((t) => t.id === track.id)) {
            this.remoteScreenStreams.delete(mappedOwner);
            this.handlers.onPeerScreenStream?.(mappedOwner, null);
          }
        };
        track.onunmute = () => {
          this.syncReceiverStreams(otherUserId, pc);
        };
        return;
      }
      this.syncReceiverStreams(otherUserId, pc);
      track.onunmute = () => {
        this.syncReceiverStreams(otherUserId, pc);
      };
      this.reportRtcPeers();
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.wsSend({
          type: 'signal',
          to: otherUserId,
          data: { kind: 'ice', candidate: event.candidate.toJSON() },
        });
      }
    };

    pc.onnegotiationneeded = () => {
      this.requestNegotiation(otherUserId, ctx);
    };

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable' && ctx.needsNegotiation) {
        ctx.needsNegotiation = false;
        void this.negotiate(otherUserId, ctx);
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      this.diagnostics.record(
        'ice_state',
        'network_transmission',
        state === 'failed' ? 'error' : state === 'disconnected' ? 'warn' : 'info',
        `Peer ICE -> ${state}`
      );
      this.reportRtcPeers();
      if (state === 'connected' || state === 'completed') {
        ctx.restarted = false;
        ctx.iceRestartAttempts = 0;
        ctx.pendingIceRestart = false;
        if (ctx.disconnectTimer !== null) {
          window.clearTimeout(ctx.disconnectTimer);
          ctx.disconnectTimer = null;
        }
        void this.inspectRtcStatsAndReport();
      } else if (state === 'disconnected') {
        if (ctx.disconnectTimer === null) {
          ctx.disconnectTimer = window.setTimeout(() => {
            ctx.disconnectTimer = null;
            if (pc.iceConnectionState === 'disconnected') {
              this.requestIceRestart(otherUserId, ctx);
            }
          }, 1400);
        }
      } else if (state === 'failed') {
        if (ctx.iceRestartAttempts < 2) {
          ctx.iceRestartAttempts += 1;
          ctx.restarted = true;
          this.requestIceRestart(otherUserId, ctx);
        } else {
          this.handlers.onPeerFailed?.(otherUserId);
        }
      } else if (state === 'closed') {
        this.handlers.onPeerGone?.(otherUserId);
      }
    };

    pc.onconnectionstatechange = () => {
      this.reportRtcPeers();
      if (pc.connectionState === 'connected') {
        ctx.iceRestartAttempts = 0;
        ctx.restarted = false;
      } else if (pc.connectionState === 'failed' && ctx.iceRestartAttempts < 2) {
        ctx.iceRestartAttempts += 1;
        ctx.restarted = true;
        this.requestIceRestart(otherUserId, ctx);
      }
    };
  }

  private syncReceiverStreams(otherUserId: string, pc: RTCPeerConnection): void {
    // Native Android/iOS companion peers ("screen:<ownerId>") deliver strictly video screen-share tracks.
    if (otherUserId.startsWith('screen:')) {
      const ownerId = otherUserId.slice('screen:'.length);
      const videoReceivers = pc
        .getReceivers()
        .filter((r) => r.track && r.track.kind === 'video' && r.track.readyState === 'live');
      const vTrack = videoReceivers[0]?.track;
      if (vTrack && ownerId && (ownerId === this.activeSharerUserId || !this.activeSharerUserId)) {
        const existingV = this.remoteScreenStreams.get(ownerId);
        if (!existingV || !existingV.getVideoTracks().some((t) => t.id === vTrack.id)) {
          const vStream = new MediaStream([vTrack]);
          this.remoteScreenStreams.set(ownerId, vStream);
          this.handlers.onPeerScreenStream?.(ownerId, vStream);
        } else {
          this.handlers.onPeerScreenStream?.(ownerId, existingV);
        }
      }
      return;
    }

    const audioReceivers = pc
      .getReceivers()
      .filter((r) => r.track && r.track.kind === 'audio' && r.track.readyState === 'live');
    const meta = this.peerMediaMeta.get(otherUserId);
    const peerInfo = this.participantsSnapshot.find((p) => p.userId === otherUserId);

    const transceivers = pc.getTransceivers();
    let voiceReceiver: RTCRtpReceiver | null = null;
    let mediaReceiver: RTCRtpReceiver | null = null;

    for (const r of audioReceivers) {
      const tr = r.track;
      const stId = this.trackStreamIdMap.get(tr.id) || '';
      const mid =
        this.trackMidMap.get(tr.id) || transceivers.find((t) => t.receiver === r)?.mid || '';
      const isTaggedMedia = Boolean(
        meta &&
          ((meta.mid && mid && mid === meta.mid) ||
            (meta.streamId && stId === meta.streamId) ||
            (meta.trackId && tr.id === meta.trackId))
      );
      if (isTaggedMedia && !mediaReceiver) {
        mediaReceiver = r;
      } else if (!voiceReceiver) {
        voiceReceiver = r;
      } else if (!mediaReceiver) {
        mediaReceiver = r;
      }
    }

    // Never alias the same track into both voice & media buckets!
    if (voiceReceiver && mediaReceiver && voiceReceiver.track.id === mediaReceiver.track.id) {
      mediaReceiver = null;
    }

    // If an approved listener shares board video with no mic transceiver, their sole audio track is media audio.
    if (
      !mediaReceiver &&
      voiceReceiver &&
      otherUserId === this.activeSharerUserId &&
      peerInfo?.role === 'listener' &&
      audioReceivers.length === 1
    ) {
      mediaReceiver = voiceReceiver;
      voiceReceiver = null;
    }

    if (voiceReceiver) {
      this.configureLowLatencyReceiver(voiceReceiver, 'audio');
      const existing = this.remoteStreams.get(otherUserId);
      const track = voiceReceiver.track;
      if (!existing || !existing.getAudioTracks().some((t) => t.id === track.id)) {
        const stream = new MediaStream([track]);
        this.remoteStreams.set(otherUserId, stream);
        this.diagnostics.record(
          'remote_subscribed',
          'remote_subscription',
          'info',
          `Subscribed to remote speaker track (id=${track.id.slice(0, 8)})`
        );
        this.handlers.onPeerAudio?.(otherUserId, stream);
      }
    }
    if (mediaReceiver) {
      this.configureLowLatencyReceiver(mediaReceiver, 'audio');
      const mTrack = mediaReceiver.track;
      const existingM = this.remoteMediaAudioStreams.get(otherUserId);
      if (!existingM || !existingM.getAudioTracks().some((t) => t.id === mTrack.id)) {
        const mStream = new MediaStream([mTrack]);
        this.remoteMediaAudioStreams.set(otherUserId, mStream);
        this.handlers.onPeerMediaAudio?.(otherUserId, mStream);
      }
    }

    // Distinct camera vs screen video stream classification (zero aliasing!)
    const videoReceivers = pc
      .getReceivers()
      .filter((r) => r.track && r.track.kind === 'video' && r.track.readyState === 'live');
    const camMeta = this.peerCameraMeta.get(otherUserId) || peerInfo?.cameraMeta || null;
    const scrMeta = this.peerScreenMeta.get(otherUserId) || null;
    const isSharer = otherUserId === this.activeSharerUserId;
    const peerCamOn = Boolean(peerInfo?.cameraEnabled || camMeta || this.peerCameraEnabled.has(otherUserId));

    let cameraReceiver: RTCRtpReceiver | null = null;
    let screenReceiver: RTCRtpReceiver | null = null;

    for (const r of videoReceivers) {
      const vTrack = r.track;
      const stId = this.trackStreamIdMap.get(vTrack.id) || '';
      const mid =
        this.trackMidMap.get(vTrack.id) || transceivers.find((t) => t.receiver === r)?.mid || '';
      // Prefer universal streamId/trackId matching across multi-peer meshes; fall back to mid only if present.
      const matchesScreenMeta = Boolean(
        isSharer &&
          scrMeta &&
          ((scrMeta.streamId && stId === scrMeta.streamId) ||
            (scrMeta.trackId && vTrack.id === scrMeta.trackId) ||
            (!scrMeta.streamId && !scrMeta.trackId && scrMeta.mid && mid && mid === scrMeta.mid))
      );
      const matchesCamMeta = Boolean(
        camMeta &&
          ((camMeta.streamId && stId === camMeta.streamId) ||
            (camMeta.trackId && vTrack.id === camMeta.trackId) ||
            (!camMeta.streamId && !camMeta.trackId && camMeta.mid && mid && mid === camMeta.mid))
      );
      if (matchesScreenMeta && !screenReceiver) {
        screenReceiver = r;
      } else if (matchesCamMeta && !cameraReceiver) {
        cameraReceiver = r;
      } else if (isSharer && !screenReceiver && !matchesCamMeta) {
        screenReceiver = r;
      } else if (peerCamOn && !cameraReceiver && !matchesScreenMeta) {
        cameraReceiver = r;
      } else if (isSharer && !screenReceiver) {
        screenReceiver = r;
      } else if (!cameraReceiver) {
        cameraReceiver = r;
      }
    }

    if (cameraReceiver && screenReceiver && cameraReceiver.track.id === screenReceiver.track.id) {
      if (isSharer && !camMeta) {
        cameraReceiver = null;
      } else {
        screenReceiver = null;
      }
    }

    if (cameraReceiver && peerCamOn) {
      const cTrack = cameraReceiver.track;
      const existingCam = this.remoteCameraStreams.get(otherUserId);
      if (!existingCam || !existingCam.getVideoTracks().some((t) => t.id === cTrack.id)) {
        const camStream = new MediaStream([cTrack]);
        this.remoteCameraStreams.set(otherUserId, camStream);
        this.diagnostics.record(
          'remote_camera_subscribed',
          'remote_subscription',
          'info',
          `Subscribed to remote camera track (id=${cTrack.id.slice(0, 8)})`
        );
        this.handlers.onPeerCameraStream?.(otherUserId, camStream);
      } else {
        this.handlers.onPeerCameraStream?.(otherUserId, existingCam);
      }
    } else if (!peerCamOn && this.remoteCameraStreams.has(otherUserId)) {
      this.remoteCameraStreams.delete(otherUserId);
      this.handlers.onPeerCameraStream?.(otherUserId, null);
    }

    if (screenReceiver && isSharer) {
      const vTrack = screenReceiver.track;
      const existingV = this.remoteScreenStreams.get(otherUserId);
      if (!existingV || !existingV.getVideoTracks().some((t) => t.id === vTrack.id)) {
        const vStream = new MediaStream([vTrack]);
        this.remoteScreenStreams.set(otherUserId, vStream);
        this.handlers.onPeerScreenStream?.(otherUserId, vStream);
      } else {
        this.handlers.onPeerScreenStream?.(otherUserId, existingV);
      }
    }
  }

  /** Trigger a collision-safe ICE restart even for receive-only listeners after temporary net loss. */
  private requestIceRestart(otherUserId: string, ctx: PeerCtx): void {
    if (otherUserId.startsWith('screen:')) return;
    ctx.pendingIceRestart = true;
    try {
      ctx.pc.restartIce();
    } catch {
      // older engines rely on createOffer({ iceRestart: true })
    }
    this.diagnostics.record(
      'reconnecting',
      'network_transmission',
      'warn',
      `ICE restart requested for peer (${otherUserId.slice(0, 8)}, attempt=${ctx.iceRestartAttempts})`
    );
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    void this.negotiate(otherUserId, ctx, true);
  }

  private requestNegotiation(otherUserId: string, ctx: PeerCtx): void {
    if (otherUserId.startsWith('screen:')) return;
    const forceIce = ctx.pendingIceRestart;
    const canPublishAny =
      forceIce ||
      this.role !== 'listener' ||
      Boolean((this.screenStream || this.mediaAudioTrack) && this.screenShareApproved) ||
      Boolean(this.localCameraStream && this.cameraEnabled && !this.isCameraLocked);
    if (!canPublishAny) return;
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    void this.negotiate(otherUserId, ctx, forceIce);
  }

  private async setLocalTunedDescription(pc: RTCPeerConnection, desc: RTCSessionDescriptionInit): Promise<string> {
    const isLowBw = this.currentTier === 'poor' || this.currentTier === 'critical';
    const tuned = desc.sdp ? tuneOpusSdp(desc.sdp, { lowBandwidth: isLowBw, dtx: isLowBw }) : desc.sdp;
    try {
      await pc.setLocalDescription({ type: desc.type, sdp: tuned });
    } catch {
      await pc.setLocalDescription(desc);
    }
    if (this.mediaAudioTrack) {
      this.broadcastMediaTrackMeta();
    }
    if (this.screenStream) {
      this.broadcastScreenTrackMeta();
    }
    if (this.cameraEnabled && this.localCameraStream) {
      this.broadcastCameraTrackMeta();
    }
    return pc.localDescription?.sdp || tuned || desc.sdp || '';
  }

  private async negotiate(otherUserId: string, ctx: PeerCtx, iceRestart = false): Promise<void> {
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    try {
      ctx.makingOffer = true;
      const shouldIceRestart = iceRestart || ctx.pendingIceRestart;
      const offer = await ctx.pc.createOffer(shouldIceRestart ? { iceRestart: true } : undefined);
      ctx.pendingIceRestart = false;
      if (ctx.pc.signalingState !== 'stable') {
        ctx.needsNegotiation = true;
        return;
      }
      const sdp = await this.setLocalTunedDescription(ctx.pc, offer);
      this.wsSend({
        type: 'signal',
        to: otherUserId,
        data: { kind: 'offer', sdp },
      });
    } catch {
      ctx.needsNegotiation = true;
    } finally {
      ctx.makingOffer = false;
    }
  }

  private closePeer(userId: string): void {
    const ctx = this.peers.get(userId);
    if (ctx) {
      if (ctx.disconnectTimer !== null) window.clearTimeout(ctx.disconnectTimer);
      try {
        ctx.pc.close();
      } catch {
        // already closed
      }
    }
    const isScreenCompanion = userId.startsWith('screen:');
    const mappedOwner = isScreenCompanion ? userId.slice('screen:'.length) : userId;
    this.peers.delete(userId);
    this.prevPeerStats.delete(userId);
    this.rtcVerifiedVoicePeers.delete(userId);
    this.rtcVerifiedMediaPeers.delete(userId);
    this.rtcVerifiedVideoPeers.delete(userId);
    this.lastVoiceRtpAt.delete(userId);
    this.remoteSpeakingUntil.delete(userId);
    const tap = this.remoteAnalysers.get(userId);
    if (tap) {
      try {
        tap.src.disconnect();
        tap.analyser.disconnect();
      } catch {
        // ignore
      }
      this.remoteAnalysers.delete(userId);
    }
    this.peerScreenMeta.delete(userId);
    if (isScreenCompanion) {
      this.remoteScreenStreams.delete(mappedOwner);
      this.handlers.onPeerScreenStream?.(mappedOwner, null);
      this.reportRtcPeers();
      return;
    }
    this.remoteStreams.delete(userId);
    this.remoteMediaAudioStreams.delete(userId);
    this.remoteScreenStreams.delete(userId);
    this.remoteCameraStreams.delete(userId);
    this.peerMediaMeta.delete(userId);
    this.peerCameraMeta.delete(userId);
    this.peerMediaElementPlaying.delete(userId);
    this.pcmNextTime.delete(userId);
    this.mediaPcmNextTime.delete(userId);
    this.attachFallbackMediaOutput(userId, null);
    this.handlers.onPeerMediaAudio?.(userId, null);
    this.handlers.onPeerScreenStream?.(userId, null);
    this.handlers.onPeerCameraStream?.(userId, null);
    this.handlers.onPeerGone?.(userId);
    this.reportRtcPeers();
  }

  private async handleSignal(from: string, data: Record<string, unknown> | null): Promise<void> {
    if (!from || !data) return;
    let ctx = this.peers.get(from);
    if (!ctx) {
      this.createPeer(from);
      ctx = this.peers.get(from);
      if (!ctx) return;
    }
    const pc = ctx.pc;
    try {
      if (data.kind === 'offer' && typeof data.sdp === 'string') {
        const offerCollision = ctx.makingOffer || pc.signalingState !== 'stable';
        ctx.ignoreOffer = !ctx.polite && offerCollision;
        if (ctx.ignoreOffer) return;
        if (offerCollision && ctx.polite) {
          await pc.setLocalDescription({ type: 'rollback' } as RTCLocalSessionDescriptionInit).catch(() => undefined);
        }
        const isLowBw = this.currentTier === 'poor' || this.currentTier === 'critical';
        await pc.setRemoteDescription({
          type: 'offer',
          sdp: tuneOpusSdp(data.sdp, { lowBandwidth: isLowBw, dtx: isLowBw }),
        });
        const isFromScreenCompanion = from.startsWith('screen:');
        if (isFromScreenCompanion) {
          for (const tr of pc.getTransceivers()) {
            if (tr.direction === 'sendrecv' || tr.direction === 'sendonly') {
              tr.direction = 'recvonly';
            }
          }
        }
        if (!isFromScreenCompanion && this.role !== 'listener' && this.localStream) {
          const track = this.localStream.getAudioTracks().find((t) => t.readyState === 'live');
          const tr =
            (ctx.micSender ? pc.getTransceivers().find((t) => t.sender === ctx.micSender) : undefined) ||
            pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio' && t.sender !== ctx.mediaAudioSender);
          if (tr && track) {
            track.enabled = this.micEnabled;
            ctx.micSender = tr.sender;
            if (tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
              tr.direction = 'sendrecv';
            }
            if (tr.sender.track !== track) {
              await tr.sender.replaceTrack(track).catch(() => undefined);
            }
            this.tuneAudioSenderBitrate(tr.sender);
          }
        }
        if (!isFromScreenCompanion && (this.role === 'host' || this.screenShareApproved) && this.mediaAudioTrack && ctx.mediaAudioSender) {
          const mTr = pc.getTransceivers().find((t) => t.sender === ctx.mediaAudioSender);
          if (mTr) {
            if (mTr.direction !== 'sendrecv' && mTr.direction !== 'sendonly') {
              mTr.direction = 'sendonly';
            }
            if (mTr.sender.track !== this.mediaAudioTrack) {
              await mTr.sender.replaceTrack(this.mediaAudioTrack).catch(() => undefined);
            }
            this.tuneAudioSenderBitrate(mTr.sender, 96_000);
          }
        }
        if (!isFromScreenCompanion && (this.role === 'host' || this.screenShareApproved) && this.screenStream) {
          const vTrack = this.screenStream.getVideoTracks()[0];
          const camMeta = this.peerCameraMeta.get(from);
          const vTr =
            (ctx.screenSender ? pc.getTransceivers().find((t) => t.sender === ctx.screenSender && t.direction !== 'stopped') : undefined) ||
            pc
              .getTransceivers()
              .find((t) => {
                if (t.direction === 'stopped' || t.sender === ctx.cameraSender) return false;
                if (t.sender.track?.kind !== 'video' && t.receiver.track?.kind !== 'video') return false;
                const rMid = t.mid || '';
                const rTid = t.receiver.track?.id || '';
                const isRemoteCam = Boolean(
                  camMeta && ((camMeta.mid && rMid && rMid === camMeta.mid) || (camMeta.trackId && rTid === camMeta.trackId))
                );
                if (isRemoteCam) return false;
                return t.direction === 'inactive' || !t.receiver.track || t.receiver.track.muted;
              });
          if (vTr && vTrack) {
            ctx.screenSender = vTr.sender;
            if (vTr.direction !== 'sendrecv' && vTr.direction !== 'sendonly') {
              vTr.direction = vTr.receiver.track && vTr.receiver.track.readyState === 'live' ? 'sendrecv' : 'sendonly';
            }
            await vTr.sender.replaceTrack(vTrack).catch(() => undefined);
            this.tuneVideoSenderQuality(vTr.sender, 1_800_000, 24, 'maintain-resolution', 1);
          }
        }
        if (!isFromScreenCompanion && this.role !== 'listener' && this.cameraEnabled && !this.isCameraLocked && this.localCameraStream) {
          const cTrack = this.localCameraStream.getVideoTracks()[0];
          const scrMeta = this.peerScreenMeta.get(from);
          const cTr =
            (ctx.cameraSender ? pc.getTransceivers().find((t) => t.sender === ctx.cameraSender && t.direction !== 'stopped') : undefined) ||
            pc
              .getTransceivers()
              .find((t) => {
                if (t.direction === 'stopped' || t.sender === ctx.screenSender) return false;
                if (t.sender.track?.kind !== 'video' && t.receiver.track?.kind !== 'video') return false;
                const rMid = t.mid || '';
                const rTid = t.receiver.track?.id || '';
                const rSid = this.trackStreamIdMap.get(rTid) || '';
                const isRemoteScreen = Boolean(
                  from === this.activeSharerUserId &&
                    ((scrMeta &&
                      ((scrMeta.streamId && rSid === scrMeta.streamId) ||
                        (scrMeta.trackId && rTid === scrMeta.trackId) ||
                        (!scrMeta.streamId && !scrMeta.trackId && scrMeta.mid && rMid === scrMeta.mid))) ||
                      (!scrMeta && t.receiver.track?.readyState === 'live'))
                );
                return !isRemoteScreen;
              });
          if (cTr && cTrack) {
            ctx.cameraSender = cTr.sender;
            // CRITICAL: preserve bidirectional video reception — NEVER downgrade recvonly to sendonly!
            if (cTr.direction === 'recvonly' || (cTr.receiver.track && cTr.receiver.track.readyState === 'live')) {
              cTr.direction = 'sendrecv';
            } else if (cTr.direction !== 'sendrecv' && cTr.direction !== 'sendonly') {
              cTr.direction = 'sendonly';
            }
            await cTr.sender.replaceTrack(cTrack).catch(() => undefined);
          }
        }
        const answer = await pc.createAnswer();
        const sdp = await this.setLocalTunedDescription(pc, answer);
        this.wsSend({
          type: 'signal',
          to: from,
          data: { kind: 'answer', sdp },
        });
        this.syncReceiverStreams(from, pc);
        const queued = this.pendingCandidates.get(from) || [];
        for (const c of queued) {
          await pc.addIceCandidate(c).catch(() => undefined);
        }
        this.pendingCandidates.delete(from);
        this.reportRtcPeers();
      } else if (data.kind === 'answer' && typeof data.sdp === 'string') {
        if (pc.signalingState !== 'have-local-offer') return;
        const isLowBw = this.currentTier === 'poor' || this.currentTier === 'critical';
        await pc.setRemoteDescription({
          type: 'answer',
          sdp: tuneOpusSdp(data.sdp, { lowBandwidth: isLowBw, dtx: isLowBw }),
        });
        if (this.mediaAudioTrack) {
          this.broadcastMediaTrackMeta();
        }
        if (this.screenStream) {
          this.broadcastScreenTrackMeta();
        }
        if (this.cameraEnabled && this.localCameraStream) {
          this.broadcastCameraTrackMeta();
        }
        this.syncReceiverStreams(from, pc);
        const queued = this.pendingCandidates.get(from) || [];
        for (const c of queued) {
          await pc.addIceCandidate(c).catch(() => undefined);
        }
        this.pendingCandidates.delete(from);
        this.reportRtcPeers();
      } else if (data.kind === 'ice' && data.candidate) {
        const candidate = data.candidate as RTCIceCandidateInit;
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(candidate).catch(() => undefined);
        } else {
          const queued = this.pendingCandidates.get(from) || [];
          queued.push(candidate);
          this.pendingCandidates.set(from, queued);
        }
      }
    } catch {
      // negotiation races resolve via perfect negotiation + WS relay fallback
    }
  }

  private async publishLocalTracks(): Promise<void> {
    if (this.role === 'listener') return;
    const track = this.localStream?.getAudioTracks()[0];
    if (!track || !this.localStream) return;
    for (const [otherUserId, ctx] of this.peers) {
      if (otherUserId.startsWith('screen:')) continue;
      try {
        const pc = ctx.pc;
        const transceiver =
          (ctx.micSender ? pc.getTransceivers().find((t) => t.sender === ctx.micSender) : undefined) ||
          pc.getTransceivers().find((t) => t.sender.track === track) ||
          pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio' && t.sender !== ctx.mediaAudioSender);
        if (transceiver) {
          ctx.micSender = transceiver.sender;
          const prevDir = transceiver.direction;
          if (transceiver.direction !== 'sendrecv' && transceiver.direction !== 'sendonly') {
            transceiver.direction = 'sendrecv';
          }
          await transceiver.sender.replaceTrack(track);
          this.tuneAudioSenderBitrate(transceiver.sender, 48_000);
          if (prevDir === 'recvonly' || prevDir === 'inactive') {
            this.requestNegotiation(otherUserId, ctx);
          }
        } else {
          const sender = pc.addTrack(track, this.localStream);
          ctx.micSender = sender;
          this.tuneAudioSenderBitrate(sender, 48_000);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
        this.diagnostics.record('track_interrupted', 'publish', 'warn', 'Failed to publish voice track cleanly');
      }
    }
  }

  private async publishScreenTrack(track: MediaStreamTrack, stream: MediaStream): Promise<void> {
    if (this.role !== 'host' && !this.screenShareApproved) return;
    for (const [otherUserId, ctx] of this.peers) {
      if (otherUserId.startsWith('screen:')) continue;
      try {
        const pc = ctx.pc;
        const camMeta = this.peerCameraMeta.get(otherUserId);
        let tr = ctx.screenSender
          ? pc.getTransceivers().find((t) => t.sender === ctx.screenSender && t.direction !== 'stopped')
          : undefined;
        if (!tr) {
          // Only reuse an idle/unassigned non-camera video transceiver so we NEVER
          // hijack an active remote participant's incoming camera stream.
          tr = pc
            .getTransceivers()
            .find((t) => {
              if (t.direction === 'stopped' || t.sender === ctx.cameraSender) return false;
              if (t.sender.track?.kind !== 'video' && t.receiver.track?.kind !== 'video') return false;
              const rMid = t.mid || '';
              const rTid = t.receiver.track?.id || '';
              const isRemoteCam = Boolean(
                camMeta && ((camMeta.mid && rMid && rMid === camMeta.mid) || (camMeta.trackId && rTid === camMeta.trackId))
              );
              if (isRemoteCam) return false;
              return t.direction === 'inactive' || (t.receiver.track?.readyState !== 'live' && !t.sender.track);
            });
        }
        if (tr) {
          ctx.screenSender = tr.sender;
          if (tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
            tr.direction = 'sendonly';
          }
          await tr.sender.replaceTrack(track);
          this.tuneVideoSenderQuality(tr.sender, 1_800_000, 24, 'maintain-resolution');
          this.requestNegotiation(otherUserId, ctx);
        } else {
          const sender = pc.addTrack(track, stream);
          ctx.screenSender = sender;
          this.tuneVideoSenderQuality(sender, 1_800_000, 24, 'maintain-resolution');
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
  }

  private async publishCameraTrack(track: MediaStreamTrack, stream: MediaStream): Promise<void> {
    if (this.role === 'listener' || this.isCameraLocked) return;
    for (const [otherUserId, ctx] of this.peers) {
      if (otherUserId.startsWith('screen:')) continue;
      try {
        const pc = ctx.pc;
        const scrMeta = this.peerScreenMeta.get(otherUserId);
        let tr = ctx.cameraSender
          ? pc.getTransceivers().find((t) => t.sender === ctx.cameraSender && t.direction !== 'stopped')
          : undefined;
        if (!tr) {
          tr = pc
            .getTransceivers()
            .find((t) => {
              if (t.direction === 'stopped' || t.sender === ctx.screenSender) return false;
              if (t.sender.track?.kind !== 'video' && t.receiver.track?.kind !== 'video') return false;
              const rMid = t.mid || '';
              const rTid = t.receiver.track?.id || '';
              const rSid = this.trackStreamIdMap.get(rTid) || '';
              const isRemoteScreen = Boolean(
                otherUserId === this.activeSharerUserId &&
                  ((scrMeta &&
                    ((scrMeta.streamId && rSid === scrMeta.streamId) ||
                      (scrMeta.trackId && rTid === scrMeta.trackId) ||
                      (!scrMeta.streamId && !scrMeta.trackId && scrMeta.mid && rMid === scrMeta.mid))) ||
                    (!scrMeta && t.receiver.track?.readyState === 'live'))
              );
              if (isRemoteScreen) return false;
              return t.direction === 'inactive' || (!t.sender.track && (t.direction === 'recvonly' || t.receiver.track?.readyState !== 'live'));
            });
        }
        if (tr) {
          ctx.cameraSender = tr.sender;
          const prevDir = tr.direction;
          // Preserve incoming remote video if this transceiver is recvonly!
          if (prevDir === 'recvonly' || (tr.receiver.track && tr.receiver.track.readyState === 'live')) {
            tr.direction = 'sendrecv';
          } else if (prevDir !== 'sendrecv' && prevDir !== 'sendonly') {
            tr.direction = 'sendonly';
          }
          await tr.sender.replaceTrack(track);
          this.tuneVideoSenderQuality(tr.sender, 800_000, 24, 'balanced', 1);
          if (prevDir !== 'sendrecv' && prevDir !== 'sendonly') {
            this.requestNegotiation(otherUserId, ctx);
          }
        } else {
          const sender = pc.addTrack(track, stream);
          ctx.cameraSender = sender;
          this.tuneVideoSenderQuality(sender, 800_000, 24, 'balanced', 1);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
    this.applySenderBitrateBudgets(this.currentTier);
  }

  private async unpublishCameraTrack(): Promise<void> {
    for (const [otherUserId, ctx] of this.peers) {
      try {
        if (!ctx.cameraSender) continue;
        let changed = false;
        const tr = ctx.pc.getTransceivers().find((t) => t.sender === ctx.cameraSender);
        if (ctx.cameraSender.track) {
          await ctx.cameraSender.replaceTrack(null).catch(() => undefined);
          changed = true;
        }
        if (tr && tr.direction !== 'recvonly' && tr.direction !== 'inactive') {
          tr.direction = 'recvonly';
          changed = true;
        }
        if (changed) this.requestNegotiation(otherUserId, ctx);
      } catch {
        // ignore closed peers
      }
    }
  }

  private async publishMediaAudioTrack(track: MediaStreamTrack, stream: MediaStream): Promise<void> {
    if (this.role !== 'host' && !this.screenShareApproved) return;
    for (const [otherUserId, ctx] of this.peers) {
      if (otherUserId.startsWith('screen:')) continue;
      try {
        if (ctx.mediaAudioSender) {
          const tr = ctx.pc.getTransceivers().find((t) => t.sender === ctx.mediaAudioSender);
          if (tr && tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
            tr.direction = 'sendonly';
          }
          await ctx.mediaAudioSender.replaceTrack(track);
          this.tuneAudioSenderBitrate(ctx.mediaAudioSender, 96_000);
          this.requestNegotiation(otherUserId, ctx);
        } else {
          const sender = ctx.pc.addTrack(track, stream);
          ctx.mediaAudioSender = sender;
          this.tuneAudioSenderBitrate(sender, 96_000);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
  }

  private async unpublishMediaAudioTrack(): Promise<void> {
    for (const [otherUserId, ctx] of this.peers) {
      try {
        if (ctx.mediaAudioSender) {
          await ctx.mediaAudioSender.replaceTrack(null).catch(() => undefined);
          const tr = ctx.pc.getTransceivers().find((t) => t.sender === ctx.mediaAudioSender);
          if (tr && tr.direction !== 'recvonly' && tr.direction !== 'inactive') {
            tr.direction = 'recvonly';
            this.requestNegotiation(otherUserId, ctx);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  private async unpublishScreenTrack(): Promise<void> {
    for (const [otherUserId, ctx] of this.peers) {
      try {
        let changed = false;
        for (const t of ctx.pc.getTransceivers()) {
          // Strict isolation: NEVER touch cameraSender when unpublishing screen!
          if (t.sender === ctx.cameraSender) continue;
          if (ctx.screenSender ? t.sender === ctx.screenSender : t.sender.track?.kind === 'video') {
            if (t.direction !== 'recvonly' && t.direction !== 'inactive') {
              t.direction = 'recvonly';
              changed = true;
            }
            if (t.sender.track) {
              await t.sender.replaceTrack(null).catch(() => undefined);
              changed = true;
            }
          }
        }
        if (changed) this.requestNegotiation(otherUserId, ctx);
      } catch {
        // ignore closed peers
      }
    }
  }

  /** Revoke all outgoing audio tracks & switch transceivers back to recvonly on demotion. */
  private async unpublishLocalTracks(): Promise<void> {
    this.micEnabled = false;
    this.disconnectRelayNode();
    for (const [otherUserId, ctx] of this.peers) {
      if (otherUserId.startsWith('screen:')) continue;
      try {
        for (const t of ctx.pc.getTransceivers()) {
          if ((t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio') && t.sender !== ctx.mediaAudioSender) {
            if (t.direction !== 'recvonly') {
              t.direction = 'recvonly';
            }
            await t.sender.replaceTrack(null).catch(() => undefined);
          }
        }
      } catch {
        // ignore closed peers
      }
    }
    if (this.cameraEnabled || this.localCameraStream) {
      this.disableCamera();
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((tr) => tr.stop());
      this.localStream = null;
    }
    this.wsSend({ type: 'mute_self', muted: true });
  }
}
