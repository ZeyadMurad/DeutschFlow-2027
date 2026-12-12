// DeutschFlow Live Community — Zoom-grade WebRTC Audio & Host-Controlled Screen Share Engine.
//
// Audio architecture:
// 1. Primary: Low-latency fullband Opus WebRTC mesh (48kHz, minptime=10ms, in-band FEC,
//    DTX silence suppression, 20ms playout jitter target, hardware AEC/NS/AGC).
//    Zero WebAudio destination capture nodes attach during P2P so mobile OS hardware AEC
//    cancels speaker-to-mic echo cleanly.
// 2. Fallback: Authenticated 24kHz G.711 u-law 20ms WS relay activated ONLY after a 2.2s
//    ICE grace window if strict carrier NAT prevents P2P, and muted immediately once
//    direct WebRTC audio is connected.
//
// Screen share architecture:
// - Host may share directly at any time; non-host users must obtain explicit Host approval
//   enforced server-side (WebSocket + SDP media-section inspection).
// - Supports native WebRTC display capture (getDisplayMedia) + synchronized canvas/file
//   presentation streams with WebSocket keyframe fallback for strict NATs & mobile.

import type { LiveRoom, SharedVocabItem, StageInviteInfo } from './liveCommunityApi';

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
  avatarV?: number;
  live: boolean;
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

export interface ActiveScreenShare {
  sharerUserId: string;
  sharerName: string;
  sharerUsername?: string;
  mode: 'screen' | 'file';
  title: string;
  startedAt: number;
  mediaMeta?: { streamId: string; trackId: string } | null;
  lastFrame?: string;
  lastSeq?: number;
  lastLabel?: string;
}

export interface ScreenShareRequest {
  userId: string;
  name: string;
  username?: string;
  role: 'host' | 'speaker' | 'listener';
  requestedAt: number;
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
  }) => void;
  onPresence?: (participants: LivePeerInfo[]) => void;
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
  onScreenFrame?: (info: { from: string; seq: number; dataUrl: string; label?: string }) => void;
}

const TURN_URLS_RAW: string =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_URLS) || '';
const TURN_USER =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_USER) || '';
const TURN_CRED =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_CRED) || '';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  ...(TURN_URLS_RAW
    ? [
        {
          urls: TURN_URLS_RAW.split('|').filter(Boolean),
          ...(TURN_USER ? { username: TURN_USER, credential: TURN_CRED } : {}),
        } as RTCIceServer,
      ]
    : []),
];

function wsUrl(wsPath: string): string {
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return `${proto}${window.location.host}${wsPath}`;
}

/**
 * Tune Opus fmtp parameters for conference/studio voice & media clarity:
 * - minptime=10;ptime=20: low-latency frame packetization
 * - useinbandfec=1: packet-loss error correction
 * - usedtx=0: keep consonant attacks & quiet speech continuous (no syllable drops!)
 * - maxaveragebitrate=96000;maxplaybackrate=48000: fullband clarity for speech & board media
 */
export function tuneOpusSdp(sdp: string): string {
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
      usedtx: '0',
      maxaveragebitrate: '96000',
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
        const params = Object.entries(desired).map(([k, v]) => `${k}=${v}`).join(';');
        out.splice(idx + 1, 0, `a=fmtp:${opusPt} ${params}`);
      }
    }
    return out.join('\r\n');
  } catch {
    return sdp;
  }
}

// ---------------------------------------------------------------------------
// 16-bit PCM + G.711 u-law codecs (24kHz) for studio-grade WS relay fallback
// ---------------------------------------------------------------------------

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

const MULAW_DECODE = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = (~i) & 0xff;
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
  restarted: boolean;
  disconnectTimer: number | null;
  createdAt: number;
  micSender: RTCRtpSender | null;
  mediaAudioSender: RTCRtpSender | null;
}

const TARGET_RELAY_SR = 24000;
const RELAY_FRAME_SAMPLES = 480; // 20ms @ 24kHz

export class LiveAudioSession {
  private ws: WebSocket | null = null;
  private handlers: LiveAudioHandlers = {};
  private peers = new Map<string, PeerCtx>();
  private remoteStreams = new Map<string, MediaStream>();
  private remoteMediaAudioStreams = new Map<string, MediaStream>();
  private remoteScreenStreams = new Map<string, MediaStream>();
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
  private activeSharerUserId = '';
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
  private reconnectAttempts = 0;
  private closedByUser = false;

  // Analyser AudioContext (strictly passive — never connects to destination so OS hardware AEC works)
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private captureSource: MediaStreamAudioSourceNode | null = null;

  // Isolated Voice WS PCM fallback context (spun up ONLY when strict NAT blocks WebRTC P2P)
  private relayCtx: AudioContext | null = null;
  private relaySource: MediaStreamAudioSourceNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private captureGain: GainNode | null = null;
  private relayNeeded = false;
  private pcmDownBuf: number[] = [];
  private pcmFracPos = 0;
  private pcmPrevSample = 0;
  private pcmHangover = 0;
  private hpPrevIn = 0;
  private hpPrevOut = 0;

