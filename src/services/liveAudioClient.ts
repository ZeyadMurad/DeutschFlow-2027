// DeutschFlow Live Community — audio session engine (§2 audio foundation).
//
// Audio-only WebRTC mesh: every speaker publishes one microphone track to
// every other participant; listeners join receive-only and publish nothing
// until the host promotes them (§4 room experience). Signaling runs over a
// single WebSocket to the DeutschFlow server (same origin) and is admitted
// ONLY with the short-lived room-bound join token the server minted.
//
// Glare-free mesh: the participant with the lexicographically greater userId
// initiates the offer for each pair, so two peers never both offer at once.
// Reconnection: the socket drops → the engine reports 'reconnecting' and the
// screen re-joins through the REST endpoint (fresh token), rebuilding peers.
//
// Honest failure states (§8): permission denied, no microphone, peer ICE
// failure and socket loss are surfaced as explicit events — never faked.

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
  role: 'host' | 'speaker' | 'listener';
  live: boolean;
}

export interface LiveAudioHandlers {
  onJoined?: (state: { you: { userId: string; role: 'host' | 'speaker' | 'listener' }; participants: LivePeerInfo[]; queue: Array<{ id: number; userId: string; name: string }> }) => void;
  onPresence?: (participants: LivePeerInfo[]) => void;
  onChat?: (msg: { from: string; name: string; text: string; at: string }) => void;
  onQueue?: (items: Array<{ id: number; userId: string; name: string }>) => void;
  onQueueUpdate?: (info: { by: string; name: string }) => void;
  onRoleChange?: (userId: string, role: 'host' | 'speaker' | 'listener') => void;
  onMicState?: (userId: string, muted: boolean) => void;
  onMuteRequest?: (byName: string) => void;
  onRemoved?: (reason: string) => void;
  onRoomEnded?: (reason: string) => void;
  onHandRaised?: (userId: string, name: string) => void;
  onError?: (message: string) => void;
  onPeerAudio?: (userId: string, stream: MediaStream) => void;
  onPeerGone?: (userId: string) => void;
  onPeerFailed?: (userId: string) => void;
  onConnectionState?: (state: LiveAudioConnectionState) => void;
  onLiveInvitation?: (info: { invitationId: string; from: string; senderId: string }) => void;
  onLiveInvitationResult?: (info: { result: string; roomId?: string }) => void;
  onLiveClassSession?: (info: { roomId: string; title: string }) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function wsUrl(wsPath: string): string {
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return `${proto}${window.location.host}${wsPath}`;
}

export class LiveAudioSession {
  private ws: WebSocket | null = null;
  private handlers: LiveAudioHandlers = {};
  private peers = new Map<string, RTCPeerConnection>();
  private remoteStreams = new Map<string, MediaStream>();
  private localStream: MediaStream | null = null;
  private micEnabled = false;
  private roomId = '';
  private userId = '';
  private role: 'host' | 'speaker' | 'listener' = 'listener';
  private pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private pingTimer: number | null = null;
  private closedByUser = false;

  constructor(handlers: LiveAudioHandlers) {
    this.handlers = handlers;
  }

  get currentRole(): 'host' | 'speaker' | 'listener' {
    return this.role;
  }

  get isMicEnabled(): boolean {
    return this.micEnabled;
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

  raiseHand(): void {
    this.wsSend({ type: 'hand_raise' });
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
    this.peers.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // already closed
      }
    });
    this.peers.clear();
    this.remoteStreams.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.micEnabled = false;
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
        const queue = (msg.queue || []) as Array<{ id: number; userId: string; name: string }>;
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
        this.handlers.onQueue?.((msg.items || []) as Array<{ id: number; userId: string; name: string }>);
        break;
      }
      case 'queue_update': {
        this.handlers.onQueueUpdate?.({ by: String(msg.by || ''), name: String(msg.name || '') });
        break;
      }
      case 'hand_raised': {
        this.handlers.onHandRaised?.(String(msg.userId || ''), String(msg.name || ''));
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
  // WebRTC mesh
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
      await this.createPeer(peer.userId);
    }
  }

  private async createPeer(otherUserId: string): Promise<void> {
    if (this.peers.has(otherUserId)) return;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peers.set(otherUserId, pc);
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
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        this.handlers.onPeerFailed?.(otherUserId);
      }
      if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'closed') {
        this.handlers.onPeerGone?.(otherUserId);
      }
    };
    // Glare-free: only ONE side offers for each pair.
    if (this.userId > otherUserId) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.wsSend({ type: 'signal', to: otherUserId, data: { kind: 'offer', sdp: pc.localDescription?.sdp } });
      } catch {
        this.handlers.onPeerFailed?.(otherUserId);
      }
    }
  }

  private closePeer(userId: string): void {
    const pc = this.peers.get(userId);
    if (pc) {
      try {
        pc.close();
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
    let pc = this.peers.get(from);
    if (!pc) {
      // The other side offered before presence reached us — open the peer.
      await this.createPeer(from);
      pc = this.peers.get(from);
      if (!pc) return;
    }
    try {
      if (data.kind === 'offer' && typeof data.sdp === 'string') {
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        if (this.localStream && this.micEnabled) {
          this.localStream.getAudioTracks().forEach((track) => {
            const exists = pc!.getSenders().some((s) => s.track === track);
            if (!exists) pc!.addTrack(track, this.localStream!);
          });
        }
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
      // renegotiation races resolve on the next presence/signal cycle
    }
  }

  /** After the mic turns on, attach the track to every existing peer. */
  private async publishLocalTracks(): Promise<void> {
    for (const [, pc] of this.peers) {
      try {
        if (this.localStream) {
          const sender = pc.getSenders().find((s) => !s.track || s.track.kind === 'audio');
          const track = this.localStream.getAudioTracks()[0];
          if (sender && track) {
            await sender.replaceTrack(track);
          } else if (track) {
            pc.addTrack(track, this.localStream);
            // renegotiate this pair (I am the initiator side or the answerer)
            if (pc.signalingState === 'stable') {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              this.wsSend({ type: 'signal', to: this.findPeerUserId(pc) || '', data: { kind: 'offer', sdp: pc.localDescription?.sdp } });
            }
          }
        }
      } catch {
        // renegotiation races resolve on the next cycle
      }
    }
  }

  private findPeerUserId(pc: RTCPeerConnection): string | null {
    for (const [userId, candidate] of this.peers) {
      if (candidate === pc) return userId;
    }
    return null;
  }
}
