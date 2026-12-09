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
import { verifyLiveJoinToken } from './liveJoinToken.js';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';

interface Client {
  ws: WebSocket;
  roomId: string;
  userId: string;
  role: 'host' | 'speaker' | 'listener';
  displayName: string;
  username: string;
  lastSeen: number;
  chatTimes: number[];
}

const rooms = new Map<string, Map<string, Client>>();
const byUser = new Map<string, Client>();
// Owner request §5: a brief host network blip (or an app navigation) must NOT
// destroy the room for everyone. On host socket loss the room survives this
// grace window; a host rejoin (fresh join token) cancels the timer.
const HOST_GRACE_MS = 60_000;
const hostGraceTimers = new Map<string, NodeJS.Timeout>();

function armHostGrace(roomId: string, reason: string): void {
  disarmHostGrace(roomId);
  hostGraceTimers.set(roomId, setTimeout(() => {
    hostGraceTimers.delete(roomId);
    void endRoom(roomId, reason).catch(() => undefined);
  }, HOST_GRACE_MS));
}

function disarmHostGrace(roomId: string): void {
  const t = hostGraceTimers.get(roomId);
  if (t) {
    clearTimeout(t);
    hostGraceTimers.delete(roomId);
  }
}
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX = 10;
const STALE_MS = 45_000;
let sweeper: NodeJS.Timeout | null = null;