  // Board / Slide Media Audio WS PCM fallback capture (mirrors video/slide audio when P2P media isn't up)
  private mediaRelayNeeded = false;
  private mediaCaptureCtx: AudioContext | null = null;
  private mediaCaptureOwnsCtx = false;
  private mediaCaptureSource: MediaStreamAudioSourceNode | null = null;
  private mediaCaptureNode: ScriptProcessorNode | null = null;
  private mediaCaptureGain: GainNode | null = null;
  private mediaPcmDownBuf: number[] = [];
  private mediaPcmFracPos = 0;
  private mediaPcmPrevSample = 0;
  private mediaPcmNextTime = new Map<string, number>();
  private lastExternalMediaAt = 0;
  private pcmWasGated = true;
  private peerMediaMeta = new Map<string, { streamId: string; trackId: string }>();
  private trackStreamIdMap = new Map<string, string>();
  private peerMediaElementPlaying = new Map<string, boolean>();
  private prevMediaRtpStats = new Map<string, { bytes: number; energy: number; activeAt: number }>();
  private rtcVerifiedMediaPeers = new Set<string>();
  private pendingMediaQueue: Array<{ from: string; sr: number; fmt: 'pcm16' | 'ulaw'; d: string }> = [];
  private pendingVoiceQueue: Array<{ from: string; sr: number; fmt: 'pcm16' | 'ulaw'; d: string }> = [];
  private reportInFlight = false;

  // Shared Broadcast Studio Playback AudioContext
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

