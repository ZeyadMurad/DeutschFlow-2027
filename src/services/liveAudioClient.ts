// DeutschFlow Live Community — audio session engine (§2 audio foundation).
//
// Audio-only WebRTC mesh: every speaker publishes one microphone track to
// every other participant; listeners join receive-only and publish nothing
// until the host promotes them (§4 room experience). Signaling runs over a
// single WebSocket to the DeutschFlow server (same origin) and is admitted
// ONLY with the short-lived room-bound join token the server minted.
//
// v2 (owner report: "الصوت غير مسموع من الطرفين"):
// • TURN relay added — mobile carrier networks are symmetric NATs; STUN-only
//   mesh cannot traverse them, so ICE silently failed. Public OpenRelay TURN
//   (UDP 80 / TCP 443) is embedded with an env-overridable URL list.
// • Perfect negotiation (polite/impolite by userId order) replaces the one-way
//   offer rule, so listener→speaker promotions renegotiate reliably in both
//   directions, including double-mic glare.
// • Mic enable flips the audio transceiver to sendrecv BEFORE replaceTrack —
//   a recvonly transceiver never transmits, even with a track attached.
// • ICE failures restart the connection once; a dead peer is recreated on the
//   next presence cycle.
// • Local voice activity via AudioContext analyser (speaking ring animation).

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
  live: boolean;
}

export interface LiveAudioHandlers {
  onJoined?: (state: { you: { userId: string; role: 'host' | 'speaker' | 'listener' }; participants: LivePeerInfo[]; queue: Array<{ id: number; userId: string; name: string; note?: string }> }) => void;
  onPresence?: (participants: LivePeerInfo[]) => void;
  onChat?: (msg: { from: string; name: string; text: string; at: string }) => void;
  onQueue?: (items: Array<{ id: number; userId: string; name: string; note?: string }>) => void;
  onQueueUpdate?: (info: { by: string; name: string }) => void;
  onRoleChange?: (userId: string, role: 'host' | 'speaker' | 'listener') => void;
  onMicState?: (userId: string, muted: boolean) => void;
  onMuteRequest?: (byName: string) => void;
  onRemoved?: (reason: string) => void;
  onRoomEnded?: (reason: string) => void;
  onHandRaised?: (userId: string, name: string, note?: string) => void;
  onError?: (message: string) => void;
  onPeerAudio?: (userId: string, stream: MediaStream) => void;
  onPeerGone?: (userId: string) => void;
  onPeerFailed?: (userId: string) => void;
  onConnectionState?: (state: LiveAudioConnectionState) => void;
  onLiveInvitation?: (info: { invitationId: string; from: string; senderId: string }) => void;
  onLiveInvitationResult?: (info: { result: string; roomId?: string }) => void;
  onLiveClassSession?: (info: { roomId: string; title: string }) => void;
}

// Public OpenRelay TURN (metered.ca free relay) — covers symmetric-NAT mobile
// networks. Override with LIVE_TURN_URLS at build time when a private TURN
// (coturn / Cloudflare) is configured; empty TURN list degrades to STUN only.
const TURN_URLS_RAW: string =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_URLS) ||
  'turn:openrelay.metered.ca:80|turn:openrelay.metered.ca:80?transport=tcp|turn:openrelay.metered.ca:443|turn:openrelay.metered.ca:443?transport=tcp';
const TURN_USER = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_USER) || 'openrelayproject';
const TURN_CRED = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_CRED) || 'openrelayproject';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: TURN_URLS_RAW.split('|').filter(Boolean), username: TURN_USER, credentialTurnPassword: undefined, credential: TURN_CRED } as RTCIceServer,
];

function wsUrl(wsPath: string): string {
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return `${proto}${window.location.host}${wsPath}`;
}

interface PeerCtx {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  restarted: boolean;
}

export class LiveAudioSession {
  private ws: WebSocket | null = null;
  private handlers: LiveAudioHandlers = {};
  private peers = new Map<string, PeerCtx>();
  private remoteStreams = new Map<string, MediaStream>();
  private localStream: MediaStream | null = null;
  private micEnabled = false;
  private roomId = '';
  private userId = '';
  private role: 'host' | 'speaker' | 'listener' = 'listener';
  private pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private pingTimer: number | null = null;
  private closedByUser = false;
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;

  constructor(handlers: LiveAudioHandlers) {
    this.handlers = handlers;
  }

  get currentRole(): 'host' | 'speaker' | 'listener' {
    return this.role;
  }

  get isMicEnabled(): boolean {
    return this.micEnabled;
  }

  /** My admitted userId (known once the server answers the join). */
  get myId(): string {
    return this.userId;
  }

  /** The (possibly not-yet-arrived) remote audio stream of one participant. */
  getRemoteStream(userId: string): MediaStream | null {
    return this.remoteStreams.get(userId) || null;
  }