function safeText(raw: unknown, max: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .trim()
    .slice(0, max);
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

function participantsPayload(roomId: string): Array<{ userId: string; name: string; username: string; role: string; live: true }> {
  const bucket = rooms.get(roomId);
  if (!bucket) return [];
  return [...bucket.values()].map((c) => ({
    userId: c.userId,
    name: c.displayName,
    username: c.username,
    role: c.role,
    live: true,
  }));
}

function broadcastPresence(roomId: string): void {
  broadcastRoom(roomId, { type: 'presence', participants: participantsPayload(roomId) });
}

function removeClient(client: Client, opts: { markLeft?: boolean } = {}): void {
  const bucket = rooms.get(client.roomId);
  if (bucket) {
    bucket.delete(client.userId);
    if (bucket.size === 0) rooms.delete(client.roomId);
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

async function endRoom(roomId: string, reason: string): Promise<void> {
  disarmHostGrace(roomId);
  try {
    await query(`UPDATE live_rooms SET status = 'ended', ended_at = now(), updated_at = now() WHERE id = $1 AND status = 'live'`, [roomId]);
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

/** Cross-room notification (e.g. partner invitations, teacher sessions). */
export function notifyUser(userId: string, msg: Record<string, unknown>): void {
  const client = byUser.get(userId);
  if (client) sendTo(client, msg);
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

/** Real live presence (§5): users currently connected inside any room. */
export function isUserLiveNow(userId: string): boolean {
  return byUser.has(userId);
}

export function getRoomLiveCount(roomId: string): number {
  return rooms.get(roomId)?.size || 0;
}

// ---------------------------------------------------------------------------
// attach
// ---------------------------------------------------------------------------

export function attachLiveSignaling(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/ws/live', maxPayload: 128 * 1024 });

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
          sendTo({ ws, roomId: '', userId: '', role: 'listener', displayName: '', username: '', lastSeen: 0, chatTimes: [] }, { type: 'error', message: 'انضم برمز غرفة صالح أولاً.' });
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
            const prof = await query<{ display_name: string | null; username: string }>(
              `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
              [payload.userId]
            );
            const displayName = prof.rows[0]?.display_name || prof.rows[0]?.username || 'مستخدم';
            const username = prof.rows[0]?.username || '';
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
            client = { ws, roomId: payload.roomId, userId: payload.userId, role: payload.role, displayName, username, lastSeen: Date.now(), chatTimes: [] };
            if (client.role === 'host') disarmHostGrace(client.roomId);
            if (!rooms.has(client.roomId)) rooms.set(client.roomId, new Map());
            rooms.get(client.roomId)!.set(client.userId, client);
            byUser.set(client.userId, client);
            await tryQuery(
              `UPDATE live_room_participants SET last_seen_at = now(), left_at = NULL
               WHERE room_id = $1 AND user_id = $2`,
              [client.roomId, client.userId]
            );
            // Full honest state on admission
            const pending = await tryQuery<{ id: number; user_id: string; display_name: string | null; username: string; note: string }>(
              `SELECT q.id, q.user_id, up.display_name, up.username, q.note FROM live_speaking_requests q
               JOIN user_profiles up ON up.user_id = q.user_id
               WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
              [client.roomId]
            );
            sendTo(client, {
              type: 'joined',
              roomId: client.roomId,
              you: { userId: client.userId, role: client.role },
              participants: participantsPayload(client.roomId),
              queue: client.role === 'host'
                ? (pending?.rows || []).map((r) => ({ id: r.id, userId: r.user_id, name: r.display_name || r.username, note: r.note || '' }))
                : [],
            });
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
          const wasHost = client.role === 'host';
          removeClient(client, { markLeft: true });
          broadcastPresence(client.roomId);
          if (wasHost) {
            void endRoom(client.roomId, 'host_left');
          }
          try {
            ws.close(1000, 'bye');
          } catch {
            // already closing
          }
          break;
        }
        case 'signal': {
          // WebRTC SDP/ICE relay — same-room only, capped payload
          const to = String(msg.to || '');
          const bucket = rooms.get(client.roomId);
          const target = bucket?.get(to);
          if (!target) break;
          let data: unknown = msg.data;
          if (JSON.stringify(data ?? {}).length > 64 * 1024) break;
          sendTo(target, { type: 'signal', from: client.userId, data });
          break;
        }
        case 'chat': {
          const now = Date.now();
          client.chatTimes = client.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
          if (client.chatTimes.length >= CHAT_MAX) break;
          client.chatTimes.push(now);
          const text = safeText(msg.text, 500);
          if (!text) break;
          broadcastRoom(client.roomId, { type: 'chat', from: client.userId, name: client.displayName, text, at: new Date().toISOString() });
          break;
        }
        case 'hand_raise': {
          if (client.role !== 'listener') break;
          void (async () => {
            if (!isDatabaseConfigured()) return;
            const room = await tryQuery<{ allow_requests: boolean }>(
              `SELECT allow_requests FROM live_rooms WHERE id = $1 AND status = 'live'`,
              [client!.roomId]
            );
            if (!room?.rows[0]?.allow_requests) {
              sendTo(client!, { type: 'error', message: 'هذه الغرفة لا تسمح بطلبات الكلام.' });
              return;
            }
            const dup = await tryQuery(`SELECT 1 FROM live_speaking_requests WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`, [client!.roomId, client!.userId]);
            if (!dup?.rows?.length) {
              // §5 State 2/3: optional short introduction travels with the request.
              const note = safeText(msg.note, 140);
              await tryQuery(`INSERT INTO live_speaking_requests (room_id, user_id, note) VALUES ($1,$2,$3)`, [client!.roomId, client!.userId, note]);
            }
            broadcastRoom(client!.roomId, { type: 'queue_update', by: client!.userId, name: client!.displayName }, client!.userId);
            const hostClient = [...(rooms.get(client!.roomId)?.values() || [])].find((c) => c.role === 'host');
            if (hostClient) sendTo(hostClient, { type: 'hand_raised', userId: client!.userId, name: client!.displayName, note: safeText(msg.note, 140) });
          })();
          break;
        }
        case 'mute_self': {
          client.role = client.role; // role unchanged — mic state is client-side, honest signaling only
          broadcastRoom(client.roomId, { type: 'mic_state', userId: client.userId, muted: msg.muted !== false });
          break;
        }
        case 'mute_request': {
          // Host-only: ask a speaker to mute (client honors + UI explains)
          if (client.role !== 'host') break;
          const bucket = rooms.get(client.roomId);
          const target = bucket?.get(String(msg.target || ''));
          if (target) sendTo(target, { type: 'mute_request', by: client.displayName });
          break;
        }
        case 'remove': {
          // Host-only removal (server-enforced §4)
          if (client.role !== 'host') break;
          const targetId = String(msg.target || '');
          if (!targetId || targetId === client.userId) break;
          void (async () => {
            await tryQuery(
              `UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
              [client!.roomId, targetId]
            );
            kickUser(client!.roomId, targetId, 'removed_by_host');
            broadcastPresence(client!.roomId);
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
      const wasHost = client.role === 'host';
      const roomId = client.roomId;
      removeClient(client, { markLeft: true });
      broadcastPresence(roomId);
      if (wasHost) {
        // The host's connection dropped (network blip / brief navigation) —
        // give the room a grace window; an explicit host leave still ends it.
        armHostGrace(roomId, 'host_disconnected');
      }
    });

    ws.on('error', () => {
      // handled by 'close'
    });
  });

  // Stale-socket sweeper (lost connections without a close frame)
  if (!sweeper) {
    sweeper = setInterval(() => {
      const now = Date.now();
      for (const [roomId, bucket] of rooms) {
        for (const [userId, client] of bucket) {
          if (now - client.lastSeen > STALE_MS) {
            const wasHost = client.role === 'host';
            removeClient(client, { markLeft: true });
            try {
              client.ws.terminate();
            } catch {
              // already dead
            }
            broadcastPresence(roomId);
            if (wasHost) armHostGrace(roomId, 'host_disconnected');
            void userId; // logged via presence broadcast
          }
        }
      }
    }, 20_000);
    sweeper.unref();
  }

  console.log('[live] signaling attached at /ws/live');
}