  get myId(): string {
    return this.userId;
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

  get connectionState(): LiveAudioConnectionState {
    if (!this.ws) return 'idle';
    if (this.ws.readyState === WebSocket.OPEN) return 'connected';
    if (this.closedByUser) return 'closed';
    return this.ws.readyState === WebSocket.CONNECTING ? 'connecting' : 'reconnecting';
  }

  /** Unlock/resume the playback AudioContext inside a user gesture handler. */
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

  /** Local voice level (0..1) for the speaking-ring animation. */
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

  /** Open the socket and admit with the server-issued join token. */
  connect(params: { joinToken: string; wsPath: string; roomId: string }): void {
    this.closedByUser = false;
    this.roomId = params.roomId;
    this.currentJoinToken = params.joinToken;
    this.currentWsPath = params.wsPath;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.openSocket();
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
      this.wsSend({ type: 'join', token: this.currentJoinToken });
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

  /** Capture microphone with Broadcast Studio hardware AEC/NS/AGC + speech hint. */
  private async acquireMicStream(): Promise<MediaStream> {
    try {
      const enhanced: MediaTrackConstraints & Record<string, unknown> = {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: true },
        channelCount: { ideal: 1 },
        sampleRate: { ideal: 48000 },
        sampleSize: { ideal: 16 },
        latency: { ideal: 0.01 },
        voiceIsolation: true,
        googEchoCancellation: true,
        googEchoCancellation2: true,
        googAutoGainControl: true,
        googAutoGainControl2: true,
        googNoiseSuppression: true,
        googNoiseSuppression2: true,
        googHighpassFilter: true,
        googTypingNoiseDetection: true,
        googAudioMirroring: false,
      };
      return await navigator.mediaDevices.getUserMedia({ audio: enhanced, video: false });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') {
        throw err;
      }
      // Graceful fallback for strict mobile webviews that reject extended keys
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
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
      if (!this.localStream || this.localStream.getAudioTracks().every((t) => t.readyState === 'ended')) {
        this.localStream = await this.acquireMicStream();
      }
      const roleAfterPrompt: string = this.role;
      if (roleAfterPrompt === 'listener') {
        await this.unpublishLocalTracks();
        return { ok: false, reason: 'unauthorized' };
      }
      this.micEnabled = true;
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = true;
        if ('contentHint' in t) {
          try {
            t.contentHint = 'speech';
          } catch {
            // ignore unsupported hint
          }
        }
      });
      this.startAnalyserCapture();
      if (this.relayNeeded) {
        this.ensureRelayCaptureNode();
      }
      await this.publishLocalTracks();
      this.wsSend({ type: 'mute_self', muted: false });
      return { ok: true };
    } catch (err) {
      this.micEnabled = false;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        return { ok: false, reason: 'permission' };
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        return { ok: false, reason: 'no-device' };
      }
      return { ok: false, reason: 'unavailable' };
    }
  }

  /** Refresh microphone + ICE transport cleanly (useful after switching headphones/Bluetooth). */
  async resyncAudio(): Promise<{ ok: boolean; reason?: string }> {
    for (const [, ctx] of this.peers) {
      try {
        ctx.pc.restartIce();
      } catch {
        // ignore
      }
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
    this.pcmDownBuf = [];
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    this.wsSend({ type: 'mute_self', muted: true });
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
  // Screen share permissions + stream publishing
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

    videoTrack.onended = () => {
      this.stopScreenShare();
    };

    this.wsSend({
      type: 'screen_share_start',
      mode: opts.mode,
      title: opts.title.slice(0, 90),
    });

    await this.publishScreenTrack(videoTrack, stream);
    const screenAudio = stream.getAudioTracks()[0] || null;
    if (screenAudio) {
      await this.setMediaAudioTrack(screenAudio);
    }

    if (opts.sendSnapshots !== false && opts.mode === 'screen') {
      this.startDisplaySnapshotFallback(videoTrack, opts.title);
    }
    return true;
  }

  /** Publish or clear the whiteboard video / presentation audio track across all room peers. */
  async setMediaAudioTrack(track: MediaStreamTrack | null): Promise<void> {
    if (!track) {
      this.mediaAudioTrack = null;
      this.mediaAudioStream = null;
      this.lastExternalMediaAt = 0;
      this.mediaPcmDownBuf = [];
      this.wsSend({ type: 'media_track_meta', streamId: '', trackId: '' });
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
    this.wsSend({
      type: 'media_track_meta',
      streamId: this.mediaAudioStream.id,
      trackId: track.id,
    });
    await this.publishMediaAudioTrack(track, this.mediaAudioStream);
    this.recomputeLocalRelayFlag();
    // Keep WS media_pcm standby up while any peer lacks confirmed live P2P media audio
    this.ensureMediaRelayCapture();
  }

  /** Direct in-context media PCM feed (called from ScreenShareStage inside the active video AudioContext so Android never drops frames). */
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
      const m0 = idx === 0 ? this.mediaPcmPrevSample : ch1 ? (ch0[idx - 1] + ch1[idx - 1]) * 0.5 : ch0[idx - 1];
      const m1 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      const m2 =
        idx + 1 < len
          ? ch1
            ? (ch0[idx + 1] + ch1[idx + 1]) * 0.5
            : ch0[idx + 1]
          : m1;
      // 3-tap low-pass anti-aliasing filter before decimation
      const smoothed = 0.25 * m0 + 0.5 * m1 + 0.25 * m2;
      const nextSmoothed = 0.25 * m1 + 0.5 * m2 + 0.25 * m2;
      this.mediaPcmDownBuf.push(smoothed + (nextSmoothed - smoothed) * frac * 0.5);
      pos += step;
    }
    this.mediaPcmFracPos = pos - len;
    this.mediaPcmPrevSample = ch1 ? (ch0[len - 1] + ch1[len - 1]) * 0.5 : ch0[len - 1];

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
        fmt: 'pcm16',
        d: encodePcm16(frame),
      });
    }
  }

  pushScreenFrame(dataUrl: string, label?: string): void {
    if (!this.screenStream && this.role !== 'host' && !this.screenShareApproved) return;
    if (!dataUrl || dataUrl.length > 360_000) return;
    this.screenFrameSeq += 1;
    this.wsSend({
      type: 'screen_frame',
      seq: this.screenFrameSeq,
      d: dataUrl,
      label: label ? label.slice(0, 80) : '',
    });
  }

  stopScreenShare(): void {
    this.stopLocalScreenOnly();
    void this.unpublishScreenTrack();
    if (this.role !== 'host') {
      this.screenShareApproved = false;
    }
    this.wsSend({ type: 'screen_share_stop' });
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

      const sendSnap = () => {
        if (!this.screenStream || track.readyState !== 'live') return;
        // Only send WS snapshots if at least one peer has no live WebRTC video connection yet
        const others = this.participantsSnapshot.filter((p) => p.userId && p.userId !== this.userId);
        const allWebRtcConnected =
          others.length > 0 &&
          others.every((p) => {
            const c = this.peers.get(p.userId);
            return c && (c.pc.iceConnectionState === 'connected' || c.pc.iceConnectionState === 'completed');
          });
        if (allWebRtcConnected && this.screenFrameSeq > 1) return;
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        if (!vw || !vh) return;
        const scale = Math.min(1, 1280 / vw, 720 / vh);
        canvas.width = Math.max(320, Math.round(vw * scale));
        canvas.height = Math.max(180, Math.round(vh * scale));
        const g = canvas.getContext('2d');
        if (!g) return;
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/webp', 0.72);
        this.pushScreenFrame(dataUrl, title);
      };

      window.setTimeout(sendSnap, 220);
      window.setTimeout(sendSnap, 650);
      this.screenFrameTimer = window.setInterval(sendSnap, 1100);
    } catch {
      // canvas snapshot fallback optional
    }
  }

  private stopLocalScreenOnly(): void {
    if (this.screenFrameTimer !== null) {
      window.clearInterval(this.screenFrameTimer);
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

  private teardownCaptureNodes(): void {
    try {
      this.captureSource?.disconnect();
      this.localAnalyser?.disconnect();
    } catch {
      // ignore
    }
    this.captureSource = null;
    this.localAnalyser = null;
    this.disconnectRelayNode();
    this.disconnectMediaRelayCapture();
  }

  private disconnectRelayNode(): void {
    try {
      this.captureNode?.disconnect();
      this.captureGain?.disconnect();
      this.relaySource?.disconnect();
      if (this.relayCtx && this.relayCtx.state !== 'closed') {
        void this.relayCtx.close().catch(() => undefined);
      }
    } catch {
      // ignore
    }
    this.captureNode = null;
    this.captureGain = null;
    this.relaySource = null;
    this.relayCtx = null;
    this.pcmDownBuf = [];
    this.pcmHangover = 0;
  }

  private disconnectMediaRelayCapture(): void {
    try {
      this.mediaCaptureNode?.disconnect();
      this.mediaCaptureGain?.disconnect();
      this.mediaCaptureSource?.disconnect();
      if (this.mediaCaptureOwnsCtx && this.mediaCaptureCtx && this.mediaCaptureCtx.state !== 'closed') {
        void this.mediaCaptureCtx.close().catch(() => undefined);
      }
    } catch {
      // ignore
    }
    this.mediaCaptureNode = null;
    this.mediaCaptureGain = null;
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
    this.remoteStreams.clear();
    this.remoteMediaAudioStreams.clear();
    this.remoteScreenStreams.clear();
    this.peerMediaMeta.clear();
    this.trackStreamIdMap.clear();
    this.peerMediaElementPlaying.clear();
    this.prevMediaRtpStats.clear();
    this.rtcVerifiedMediaPeers.clear();
    this.pendingMediaQueue = [];
    this.pendingVoiceQueue = [];
    this.mediaAudioTrack = null;
    this.mediaAudioStream = null;
    this.activeSharerUserId = '';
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
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.micEnabled = false;
    this.screenShareApproved = false;
    this.mediaRelayNeeded = false;
    this.pcmDownBuf = [];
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
      }, 1000);
    }
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  /**
   * Attach passive AnalyserNode ONLY (no output sink to AudioContext.destination).
   * Keeping AudioContext output completely closed preserves mobile OS hardware AEC.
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
      // WebRTC operates independently
    }
  }

  /** Lazily spin up isolated WS PCM voice relay ONLY when direct WebRTC P2P is unreachable after grace window. */
  private ensureRelayCaptureNode(): void {
    try {
      if (!this.relayNeeded || this.role === 'listener' || !this.micEnabled || !this.localStream) return;
      if (this.captureNode) return;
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
      if (typeof this.relayCtx.createScriptProcessor !== 'function') return;

      const relaySource = this.relayCtx.createMediaStreamSource(this.localStream);
      const proc = this.relayCtx.createScriptProcessor(1024, 1, 1);
      const silenceGain = this.relayCtx.createGain();
      silenceGain.gain.value = 0;
      const inSr = this.relayCtx.sampleRate || 48000;
      const step = inSr / TARGET_RELAY_SR;
      const rcAlpha = 0.96; // gentle high-pass DC/hum remover

      proc.onaudioprocess = (ev) => {
        if (this.role === 'listener' || !this.micEnabled || !this.relayNeeded) {
          this.pcmDownBuf = [];
          return;
        }
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const input = ev.inputBuffer.getChannelData(0);
        const len = input.length;
        if (len === 0) return;

        let pos = this.pcmFracPos;
        while (pos < len) {
          const idx = Math.floor(pos);
          const frac = pos - idx;
          const s0 = idx === 0 ? this.pcmPrevSample : input[idx - 1];
          const s1 = input[idx];
          const s2 = idx + 1 < len ? input[idx + 1] : s1;
          const lp0 = 0.25 * s0 + 0.5 * s1 + 0.25 * s2;
          const lp1 = 0.25 * s1 + 0.5 * s2 + 0.25 * s2;
          const raw = lp0 + (lp1 - lp0) * frac * 0.5;
          const hp = rcAlpha * (this.hpPrevOut + raw - this.hpPrevIn);
          this.hpPrevIn = raw;
          this.hpPrevOut = hp;
          this.pcmDownBuf.push(hp);
          pos += step;
        }
        this.pcmFracPos = pos - len;
        this.pcmPrevSample = input[len - 1];

        while (this.pcmDownBuf.length >= RELAY_FRAME_SAMPLES) {
          const frame = this.pcmDownBuf.splice(0, RELAY_FRAME_SAMPLES);
          let peak = 0;
          for (let i = 0; i < frame.length; i++) {
            const a = Math.abs(frame[i]);
            if (a > peak) peak = a;
          }
          if (peak > 0.003) {
            this.pcmHangover = 20; // 400ms natural speech tail prevents syllable truncation
          } else if (this.pcmHangover > 0) {
            this.pcmHangover -= 1;
          } else {
            this.pcmWasGated = true;
            continue;
          }
          if (this.pcmWasGated) {
            this.pcmWasGated = false;
            const ramp = Math.min(64, frame.length);
            for (let i = 0; i < ramp; i++) {
              frame[i] *= 0.5 * (1 - Math.cos((Math.PI * i) / ramp));
            }
          }
          this.wsSend({
            type: 'audio_pcm',
            sr: TARGET_RELAY_SR,
            fmt: 'pcm16',
            d: encodePcm16(frame),
          });
        }
      };

      relaySource.connect(proc);
      proc.connect(silenceGain);
      silenceGain.connect(this.relayCtx.destination);
      this.relaySource = relaySource;
      this.captureNode = proc;
      this.captureGain = silenceGain;
    } catch {
      // safe noop
    }
  }

  /** Capture native screen/tab audio via WS PCM relay whenever external push isn't feeding it. */
  private ensureMediaRelayCapture(): void {
    try {
      if ((this.role !== 'host' && !this.screenShareApproved) || !this.mediaAudioTrack || !this.mediaAudioStream) {
        return;
      }
      if (!this.shouldRunMediaRelay()) return;
      if (this.mediaCaptureNode) return;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;

      // Prefer reusing the already user-unlocked playbackCtx so mobile Chrome never suspends capture!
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
      if (typeof this.mediaCaptureCtx.createScriptProcessor !== 'function') return;

      const source = this.mediaCaptureCtx.createMediaStreamSource(this.mediaAudioStream);
      const proc = this.mediaCaptureCtx.createScriptProcessor(1024, 1, 1);
      const silenceGain = this.mediaCaptureCtx.createGain();
      silenceGain.gain.value = 0;
      const inSr = this.mediaCaptureCtx.sampleRate || 48000;
      const step = inSr / TARGET_RELAY_SR;

      proc.onaudioprocess = (ev) => {
        if ((this.role !== 'host' && !this.screenShareApproved) || !this.mediaAudioTrack) {
          this.mediaPcmDownBuf = [];
          return;
        }
        // Yield cleanly whenever ScreenShareStage feeds PCM directly from the active media AudioContext
        if (Date.now() - this.lastExternalMediaAt < 1000) return;
        if (!this.shouldRunMediaRelay()) return;
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const ch0 = ev.inputBuffer.getChannelData(0);
        const ch1 = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : null;
        const len = ch0.length;
        if (len === 0) return;

        let pos = this.mediaPcmFracPos;
        while (pos < len) {
          const idx = Math.floor(pos);
          const frac = pos - idx;
          const m0 = idx === 0 ? this.mediaPcmPrevSample : ch1 ? (ch0[idx - 1] + ch1[idx - 1]) * 0.5 : ch0[idx - 1];
          const m1 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
          const m2 =
            idx + 1 < len ? (ch1 ? (ch0[idx + 1] + ch1[idx + 1]) * 0.5 : ch0[idx + 1]) : m1;
          const s0 = 0.25 * m0 + 0.5 * m1 + 0.25 * m2;
          const s1 = 0.25 * m1 + 0.5 * m2 + 0.25 * m2;
          this.mediaPcmDownBuf.push(s0 + (s1 - s0) * frac * 0.5);
          pos += step;
        }
        this.mediaPcmFracPos = pos - len;
        this.mediaPcmPrevSample = ch1 ? (ch0[len - 1] + ch1[len - 1]) * 0.5 : ch0[len - 1];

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
            fmt: 'pcm16',
            d: encodePcm16(frame),
          });
        }
      };

      source.connect(proc);
      proc.connect(silenceGain);
      silenceGain.connect(this.mediaCaptureCtx.destination);
      this.mediaCaptureSource = source;
      this.mediaCaptureNode = proc;
      this.mediaCaptureGain = silenceGain;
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

  /** Broadcast Studio DSP chain for crystal-clear warm voice playback without harshness or clipping. */
  private getVoicePlaybackNode(ctx: AudioContext): AudioNode {
    if (this.playbackVoiceInput && this.playbackVoiceInput.context === ctx) {
      return this.playbackVoiceInput;
    }
    try {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      hp.Q.value = 0.7;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2800;
      presence.Q.value = 1.0;
      presence.gain.value = 1.5;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 2.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      hp.connect(presence);
      presence.connect(comp);
      comp.connect(ctx.destination);
      this.playbackVoiceInput = hp;
      return hp;
    } catch {
      return ctx.destination;
    }
  }

  /** Hi-fi flat playback chain with gentle anti-clipping limiter for board video / PPTX audio. */
  private getMediaPlaybackNode(ctx: AudioContext): AudioNode {
    if (this.playbackMediaInput && this.playbackMediaInput.context === ctx) {
      return this.playbackMediaInput;
    }
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -3;
      comp.knee.value = 6;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.1;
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
    // Never overlap WS relay voice audio with a live WebRTC voice track
    const ctx = this.peers.get(from);
    if (ctx) {
      const ice = ctx.pc.iceConnectionState;
      const vStream = this.remoteStreams.get(from);
      const hasLiveVoice = Boolean(vStream && vStream.getAudioTracks().some((t) => t.readyState === 'live'));
      if ((ice === 'connected' || ice === 'completed') && hasLiveVoice) {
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
    // Skip WS media audio ONLY when WebRTC already proved real decoded non-zero media playback is running!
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
      const isGap = nextAt < now + 0.006;
      if (isGap) {
        nextAt = now + 0.03;
        const ramp = Math.min(48, samples.length);
        for (let i = 0; i < ramp; i++) {
          samples[i] *= i / ramp;
        }
      } else if (nextAt > now + 0.16) {
        nextAt = now + 0.032;
        const ramp = Math.min(48, samples.length);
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
      if (now - ctx.createdAt < 1600) return false;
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

  private async inspectRtcStatsAndReport(): Promise<void> {
    if (this.reportInFlight) return;
    this.reportInFlight = true;
    try {
      const now = Date.now();
      const connectedIds: string[] = [];
      const mediaConnectedIds: string[] = [];

      for (const [peerId, ctx] of this.peers) {
        const ice = ctx.pc.iceConnectionState;
        const voiceStream = this.remoteStreams.get(peerId);
        const mediaStream = this.remoteMediaAudioStreams.get(peerId);
        const audioReceivers = ctx.pc
          .getReceivers()
          .filter((r) => r.track?.kind === 'audio' && r.track.readyState === 'live');
        const hasVoiceTrack = Boolean(
          (voiceStream && voiceStream.getAudioTracks().some((t) => t.readyState === 'live')) ||
          (audioReceivers.length > 0 && !mediaStream) ||
          audioReceivers.length > 1
        );

        if (ice === 'connected' || ice === 'completed') {
          if (hasVoiceTrack) {
            connectedIds.push(peerId);
          }

          const mediaTrack = mediaStream?.getAudioTracks().find((t) => t.readyState === 'live' && !t.muted);
          const isElPlaying = Boolean(this.peerMediaElementPlaying.get(peerId));
          let verifiedMedia = false;

          if (mediaTrack && isElPlaying) {
            const mediaReceiver = audioReceivers.find((r) => r.track.id === mediaTrack.id);
            if (mediaReceiver && typeof mediaReceiver.getStats === 'function') {
              try {
                const stats = await mediaReceiver.getStats();
                let curBytes = 0;
                let curEnergy = 0;
                let curAudioLevel = 0;
                stats.forEach((report) => {
                  if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                    const r = report as unknown as {
                      bytesReceived?: number;
                      totalAudioEnergy?: number;
                      audioLevel?: number;
                    };
                    curBytes += Number(r.bytesReceived || 0);
                    curEnergy += Number(r.totalAudioEnergy || 0);
                    curAudioLevel = Math.max(curAudioLevel, Number(r.audioLevel || 0));
                  }
                });
                const prev = this.prevMediaRtpStats.get(peerId);
                const dBytes = prev ? curBytes - prev.bytes : 0;
                const dEnergy = prev ? curEnergy - prev.energy : 0;
                const hasRealAudio =
                  dEnergy > 0.0001 || curAudioLevel > 0.0008 || dBytes >= 2200;
                const activeAt = hasRealAudio ? now : prev?.activeAt || 0;
                this.prevMediaRtpStats.set(peerId, { bytes: curBytes, energy: curEnergy, activeAt });
                verifiedMedia = activeAt > 0 && now - activeAt < 4000;
              } catch {
                verifiedMedia = false;
              }
            }
          } else {
            this.prevMediaRtpStats.delete(peerId);
          }

          if (verifiedMedia) {
            this.rtcVerifiedMediaPeers.add(peerId);
            mediaConnectedIds.push(peerId);
          } else {
            this.rtcVerifiedMediaPeers.delete(peerId);
          }
        } else {
          this.rtcVerifiedMediaPeers.delete(peerId);
        }
      }

      this.wsSend({ type: 'rtc_peers', connectedIds, mediaConnectedIds });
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
        this.reconnectAttempts = 0;
        const participants = (msg.participants || []) as LivePeerInfo[];
        this.participantsSnapshot = participants;
        const queue = (msg.queue || []) as SpeakingQueueItem[];
        const recentChat = (msg.recentChat || []) as RoomChatPayload[];
        const screenShare = (msg.screenShare || null) as ActiveScreenShare | null;
        const screenShareLocked = Boolean(msg.screenShareLocked);
        const screenRequests = (msg.screenRequests || []) as ScreenShareRequest[];
        this.setConnectionState('connected');
        this.startPing();
        this.handlers.onJoined?.({
          you,
          participants,
          queue,
          recentChat,
          screenShare,
          screenShareLocked,
          screenRequests,
        });
        this.activeSharerUserId = screenShare?.sharerUserId || '';
        if (screenShare?.sharerUserId && screenShare.mediaMeta) {
          this.peerMediaMeta.set(screenShare.sharerUserId, screenShare.mediaMeta);
        }
        this.handlers.onScreenShareState?.({
          share: screenShare,
          locked: screenShareLocked,
        });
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
        void this.syncPeers(participants);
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
        if (sharerId) {
          if (streamId || trackId) {
            this.peerMediaMeta.set(sharerId, { streamId, trackId });
          } else {
            this.peerMediaMeta.delete(sharerId);
          }
          const peer = this.peers.get(sharerId);
          if (peer) this.syncReceiverStreams(sharerId, peer.pc);
        }
        break;
      }
      case 'screen_share_state': {
        const share = (msg.share || null) as ActiveScreenShare | null;
        const locked = Boolean(msg.locked);
        this.activeSharerUserId = share?.sharerUserId || '';
        if (!share) {
          // IMPORTANT: Never call tr.stop() on remote WebRTC receiver tracks!
          // Stopping a receiver permanently kills its track so reused transceivers fail on share #2+.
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
          this.rtcVerifiedMediaPeers.clear();
          this.prevMediaRtpStats.clear();
          this.mediaPcmNextTime.clear();
          this.pendingMediaQueue = [];
          if (this.screenStream) {
            this.stopLocalScreenOnly();
            void this.unpublishScreenTrack();
          }
        } else if (share.sharerUserId && share.sharerUserId !== this.userId) {
          const sharerId = share.sharerUserId;
          if (share.mediaMeta) {
            this.peerMediaMeta.set(sharerId, share.mediaMeta);
          }
          const peer = this.peers.get(sharerId);
          if (peer) {
            this.syncReceiverStreams(sharerId, peer.pc);
            window.setTimeout(() => {
              if (this.activeSharerUserId !== sharerId) return;
              const p = this.peers.get(sharerId);
              if (p) this.syncReceiverStreams(sharerId, p.pc);
            }, 350);
            window.setTimeout(() => {
              if (this.activeSharerUserId !== sharerId) return;
              const p = this.peers.get(sharerId);
              if (p) this.syncReceiverStreams(sharerId, p.pc);
            }, 900);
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
        this.handlers.onPresence?.(participants);
        void this.syncPeers(participants);
        this.recomputeLocalRelayFlag();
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
        this.handlers.onError?.(String(msg.message || 'خطأ غير متوقع.'), msg.code ? String(msg.code) : undefined);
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
        this.handlers.onLiveClassSession?.({ roomId: String(msg.roomId || ''), title: String(msg.title || '') });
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
        if ('playoutDelayHint' in r) r.playoutDelayHint = 0.015;
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = 15;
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
      (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).priority = 'high';
      (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).networkPriority = 'high';
      void sender.setParameters(params).catch(() => undefined);
    } catch {
      // ignore unsupported parameters
    }
  }

  private tuneVideoSenderQuality(sender: RTCRtpSender): void {
    try {
      const p = sender.getParameters();
      if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
      p.encodings[0].maxBitrate = 2_200_000;
      p.degradationPreference = 'maintain-framerate';
      void sender.setParameters(p).catch(() => undefined);
    } catch {
      // ignore unsupported
    }
  }

  private createPeer(otherUserId: string): void {
    if (this.peers.has(otherUserId)) return;
    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceCandidatePoolSize: 6,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    const ctx: PeerCtx = {
      pc,
      polite: this.userId < otherUserId,
      makingOffer: false,
      ignoreOffer: false,
      needsNegotiation: false,
      restarted: false,
      disconnectTimer: null,
      createdAt: Date.now(),
      micSender: null,
      mediaAudioSender: null,
    };
    this.peers.set(otherUserId, ctx);

    // Only authorized speakers/hosts initiate an outgoing mic transceiver.
    if (this.role !== 'listener') {
      const tracks = this.localStream?.getAudioTracks() || [];
      if (tracks.length > 0 && this.localStream) {
        tracks.forEach((track) => {
          const sender = pc.addTrack(track, this.localStream!);
          ctx.micSender = sender;
          this.tuneAudioSenderBitrate(sender, 64_000);
        });
      } else {
        const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
        ctx.micSender = tr.sender;
      }
    }

    // Attach active board video / presentation audio track if currently presenting
    if ((this.role === 'host' || this.screenShareApproved) && this.mediaAudioTrack && this.mediaAudioStream) {
      const sender = pc.addTrack(this.mediaAudioTrack, this.mediaAudioStream);
      ctx.mediaAudioSender = sender;
      this.tuneAudioSenderBitrate(sender, 128_000);
    }

    // Attach active screen share track if this client is authorized & sharing
    if ((this.role === 'host' || this.screenShareApproved) && this.screenStream) {
      const vTrack = this.screenStream.getVideoTracks()[0];
      if (vTrack) {
        const sender = pc.addTrack(vTrack, this.screenStream);
        this.tuneVideoSenderQuality(sender);
      }
    }

    pc.ontrack = (event) => {
      const track = event.track;
      const incomingStreamId = event.streams[0]?.id || '';
      if (incomingStreamId) {
        this.trackStreamIdMap.set(track.id, incomingStreamId);
      }
      this.configureLowLatencyReceiver(event.receiver, track.kind);
      if (track.kind === 'video') {
        const vStream = new MediaStream([track]);
        this.remoteScreenStreams.set(otherUserId, vStream);
        this.handlers.onPeerScreenStream?.(otherUserId, vStream);
        track.onended = () => {
          if (this.remoteScreenStreams.get(otherUserId) === vStream) {
            this.remoteScreenStreams.delete(otherUserId);
            this.handlers.onPeerScreenStream?.(otherUserId, null);
          }
        };
        track.onmute = () => {
          // keep fallback frames visible when muted/stopped
        };
        track.onunmute = () => {
          this.handlers.onPeerScreenStream?.(otherUserId, vStream);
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
        this.wsSend({ type: 'signal', to: otherUserId, data: { kind: 'ice', candidate: event.candidate.toJSON() } });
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
      this.reportRtcPeers();
      if (state === 'connected' || state === 'completed') {
        ctx.restarted = false;
        if (ctx.disconnectTimer !== null) {
          window.clearTimeout(ctx.disconnectTimer);
          ctx.disconnectTimer = null;
        }
      } else if (state === 'disconnected') {
        if (ctx.disconnectTimer === null) {
          ctx.disconnectTimer = window.setTimeout(() => {
            ctx.disconnectTimer = null;
            if (pc.iceConnectionState === 'disconnected') {
              try {
                pc.restartIce();
              } catch {
                // ignore
              }
            }
          }, 1200);
        }
      } else if (state === 'failed') {
        if (!ctx.restarted) {
          ctx.restarted = true;
          try {
            pc.restartIce();
          } catch {
            // older engines
          }
        }
      } else if (state === 'closed') {
        this.handlers.onPeerGone?.(otherUserId);
      }
    };

    pc.onconnectionstatechange = () => {
      this.reportRtcPeers();
      if (pc.connectionState === 'failed' && !ctx.restarted) {
        ctx.restarted = true;
        try {
          pc.restartIce();
        } catch {
          // recreate on next cycle
        }
      }
    };
  }

  private syncReceiverStreams(otherUserId: string, pc: RTCPeerConnection): void {
    const audioReceivers = pc
      .getReceivers()
      .filter((r) => r.track && r.track.kind === 'audio' && r.track.readyState === 'live');
    const meta = this.peerMediaMeta.get(otherUserId);
    const peerInfo = this.participantsSnapshot.find((p) => p.userId === otherUserId);

    let voiceReceiver: RTCRtpReceiver | null = null;
    let mediaReceiver: RTCRtpReceiver | null = null;

    for (const r of audioReceivers) {
      const tr = r.track;
      const stId = this.trackStreamIdMap.get(tr.id) || '';
      const isTaggedMedia = Boolean(
        meta &&
          ((meta.streamId && stId === meta.streamId) || (meta.trackId && tr.id === meta.trackId))
      );
      if (isTaggedMedia) {
        mediaReceiver = r;
      } else if (!voiceReceiver) {
        voiceReceiver = r;
      } else if (!mediaReceiver) {
        mediaReceiver = r;
      }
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

    if (otherUserId === this.activeSharerUserId) {
      const videoReceivers = pc
        .getReceivers()
        .filter((r) => r.track && r.track.kind === 'video' && r.track.readyState === 'live');
      if (videoReceivers.length > 0) {
        const vTrack = videoReceivers[0].track;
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
  }

  private requestNegotiation(otherUserId: string, ctx: PeerCtx): void {
    const canPublishAny =
      this.role !== 'listener' ||
      Boolean((this.screenStream || this.mediaAudioTrack) && this.screenShareApproved);
    if (!canPublishAny) return;
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    void this.negotiate(otherUserId, ctx);
  }

  private async setLocalTunedDescription(pc: RTCPeerConnection, desc: RTCSessionDescriptionInit): Promise<string> {
    const tuned = desc.sdp ? tuneOpusSdp(desc.sdp) : desc.sdp;
    try {
      await pc.setLocalDescription({ type: desc.type, sdp: tuned });
    } catch {
      await pc.setLocalDescription(desc);
    }
    return pc.localDescription?.sdp || tuned || desc.sdp || '';
  }

  private async negotiate(otherUserId: string, ctx: PeerCtx): Promise<void> {
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    try {
      ctx.makingOffer = true;
      const offer = await ctx.pc.createOffer();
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
    this.peers.delete(userId);
    this.remoteStreams.delete(userId);
    this.remoteMediaAudioStreams.delete(userId);
    this.remoteScreenStreams.delete(userId);
    this.peerMediaMeta.delete(userId);
    this.peerMediaElementPlaying.delete(userId);
    this.prevMediaRtpStats.delete(userId);
    this.rtcVerifiedMediaPeers.delete(userId);
    this.pcmNextTime.delete(userId);
    this.mediaPcmNextTime.delete(userId);
    this.attachFallbackMediaOutput(userId, null);
    this.handlers.onPeerMediaAudio?.(userId, null);
    this.handlers.onPeerScreenStream?.(userId, null);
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
        await pc.setRemoteDescription({ type: 'offer', sdp: tuneOpusSdp(data.sdp) });
        if (this.role !== 'listener' && this.localStream && this.micEnabled) {
          const track = this.localStream.getAudioTracks()[0];
          const tr =
            (ctx.micSender ? pc.getTransceivers().find((t) => t.sender === ctx.micSender) : undefined) ||
            pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio' && t.sender !== ctx.mediaAudioSender);
          if (tr && track) {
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
        if ((this.role === 'host' || this.screenShareApproved) && this.mediaAudioTrack && ctx.mediaAudioSender) {
          const mTr = pc.getTransceivers().find((t) => t.sender === ctx.mediaAudioSender);
          if (mTr) {
            if (mTr.direction !== 'sendrecv' && mTr.direction !== 'sendonly') {
              mTr.direction = 'sendonly';
            }
            if (mTr.sender.track !== this.mediaAudioTrack) {
              await mTr.sender.replaceTrack(this.mediaAudioTrack).catch(() => undefined);
            }
            this.tuneAudioSenderBitrate(mTr.sender, 128_000);
          }
        }
        if ((this.role === 'host' || this.screenShareApproved) && this.screenStream) {
          const vTrack = this.screenStream.getVideoTracks()[0];
          const vTr =
            pc.getTransceivers().find((t) => t.sender.track?.kind === 'video') ||
            pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video');
          if (vTr && vTrack) {
            if (vTr.direction !== 'sendrecv' && vTr.direction !== 'sendonly') {
              vTr.direction = 'sendonly';
            }
            await vTr.sender.replaceTrack(vTrack).catch(() => undefined);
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
        await pc.setRemoteDescription({ type: 'answer', sdp: tuneOpusSdp(data.sdp) });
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
          this.tuneAudioSenderBitrate(transceiver.sender);
          if (prevDir === 'recvonly' || prevDir === 'inactive') {
            this.requestNegotiation(otherUserId, ctx);
          }
        } else {
          const sender = pc.addTrack(track, this.localStream);
          ctx.micSender = sender;
          this.tuneAudioSenderBitrate(sender);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
  }

  private async publishScreenTrack(track: MediaStreamTrack, stream: MediaStream): Promise<void> {
    if (this.role !== 'host' && !this.screenShareApproved) return;
    for (const [otherUserId, ctx] of this.peers) {
      try {
        const pc = ctx.pc;
        const tr =
          pc.getTransceivers().find((t) => t.sender.track?.kind === 'video') ||
          pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video');
        if (tr) {
          if (tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
            tr.direction = 'sendonly';
          }
          await tr.sender.replaceTrack(track);
          this.tuneVideoSenderQuality(tr.sender);
          // Always renegotiate reused video transceivers so share #2+ refreshes remote decoders reliably
          this.requestNegotiation(otherUserId, ctx);
        } else {
          const sender = pc.addTrack(track, stream);
          this.tuneVideoSenderQuality(sender);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
  }

  private async publishMediaAudioTrack(track: MediaStreamTrack, stream: MediaStream): Promise<void> {
    if (this.role !== 'host' && !this.screenShareApproved) return;
    for (const [otherUserId, ctx] of this.peers) {
      try {
        if (ctx.mediaAudioSender) {
          const tr = ctx.pc.getTransceivers().find((t) => t.sender === ctx.mediaAudioSender);
          if (tr && tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
            tr.direction = 'sendonly';
          }
          await ctx.mediaAudioSender.replaceTrack(track);
          this.tuneAudioSenderBitrate(ctx.mediaAudioSender, 128_000);
          // Always renegotiate reused media transceiver so board video audio unmutes promptly
          this.requestNegotiation(otherUserId, ctx);
        } else {
          const sender = ctx.pc.addTrack(track, stream);
          ctx.mediaAudioSender = sender;
          this.tuneAudioSenderBitrate(sender, 128_000);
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
          if (t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video') {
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
    for (const [, ctx] of this.peers) {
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
    if (this.localStream) {
      this.localStream.getTracks().forEach((tr) => tr.stop());
      this.localStream = null;
    }
    this.wsSend({ type: 'mute_self', muted: true });
  }
}
