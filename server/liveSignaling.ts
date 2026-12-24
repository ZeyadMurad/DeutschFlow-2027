// DeutschFlow Live Community — WebSocket signaling + presence hub (§9).
//
// The audio itself is peer-to-peer WebRTC (mesh, audio-only) between the
// room's participants. This module is the trusted rendezvous: it admits a
// socket ONLY with a short-lived, room-bound join token minted by the REST
// layer (liveJoinToken.ts), relays SDP/ICE between participants of the SAME
// room, tracks real presence with heartbeats, and carries the lightweight
// room events (chat, hand-raise queue, mute requests, room end).
//
// Security model: no socket can join without a valid token; relays never
// cross rooms; host actions re-verify ownership against the database; every
// disconnect updates participant state so discovery counts stay honest.

import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { signLiveJoinToken, verifyLiveJoinToken } from './liveJoinToken.js';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';

interface Client {
  ws: WebSocket;
  roomId: string;
  userId: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator: boolean;
  micMuted: boolean;
  cameraEnabled: boolean;
  cameraLocked: boolean;
  cameraFacing: 'user' | 'environment';
  cameraMeta: { streamId: string; trackId: string; mid?: string } | null;
  screenShareApproved: boolean;
  joinedAt: number;
  rtcConnectedPeers: Set<string>;
  rtcMediaConnectedPeers: Set<string>;
  rtcVideoConnectedPeers: Set<string>;
  audioTimes: number[];
  mediaAudioTimes: number[];
  screenFrameTimes: number[];
  displayName: string;
  username: string;
  avatarV: number;
  personaId?: string;
  /** Canonical hall seat currently held by this client (e.g. "R1S3"), if any. */
  seatId?: string;
  lastSeen: number;
  chatTimes: number[];
  /** True only for a scoped native Android/iOS MediaProjection/ReplayKit video-only companion socket. */
  isScreenPublisher?: boolean;
  ownerUserId?: string;
}