  get connectionState(): LiveAudioConnectionState {
    if (!this.ws) return 'idle';
    if (this.ws.readyState === WebSocket.OPEN) return 'connected';
    if (this.closedByUser) return 'closed';
    return this.ws.readyState === WebSocket.CONNECTING ? 'connecting' : 'reconnecting';
  }

  /** Local voice level (0..1) for the speaking-ring animation. */
  localLevel(): number {
    if (!this.localAnalyser || !this.micEnabled) return 0;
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
    this.setConnectionState(params.wsPath ? 'connecting' : 'idle');
    try {
      this.ws = new WebSocket(wsUrl(params.wsPath));
    } catch {
      this.handlers.onError?.('تعذر فتح قناة الإشارات — تحقق من الشبكة.');
      this.setConnectionState('failed');
      return;
    }
    this.ws.onopen = () => {
      this.wsSend({ type: 'join', token: params.joinToken });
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
      // Unauthenticated refusal closes with 1008 — no point reconnecting.
      if (event.code === 1008) {
        this.handlers.onError?.('رمز الغرفة غير صالح أو انتهت صلاحيته.');
        this.setConnectionState('failed');
        return;
      }
      this.setConnectionState('reconnecting');
    };
    this.ws.onerror = () => {
      // close handler decides the next state
    };
  }

