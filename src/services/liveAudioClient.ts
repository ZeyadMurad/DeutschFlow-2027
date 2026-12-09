// DeutschFlow Live Community — dual-layer real-time audio engine.
//
// Primary transport: Audio-only WebRTC mesh (low-latency Opus P2P).
// Automatic fallback: Authenticated server-relayed 16kHz G.711 u-law audio
// frames over /ws/live ONLY for peer pairs whose WebRTC ICE cannot traverse
// strict symmetric carrier NATs / firewalls (zero echo when P2P connects).
//
// Security invariant: listeners join strictly receive-only, cannot capture or
// publish microphone audio via either WebRTC SDP or WS audio relay, and only
// gain publishing privileges after backend role promotion + token refresh.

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

export interface LiveAudioHandlers {
  onJoined?: (state: {
    you: { userId: string; role: 'host' | 'speaker' | 'listener'; isModerator?: boolean };
    participants: LivePeerInfo[];
    queue: SpeakingQueueItem[];
    recentChat?: RoomChatPayload[];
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
}

// Optional private TURN servers configured via Vite build-time env vars.
// Legacy dead openrelay.metered.ca is NOT included so ICE never stalls on dead relays;
// symmetric NAT peers automatically fall back to authenticated /ws/live audio relay.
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

// ---------------------------------------------------------------------------
// G.711 u-law codec (16kHz 8-bit) for zero-dependency WS audio fallback
// ---------------------------------------------------------------------------

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function linearToMulaw(sampleFloat: number): number {
  let pcm = Math.max(-1, Math.min(1, sampleFloat)) * 32767;
  let sign = 0;
  if (pcm < 0) {
    sign = 0x80;
    pcm = -pcm;
  }
  if (pcm > MULAW_CLIP) pcm = MULAW_CLIP;
  pcm += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find highest bit
  }
  const mantissa = (Math.floor(pcm) >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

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

interface PeerCtx {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  needsNegotiation: boolean;
  restarted: boolean;
  createdAt: number;
}

const TARGET_RELAY_SR = 16000;
const RELAY_FRAME_SAMPLES = 1280; // 80ms @ 16kHz

export class LiveAudioSession {
  private ws: WebSocket | null = null;
  private handlers: LiveAudioHandlers = {};
  private peers = new Map<string, PeerCtx>();
  private remoteStreams = new Map<string, MediaStream>();
  private participantsSnapshot: LivePeerInfo[] = [];
  private localStream: MediaStream | null = null;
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

  // Capture / analyser AudioContext (mic meter + WS PCM fallback encoder)
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private captureGain: GainNode | null = null;
  private captureSource: MediaStreamAudioSourceNode | null = null;
  private relayNeeded = true;
  private pcmDownBuf: number[] = [];
  private pcmFracPos = 0;
  private pcmPrevSample = 0;
  private pcmHangover = 0;

  // Playback AudioContext (WS PCM jitter-buffered playback + remote autoplay unlock)
  private playbackCtx: AudioContext | null = null;
  private pcmNextTime = new Map<string, number>();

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

  get myId(): string {
    return this.userId;
  }

  getRemoteStream(userId: string): MediaStream | null {
    return this.remoteStreams.get(userId) || null;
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
      if (!Ctx) return false;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new Ctx();
      }
      if (this.playbackCtx.state === 'suspended') {
        await this.playbackCtx.resume();
      }
      const running = this.playbackCtx.state === 'running';
      if (running) this.handlers.onPlaybackBlocked?.(false);
      return running;
    } catch {
      return false;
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
    if (this.reconnectAttempts >= 6) {
      this.setConnectionState('failed');
      return;
    }
    const delay = Math.min(8000, 900 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByUser) {
        this.openSocket();
      }
    }, delay);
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
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
      }
      const roleAfterPrompt: string = this.role;
      if (roleAfterPrompt === 'listener') {
        await this.unpublishLocalTracks();
        return { ok: false, reason: 'unauthorized' };
      }
      this.micEnabled = true;
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
      this.startAnalyserAndRelayCapture();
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