export interface RoomRecordingState {
  recordingId: string;
  title: string;
  hostUserId: string;
  hostName: string;
  status: 'consent_pending' | 'recording' | 'paused' | 'processing' | 'ready' | 'failed';
  consentPolicy: 'exclude_declined' | 'require_all';
  startedAt: number | null;
  pausedAt: number | null;
  accumulatedMs: number;
  consents: Record<string, 'pending' | 'accepted' | 'declined'>;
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

export interface RoomScreenShareState {
  sharerUserId: string;
  /** Peer ID publishing the WebRTC video track (equals sharerUserId for browser shares, or "screen:<uid>" for native companion). */
  publisherPeerId?: string;
  sharerName: string;
  sharerUsername: string;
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

export interface ScreenShareRequestItem {
  userId: string;
  name: string;
  username: string;
  role: 'host' | 'speaker' | 'listener';
  requestedAt: number;
}

export interface RoomChatEntry {
  from: string;
  name: string;
  username?: string;
  text: string;
  at: string;
}

const rooms = new Map<string, Map<string, Client>>();
const byUser = new Map<string, Client>();
const roomChatHistory = new Map<string, RoomChatEntry[]>();
const roomScreenShares = new Map<string, RoomScreenShareState>();
const roomScreenRequests = new Map<string, Map<string, ScreenShareRequestItem>>();
const roomScreenLocked = new Map<string, boolean>();
const roomCameraAllLocked = new Map<string, boolean>();
const roomCameraUserLocks = new Map<string, Set<string>>();
const roomRecordings = new Map<string, RoomRecordingState>();
// ---------------------------------------------------------------------------
// Canonical hall seat registry (58 seats, deterministic IDs from the audience
// reference). In-memory authority for the live room, exactly like presence.
//   roomSeats        roomId -> seatId -> occupant userId (one user per seat,
//                    one seat per user — enforced atomically here)
//   roomSeatHistory  roomId -> userId -> last held seatId (reconnect restore)
// ---------------------------------------------------------------------------
const roomSeats = new Map<string, Map<string, string>>();
const roomSeatHistory = new Map<string, Map<string, string>>();

function seatMap(roomId: string): Map<string, string> {
  let m = roomSeats.get(roomId);
  if (!m) {
    m = new Map();
    roomSeats.set(roomId, m);
  }
  return m;
}

function isValidSeatId(seatId: string): boolean {
  const m = /^R([1-4])S(\d{1,2})$/.exec(seatId);
  if (!m) return false;
  const seatNo = Number(m[2]);
  const row = Number(m[1]);
  return seatNo >= 1 && seatNo <= (row === 1 ? 7 : row === 2 ? 10 : row === 3 ? 15 : 26);
}

function seatsPayload(roomId: string): Array<{ seatId: string; userId: string; name: string; personaId?: string }> {
  const bucket = rooms.get(roomId);
  const seats = roomSeats.get(roomId);
  if (!bucket || !seats) return [];
  const out: Array<{ seatId: string; userId: string; name: string; personaId?: string }> = [];
  for (const [seatId, userId] of seats) {
    const c = bucket.get(userId);
    if (c) {
      out.push({ seatId, userId, name: c.displayName, ...(c.personaId ? { personaId: c.personaId } : {}) });
    } else {
      out.push({ seatId, userId, name: '' });
    }
  }
  return out;
}

function broadcastSeatState(roomId: string): void {
  broadcastRoom(roomId, { type: 'seat_state', seats: seatsPayload(roomId) });
}

/** Force-release every seat held by a user (leave, kick, replace, role change). */
function releaseUserSeatInternal(roomId: string, userId: string): boolean {
  const seats = roomSeats.get(roomId);
  if (!seats) return false;
  let released = false;
  for (const [seatId, uid] of seats) {
    if (uid === userId) {
      seats.delete(seatId);
      released = true;
    }
  }
  if (released) broadcastSeatState(roomId);
  return released;
}

/** Public hook for the REST layer: role changes must free the listener seat. */
export function releaseUserSeat(roomId: string, userId: string): void {
  releaseUserSeatInternal(roomId, userId);
}

export function clearRoomSeats(roomId: string): void {
  roomSeats.delete(roomId);
  roomSeatHistory.delete(roomId);
}

export function getSeatOccupancyCount(roomId: string): number {
  return roomSeats.get(roomId)?.size ?? 0;
}

/** Atomic seat claim. Returns an error code, or null on success. */
function claimSeat(
  roomId: string,
  userId: string,
  displayName: string,
  seatId: string
): { ok: true } | { ok: false; code: string; message: string } {
  if (!isValidSeatId(seatId)) {
    return { ok: false, code: 'SEAT_INVALID', message: 'رقم المقعد غير صالح.' };
  }
  const seats = seatMap(roomId);
  // one seat per participant: drop any previous holding of this user first
  for (const [sid, uid] of seats) {
    if (uid === userId && sid !== seatId) seats.delete(sid);
  }
  const current = seats.get(seatId);
  if (current && current !== userId) {
    return { ok: false, code: 'SEAT_TAKEN', message: 'تم حجز هذا المقعد للتو من مستمع آخر — اختر مقعداً آخر.' };
  }
  seats.set(seatId, userId);
  let hist = roomSeatHistory.get(roomId);
  if (!hist) {
    hist = new Map();
    roomSeatHistory.set(roomId, hist);
  }
  hist.set(userId, seatId);
  return { ok: true };
}
const MAX_CHAT_HISTORY = 60;
const P2P_RELAY_GRACE_MS = 2600;

const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX = 10;
const STALE_MS = 18_000;
let sweeper: NodeJS.Timeout | null = null;

function safeText(raw: unknown, max: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .trim()
    .slice(0, max);
}

export function countSdpSendSections(sdp: unknown, kind: 'audio' | 'video'): number {
  if (typeof sdp !== 'string') return 0;
  let count = 0;
  const sections = sdp.split(/(?=^m=)/m);
  for (const sec of sections) {
    if (!sec.startsWith(`m=${kind} `)) continue;
    if (/^a=(sendrecv|sendonly)\b/im.test(sec)) count += 1;
  }
  return count;
}

function mediaSectionPublishes(sdp: unknown, kind: 'audio' | 'video'): boolean {
  return countSdpSendSections(sdp, kind) > 0;
}

/** Reject SDP offers/answers attempting to send audio when the peer is a listener. */
export function sdpPublishesAudio(sdp: unknown): boolean {
  return mediaSectionPublishes(sdp, 'audio');
}

/** Reject SDP offers/answers attempting to send video/screen without authorization. */
export function sdpPublishesVideo(sdp: unknown): boolean {
  return mediaSectionPublishes(sdp, 'video');
}

function isUserCameraLocked(roomId: string, userId: string, role?: 'host' | 'speaker' | 'listener'): boolean {
  if (role === 'host') return false;
  if (roomCameraAllLocked.get(roomId)) return true;
  return Boolean(roomCameraUserLocks.get(roomId)?.has(userId));
}

function publicSharePayload(roomId: string, includeFrame = false): Record<string, unknown> | null {
  const s = roomScreenShares.get(roomId);
  if (!s) return null;
  return {
    sharerUserId: s.sharerUserId,
    publisherPeerId: s.publisherPeerId || s.sharerUserId,
    sharerName: s.sharerName,
    sharerUsername: s.sharerUsername,
    mode: s.mode,
    title: s.title,
    startedAt: s.startedAt,
    ...(s.clientStartId ? { clientStartId: s.clientStartId } : {}),
    ...(s.mediaMeta ? { mediaMeta: s.mediaMeta } : {}),
    ...(s.screenMeta ? { screenMeta: s.screenMeta } : {}),
    ...(s.newsState ? { newsState: s.newsState } : {}),
    ...(s.mediaState ? { mediaState: s.mediaState } : {}),
    ...(includeFrame && s.lastFrame ? { lastFrame: s.lastFrame, lastSeq: s.lastSeq || 0, lastLabel: s.lastLabel || '' } : {}),
  };
}

function notifyHostsOnly(roomId: string, msg: Record<string, unknown>): void {
  const bucket = rooms.get(roomId);
  if (!bucket) return;
  for (const c of bucket.values()) {
    if (c.role === 'host') {
      sendTo(c, msg);
    }
  }
}

function screenRequestsList(roomId: string): ScreenShareRequestItem[] {
  return [...(roomScreenRequests.get(roomId)?.values() || [])].sort((a, b) => a.requestedAt - b.requestedAt);
}

function sendTo(client: Client, msg: Record<string, unknown>): void {
  if (client.ws.readyState === WebSocket.OPEN) {
    try {
      client.ws.send(JSON.stringify(msg));
    } catch {
      // socket died mid-send; the sweeper will collect it
    }
  }
}

function participantsPayload(roomId: string): Array<{
  userId: string;
  name: string;
  username: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator: boolean;
  micMuted: boolean;
  cameraEnabled: boolean;
  cameraLocked: boolean;
  cameraFacing: 'user' | 'environment';
  cameraMeta: { streamId: string; trackId: string; mid?: string } | null;
  avatarV: number;
  personaId?: string;
  seatId?: string;
  live: true;
}> {
  const bucket = rooms.get(roomId);
  if (!bucket) return [];
  const seats = roomSeats.get(roomId);
  const seatOf = new Map<string, string>();
  if (seats) {
    for (const [seatId, uid] of seats) seatOf.set(uid, seatId);
  }
  return [...bucket.values()]
    .filter((c) => !c.isScreenPublisher)
    .map((c) => {
    const camLocked = isUserCameraLocked(roomId, c.userId, c.role);
    c.cameraLocked = camLocked;
    const sid = seatOf.get(c.userId);
    return {
      userId: c.userId,
      name: c.displayName,
      username: c.username,
      role: c.role,
      isModerator: c.role === 'host' ? true : c.isModerator,
      micMuted: c.role === 'listener' ? true : c.micMuted,
      cameraEnabled: camLocked ? false : c.cameraEnabled,
      cameraLocked: camLocked,
      cameraFacing: c.cameraFacing,
      cameraMeta: camLocked || !c.cameraEnabled ? null : c.cameraMeta,
      avatarV: c.avatarV,
      ...(c.personaId ? { personaId: c.personaId } : {}),
      ...(sid ? { seatId: sid } : {}),
      live: true,
    };
  });
}

function recomputeRelayDemand(roomId: string): void {
  const bucket = rooms.get(roomId);
  if (!bucket) return;
  const now = Date.now();
  const members = [...bucket.values()].filter((c) => !c.isScreenPublisher);
  const activeShare = roomScreenShares.get(roomId);
  for (const member of members) {
    const isSpeaker = member.role !== 'listener';
    const isActiveMediaSharer = Boolean(
      activeShare &&
      activeShare.sharerUserId === member.userId &&
      (member.role === 'host' || (member.screenShareApproved && !roomScreenLocked.get(roomId)))
    );
    if (!isSpeaker && !isActiveMediaSharer) continue;
    const needed =
      isSpeaker &&
      members.some(
        (peer) =>
          peer.userId !== member.userId &&
          now - peer.joinedAt >= P2P_RELAY_GRACE_MS &&
          now - member.joinedAt >= P2P_RELAY_GRACE_MS &&
          !peer.rtcConnectedPeers.has(member.userId)
      );
    const mediaNeeded =
      isActiveMediaSharer &&
      members.some(
        (peer) =>
          peer.userId !== member.userId &&
          !peer.rtcMediaConnectedPeers.has(member.userId)
      );
    sendTo(member, { type: 'relay_needed', needed, mediaNeeded });
  }
}

function broadcastPresence(roomId: string): void {
  broadcastRoom(roomId, { type: 'presence', participants: participantsPayload(roomId) });
  recomputeRelayDemand(roomId);
}

function removeClient(client: Client, opts: { markLeft?: boolean } = {}): void {
  // A leaving participant's hall seat must free up immediately (§5 seat rules).
  releaseUserSeatInternal(client.roomId, client.userId);
  const bucket = rooms.get(client.roomId);
  const reqMap = roomScreenRequests.get(client.roomId);
  if (reqMap?.delete(client.userId)) {
    notifyHostsOnly(client.roomId, { type: 'screen_share_requests', requests: screenRequestsList(client.roomId) });
  }
  const activeShare = roomScreenShares.get(client.roomId);
  if (
    activeShare &&
    (activeShare.sharerUserId === client.userId || activeShare.publisherPeerId === client.userId)
  ) {
    roomScreenShares.delete(client.roomId);
    broadcastRoom(client.roomId, {
      type: 'screen_share_state',
      share: null,
      locked: Boolean(roomScreenLocked.get(client.roomId)),
    });
  }
  if (!client.isScreenPublisher) {
    stopScreenPublisherSocket(client.roomId, client.userId, 'owner_left');
  }
  if (bucket) {
    bucket.delete(client.userId);
    if (bucket.size === 0) {
      rooms.delete(client.roomId);
      roomChatHistory.delete(client.roomId);
      roomScreenShares.delete(client.roomId);
      roomScreenRequests.delete(client.roomId);
      roomScreenLocked.delete(client.roomId);
      roomCameraAllLocked.delete(client.roomId);
      roomCameraUserLocks.delete(client.roomId);
      roomRecordings.delete(client.roomId);
      roomSeats.delete(client.roomId);
      roomSeatHistory.delete(client.roomId);
    }
  }
  if (byUser.get(client.userId) === client) byUser.delete(client.userId);
  if (opts.markLeft && isDatabaseConfigured()) {
    void tryQuery(
      `UPDATE live_room_participants SET left_at = now()
       WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [client.roomId, client.userId]
    ).catch(() => undefined);
  }
}

async function fetchQueueItems(roomId: string): Promise<Array<{
  id: number;
  userId: string;
  name: string;
  username: string;
  germanLevel: string;
  note: string;
}>> {
  const pending = await tryQuery<{
    id: number;
    user_id: string;
    display_name: string | null;
    username: string;
    german_level: string | null;
    note: string;
  }>(
    `SELECT q.id, q.user_id, up.display_name, up.username, up.german_level, q.note
     FROM live_speaking_requests q
     JOIN user_profiles up ON up.user_id = q.user_id
     WHERE q.room_id = $1 AND q.status = 'pending'
     ORDER BY q.created_at ASC`,
    [roomId]
  );
  return (pending?.rows || []).map((r) => ({
    id: Number(r.id),
    userId: r.user_id,
    name: r.display_name || r.username,
    username: r.username,
    germanLevel: r.german_level || '',
    note: r.note || '',
  }));
}

async function endRoom(roomId: string, reason: string): Promise<void> {
  try {
    await query(
      `UPDATE live_rooms SET status = 'ended', ended_at = now(), updated_at = now() WHERE id = $1 AND status = 'live'`,
      [roomId]
    );
  } catch {
    // room row may already be closed by the REST path
  }
  broadcastRoom(roomId, { type: 'room_ended', reason });
  const bucket = rooms.get(roomId);
  if (bucket) {
    for (const client of [...bucket.values()]) {
      removeClient(client, { markLeft: true });
      try {
        client.ws.close(1000, 'room-ended');
      } catch {
        // already closing
      }
    }
  }
  rooms.delete(roomId);
  roomChatHistory.delete(roomId);
  roomScreenShares.delete(roomId);
  roomScreenRequests.delete(roomId);
  roomScreenLocked.delete(roomId);
  roomCameraAllLocked.delete(roomId);
  roomCameraUserLocks.delete(roomId);
  roomRecordings.delete(roomId);
  roomSeats.delete(roomId);
  roomSeatHistory.delete(roomId);
}

// ---------------------------------------------------------------------------
// Public hub API (used by the REST layer)
// ---------------------------------------------------------------------------

export function broadcastRoom(roomId: string, msg: Record<string, unknown>, exceptUserId?: string): void {
  const bucket = rooms.get(roomId);
  if (!bucket) return;
  const payload = JSON.stringify(msg);
  for (const [userId, client] of bucket) {
    if (exceptUserId && userId === exceptUserId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(payload);
      } catch {
        // dead socket — sweeper collects it
      }
    }
  }
}

export function notifyModerators(roomId: string, msg: Record<string, unknown>): void {
  const bucket = rooms.get(roomId);
  if (!bucket) return;
  for (const client of bucket.values()) {
    if (client.role === 'host' || client.isModerator) {
      sendTo(client, msg);
    }
  }
}

/** Cross-room notification (e.g. partner invitations, teacher sessions). */
export function notifyUser(userId: string, msg: Record<string, unknown>): void {
  const client = byUser.get(userId);
  if (client) sendTo(client, msg);
}

/** Update live WS permissions + mint refreshed short-lived join token on role promotion/demotion. */
export function updateClientRole(
  roomId: string,
  userId: string,
  role: 'host' | 'speaker' | 'listener'
): string | null {
  const bucket = rooms.get(roomId);
  const client = bucket?.get(userId);
  const isModerator = role === 'host' ? true : Boolean(client?.isModerator);
  const joinToken = signLiveJoinToken({ roomId, userId, role, isModerator });
  if (client) {
    client.role = role;
    client.isModerator = isModerator;
    if (role === 'listener') {
      client.micMuted = true;
    }
    // Speaker promotion/demotion (§5): a promoted speaker must not appear twice —
    // their audience seat is freed the moment they leave the listener role, and
    // returning listeners can re-claim (restore prefers their historical seat).
    if (role !== 'listener') {
      releaseUserSeatInternal(roomId, userId);
      client.seatId = undefined;
    }
    sendTo(client, { type: 'token_refresh', joinToken, role, isModerator });
    if (role === 'listener') {
      broadcastRoom(roomId, { type: 'mic_state', userId, muted: true });
    }
    recomputeRelayDemand(roomId);
  }
  return joinToken;
}

/** Update moderator privilege on an active client and send refreshed join token + queue snapshot. */
export async function updateClientModerator(
  roomId: string,
  userId: string,
  isModerator: boolean
): Promise<string | null> {
  const bucket = rooms.get(roomId);
  const client = bucket?.get(userId);
  const effectiveMod = client?.role === 'host' ? true : Boolean(isModerator);
  const role = client?.role || 'listener';
  const joinToken = signLiveJoinToken({ roomId, userId, role, isModerator: effectiveMod });
  if (client) {
    client.isModerator = effectiveMod;
    sendTo(client, { type: 'token_refresh', joinToken, role, isModerator: effectiveMod });
    if (effectiveMod) {
      const items = await fetchQueueItems(roomId);
      sendTo(client, { type: 'queue', items });
    }
  }
  return joinToken;
}

export function kickUser(roomId: string, userId: string, reason: string): void {
  const bucket = rooms.get(roomId);
  const client = bucket?.get(userId);
  if (!client) return;
  sendTo(client, { type: 'removed', reason });
  removeClient(client, { markLeft: true });
  try {
    client.ws.close(1000, reason);
  } catch {
    // already closing
  }
}

export function closeRoom(roomId: string, reason: string): void {
  void endRoom(roomId, reason).catch(() => undefined);
}

/** Server-authoritative screen share stop / lock helper callable from both WS and REST fallback. */
export function forceClearRoomScreenShare(
  roomId: string,
  requesterUserId: string,
  opts: { isHost?: boolean; targetUserId?: string; lockRoom?: boolean; voluntary?: boolean } = {}
): boolean {
  const bucket = rooms.get(roomId);
  const activeShare = roomScreenShares.get(roomId);
  const reqClient = bucket?.get(requesterUserId);
  const isHost = Boolean(opts.isHost) || reqClient?.role === 'host';
  const requesterName = reqClient?.displayName || 'المضيف';

  if (typeof opts.lockRoom === 'boolean' && isHost) {
    const locked = Boolean(opts.lockRoom);
    roomScreenLocked.set(roomId, locked);
    if (locked) {
      if (bucket) {
        for (const peer of bucket.values()) {
          if (peer.role !== 'host') {
            peer.screenShareApproved = false;
            if (peer.userId !== opts.targetUserId) {
              sendTo(peer, { type: 'screen_share_permission', approved: false, reason: 'locked', by: requesterName });
            }
          }
        }
      }
      roomScreenRequests.delete(roomId);
      notifyHostsOnly(roomId, { type: 'screen_share_requests', requests: [] });
    }
  }

  const targetUserId = opts.targetUserId || activeShare?.sharerUserId || '';
  const canStopActive = Boolean(
    activeShare && (isHost || activeShare.sharerUserId === requesterUserId) && (!opts.targetUserId || activeShare.sharerUserId === opts.targetUserId)
  );

  let stoppedUserId = '';
  if (canStopActive && activeShare) {
    stoppedUserId = activeShare.sharerUserId;
    roomScreenShares.delete(roomId);
    const targetClient = bucket?.get(stoppedUserId);
    // Preserve presenter approval on voluntary stop so they can close & reopen freely without leaving the room.
    const isVoluntarySelfStop = Boolean(opts.voluntary) && requesterUserId === stoppedUserId && typeof opts.lockRoom !== 'boolean';
    if (!isVoluntarySelfStop && targetClient && targetClient.role !== 'host') {
      targetClient.screenShareApproved = false;
    }
    if (isHost && stoppedUserId !== requesterUserId && targetClient) {
      sendTo(targetClient, {
        type: 'screen_share_force_stopped',
        byHost: true,
        by: requesterName,
      });
    }
  } else if (isHost && targetUserId) {
    const targetClient = bucket?.get(targetUserId);
    if (targetClient && targetClient.role !== 'host') {
      targetClient.screenShareApproved = false;
      sendTo(targetClient, {
        type: 'screen_share_permission',
        approved: false,
        reason: 'revoked',
        by: requesterName,
      });
    }
  }

  if (stoppedUserId) {
    stopScreenPublisherSocket(roomId, stoppedUserId, requesterName);
  } else if (isHost && targetUserId) {
    stopScreenPublisherSocket(roomId, targetUserId, requesterName);
  }

  broadcastRoom(roomId, {
    type: 'screen_share_state',
    share: publicSharePayload(roomId, false),
    stoppedByHost: isHost && Boolean(stoppedUserId),
    stoppedUserId,
    locked: Boolean(roomScreenLocked.get(roomId)),
  });
  return canStopActive || isHost;
}

function stopScreenPublisherSocket(roomId: string, ownerUserId: string, byName: string): void {
  if (!ownerUserId) return;
  const pubId = `screen:${ownerUserId}`;
  const pubClient = rooms.get(roomId)?.get(pubId);
  if (!pubClient) return;
  sendTo(pubClient, {
    type: 'screen_share_force_stopped',
    byHost: true,
    by: byName,
  });
  try {
    pubClient.ws.close(1000, 'stopped');
  } catch {
    // already closing
  }
}

/** Authoritative check used by REST /screen-share/native-token before issuing a scoped screen_publisher token. */
export function isUserAuthorizedToShareScreen(
  roomId: string,
  userId: string,
  isHostHint: boolean
): {
  ok: boolean;
  reason?: 'not_in_room' | 'locked' | 'unauthorized' | 'busy';
  role?: 'host' | 'speaker' | 'listener';
  activeSharerName?: string;
} {
  const client = rooms.get(roomId)?.get(userId);
  if (!client || client.isScreenPublisher) {
    return { ok: false, reason: 'not_in_room' };
  }
  const isHost = isHostHint || client.role === 'host';
  if (!isHost && roomScreenLocked.get(roomId)) {
    return { ok: false, reason: 'locked', role: client.role };
  }
  if (!isHost && !client.screenShareApproved) {
    return { ok: false, reason: 'unauthorized', role: client.role };
  }
  const activeShare = roomScreenShares.get(roomId);
  if (activeShare && activeShare.sharerUserId !== userId) {
    return { ok: false, reason: 'busy', role: client.role, activeSharerName: activeShare.sharerName };
  }
  return { ok: true, role: isHost ? 'host' : client.role };
}

/** Real live presence: users currently connected inside any room. */
export function isUserLiveNow(userId: string): boolean {
  const c = byUser.get(userId);
  return Boolean(c && !c.isScreenPublisher);
}

export function getRoomLiveCount(roomId: string): number {
  const bucket = rooms.get(roomId);
  if (!bucket) return 0;
  let count = 0;
  for (const c of bucket.values()) {
    if (!c.isScreenPublisher) count += 1;
  }
  return count;
}

/** Sync display name / avatar updates into any active Live Audio Room immediately. */
export function refreshUserProfileInRooms(
  userId: string,
  displayName?: string | null,
  username?: string | null,
  avatarV?: number
): void {
  const client = byUser.get(userId);
  if (!client) return;
  if (displayName && displayName.trim()) client.displayName = displayName.trim();
  if (username && username.trim()) client.username = username.trim();
  client.avatarV = avatarV || Date.now();
  broadcastPresence(client.roomId);
}

/** Sync server-verified camera lock (room-wide '__all__' or specific user) to signaling hub. */
export function syncRoomCameraLock(
  roomId: string,
  targetId: string,
  locked: boolean,
  byName = ''
): void {
  if (targetId === '__all__') {
    roomCameraAllLocked.set(roomId, locked);
    const bucket = rooms.get(roomId);
    if (bucket) {
      for (const peer of bucket.values()) {
        if (peer.role === 'host') continue;
        const effectiveLocked = isUserCameraLocked(roomId, peer.userId, peer.role);
        peer.cameraLocked = effectiveLocked;
        if (effectiveLocked && peer.cameraEnabled) {
          peer.cameraEnabled = false;
          peer.cameraMeta = null;
          sendTo(peer, { type: 'camera_force_stopped', by: byName, locked: true });
          broadcastRoom(roomId, {
            type: 'camera_state',
            userId: peer.userId,
            enabled: false,
            facing: peer.cameraFacing,
            locked: true,
          });
        }
      }
    }
  } else {
    let set = roomCameraUserLocks.get(roomId);
    if (!set) {
      set = new Set<string>();
      roomCameraUserLocks.set(roomId, set);
    }
    if (locked) set.add(targetId);
    else set.delete(targetId);
    const targetClient = rooms.get(roomId)?.get(targetId);
    if (targetClient && targetClient.role !== 'host') {
      const effectiveLocked = isUserCameraLocked(roomId, targetId, targetClient.role);
      targetClient.cameraLocked = effectiveLocked;
      if (effectiveLocked && targetClient.cameraEnabled) {
        targetClient.cameraEnabled = false;
        targetClient.cameraMeta = null;
        sendTo(targetClient, { type: 'camera_force_stopped', by: byName, locked: true });
        broadcastRoom(roomId, {
          type: 'camera_state',
          userId: targetId,
          enabled: false,
          facing: targetClient.cameraFacing,
          locked: true,
        });
      }
    }
  }
  broadcastRoom(roomId, {
    type: 'camera_lock_state',
    targetId,
    locked,
    allLocked: Boolean(roomCameraAllLocked.get(roomId)),
    lockedUserIds: [...(roomCameraUserLocks.get(roomId) || [])],
    by: byName,
  });
  broadcastPresence(roomId);
}

/** Server-authorized stop of a participant's active camera publication (distinct from lock). */
export function forceStopUserCamera(roomId: string, targetUserId: string, byName = ''): void {
  const client = rooms.get(roomId)?.get(targetUserId);
  if (client) {
    client.cameraEnabled = false;
    client.cameraMeta = null;
    sendTo(client, { type: 'camera_force_stopped', by: byName, locked: isUserCameraLocked(roomId, targetUserId, client.role) });
  }
  broadcastRoom(roomId, {
    type: 'camera_state',
    userId: targetUserId,
    enabled: false,
    facing: client?.cameraFacing || 'user',
    locked: isUserCameraLocked(roomId, targetUserId, client?.role),
  });
  broadcastPresence(roomId);
}

export function getRoomRecordingSnapshot(roomId: string): RoomRecordingState | null {
  return roomRecordings.get(roomId) || null;
}

export function setRoomRecordingState(roomId: string, state: RoomRecordingState | null): void {
  if (!state) {
    roomRecordings.delete(roomId);
    broadcastRoom(roomId, { type: 'recording_state', recording: null });
    return;
  }
  roomRecordings.set(roomId, state);
  broadcastRoom(roomId, { type: 'recording_state', recording: state });
}

export function updateRoomRecordingConsent(
  roomId: string,
  recordingId: string,
  userId: string,
  decision: 'accepted' | 'declined'
): void {
  const cur = roomRecordings.get(roomId);
  if (!cur || cur.recordingId !== recordingId) return;
  cur.consents[userId] = decision;
  broadcastRoom(roomId, {
    type: 'recording_consent_update',
    recordingId,
    userId,
    decision,
    recording: cur,
  });
}

// ---------------------------------------------------------------------------
// attach
// ---------------------------------------------------------------------------

export function attachLiveSignaling(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/ws/live', maxPayload: 512 * 1024 });

  wss.on('connection', (ws: WebSocket) => {
    let client: Client | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');

      // The FIRST message must be {type:'join', token} — everything else is
      // refused until the token check admits the socket.
      if (!client) {
        if (type !== 'join') {
          sendTo(
            {
              ws,
              roomId: '',
              userId: '',
              role: 'listener',
              isModerator: false,
              micMuted: true,
              cameraEnabled: false,
              cameraLocked: false,
              cameraFacing: 'user',
              cameraMeta: null,
              screenShareApproved: false,
              joinedAt: 0,
              rtcConnectedPeers: new Set(),
              rtcMediaConnectedPeers: new Set(),
              rtcVideoConnectedPeers: new Set(),
              audioTimes: [],
              mediaAudioTimes: [],
              screenFrameTimes: [],
              displayName: '',
              username: '',
              avatarV: 0,
              lastSeen: 0,
              chatTimes: [],
            },
            { type: 'error', message: 'انضم برمز غرفة صالح أولاً.' }
          );
          return;
        }
        const payload = verifyLiveJoinToken(String(msg.token || ''));
        if (!payload) {
          ws.send(JSON.stringify({ type: 'error', message: 'رمز الانضمام غير صالح أو منتهي.' }));
          ws.close(1008, 'bad-token');
          return;
        }
        void (async () => {
          try {
            let displayName = safeText(msg.name, 48) || 'مستخدم';
            let username = '';
            let avatarV = 0;

            if (isDatabaseConfigured()) {
              const room = await query<{ id: string; status: string; owner_id: string }>(
                `SELECT id, status, owner_id FROM live_rooms WHERE id = $1`,
                [payload.roomId]
              );
              if (!room.rows[0] || room.rows[0].status !== 'live') {
                ws.send(JSON.stringify({ type: 'error', message: 'الغرفة لم تعد نشطة.', code: 'ROOM_ENDED' }));
                ws.close(1008, 'room-not-live');
                return;
              }
              const prof = await query<{ display_name: string | null; username: string; updated_at: string | null }>(
                `SELECT display_name, username, updated_at FROM user_profiles WHERE user_id = $1`,
                [payload.userId]
              );
              displayName = prof.rows[0]?.display_name || prof.rows[0]?.username || displayName;
              username = prof.rows[0]?.username || '';
              avatarV = Date.parse(String(prof.rows[0]?.updated_at || '')) || 0;
            }

            // Sync authoritative role + moderator status + camera locks from DB
            let role = payload.role;
            let isModerator = role === 'host' ? true : Boolean(payload.isModerator);
            const partRow = await tryQuery<{ role: string; is_moderator: boolean; left_at: string | null }>(
              `SELECT role, is_moderator, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
              [payload.roomId, payload.userId]
            );
            if (partRow?.rows[0] && !partRow.rows[0].left_at) {
              const dbRole = partRow.rows[0].role;
              if (dbRole === 'host' || dbRole === 'speaker' || dbRole === 'listener') {
                role = dbRole;
              }
              isModerator = role === 'host' ? true : Boolean(partRow.rows[0].is_moderator);
            }

            // Hydrate camera locks for the room from DB if present
            const dbLocks = await tryQuery<{ target_id: string; locked: boolean }>(
              `SELECT target_id, locked FROM live_camera_locks WHERE room_id = $1 AND locked = true`,
              [payload.roomId]
            );
            if (dbLocks?.rows) {
              for (const row of dbLocks.rows) {
                if (row.target_id === '__all__') {
                  roomCameraAllLocked.set(payload.roomId, true);
                } else {
                  let set = roomCameraUserLocks.get(payload.roomId);
                  if (!set) {
                    set = new Set<string>();
                    roomCameraUserLocks.set(payload.roomId, set);
                  }
                  set.add(row.target_id);
                }
              }
            }

            // Handle scoped native Android MediaProjection / iOS ReplayKit video-only companion socket
            if (payload.purpose === 'screen_publisher' && payload.ownerUserId) {
              const ownerId = payload.ownerUserId;
              const ownerClient = rooms.get(payload.roomId)?.get(ownerId);
              if (!ownerClient || ownerClient.isScreenPublisher) {
                ws.send(JSON.stringify({ type: 'error', code: 'OWNER_NOT_IN_ROOM', message: 'يجب البقاء داخل الغرفة أثناء مشاركة الشاشة.' }));
                ws.close(1008, 'owner-not-in-room');
                return;
              }
              const ownerIsHost = ownerClient.role === 'host';
              if (!ownerIsHost && (!ownerClient.screenShareApproved || roomScreenLocked.get(payload.roomId))) {
                ws.send(JSON.stringify({ type: 'screen_share_permission', approved: false, reason: roomScreenLocked.get(payload.roomId) ? 'locked' : 'unauthorized' }));
                ws.close(1008, 'unauthorized');
                return;
              }
              const existing = roomScreenShares.get(payload.roomId);
              if (existing && existing.sharerUserId !== ownerId) {
                ws.send(JSON.stringify({
                  type: 'screen_share_busy',
                  sharerUserId: existing.sharerUserId,
                  sharerName: existing.sharerName,
                  title: existing.title,
                }));
                ws.close(1008, 'busy');
                return;
              }
              const pubId = `screen:${ownerId}`;
              const prevPub = rooms.get(payload.roomId)?.get(pubId);
              if (prevPub) {
                removeClient(prevPub);
                try { prevPub.ws.close(1000, 'replaced'); } catch {}
              }
              client = {
                ws,
                roomId: payload.roomId,
                userId: pubId,
                role: ownerClient.role,
                isModerator: false,
                micMuted: true,
                cameraEnabled: false,
                cameraLocked: true,
                cameraFacing: 'user',
                cameraMeta: null,
                screenShareApproved: true,
                joinedAt: Date.now(),
                rtcConnectedPeers: new Set(),
                rtcMediaConnectedPeers: new Set(),
                rtcVideoConnectedPeers: new Set(),
                audioTimes: [],
                mediaAudioTimes: [],
                screenFrameTimes: [],
                displayName: ownerClient.displayName,
                username: ownerClient.username,
                avatarV: ownerClient.avatarV,
                lastSeen: Date.now(),
                chatTimes: [],
                isScreenPublisher: true,
                ownerUserId: ownerId,
              };
              if (!rooms.has(client.roomId)) rooms.set(client.roomId, new Map());
              rooms.get(client.roomId)!.set(client.userId, client);
              sendTo(client, {
                type: 'joined',
                roomId: client.roomId,
                you: {
                  userId: client.userId,
                  ownerUserId: ownerId,
                  role: client.role,
                  isScreenPublisher: true,
                  screenShareApproved: true,
                },
                participants: participantsPayload(client.roomId),
                screenShare: publicSharePayload(client.roomId, false),
                screenShareLocked: Boolean(roomScreenLocked.get(client.roomId)),
              });
              return;
            }

            // One live room per user: replace any previous session honestly.
            const previous = byUser.get(payload.userId);
            if (previous) {
              removeClient(previous, { markLeft: true });
              sendTo(previous, { type: 'removed', reason: 'replaced' });
              try {
                previous.ws.close(1000, 'replaced');
              } catch {
                // already closing
              }
              broadcastPresence(previous.roomId);
            }
            const initialCamLocked = isUserCameraLocked(payload.roomId, payload.userId, role);
            // Reconnect restore: give the user back their previous seat when it
            // is still free and they are still a listener (never for speakers).
            let restoredSeatId: string | null = null;
            if (role === 'listener') {
              const prev = roomSeatHistory.get(payload.roomId)?.get(payload.userId);
              if (prev && isValidSeatId(prev) && !roomSeats.get(payload.roomId)?.has(prev)) {
                restoredSeatId = prev;
              }
            }
            client = {
              ws,
              roomId: payload.roomId,
              userId: payload.userId,
              role,
              isModerator,
              micMuted: true,
              cameraEnabled: false,
              cameraLocked: initialCamLocked,
              cameraFacing: 'user',
              cameraMeta: null,
              screenShareApproved: role === 'host',
              joinedAt: Date.now(),
              rtcConnectedPeers: new Set(),
              rtcMediaConnectedPeers: new Set(),
              rtcVideoConnectedPeers: new Set(),
              audioTimes: [],
              mediaAudioTimes: [],
              screenFrameTimes: [],
              displayName,
              username,
              avatarV,
              ...(safeText(msg.personaId, 32) ? { personaId: safeText(msg.personaId, 32) } : {}),
              ...(restoredSeatId ? { seatId: restoredSeatId } : {}),
              lastSeen: Date.now(),
              chatTimes: [],
            };
            if (!rooms.has(client.roomId)) rooms.set(client.roomId, new Map());
            rooms.get(client.roomId)!.set(client.userId, client);
            byUser.set(client.userId, client);
            if (restoredSeatId) {
              seatMap(client.roomId).set(restoredSeatId, client.userId);
            }
            await tryQuery(
              `UPDATE live_room_participants SET last_seen_at = now(), left_at = NULL
               WHERE room_id = $1 AND user_id = $2`,
              [client.roomId, client.userId]
            );
            const queue = client.role === 'host' || client.isModerator ? await fetchQueueItems(client.roomId) : [];
            const activeRec = roomRecordings.get(client.roomId) || null;
            let addedConsent = false;
            if (activeRec && !activeRec.consents[client.userId]) {
              activeRec.consents[client.userId] = 'pending';
              addedConsent = true;
            }
            sendTo(client, {
              type: 'joined',
              roomId: client.roomId,
              you: {
                userId: client.userId,
                role: client.role,
                isModerator: client.isModerator,
                cameraLocked: initialCamLocked,
                screenShareApproved: client.role === 'host' || client.screenShareApproved,
              },
              participants: participantsPayload(client.roomId),
              queue,
              recentChat: roomChatHistory.get(client.roomId) || [],
              screenShare: publicSharePayload(client.roomId, true),
              screenShareLocked: Boolean(roomScreenLocked.get(client.roomId)),
              screenRequests: client.role === 'host' ? screenRequestsList(client.roomId) : [],
              cameraAllLocked: Boolean(roomCameraAllLocked.get(client.roomId)),
              lockedCameraUserIds: [...(roomCameraUserLocks.get(client.roomId) || [])],
              recording: activeRec,
              seats: seatsPayload(client.roomId),
              ...(client.seatId ? { yourSeatId: client.seatId } : {}),
            });
            if (restoredSeatId) {
              broadcastSeatState(client.roomId);
            }
            if (activeRec && addedConsent) {
              broadcastRoom(client.roomId, { type: 'recording_state', recording: activeRec }, client.userId);
            }
            broadcastPresence(client.roomId);
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'تعذر إكمال الانضمام.' }));
            ws.close(1011, 'join-failed');
          }
        })();
        return;
      }

      // Strictly scope native screen_publisher sockets to video screen-share messages only
      if (client.isScreenPublisher) {
        const allowed = new Set([
          'ping',
          'screen_share_start',
          'screen_share_stop',
          'screen_track_meta',
          'screen_frame',
          'media_state',
          'signal',
        ]);
        if (!allowed.has(type)) {
          sendTo(client, {
            type: 'error',
            code: 'SCREEN_PUBLISHER_SCOPE',
            message: 'هذا الاتصال مخصص لبث الشاشة فقط.',
          });
          return;
        }
      }

      client.lastSeen = Date.now();

      switch (type) {
        case 'ping': {
          sendTo(client, { type: 'pong' });
          break;
        }
        case 'leave': {
          // Host leaving or closing accidentally MUST NOT kill the room; only explicit room_end terminates it.
          const roomId = client.roomId;
          removeClient(client, { markLeft: true });
          broadcastPresence(roomId);
          try {
            ws.close(1000, 'bye');
          } catch {
            // already closing
          }
          break;
        }
        case 'signal': {
          // WebRTC SDP/ICE relay — same-room only, capped payload, role & lock-enforced audio & video publish
          const to = String(msg.to || '');
          const bucket = rooms.get(client.roomId);
          const target = bucket?.get(to);
          if (!target) break;
          if (client.isScreenPublisher && target.isScreenPublisher) break;
          const data = msg.data;
          if (JSON.stringify(data ?? {}).length > 96 * 1024) break;
          if (data && typeof data === 'object') {
            const d = data as Record<string, unknown>;
            if (d.kind === 'offer' || d.kind === 'answer') {
              const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
              const ownerClient = client.isScreenPublisher ? bucket?.get(ownerId) : client;
              const curShare = roomScreenShares.get(client.roomId);
              const isActiveApprovedSharer = Boolean(
                ownerClient &&
                  (ownerClient.role === 'host' || (ownerClient.screenShareApproved && !roomScreenLocked.get(client.roomId))) &&
                  curShare &&
                  curShare.sharerUserId === ownerId
              );
              if (client.isScreenPublisher) {
                if (sdpPublishesAudio(d.sdp)) {
                  sendTo(client, {
                    type: 'error',
                    code: 'SCREEN_PUBLISHER_NO_AUDIO',
                    message: 'اتصال مشاركة الشاشة الأصلي للفيديو فقط.',
                  });
                  break;
                }
                if (countSdpSendSections(d.sdp, 'video') > (isActiveApprovedSharer ? 1 : 0)) {
                  sendTo(client, {
                    type: 'error',
                    code: 'VIDEO_PUBLISH_UNAUTHORIZED',
                    message: 'غير مصرح ببث مسار الشاشة حالياً.',
                  });
                  break;
                }
              } else {
                if (client.role === 'listener' && !isActiveApprovedSharer && sdpPublishesAudio(d.sdp)) {
                  sendTo(client, {
                    type: 'error',
                    code: 'LISTENER_NO_PUBLISH',
                    message: 'المستمعون لا يمكنهم إرسال الصوت قبل موافقة المضيف.',
                  });
                  break;
                }
                const videoSendCount = countSdpSendSections(d.sdp, 'video');
                if (videoSendCount > 0) {
                  const camLocked = isUserCameraLocked(client.roomId, client.userId, client.role);
                  const canScreen = client.role === 'host' || isActiveApprovedSharer;
                  const canCamera = client.role !== 'listener' && !camLocked && client.cameraEnabled;
                  const maxAllowedVideo = (canScreen ? 1 : 0) + (canCamera ? 1 : 0);
                  if (camLocked && !canScreen) {
                    sendTo(client, {
                      type: 'error',
                      code: 'CAMERA_LOCKED',
                      message: 'الكاميرا مقفلة حالياً من قِبل المضيف أو المشرف.',
                    });
                    break;
                  }
                  if (videoSendCount > Math.max(maxAllowedVideo, client.role === 'host' ? 2 : 0)) {
                    sendTo(client, {
                      type: 'error',
                      code: 'VIDEO_PUBLISH_UNAUTHORIZED',
                      message: 'غير مصرح ببث مسار فيديو إضافي حالياً.',
                    });
                    break;
                  }
                }
              }
            }
          }
          sendTo(target, { type: 'signal', from: client.userId, data });
          break;
        }
        case 'camera_state': {
          const wantEnabled = msg.enabled === true;
          if (wantEnabled && client.role === 'listener') {
            client.cameraEnabled = false;
            client.cameraMeta = null;
            sendTo(client, {
              type: 'error',
              code: 'LISTENER_NO_PUBLISH',
              message: 'المستمعون لا يمكنهم تشغيل الكاميرا قبل الترقية للمتحدثين.',
            });
            broadcastRoom(client.roomId, {
              type: 'camera_state',
              userId: client.userId,
              enabled: false,
              facing: client.cameraFacing,
              locked: client.cameraLocked,
              cameraMeta: null,
            });
            break;
          }
          const locked = isUserCameraLocked(client.roomId, client.userId, client.role);
          if (wantEnabled && locked) {
            client.cameraEnabled = false;
            client.cameraLocked = true;
            client.cameraMeta = null;
            sendTo(client, {
              type: 'camera_force_stopped',
              by: '',
              locked: true,
            });
            sendTo(client, {
              type: 'error',
              code: 'CAMERA_LOCKED',
              message: 'الكاميرا مقفلة حالياً من قِبل المضيف أو المشرف.',
            });
            broadcastPresence(client.roomId);
            break;
          }
          client.cameraEnabled = wantEnabled;
          client.cameraLocked = locked;
          client.cameraFacing = msg.facing === 'environment' ? 'environment' : 'user';
          if (wantEnabled) {
            const streamId = safeText(msg.streamId, 120);
            const trackId = safeText(msg.trackId, 120);
            const mid = safeText(msg.mid, 40);
            if (streamId || trackId || mid) {
              client.cameraMeta = { streamId, trackId, ...(mid ? { mid } : {}) };
            }
          } else {
            client.cameraMeta = null;
          }
          broadcastRoom(client.roomId, {
            type: 'camera_state',
            userId: client.userId,
            enabled: client.cameraEnabled,
            facing: client.cameraFacing,
            locked: client.cameraLocked,
            cameraMeta: client.cameraMeta,
          });
          broadcastPresence(client.roomId);
          break;
        }
        case 'camera_track_meta': {
          if (client.role === 'listener' || isUserCameraLocked(client.roomId, client.userId, client.role)) break;
          const streamId = safeText(msg.streamId, 120);
          const trackId = safeText(msg.trackId, 120);
          const mid = safeText(msg.mid, 40);
          client.cameraMeta = streamId || trackId || mid ? { streamId, trackId, ...(mid ? { mid } : {}) } : null;
          broadcastRoom(
            client.roomId,
            {
              type: 'camera_track_meta',
              userId: client.userId,
              streamId,
              trackId,
              ...(mid ? { mid } : {}),
            },
            client.userId
          );
          break;
        }
        case 'rtc_peers': {
          const ids = Array.isArray(msg.connectedIds) ? msg.connectedIds.map((v) => String(v || '')).filter(Boolean).slice(0, 60) : [];
          const mIds = Array.isArray(msg.mediaConnectedIds) ? msg.mediaConnectedIds.map((v) => String(v || '')).filter(Boolean).slice(0, 60) : [];
          const vIds = Array.isArray(msg.videoConnectedIds) ? msg.videoConnectedIds.map((v) => String(v || '')).filter(Boolean).slice(0, 60) : [];
          client.rtcConnectedPeers = new Set(ids);
          client.rtcMediaConnectedPeers = new Set(mIds);
          client.rtcVideoConnectedPeers = new Set(vIds);
          recomputeRelayDemand(client.roomId);
          break;
        }
        case 'audio_pcm': {
          // Listener publish strictly blocked on server (cannot bypass host approval via WS relay)
          if (client.role === 'listener') {
            sendTo(client, {
              type: 'error',
              code: 'LISTENER_NO_PUBLISH',
              message: 'المستمعون لا يمكنهم إرسال الصوت قبل موافقة المضيف.',
            });
            break;
          }
          const sr = Math.min(48000, Math.max(8000, Math.round(Number(msg.sr) || 24000)));
          const fmt = msg.fmt === 'pcm16' ? 'pcm16' : 'ulaw';
          const d = typeof msg.d === 'string' ? msg.d : '';
          if (!d || d.length > 16000) break;
          const now = Date.now();
          client.audioTimes = client.audioTimes.filter((t) => now - t < 1000);
          if (client.audioTimes.length >= 75) break;
          client.audioTimes.push(now);
          const bucket = rooms.get(client.roomId);
          if (!bucket) break;
          const payload = JSON.stringify({ type: 'audio_pcm', from: client.userId, sr, fmt, d });
          for (const [peerId, peer] of bucket) {
            if (peerId === client.userId) continue;
            // Do not duplicate audio to peers that already have live WebRTC audio from this speaker
            if (peer.rtcConnectedPeers.has(client.userId)) continue;
            if (peer.ws.readyState === WebSocket.OPEN) {
              try {
                peer.ws.send(payload);
              } catch {
                // dead socket handled by sweeper
              }
            }
          }
          break;
        }
        case 'media_pcm': {
          // Broadcast whiteboard video / PPTX slide audio strictly for the active authorized sharer
          const curShare = roomScreenShares.get(client.roomId);
          if (!curShare || curShare.sharerUserId !== client.userId) break;
          if (client.role !== 'host' && (!client.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const sr = Math.min(48000, Math.max(8000, Math.round(Number(msg.sr) || 24000)));
          const fmt = msg.fmt === 'pcm16' ? 'pcm16' : 'ulaw';
          const d = typeof msg.d === 'string' ? msg.d : '';
          if (!d || d.length > 16000) break;
          const now = Date.now();
          client.mediaAudioTimes = client.mediaAudioTimes.filter((t) => now - t < 1000);
          if (client.mediaAudioTimes.length >= 90) break;
          client.mediaAudioTimes.push(now);
          const bucket = rooms.get(client.roomId);
          if (!bucket) break;
          const payload = JSON.stringify({ type: 'media_pcm', from: client.userId, sr, fmt, d });
          for (const [peerId, peer] of bucket) {
            if (peerId === client.userId) continue;
            if (peer.rtcMediaConnectedPeers.has(client.userId)) continue;
            if (peer.ws.readyState === WebSocket.OPEN) {
              try {
                peer.ws.send(payload);
              } catch {
                // dead socket handled by sweeper
              }
            }
          }
          break;
        }
        case 'media_track_meta': {
          const curShare = roomScreenShares.get(client.roomId);
          if (!curShare || curShare.sharerUserId !== client.userId) break;
          if (client.role !== 'host' && (!client.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const streamId = safeText(msg.streamId, 120);
          const trackId = safeText(msg.trackId, 120);
          const mid = safeText(msg.mid, 40);
          curShare.mediaMeta = streamId || trackId || mid ? { streamId, trackId, ...(mid ? { mid } : {}) } : null;
          broadcastRoom(
            client.roomId,
            {
              type: 'media_track_meta',
              sharerUserId: client.userId,
              streamId,
              trackId,
              ...(mid ? { mid } : {}),
            },
            client.userId
          );
          break;
        }
        case 'screen_track_meta': {
          const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
          const ownerClient = client.isScreenPublisher ? rooms.get(client.roomId)?.get(ownerId) : client;
          const curShare = roomScreenShares.get(client.roomId);
          if (!curShare || !ownerClient || curShare.sharerUserId !== ownerId) break;
          if (ownerClient.role !== 'host' && (!ownerClient.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const streamId = safeText(msg.streamId, 120);
          const trackId = safeText(msg.trackId, 120);
          const mid = safeText(msg.mid, 40);
          curShare.screenMeta = streamId || trackId || mid ? { streamId, trackId, ...(mid ? { mid } : {}) } : null;
          broadcastRoom(
            client.roomId,
            {
              type: 'screen_track_meta',
              sharerUserId: ownerId,
              publisherPeerId: curShare.publisherPeerId || ownerId,
              streamId,
              trackId,
              ...(mid ? { mid } : {}),
            },
            client.userId
          );
          break;
        }
        case 'screen_share_request': {
          if (client.role === 'host') {
            client.screenShareApproved = true;
            sendTo(client, { type: 'screen_share_permission', approved: true });
            break;
          }
          if (roomScreenLocked.get(client.roomId)) {
            sendTo(client, { type: 'screen_share_permission', approved: false, reason: 'locked' });
            break;
          }
          const existingShare = roomScreenShares.get(client.roomId);
          if (existingShare && existingShare.sharerUserId !== client.userId) {
            sendTo(client, {
              type: 'screen_share_busy',
              sharerUserId: existingShare.sharerUserId,
              sharerName: existingShare.sharerName,
              title: existingShare.title,
            });
            break;
          }
          if (client.screenShareApproved) {
            sendTo(client, { type: 'screen_share_permission', approved: true });
            break;
          }
          let reqMap = roomScreenRequests.get(client.roomId);
          if (!reqMap) {
            reqMap = new Map();
            roomScreenRequests.set(client.roomId, reqMap);
          }
          const item: ScreenShareRequestItem = {
            userId: client.userId,
            name: client.displayName,
            username: client.username,
            role: client.role,
            requestedAt: Date.now(),
          };
          reqMap.set(client.userId, item);
          sendTo(client, { type: 'screen_share_request_status', status: 'pending' });
          notifyHostsOnly(client.roomId, {
            type: 'screen_share_requested',
            request: item,
            requests: screenRequestsList(client.roomId),
          });
          break;
        }
        case 'screen_share_cancel_request': {
          const reqMap = roomScreenRequests.get(client.roomId);
          if (reqMap?.delete(client.userId)) {
            notifyHostsOnly(client.roomId, {
              type: 'screen_share_requests',
              requests: screenRequestsList(client.roomId),
            });
          }
          sendTo(client, { type: 'screen_share_request_status', status: 'idle' });
          break;
        }
        case 'screen_share_decide': {
          if (client.role !== 'host') {
            sendTo(client, {
              type: 'error',
              code: 'HOST_ONLY',
              message: 'المضيف فقط يمكنه الموافقة أو رفض مشاركة الشاشة.',
            });
            break;
          }
          const targetUserId = String(msg.targetUserId || '');
          const decision = msg.decision === 'approved' ? 'approved' : msg.decision === 'declined' ? 'declined' : '';
          if (!targetUserId || !decision) break;
          if (decision === 'approved') {
            const activeOther = roomScreenShares.get(client.roomId);
            if (activeOther && activeOther.sharerUserId !== targetUserId) {
              sendTo(client, {
                type: 'screen_share_busy',
                sharerUserId: activeOther.sharerUserId,
                sharerName: activeOther.sharerName,
                title: activeOther.title,
              });
              break;
            }
          }
          roomScreenRequests.get(client.roomId)?.delete(targetUserId);
          notifyHostsOnly(client.roomId, {
            type: 'screen_share_requests',
            requests: screenRequestsList(client.roomId),
          });
          const target = rooms.get(client.roomId)?.get(targetUserId);
          if (!target) break;
          if (decision === 'approved') {
            target.screenShareApproved = true;
            sendTo(target, {
              type: 'screen_share_permission',
              approved: true,
              by: client.displayName,
            });
          } else {
            target.screenShareApproved = false;
            stopScreenPublisherSocket(client.roomId, targetUserId, client.displayName);
            sendTo(target, {
              type: 'screen_share_permission',
              approved: false,
              reason: 'declined',
              by: client.displayName,
            });
          }
          break;
        }
        case 'screen_share_start': {
          const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
          const ownerClient = client.isScreenPublisher ? rooms.get(client.roomId)?.get(ownerId) : client;
          if (!ownerClient) {
            sendTo(client, { type: 'error', code: 'OWNER_NOT_IN_ROOM', message: 'يجب البقاء داخل الغرفة أثناء مشاركة الشاشة.' });
            break;
          }
          const isHost = ownerClient.role === 'host';
          if (!isHost && (!ownerClient.screenShareApproved || roomScreenLocked.get(client.roomId))) {
            sendTo(client, {
              type: 'screen_share_permission',
              approved: false,
              reason: roomScreenLocked.get(client.roomId) ? 'locked' : 'unauthorized',
            });
            break;
          }
          const prev = roomScreenShares.get(client.roomId);
          // Strict single-presenter lock: NEVER overwrite another active presenter's screen/board.
          if (prev && prev.sharerUserId !== ownerId) {
            sendTo(client, {
              type: 'screen_share_busy',
              sharerUserId: prev.sharerUserId,
              sharerName: prev.sharerName,
              title: prev.title,
            });
            break;
          }
          const mode = client.isScreenPublisher ? 'screen' : msg.mode === 'file' ? 'file' : 'screen';
          const title = safeText(msg.title, 90);
          const clientStartId = Math.max(0, Number(msg.clientStartId) || 0);
          const share: RoomScreenShareState = {
            sharerUserId: ownerId,
            publisherPeerId: client.userId,
            sharerName: ownerClient.displayName,
            sharerUsername: ownerClient.username,
            mode,
            title,
            startedAt: Date.now(),
            ...(clientStartId ? { clientStartId } : {}),
            newsState: null,
            mediaState: null,
          };
          roomScreenShares.set(client.roomId, share);
          broadcastRoom(client.roomId, {
            type: 'screen_share_state',
            share: publicSharePayload(client.roomId, false),
            locked: Boolean(roomScreenLocked.get(client.roomId)),
          });
          recomputeRelayDemand(client.roomId);
          break;
        }
        case 'screen_share_stop': {
          const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
          const activeShare = roomScreenShares.get(client.roomId);
          if (activeShare && (activeShare.sharerUserId === ownerId || (!client.isScreenPublisher && client.role === 'host'))) {
            // Ignore stale voluntary stop packets from an earlier share attempt after a rapid reopen.
            const stopClientStartId = Number(msg.clientStartId) || 0;
            if (
              stopClientStartId > 0 &&
              activeShare.clientStartId &&
              stopClientStartId < activeShare.clientStartId &&
              activeShare.sharerUserId === ownerId
            ) {
              break;
            }
            const stoppedSharerId = activeShare.sharerUserId;
            roomScreenShares.delete(client.roomId);
            if (!client.isScreenPublisher) {
              stopScreenPublisherSocket(client.roomId, stoppedSharerId, client.displayName);
            }
            const sharerClient = rooms.get(client.roomId)?.get(stoppedSharerId);
            if (!client.isScreenPublisher && client.role === 'host' && stoppedSharerId !== client.userId && sharerClient) {
              sendTo(sharerClient, {
                type: 'screen_share_force_stopped',
                byHost: true,
                by: client.displayName,
              });
            }
          }
          broadcastRoom(client.roomId, {
            type: 'screen_share_state',
            share: publicSharePayload(client.roomId, false),
            locked: Boolean(roomScreenLocked.get(client.roomId)),
          });
          recomputeRelayDemand(client.roomId);
          break;
        }
        case 'stage_nudge': {
          // A viewer with an open stage but no fresh frames asks the presenter to
          // re-emit the current composite (heals ghost/frozen boards, fix 2).
          const nudgedShare = roomScreenShares.get(client.roomId);
          if (nudgedShare && nudgedShare.sharerUserId && nudgedShare.sharerUserId !== client.userId) {
            const sharerClient = rooms.get(client.roomId)?.get(nudgedShare.sharerUserId);
            if (sharerClient && sharerClient.ws.readyState === WebSocket.OPEN) {
              sendTo(sharerClient, { type: 'stage_resync' });
            }
          }
          break;
        }
        case 'screen_share_force_stop': {
          if (client.role !== 'host') {
            sendTo(client, {
              type: 'error',
              code: 'HOST_ONLY',
              message: 'المضيف فقط يمكنه قفل مشاركة الشاشة.',
            });
            break;
          }
          const targetUserId = typeof msg.targetUserId === 'string' && msg.targetUserId ? msg.targetUserId : undefined;
          const lockRoom = typeof msg.lockRoom === 'boolean' ? msg.lockRoom : undefined;
          forceClearRoomScreenShare(client.roomId, client.userId, {
            isHost: true,
            targetUserId,
            lockRoom,
          });
          break;
        }
        case 'news_state': {
          const activeShare = roomScreenShares.get(client.roomId);
          if (!activeShare || activeShare.sharerUserId !== client.userId) break;
          if (client.role !== 'host' && (!client.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const raw = msg.state;
          if (!raw) {
            activeShare.newsState = null;
            broadcastRoom(client.roomId, { type: 'news_state', from: client.userId, state: null }, client.userId);
            break;
          }
          if (typeof raw !== 'object') break;
          const st = raw as Record<string, unknown>;
          const playing = Boolean(st.playing);
          const timeSec = Math.max(0, Math.min(7200, Number(st.timeSec) || 0));
          const updatedAt = Date.now();
          if (st.full === true) {
            const rawUrl = typeof st.audioUrl === 'string' ? st.audioUrl.trim() : '';
            const safeAudioUrl = /^(https?:\/\/|\/api\/)/i.test(rawUrl) ? rawUrl.slice(0, 600) : '';
            const segsRaw = Array.isArray(st.segments) ? st.segments.slice(0, 260) : [];
            const segments = segsRaw
              .filter((s) => s && typeof s === 'object')
              .map((s) => {
                const o = s as Record<string, unknown>;
                const tSec = Math.max(0, Number(o.tSec) || 0);
                const endSec = o.endSec !== undefined ? Math.max(tSec, Number(o.endSec) || tSec) : undefined;
                return {
                  tSec,
                  ...(endSec !== undefined ? { endSec } : {}),
                  textDe: safeText(o.textDe, 600),
                };
              })
              .filter((s) => s.textDe.length > 0);
            activeShare.newsState = {
              title: safeText(st.title, 180),
              audioUrl: safeAudioUrl,
              segments,
              playing,
              timeSec,
              updatedAt,
            };
            broadcastRoom(client.roomId, { type: 'news_state', from: client.userId, state: activeShare.newsState }, client.userId);
          } else if (activeShare.newsState) {
            activeShare.newsState = {
              ...activeShare.newsState,
              playing,
              timeSec,
              updatedAt,
            };
            broadcastRoom(
              client.roomId,
              { type: 'news_state', from: client.userId, tick: { playing, timeSec, updatedAt } },
              client.userId
            );
          }
          break;
        }
        case 'media_state': {
          const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
          const ownerClient = client.isScreenPublisher ? rooms.get(client.roomId)?.get(ownerId) : client;
          const activeShare = roomScreenShares.get(client.roomId);
          if (!activeShare || !ownerClient || activeShare.sharerUserId !== ownerId) break;
          if (ownerClient.role !== 'host' && (!ownerClient.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const raw = msg.state;
          if (!raw) {
            activeShare.mediaState = null;
            broadcastRoom(client.roomId, { type: 'media_state', from: ownerId, state: null }, client.userId);
            break;
          }
          if (typeof raw !== 'object') break;
          const st = raw as Record<string, unknown>;
          const allowedKinds = new Set(['board', 'video', 'pdf', 'pptx', 'docx', 'text', 'image', 'news', 'screen']);
          const kind = allowedKinds.has(String(st.kind))
            ? (String(st.kind) as RoomBoardMediaState['kind'])
            : 'board';
          const mediaState: RoomBoardMediaState = {
            kind,
            ...(typeof st.playing === 'boolean' ? { playing: st.playing } : {}),
            ...(Number.isFinite(Number(st.timeSec)) ? { timeSec: Math.max(0, Math.min(36000, Number(st.timeSec))) } : {}),
            ...(Number.isFinite(Number(st.durationSec)) ? { durationSec: Math.max(0, Math.min(36000, Number(st.durationSec))) } : {}),
            ...(st.title ? { title: safeText(st.title, 120) } : {}),
            updatedAt: Date.now(),
          };
          activeShare.mediaState = mediaState;
          broadcastRoom(client.roomId, { type: 'media_state', from: ownerId, state: mediaState }, client.userId);
          break;
        }
        case 'screen_frame': {
          const ownerId = client.isScreenPublisher ? (client.ownerUserId || '') : client.userId;
          const ownerClient = client.isScreenPublisher ? rooms.get(client.roomId)?.get(ownerId) : client;
          const activeShare = roomScreenShares.get(client.roomId);
          if (!activeShare || !ownerClient || activeShare.sharerUserId !== ownerId) break;
          if (ownerClient.role !== 'host' && (!ownerClient.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const d = typeof msg.d === 'string' ? msg.d : '';
          if (!d || d.length > 360_000 || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(d)) break;
          const now = Date.now();
          const force = msg.force === true;
          client.screenFrameTimes = client.screenFrameTimes.filter((t) => now - t < 1000);
          if (!force && client.screenFrameTimes.length >= 20) break;
          if (force && client.screenFrameTimes.length >= 28) break;
          client.screenFrameTimes.push(now);
          const seq = Number(msg.seq) || 0;
          const label = safeText(msg.label, 80);
          activeShare.lastFrame = d;
          activeShare.lastSeq = seq;
          activeShare.lastLabel = label;
          const payload = JSON.stringify({
            type: 'screen_frame',
            from: ownerId,
            seq,
            d,
            label,
          });
          const bucket = rooms.get(client.roomId);
          if (!bucket) break;
          for (const [peerId, peer] of bucket) {
            if (peerId === client.userId || peerId === ownerId) continue;
            // Forced updates (page turn, pen-up, source change) ALWAYS deliver to every
            // participant so viewers never lag behind WebRTC video delay.
            if (!force && peer.rtcVideoConnectedPeers.has(activeShare.publisherPeerId || ownerId)) continue;
            if (peer.ws.readyState === WebSocket.OPEN) {
              try {
                peer.ws.send(payload);
              } catch {
                // dead socket handled by sweeper
              }
            }
          }
          break;
        }
        case 'chat': {
          const now = Date.now();
          client.chatTimes = client.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
          if (client.chatTimes.length >= CHAT_MAX) break;
          client.chatTimes.push(now);
          const text = safeText(msg.text, 500);
          if (!text) break;
          const entry: RoomChatEntry = {
            from: client.userId,
            name: client.displayName,
            username: client.username,
            text,
            at: new Date().toISOString(),
          };
          const list = roomChatHistory.get(client.roomId) || [];
          list.push(entry);
          if (list.length > MAX_CHAT_HISTORY) list.splice(0, list.length - MAX_CHAT_HISTORY);
          roomChatHistory.set(client.roomId, list);
          broadcastRoom(client.roomId, { type: 'chat', ...entry });
          break;
        }
        case 'hand_raise': {
          if (client.role !== 'listener') break;
          const note = safeText(msg.note, 140);
          const activeClient = client;
          void (async () => {
            if (!isDatabaseConfigured()) return;
            const room = await tryQuery<{ allow_requests: boolean }>(
              `SELECT allow_requests FROM live_rooms WHERE id = $1 AND status = 'live'`,
              [activeClient.roomId]
            );
            if (!room?.rows[0]?.allow_requests) {
              sendTo(activeClient, { type: 'error', message: 'هذه الغرفة لا تسمح بطلبات الكلام.' });
              return;
            }
            const dup = await tryQuery(
              `SELECT 1 FROM live_speaking_requests WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`,
              [activeClient.roomId, activeClient.userId]
            );
            if (!dup?.rows?.length) {
              await tryQuery(
                `INSERT INTO live_speaking_requests (room_id, user_id, note) VALUES ($1,$2,$3)`,
                [activeClient.roomId, activeClient.userId, note]
              );
            }
            const queue = await fetchQueueItems(activeClient.roomId);
            broadcastRoom(activeClient.roomId, { type: 'queue_update', by: activeClient.userId, name: activeClient.displayName }, activeClient.userId);
            notifyModerators(activeClient.roomId, { type: 'queue', items: queue });
            notifyModerators(activeClient.roomId, {
              type: 'hand_raised',
              userId: activeClient.userId,
              name: activeClient.displayName,
              note,
            });
            // Confirm pending queue state to requester cleanly
            sendTo(activeClient, {
              type: 'queue',
              items: queue.filter((q) => q.userId === activeClient.userId),
            });
          })();
          break;
        }
        case 'mute_self': {
          const wantUnmute = msg.muted === false;
          if (client.role === 'listener' && wantUnmute) {
            client.micMuted = true;
            sendTo(client, {
              type: 'error',
              code: 'LISTENER_NO_PUBLISH',
              message: 'المستمعون لا يمكنهم فتح الميكروفون.',
            });
            broadcastRoom(client.roomId, { type: 'mic_state', userId: client.userId, muted: true });
            break;
          }
          client.micMuted = !wantUnmute;
          broadcastRoom(client.roomId, { type: 'mic_state', userId: client.userId, muted: !wantUnmute });
          break;
        }
        case 'mute_request': {
          if (client.role !== 'host' && !client.isModerator) break;
          const bucket = rooms.get(client.roomId);
          const target = bucket?.get(String(msg.target || ''));
          if (!target) break;
          if (target.role === 'host' && client.role !== 'host') break;
          sendTo(target, { type: 'mute_request', by: client.displayName });
          break;
        }
        case 'remove': {
          if (client.role !== 'host' && !client.isModerator) break;
          const targetId = String(msg.target || '');
          if (!targetId || targetId === client.userId) break;
          const targetClient = rooms.get(client.roomId)?.get(targetId);
          if (targetClient?.role === 'host') break;
          const roomId = client.roomId;
          void (async () => {
            await tryQuery(
              `UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
              [roomId, targetId]
            );
            kickUser(roomId, targetId, 'removed_by_host');
            broadcastPresence(roomId);
          })();
          break;
        }
        case 'room_end': {
          if (client.role !== 'host') break;
          void endRoom(client.roomId, 'host_ended');
          break;
        }
        case 'set_persona': {
          const pid = safeText(msg.personaId, 32);
          if (pid && client.personaId !== pid) {
            client.personaId = pid;
            broadcastPresence(client.roomId);
            broadcastSeatState(client.roomId);
          }
          break;
        }
        case 'seat_claim': {
          // Listeners sit; speakers/host stand on the stage. Claims are atomic:
          // the first message for a free seat wins, everyone else is told.
          if (client.role !== 'listener') {
            sendTo(client, { type: 'seat_claim_result', ok: false, code: 'SEAT_ROLE', message: 'المتحدثون والمضيفون على المسرح ولا يحتاجون مقعداً في الجمهور.' });
            break;
          }
          const seatId = safeText(msg.seatId, 12);
          const result = claimSeat(client.roomId, client.userId, client.displayName, seatId);
          if (result.ok) {
            client.seatId = seatId;
            sendTo(client, { type: 'seat_claim_result', ok: true, seatId });
            broadcastSeatState(client.roomId);
          } else {
            sendTo(client, { type: 'seat_claim_result', ok: false, code: result.code, message: result.message, seats: seatsPayload(client.roomId) });
          }
          break;
        }
        case 'seat_release': {
          const had = releaseUserSeatInternal(client.roomId, client.userId);
          if (had) client.seatId = undefined;
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', () => {
      if (!client) return;
      const roomId = client.roomId;
      // Keep room open so participants stay connected & Host can seamlessly rejoin after net loss/reboot.
      removeClient(client, { markLeft: true });
      broadcastPresence(roomId);
    });

    ws.on('error', () => {
      // handled by 'close'
    });
  });

  // Stale-socket sweeper (evicts sudden power-off / network drop within ~18s & clears orphaned share)
  if (!sweeper) {
    sweeper = setInterval(() => {
      const now = Date.now();
      for (const [roomId, bucket] of rooms) {
        for (const [userId, client] of bucket) {
          if (now - client.lastSeen > STALE_MS) {
            removeClient(client, { markLeft: true });
            try {
              client.ws.terminate();
            } catch {
              // already dead
            }
            broadcastPresence(roomId);
            void userId;
          }
        }
      }
    }, 6_000);
    sweeper.unref();
  }

  console.log('[live] signaling attached at /ws/live');
}