  /** Request (or re-request) the microphone and publish it to all peers. */
  async enableMic(): Promise<{ ok: boolean; reason?: string }> {
    try {
      if (!this.localStream) {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
      }
      this.micEnabled = true;
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
      this.startAnalyser();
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

  /** Called when the REST layer changes MY role (e.g. promoted to speaker). */
  applyRoleChange(role: 'host' | 'speaker' | 'listener'): void {
    this.role = role;
    if (role === 'listener' && this.micEnabled) {
      this.disableMic();
    }
  }

  leave(): void {
    this.closedByUser = true;
    this.wsSend({ type: 'leave' });
    this.teardown();
    this.setConnectionState('closed');
  }

  /** Hard teardown without a goodbye (room ended / removed / unmount). */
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
    this.peers.forEach((ctx) => {
      try {
        ctx.pc.close();
      } catch {
        // already closed
      }
    });
    this.peers.clear();
    this.remoteStreams.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.micEnabled = false;
    try {
      this.audioCtx?.close();
    } catch {
      // already closed
    }
    this.audioCtx = null;
    this.localAnalyser = null;
    if (this.ws) {
      try {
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
        // socket closing — reconnection handles it
      }
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.wsSend({ type: 'ping' });
    }, 15_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startAnalyser(): void {
    try {
      if (!this.localStream) return;
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') void this.audioCtx.resume().catch(() => undefined);
      if (!this.localAnalyser) {
        const src = this.audioCtx.createMediaStreamSource(this.localStream);
        this.localAnalyser = this.audioCtx.createAnalyser();
        this.localAnalyser.fftSize = 512;
        src.connect(this.localAnalyser);
      }
    } catch {
      // analyser is cosmetic — audio itself must not depend on it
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
        const you = msg.you as { userId: string; role: 'host' | 'speaker' | 'listener' };
        this.userId = you.userId;
        this.role = you.role;
        const participants = (msg.participants || []) as LivePeerInfo[];
        const queue = (msg.queue || []) as Array<{ id: number; userId: string; name: string; note?: string }>;
        this.setConnectionState('connected');
        this.startPing();
        this.handlers.onJoined?.({ you, participants, queue });
        void this.syncPeers(participants);
        break;
      }
      case 'presence': {
        const participants = (msg.participants || []) as LivePeerInfo[];
        this.handlers.onPresence?.(participants);
        void this.syncPeers(participants);
        break;
      }
      case 'signal': {
        void this.handleSignal(String(msg.from || ''), msg.data as Record<string, unknown>);
        break;
      }
      case 'chat': {
        this.handlers.onChat?.(msg as unknown as { from: string; name: string; text: string; at: string });
        break;
      }
      case 'queue': {
        this.handlers.onQueue?.((msg.items || []) as Array<{ id: number; userId: string; name: string; note?: string }>);
        break;
      }
      case 'queue_update': {
        this.handlers.onQueueUpdate?.({ by: String(msg.by || ''), name: String(msg.name || '') });
        break;
      }
      case 'hand_raised': {
        this.handlers.onHandRaised?.(String(msg.userId || ''), String(msg.name || ''), msg.note ? String(msg.note) : undefined);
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
        this.handlers.onRemoved?.(String(msg.reason || 'removed'));
        this.teardown();
        this.setConnectionState('closed');
        break;
      }
      case 'room_ended': {
        this.handlers.onRoomEnded?.(String(msg.reason || 'ended'));
        this.teardown();
        this.setConnectionState('closed');
        break;
      }
      case 'error': {
        this.handlers.onError?.(String(msg.message || 'خطأ غير متوقع.'));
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
      default:
        break;
    }
  }

  // ------------------------------------------------------------------
  // WebRTC mesh — perfect negotiation
  // ------------------------------------------------------------------

  private async syncPeers(participants: LivePeerInfo[]): Promise<void> {
    const others = participants.filter((p) => p.userId && p.userId !== this.userId);
    const wanted = new Set(others.map((p) => p.userId));
    // Drop peers that left the room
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
      // Perfect negotiation roles: the lexicographically greater userId is
      // impolite (never rolls back); the polite side yields on offer glare.
      polite: this.userId < otherUserId,
      makingOffer: false,
      ignoreOffer: false,
      restarted: false,
    };
    this.peers.set(otherUserId, ctx);
    // Audio direction: publish my mic only when it is enabled; otherwise the
    // connection is receive-only (listener experience, §4).
    if (this.localStream && this.micEnabled) {
      this.localStream.getAudioTracks().forEach((track) => pc.addTrack(track, this.localStream!));
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }
    pc.ontrack = (event) => {
      const stream = event.streams[0] || new MediaStream([event.track]);
      this.remoteStreams.set(otherUserId, stream);
      this.handlers.onPeerAudio?.(otherUserId, stream);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.wsSend({ type: 'signal', to: otherUserId, data: { kind: 'ice', candidate: event.candidate.toJSON() } });
      }
    };
    pc.onnegotiationneeded = () => {
      void this.negotiate(otherUserId, ctx);
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        // One automatic ICE restart; a persistent failure surfaces to the UI.
        if (!ctx.restarted) {
          ctx.restarted = true;
          try {
            pc.restartIce();
          } catch {
            // older engines — recreate on next presence cycle
          }
        } else {
          this.handlers.onPeerFailed?.(otherUserId);
        }
      }
      if (pc.iceConnectionState === 'closed') {
        this.handlers.onPeerGone?.(otherUserId);
      }
    };
    pc.onconnectionstatechange = () => {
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

  private async negotiate(otherUserId: string, ctx: PeerCtx): Promise<void> {
    try {
      ctx.makingOffer = true;
      await ctx.pc.setLocalDescription();
      this.wsSend({ type: 'signal', to: otherUserId, data: { kind: 'offer', sdp: ctx.pc.localDescription?.sdp } });
    } catch {
      this.handlers.onPeerFailed?.(otherUserId);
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
    this.handlers.onPeerGone?.(userId);
  }

  private async handleSignal(from: string, data: Record<string, unknown> | null): Promise<void> {
    if (!from || !data) return;
    let ctx = this.peers.get(from);
    if (!ctx) {
      // The other side offered before presence reached us — open the peer.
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
          // Yield: roll back my in-flight offer, then accept theirs.
          await pc.setLocalDescription({ type: 'rollback' } as RTCLocalSessionDescriptionInit).catch(() => undefined);
        }
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.wsSend({ type: 'signal', to: from, data: { kind: 'answer', sdp: pc.localDescription?.sdp } });
        const queued = this.pendingCandidates.get(from) || [];
        for (const c of queued) {
          await pc.addIceCandidate(c).catch(() => undefined);
        }
        this.pendingCandidates.delete(from);
      } else if (data.kind === 'answer' && typeof data.sdp === 'string') {
        if (pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        const queued = this.pendingCandidates.get(from) || [];
        for (const c of queued) {
          await pc.addIceCandidate(c).catch(() => undefined);
        }
        this.pendingCandidates.delete(from);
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
      // negotiation races resolve via perfect-negotiation rules / next cycle
    }
  }

  /** After the mic turns on, flip every audio transceiver to sendrecv and
   *  attach the track. Direction change fires onnegotiationneeded — perfect
   *  negotiation carries the new offer to each peer (the v1 recvonly bug:
   *  replaceTrack on a recvonly transceiver NEVER transmitted). */
  private async publishLocalTracks(): Promise<void> {
    const track = this.localStream?.getAudioTracks()[0];
    if (!track || !this.localStream) return;
    for (const [otherUserId, ctx] of this.peers) {
      try {
        const pc = ctx.pc;
        const transceiver = pc.getTransceivers().find((t) => t.sender.track === track)
          || pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
        if (transceiver) {
          if (transceiver.direction !== 'sendrecv' && transceiver.direction !== 'sendonly') {
            transceiver.direction = 'sendrecv';
          }
          await transceiver.sender.replaceTrack(track);
        } else {
          pc.addTrack(track, this.localStream);
        }
        void otherUserId;
      } catch {
        // renegotiation races resolve via perfect negotiation
      }
    }
  }
}
