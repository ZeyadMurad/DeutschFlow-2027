// DeutschFlow Live Community — audio session engine (§2 audio foundation).
//
// Audio-only WebRTC mesh: every authorized speaker/host publishes one microphone
// track to other participants; listeners join strictly receive-only and cannot
// capture or publish audio until promoted server-side with a refreshed join token.
// Signaling runs over WebSocket (/ws/live) admitted ONLY with the short-lived
// HMAC-signed room join token minted by /api/live/rooms/:id/join or refreshed
// on role/moderator promotion.

import type { LiveRoom, SharedVocabItem } from './liveCommunityApi';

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
  onConnectionState?: (state: LiveAudioConnectionState) => void;
  onLiveInvitation?: (info: { invitationId: string; from: string; senderId: string }) => void;
  onLiveInvitationResult?: (info: { result: string; roomId?: string }) => void;
  onLiveClassSession?: (info: { roomId: string; title: string }) => void;
}

// Public OpenRelay TURN (metered.ca free relay) — covers symmetric-NAT mobile
// networks. Override with VITE_TURN_URLS at build time when a private TURN
// (coturn / Cloudflare) is configured.
const TURN_URLS_RAW: string =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_URLS) ||
  'turn:openrelay.metered.ca:80|turn:openrelay.metered.ca:80?transport=tcp|turn:openrelay.metered.ca:443|turn:openrelay.metered.ca:443?transport=tcp';
const TURN_USER = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_USER) || 'openrelayproject';
const TURN_CRED = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env?.VITE_TURN_CRED) || 'openrelayproject';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: TURN_URLS_RAW.split('|').filter(Boolean), username: TURN_USER, credential: TURN_CRED } as RTCIceServer,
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
  private isModerator = false;
  private currentJoinToken = '';
  private currentWsPath = '';
  private pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private closedByUser = false;
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;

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

  get connectionState(): LiveAudioConnectionState {
    if (!this.ws) return 'idle';
    if (this.ws.readyState === WebSocket.OPEN) return 'connected';
    if (this.closedByUser) return 'closed';
    return this.ws.readyState === WebSocket.CONNECTING ? 'connecting' : 'reconnecting';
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
      // 1008 = explicit authorization/room termination — do not spin reconnects
      if (event.code === 1008) {
        this.handlers.onError?.('رمز الغرفة غير صالح أو انتهت صلاحيته.');
        this.setConnectionState('failed');
        return;
      }
      this.setConnectionState('reconnecting');
      this.scheduleAutoReconnect();
    };
    this.ws.onerror = () => {
      // close handler manages state transitions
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
      if (!this.localStream) {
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
        const you = msg.you as { userId: string; role: 'host' | 'speaker' | 'listener'; isModerator?: boolean };
        this.userId = you.userId;
        this.role = you.role;
        this.isModerator = you.role === 'host' || Boolean(you.isModerator);
        this.reconnectAttempts = 0;
        const participants = (msg.participants || []) as LivePeerInfo[];
        const queue = (msg.queue || []) as SpeakingQueueItem[];
        const recentChat = (msg.recentChat || []) as RoomChatPayload[];
        this.setConnectionState('connected');
        this.startPing();
        this.handlers.onJoined?.({ you, participants, queue, recentChat });
        void this.syncPeers(participants);
        break;
      }
      case 'token_refresh': {
        const nextToken = typeof msg.joinToken === 'string' ? msg.joinToken : '';
        const role = (String(msg.role || this.role) as 'host' | 'speaker' | 'listener');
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
        this.handlers.onPresence?.(participants);
        void this.syncPeers(participants);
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
      restarted: false,
    };
    this.peers.set(otherUserId, ctx);
    if (this.role !== 'listener' && this.localStream && this.micEnabled) {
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
        if (!ctx.restarted) {
          ctx.restarted = true;
          try {
            pc.restartIce();
          } catch {
            // older engines — recreate on next cycle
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
      // negotiation races resolve via perfect negotiation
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
          pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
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

  /** Revoke all outgoing audio tracks & switch transceivers back to recvonly on demotion. */
  private async unpublishLocalTracks(): Promise<void> {
    this.micEnabled = false;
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
