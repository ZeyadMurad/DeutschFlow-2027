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
  lastSeen: number;
  chatTimes: number[];
}

export interface RoomScreenShareState {
  sharerUserId: string;
  sharerName: string;
  sharerUsername: string;
  mode: 'screen' | 'file';
  title: string;
  startedAt: number;
  mediaMeta?: { streamId: string; trackId: string; mid?: string } | null;
  lastFrame?: string;
  lastSeq?: number;
  lastLabel?: string;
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

// ---------------------------------------------------------------------------
// Camera + recording state (Expansion §3/§4/§6) — mirrors the screen-share
// pattern: room-scoped maps, host/moderator enforcement, honest snapshots.
// ---------------------------------------------------------------------------
export interface RoomCameraEntry { streamId: string; facing: 'user' | 'environment'; since: number; }
const roomCameraStates = new Map<string, Map<string, RoomCameraEntry>>();
const roomCameraLockedUsers = new Map<string, Set<string>>();
const roomCameraLocked = new Map<string, boolean>();
const cameraInviteCooldown = new Map<string, number>(); // `${roomId}:${target}` → ts
const micInviteCooldown = new Map<string, number>(); // `${roomId}:${target}` → ts
export interface RoomRecordingState { active: boolean; paused: boolean; startedBy: string; startedByName: string; startedAt: number; }
const roomRecordingStates = new Map<string, RoomRecordingState>();
const CAMERA_INVITE_COOLDOWN_MS = 30_000;

function cameraSnapshotPayload(roomId: string): Record<string, unknown> {
  const map = roomCameraStates.get(roomId);
  const rec = roomRecordingStates.get(roomId);
  return {
    type: 'room_media_state',
    cameras: map ? [...map.entries()].map(([userId, e]) => ({ userId, streamId: e.streamId, facing: e.facing })) : [],
    cameraLockedUsers: [...(roomCameraLockedUsers.get(roomId) || [])],
    cameraLocked: Boolean(roomCameraLocked.get(roomId)),
    recording: rec ? { active: rec.active, paused: rec.paused, startedBy: rec.startedBy, startedByName: rec.startedByName, startedAt: rec.startedAt } : null,
  };
}

function clearUserCamera(roomId: string, userId: string, broadcast = true): void {
  const map = roomCameraStates.get(roomId);
  if (map?.delete(userId)) {
    if (broadcast) {
      broadcastRoom(roomId, { type: 'camera_state', userId, on: false, streamId: null, facing: null });
    }
  }
}

function isModeratorOf(client: Client): boolean {
  return client.role === 'host' || client.isModerator;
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

function mediaSectionPublishes(sdp: unknown, kind: 'audio' | 'video'): boolean {
  if (typeof sdp !== 'string') return false;
  const sections = sdp.split(/(?=^m=)/m);
  for (const sec of sections) {
    if (!sec.startsWith(`m=${kind} `)) continue;
    if (/^a=(sendrecv|sendonly)\b/im.test(sec)) return true;
  }
  return false;
}

/** Reject SDP offers/answers attempting to send audio when the peer is a listener. */
export function sdpPublishesAudio(sdp: unknown): boolean {
  return mediaSectionPublishes(sdp, 'audio');
}

/** Reject SDP offers/answers attempting to send video/screen without host authorization. */
export function sdpPublishesVideo(sdp: unknown): boolean {
  return mediaSectionPublishes(sdp, 'video');
}

function publicSharePayload(roomId: string, includeFrame = false): Record<string, unknown> | null {
  const s = roomScreenShares.get(roomId);
  if (!s) return null;
  return {
    sharerUserId: s.sharerUserId,
    sharerName: s.sharerName,
    sharerUsername: s.sharerUsername,
    mode: s.mode,
    title: s.title,
    startedAt: s.startedAt,
    ...(s.mediaMeta ? { mediaMeta: s.mediaMeta } : {}),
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
  avatarV: number;
  live: true;
}> {
  const bucket = rooms.get(roomId);
  if (!bucket) return [];
  return [...bucket.values()].map((c) => ({
    userId: c.userId,
    name: c.displayName,
    username: c.username,
    role: c.role,
    isModerator: c.role === 'host' ? true : c.isModerator,
    micMuted: c.role === 'listener' ? true : c.micMuted,
    avatarV: c.avatarV,
    live: true,
  }));
}

function recomputeRelayDemand(roomId: string): void {
  const bucket = rooms.get(roomId);
  if (!bucket) return;
  const now = Date.now();
  const members = [...bucket.values()];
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
  const bucket = rooms.get(client.roomId);
  const reqMap = roomScreenRequests.get(client.roomId);
  if (reqMap?.delete(client.userId)) {
    notifyHostsOnly(client.roomId, { type: 'screen_share_requests', requests: screenRequestsList(client.roomId) });
  }
  const activeShare = roomScreenShares.get(client.roomId);
  if (activeShare && activeShare.sharerUserId === client.userId) {
    roomScreenShares.delete(client.roomId);
    broadcastRoom(client.roomId, {
      type: 'screen_share_state',
      share: null,
      locked: Boolean(roomScreenLocked.get(client.roomId)),
    });
  }
  if (roomCameraStates.get(client.roomId)?.has(client.userId)) {
    clearUserCamera(client.roomId, client.userId);
  }
  if (isModeratorOf(client) && roomRecordingStates.get(client.roomId)?.active) {
    // The moderator who authorized the recording left — recording stops
    // honestly rather than running uncontrolled (§6).
    roomRecordingStates.delete(client.roomId);
    broadcastRoom(client.roomId, { type: 'recording_state', recording: null, reason: 'moderator_left' });
  }
  if (bucket) {
    bucket.delete(client.userId);
    if (bucket.size === 0) {
      rooms.delete(client.roomId);
      roomChatHistory.delete(client.roomId);
      roomScreenShares.delete(client.roomId);
      roomScreenRequests.delete(client.roomId);
      roomScreenLocked.delete(client.roomId);
      roomCameraStates.delete(client.roomId);
      roomCameraLockedUsers.delete(client.roomId);
      roomCameraLocked.delete(client.roomId);
      roomRecordingStates.delete(client.roomId);
      for (const k of [...cameraInviteCooldown.keys(), ...micInviteCooldown.keys()]) {
        if (k.startsWith(`${client.roomId}:`)) {
          cameraInviteCooldown.delete(k);
          micInviteCooldown.delete(k);
        }
      }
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
  roomCameraStates.delete(roomId);
  roomCameraLockedUsers.delete(roomId);
  roomCameraLocked.delete(roomId);
  roomRecordingStates.delete(roomId);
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
  opts: { isHost?: boolean; targetUserId?: string; lockRoom?: boolean } = {}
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
    if (targetClient && targetClient.role !== 'host') {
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

  broadcastRoom(roomId, {
    type: 'screen_share_state',
    share: publicSharePayload(roomId, false),
    stoppedByHost: isHost && Boolean(stoppedUserId),
    stoppedUserId,
    locked: Boolean(roomScreenLocked.get(roomId)),
  });
  return canStopActive || isHost;
}

/** Real live presence: users currently connected inside any room. */
export function isUserLiveNow(userId: string): boolean {
  return byUser.has(userId);
}

export function getRoomLiveCount(roomId: string): number {
  return rooms.get(roomId)?.size || 0;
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
            const displayName = prof.rows[0]?.display_name || prof.rows[0]?.username || 'مستخدم';
            const username = prof.rows[0]?.username || '';
            const avatarV = Date.parse(String(prof.rows[0]?.updated_at || '')) || 0;

            // Sync authoritative role + moderator status from DB when participant row exists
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
            client = {
              ws,
              roomId: payload.roomId,
              userId: payload.userId,
              role,
              isModerator,
              micMuted: true,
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
              lastSeen: Date.now(),
              chatTimes: [],
            };
            if (!rooms.has(client.roomId)) rooms.set(client.roomId, new Map());
            rooms.get(client.roomId)!.set(client.userId, client);
            byUser.set(client.userId, client);
            await tryQuery(
              `UPDATE live_room_participants SET last_seen_at = now(), left_at = NULL
               WHERE room_id = $1 AND user_id = $2`,
              [client.roomId, client.userId]
            );
            const queue = client.role === 'host' || client.isModerator ? await fetchQueueItems(client.roomId) : [];
            sendTo(client, {
              type: 'joined',
              roomId: client.roomId,
              you: {
                userId: client.userId,
                role: client.role,
                isModerator: client.isModerator,
                screenShareApproved: client.role === 'host' || client.screenShareApproved,
              },
              participants: participantsPayload(client.roomId),
              queue,
              recentChat: roomChatHistory.get(client.roomId) || [],
              screenShare: publicSharePayload(client.roomId, true),
              screenShareLocked: Boolean(roomScreenLocked.get(client.roomId)),
              screenRequests: client.role === 'host' ? screenRequestsList(client.roomId) : [],
            });
            sendTo(client, cameraSnapshotPayload(client.roomId));
            broadcastPresence(client.roomId);
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'تعذر إكمال الانضمام.' }));
            ws.close(1011, 'join-failed');
          }
        })();
        return;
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
          // WebRTC SDP/ICE relay — same-room only, capped payload, role-enforced audio & video publish
          const to = String(msg.to || '');
          const bucket = rooms.get(client.roomId);
          const target = bucket?.get(to);
          if (!target) break;
          const data = msg.data;
          if (JSON.stringify(data ?? {}).length > 96 * 1024) break;
          if (data && typeof data === 'object') {
            const d = data as Record<string, unknown>;
            if (d.kind === 'offer' || d.kind === 'answer') {
              const curShare = roomScreenShares.get(client.roomId);
              const isActiveApprovedSharer = Boolean(
                client.screenShareApproved && curShare && curShare.sharerUserId === client.userId
              );
              if (client.role === 'listener' && !isActiveApprovedSharer && sdpPublishesAudio(d.sdp)) {
                sendTo(client, {
                  type: 'error',
                  code: 'LISTENER_NO_PUBLISH',
                  message: 'المستمعون لا يمكنهم إرسال الصوت قبل موافقة المضيف.',
                });
                break;
              }
              if (client.role !== 'host' && !client.screenShareApproved && sdpPublishesVideo(d.sdp)) {
                sendTo(client, {
                  type: 'error',
                  code: 'SCREEN_SHARE_UNAUTHORIZED',
                  message: 'مشاركة الشاشة تتطلب موافقة المضيف أولاً.',
                });
                break;
              }
            }
          }
          sendTo(target, { type: 'signal', from: client.userId, data });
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
        case 'mic_force_mute': {
          // §4 Zoom parity: moderator mutes a participant NOW — server sets
          // the authoritative state and the target's client turns its mic off.
          if (!isModeratorOf(client)) {
            sendTo(client, { type: 'error', code: 'HOST_ONLY', message: 'المضيف فقط يمكنه كتم المشاركين.' });
            break;
          }
          const fmTarget = String(msg.target || '');
          if (!fmTarget || fmTarget === client.userId) break;
          const fmClient = rooms.get(client.roomId)?.get(fmTarget);
          if (!fmClient || (fmClient.role === 'host' && client.role !== 'host')) break;
          fmClient.micMuted = true;
          sendTo(fmClient, { type: 'mic_force_muted', by: client.userId, byName: client.displayName });
          broadcastPresence(client.roomId);
          break;
        }
        case 'mic_invite': {
          // §4 Zoom parity: moderator ASKS a participant to unmute — the
          // participant decides (accept opens their mic directly, decline is
          // calm), with the same 30s anti-spam cooldown as camera invites.
          if (!isModeratorOf(client)) {
            sendTo(client, { type: 'error', code: 'HOST_ONLY', message: 'المضيف فقط يمكنه طلب فتح الميكروفون.' });
            break;
          }
          const miTarget = String(msg.target || '');
          if (!miTarget || miTarget === client.userId) break;
          const miKey = `${client.roomId}:${miTarget}`;
          const miLast = micInviteCooldown.get(miKey) || 0;
          if (Date.now() - miLast < CAMERA_INVITE_COOLDOWN_MS) {
            sendTo(client, { type: 'mic_invite_result', targetUserId: miTarget, result: 'cooldown', cooldownMs: CAMERA_INVITE_COOLDOWN_MS });
            break;
          }
          micInviteCooldown.set(miKey, Date.now());
          const miClient = rooms.get(client.roomId)?.get(miTarget);
          if (!miClient) {
            sendTo(client, { type: 'mic_invite_result', targetUserId: miTarget, result: 'gone' });
            break;
          }
          sendTo(miClient, { type: 'mic_invite_incoming', by: client.userId, byName: client.displayName });
          sendTo(client, { type: 'mic_invite_sent', targetUserId: miTarget });
          break;
        }
        case 'mic_invite_result': {
          const miResult = msg.result === 'accepted' ? 'accepted' : msg.result === 'declined' ? 'declined' : '';
          if (!miResult) break;
          notifyHostsOnly(client.roomId, {
            type: 'mic_invite_result',
            targetUserId: client.userId,
            targetName: client.displayName,
            result: miResult,
          });
          break;
        }
        case 'camera_on': {
          // §3: camera publication state. Locked users cannot publish.
          if (roomCameraLocked.get(client.roomId) || roomCameraLockedUsers.get(client.roomId)?.has(client.userId)) {
            sendTo(client, { type: 'camera_permission', approved: false, reason: 'locked' });
            clearUserCamera(client.roomId, client.userId);
            break;
          }
          const streamId = safeText(msg.streamId, 120);
          if (!streamId) break;
          const facing = msg.facing === 'environment' ? 'environment' : 'user';
          let camMap = roomCameraStates.get(client.roomId);
          if (!camMap) {
            camMap = new Map();
            roomCameraStates.set(client.roomId, camMap);
          }
          camMap.set(client.userId, { streamId, facing, since: Date.now() });
          broadcastRoom(client.roomId, { type: 'camera_state', userId: client.userId, on: true, streamId, facing });
          break;
        }
        case 'camera_off': {
          clearUserCamera(client.roomId, client.userId);
          break;
        }
        case 'camera_lock': {
          // §4: host/moderator only, server-enforced (§11 no role spoofing).
          if (!isModeratorOf(client)) {
            sendTo(client, { type: 'error', code: 'HOST_ONLY', message: 'المضيف فقط يمكنه قفل الكاميرا.' });
            break;
          }
          const lockTarget = String(msg.targetUserId || '');
          const lockOn = msg.locked !== false;
          const lockRoom = msg.lockRoom === true;
          if (lockRoom) {
            if (lockOn) {
              roomCameraLocked.set(client.roomId, true);
              for (const uid of [...(roomCameraStates.get(client.roomId)?.keys() || [])]) clearUserCamera(client.roomId, uid);
            } else {
              roomCameraLocked.delete(client.roomId);
            }
          } else {
            if (!lockTarget) break;
            let lockedSet = roomCameraLockedUsers.get(client.roomId);
            if (!lockedSet) {
              lockedSet = new Set();
              roomCameraLockedUsers.set(client.roomId, lockedSet);
            }
            if (lockOn) {
              lockedSet.add(lockTarget);
              clearUserCamera(client.roomId, lockTarget);
            } else {
              lockedSet.delete(lockTarget);
              if (lockedSet.size === 0) roomCameraLockedUsers.delete(client.roomId);
            }
          }
          broadcastRoom(client.roomId, {
            type: 'camera_lock_state',
            targetUserId: lockTarget || null,
            locked: lockOn,
            lockRoom,
            by: client.userId,
            byName: client.displayName,
          });
          break;
        }
        case 'camera_invite': {
          // §4: host invites a participant to turn the camera on. No camera
          // permission request or activation happens before explicit accept.
          if (!isModeratorOf(client)) {
            sendTo(client, { type: 'error', code: 'HOST_ONLY', message: 'المضيف فقط يمكنه دعوة الكاميرا.' });
            break;
          }
          const invTarget = String(msg.targetUserId || '');
          if (!invTarget || invTarget === client.userId) break;
          const cdKey = `${client.roomId}:${invTarget}`;
          const lastInvite = cameraInviteCooldown.get(cdKey) || 0;
          if (Date.now() - lastInvite < CAMERA_INVITE_COOLDOWN_MS) {
            sendTo(client, { type: 'camera_invite_result', targetUserId: invTarget, result: 'cooldown', cooldownMs: CAMERA_INVITE_COOLDOWN_MS });
            break;
          }
          cameraInviteCooldown.set(cdKey, Date.now());
          const invClient = rooms.get(client.roomId)?.get(invTarget);
          if (!invClient) {
            sendTo(client, { type: 'camera_invite_result', targetUserId: invTarget, result: 'gone' });
            break;
          }
          sendTo(invClient, {
            type: 'camera_invite_incoming',
            by: client.userId,
            byName: client.displayName,
            roomName: client.roomId,
          });
          sendTo(client, { type: 'camera_invite_sent', targetUserId: invTarget });
          break;
        }
        case 'camera_invite_result': {
          // §4: the invited participant answers; declined stays calm (no
          // repeated prompts) and the 30s cooldown limits spam.
          const invResult = msg.result === 'accepted' ? 'accepted' : msg.result === 'declined' ? 'declined' : '';
          if (!invResult) break;
          notifyHostsOnly(client.roomId, {
            type: 'camera_invite_result',
            targetUserId: client.userId,
            targetName: client.displayName,
            result: invResult,
          });
          break;
        }
        case 'recording_action': {
          // §6: only the host/moderator controls recording; the state is
          // broadcast so every participant and late joiner sees the truth.
          if (!isModeratorOf(client)) {
            sendTo(client, { type: 'error', code: 'HOST_ONLY', message: 'المضيف فقط يمكنه التحكم بالتسجيل.' });
            break;
          }
          const recAction = String(msg.action || '');
          if (recAction === 'start') {
            roomRecordingStates.set(client.roomId, {
              active: true,
              paused: false,
              startedBy: client.userId,
              startedByName: client.displayName,
              startedAt: Date.now(),
            });
            broadcastRoom(client.roomId, {
              type: 'recording_state',
              recording: roomRecordingStates.get(client.roomId),
              startedBy: client.userId,
            });
          } else if (recAction === 'pause' || recAction === 'resume') {
            const rec = roomRecordingStates.get(client.roomId);
            if (rec && rec.startedBy === client.userId) {
              rec.paused = recAction === 'pause';
              broadcastRoom(client.roomId, { type: 'recording_state', recording: rec });
            }
          } else if (recAction === 'stop') {
            const rec = roomRecordingStates.get(client.roomId);
            roomRecordingStates.delete(client.roomId);
            broadcastRoom(client.roomId, {
              type: 'recording_state',
              recording: null,
              stoppedBy: client.userId,
              hadRecording: Boolean(rec),
            });
          }
          break;
        }
        case 'recording_consent_ack': {
          // §6 privacy: participants acknowledge the recording notice; the
          // host sees who acknowledged (no silent participation).
          notifyHostsOnly(client.roomId, {
            type: 'recording_consent',
            userId: client.userId,
            name: client.displayName,
          });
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
          const isHost = client.role === 'host';
          if (!isHost && (!client.screenShareApproved || roomScreenLocked.get(client.roomId))) {
            sendTo(client, {
              type: 'screen_share_permission',
              approved: false,
              reason: roomScreenLocked.get(client.roomId) ? 'locked' : 'unauthorized',
            });
            break;
          }
          const prev = roomScreenShares.get(client.roomId);
          if (prev && prev.sharerUserId !== client.userId) {
            const prevClient = rooms.get(client.roomId)?.get(prev.sharerUserId);
            if (prevClient) {
              if (prevClient.role !== 'host') prevClient.screenShareApproved = false;
              sendTo(prevClient, {
                type: 'screen_share_force_stopped',
                byHost: isHost,
                by: client.displayName,
              });
            }
          }
          const mode = msg.mode === 'file' ? 'file' : 'screen';
          const title = safeText(msg.title, 90);
          const share: RoomScreenShareState = {
            sharerUserId: client.userId,
            sharerName: client.displayName,
            sharerUsername: client.username,
            mode,
            title,
            startedAt: Date.now(),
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
          const activeShare = roomScreenShares.get(client.roomId);
          if (activeShare && (activeShare.sharerUserId === client.userId || client.role === 'host')) {
            const stoppedSharerId = activeShare.sharerUserId;
            roomScreenShares.delete(client.roomId);
            const sharerClient = rooms.get(client.roomId)?.get(stoppedSharerId);
            if (sharerClient && sharerClient.role !== 'host') {
              sharerClient.screenShareApproved = false;
            }
            if (client.role === 'host' && stoppedSharerId !== client.userId && sharerClient) {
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
        case 'screen_frame': {
          const activeShare = roomScreenShares.get(client.roomId);
          if (!activeShare || activeShare.sharerUserId !== client.userId) break;
          if (client.role !== 'host' && (!client.screenShareApproved || roomScreenLocked.get(client.roomId))) break;
          const d = typeof msg.d === 'string' ? msg.d : '';
          if (!d || d.length > 360_000 || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(d)) break;
          const now = Date.now();
          client.screenFrameTimes = client.screenFrameTimes.filter((t) => now - t < 1000);
          if (client.screenFrameTimes.length >= 12) break;
          client.screenFrameTimes.push(now);
          const seq = Number(msg.seq) || 0;
          const label = safeText(msg.label, 80);
          activeShare.lastFrame = d;
          activeShare.lastSeq = seq;
          activeShare.lastLabel = label;
          const payload = JSON.stringify({
            type: 'screen_frame',
            from: client.userId,
            seq,
            d,
            label,
          });
          const bucket = rooms.get(client.roomId);
          if (!bucket) break;
          for (const [peerId, peer] of bucket) {
            if (peerId === client.userId) continue;
            // If peer already receives live WebRTC video from sharer, avoid redundant WS snapshot traffic
            if (peer.rtcVideoConnectedPeers.has(client.userId)) continue;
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