  /** Apply role transition locally and revoke publishing hardware/tracks when demoted to listener. */
  applyRoleChange(role: 'host' | 'speaker' | 'listener'): void {
    this.role = role;
    if (role === 'host') this.isModerator = true;
    if (role === 'listener') {
      void this.unpublishLocalTracks();
    }
  }

  leave(): void {
    this.closedByUser = true;
    this.wsSend({ type: 'leave' });
    this.teardown();
    this.setConnectionState('closed');
  }

  destroy(): void {
    this.closedByUser = true;
    this.teardown();
    this.setConnectionState('closed');
  }

  // ------------------------------------------------------------------
  // internals
  // ------------------------------------------------------------------

  private teardown(): void {
    this.stopPing();
    if (this.relayWatchdog !== null) {
      window.clearInterval(this.relayWatchdog);
      this.relayWatchdog = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.peers.forEach((ctx) => {
      try {
        ctx.pc.close();
      } catch {
        // already closed
      }
    });
    this.peers.clear();
    this.remoteStreams.clear();
    this.pcmNextTime.clear();
    try {
      this.captureNode?.disconnect();
      this.captureGain?.disconnect();
      this.captureSource?.disconnect();
    } catch {
      // ignore
    }
    this.captureNode = null;
    this.captureGain = null;
    this.captureSource = null;
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.micEnabled = false;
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
    this.localAnalyser = null;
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
        this.reportRtcPeers();
      }, 3000);
    }
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startAnalyserAndRelayCapture(): void {
    try {
      if (!this.localStream) return;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }

      if (!this.captureSource) {
        this.captureSource = this.audioCtx.createMediaStreamSource(this.localStream);
      }
      if (!this.localAnalyser) {
        this.localAnalyser = this.audioCtx.createAnalyser();
        this.localAnalyser.fftSize = 512;
        this.captureSource.connect(this.localAnalyser);
      }
      if (!this.captureNode && typeof this.audioCtx.createScriptProcessor === 'function') {
        const proc = this.audioCtx.createScriptProcessor(2048, 1, 1);
        const silenceGain = this.audioCtx.createGain();
        silenceGain.gain.value = 0; // Never loop own voice back to local speakers!
        const inSr = this.audioCtx.sampleRate || 48000;
        const step = inSr / TARGET_RELAY_SR;

        proc.onaudioprocess = (ev) => {
          if (this.role === 'listener' || !this.micEnabled || !this.relayNeeded) {
            this.pcmDownBuf = [];
            return;
          }
          // Skip if WS isn't open
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          const input = ev.inputBuffer.getChannelData(0);
          const len = input.length;
          if (len === 0) return;

          // Linearly resample inSr -> 16000 Hz
          let pos = this.pcmFracPos;
          while (pos < len) {
            const idx = Math.floor(pos);
            const frac = pos - idx;
            const s0 = idx === 0 ? this.pcmPrevSample : input[idx - 1];
            const s1 = input[idx];
            this.pcmDownBuf.push(s0 + (s1 - s0) * frac);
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
            if (peak > 0.004) {
              this.pcmHangover = 5; // 400ms speech tail hangover
            } else if (this.pcmHangover > 0) {
              this.pcmHangover -= 1;
            } else {
              continue; // Silence gate
            }
            const mulaw = new Uint8Array(RELAY_FRAME_SAMPLES);
            for (let i = 0; i < RELAY_FRAME_SAMPLES; i++) {
              mulaw[i] = linearToMulaw(frame[i]);
            }
            this.wsSend({ type: 'audio_pcm', sr: TARGET_RELAY_SR, d: bytesToBase64(mulaw) });
          }
        };

        this.captureSource.connect(proc);
        proc.connect(silenceGain);
        silenceGain.connect(this.audioCtx.destination);
        this.captureNode = proc;
        this.captureGain = silenceGain;
      }
    } catch {
      // Fallback safely if AudioContext capture fails; WebRTC P2P still operates independently
    }
  }

  private handleAudioPcm(from: string, sr: number, d: string): void {
    if (!from || from === this.userId || !d) return;
    // Never play WS relay audio if direct WebRTC P2P audio from this speaker is already connected
    const ctx = this.peers.get(from);
    if (ctx && (ctx.pc.iceConnectionState === 'connected' || ctx.pc.iceConnectionState === 'completed')) {
      return;
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new Ctx();
      }
      if (this.playbackCtx.state === 'suspended') {
        void this.playbackCtx
          .resume()
          .then(() => {
            this.handlers.onPlaybackBlocked?.(this.playbackCtx?.state !== 'running');
          })
          .catch(() => {
            this.handlers.onPlaybackBlocked?.(true);
          });
        return;
      }

      const bytes = base64ToBytes(d);
      if (bytes.length === 0) return;
      const buf = this.playbackCtx.createBuffer(1, bytes.length, sr || TARGET_RELAY_SR);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bytes.length; i++) {
        ch[i] = MULAW_DECODE[bytes[i]];
      }
      const src = this.playbackCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.playbackCtx.destination);

      const now = this.playbackCtx.currentTime;
      let nextAt = this.pcmNextTime.get(from) || 0;
      if (nextAt < now + 0.01) {
        nextAt = now + 0.06; // 60ms jitter cushion
      } else if (nextAt > now + 0.45) {
        nextAt = now + 0.06; // prevent latency drift
      }
      src.start(nextAt);
      this.pcmNextTime.set(from, nextAt + buf.duration);
    } catch {
      // ignore corrupted frame
    }
  }

  private recomputeLocalRelayFlag(): void {
    const others = this.participantsSnapshot.filter((p) => p.userId && p.userId !== this.userId);
    if (others.length === 0) {
      this.relayNeeded = false;
      return;
    }
    this.relayNeeded = others.some((p) => {
      const ctx = this.peers.get(p.userId);
      return !ctx || (ctx.pc.iceConnectionState !== 'connected' && ctx.pc.iceConnectionState !== 'completed');
    });
  }

  private reportRtcPeers(): void {
    const connectedIds: string[] = [];
    for (const [peerId, ctx] of this.peers) {
      const ice = ctx.pc.iceConnectionState;
      const hasTrack =
        this.remoteStreams.has(peerId) ||
        ctx.pc.getReceivers().some((r) => r.track?.kind === 'audio' && r.track.readyState === 'live');
      if ((ice === 'connected' || ice === 'completed') && hasTrack) {
        connectedIds.push(peerId);
      }
    }
    this.wsSend({ type: 'rtc_peers', connectedIds });
    this.recomputeLocalRelayFlag();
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
        const you = msg.you as { userId: string; role: 'host' | 'speaker' | 'listener'; isModerator?: boolean };
        this.userId = you.userId;
        this.role = you.role;
        this.isModerator = you.role === 'host' || Boolean(you.isModerator);
        this.reconnectAttempts = 0;
        const participants = (msg.participants || []) as LivePeerInfo[];
        this.participantsSnapshot = participants;
        const queue = (msg.queue || []) as SpeakingQueueItem[];
        const recentChat = (msg.recentChat || []) as RoomChatPayload[];
        this.setConnectionState('connected');
        this.startPing();
        this.handlers.onJoined?.({ you, participants, queue, recentChat });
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
        break;
      }
      case 'audio_pcm': {
        this.handleAudioPcm(String(msg.from || ''), Number(msg.sr) || TARGET_RELAY_SR, String(msg.d || ''));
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
        this.closedByUser = true;
        this.handlers.onRemoved?.(String(msg.reason || 'removed'));
        this.teardown();
        this.setConnectionState('closed');
        break;
      }
      case 'room_ended': {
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
  // WebRTC mesh — collision-safe perfect negotiation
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

  private createPeer(otherUserId: string): void {
    if (this.peers.has(otherUserId)) return;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS, iceCandidatePoolSize: 4 });
    const ctx: PeerCtx = {
      pc,
      polite: this.userId < otherUserId,
      makingOffer: false,
      ignoreOffer: false,
      needsNegotiation: false,
      restarted: false,
      createdAt: Date.now(),
    };
    this.peers.set(otherUserId, ctx);

    // Only authorized speakers/hosts initiate an outgoing audio transceiver.
    // Listeners remain strictly passive receive-only until receiving a speaker offer.
    if (this.role !== 'listener') {
      const tracks = this.localStream?.getAudioTracks() || [];
      if (tracks.length > 0 && this.localStream) {
        tracks.forEach((track) => pc.addTrack(track, this.localStream!));
      } else {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      }
    }

    pc.ontrack = (event) => {
      const stream = event.streams[0] || new MediaStream([event.track]);
      this.remoteStreams.set(otherUserId, stream);
      this.handlers.onPeerAudio?.(otherUserId, stream);
      event.track.onunmute = () => {
        this.handlers.onPeerAudio?.(otherUserId, stream);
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
      this.reportRtcPeers();
      if (pc.iceConnectionState === 'failed') {
        if (!ctx.restarted) {
          ctx.restarted = true;
          try {
            pc.restartIce();
          } catch {
            // older engines
          }
        }
      }
      if (pc.iceConnectionState === 'closed') {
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
    if (audioReceivers.length === 0) return;
    const existing = this.remoteStreams.get(otherUserId);
    const track = audioReceivers[0].track;
    if (!existing || !existing.getAudioTracks().some((t) => t.id === track.id)) {
      const stream = new MediaStream([track]);
      this.remoteStreams.set(otherUserId, stream);
      this.handlers.onPeerAudio?.(otherUserId, stream);
    }
  }

  private requestNegotiation(otherUserId: string, ctx: PeerCtx): void {
    if (this.role === 'listener') return;
    if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
      ctx.needsNegotiation = true;
      return;
    }
    void this.negotiate(otherUserId, ctx);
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
      await ctx.pc.setLocalDescription(offer);
      this.wsSend({
        type: 'signal',
        to: otherUserId,
        data: { kind: 'offer', sdp: ctx.pc.localDescription?.sdp || offer.sdp },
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
      try {
        ctx.pc.close();
      } catch {
        // already closed
      }
    }
    this.peers.delete(userId);
    this.remoteStreams.delete(userId);
    this.pcmNextTime.delete(userId);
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
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        // Listeners always answer recvonly; speakers attach live mic track if already open
        if (this.role !== 'listener' && this.localStream && this.micEnabled) {
          const track = this.localStream.getAudioTracks()[0];
          const tr = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
          if (tr && track) {
            if (tr.direction !== 'sendrecv' && tr.direction !== 'sendonly') {
              tr.direction = 'sendrecv';
            }
            if (tr.sender.track !== track) {
              await tr.sender.replaceTrack(track).catch(() => undefined);
            }
          }
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.wsSend({
          type: 'signal',
          to: from,
          data: { kind: 'answer', sdp: pc.localDescription?.sdp || answer.sdp },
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
        await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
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
          pc.getTransceivers().find((t) => t.sender.track === track) ||
          pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
        if (transceiver) {
          const prevDir = transceiver.direction;
          if (transceiver.direction !== 'sendrecv' && transceiver.direction !== 'sendonly') {
            transceiver.direction = 'sendrecv';
          }
          await transceiver.sender.replaceTrack(track);
          if (prevDir === 'recvonly' || prevDir === 'inactive') {
            this.requestNegotiation(otherUserId, ctx);
          }
        } else {
          pc.addTrack(track, this.localStream);
          this.requestNegotiation(otherUserId, ctx);
        }
      } catch {
        ctx.needsNegotiation = true;
      }
    }
  }

  /** Revoke all outgoing audio tracks & switch transceivers back to recvonly on demotion. */
  private async unpublishLocalTracks(): Promise<void> {
    this.micEnabled = false;
    this.pcmHangover = 0;
    this.pcmDownBuf = [];
    for (const [, ctx] of this.peers) {
      try {
        for (const t of ctx.pc.getTransceivers()) {
          if (t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio') {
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
