// DeutschFlow Live Community — REST layer (brief §4, §5, §6, §7, §9).
//
// Every privileged action is enforced HERE on the server: room visibility,
// capacity, friends/class membership, host ownership and participant roles.
// The client never talks to the database directly and never receives a
// secret. Audio join is granted only as a short-lived, room-bound join
// token (liveJoinToken.ts) consumed by the WebSocket signaling layer.
//
// Honest product rules from the brief: real presence only (no fabricated
// online counts), real participants only, real history only (no invented
// skill scores), transient room state stays in the signaling layer.

import crypto from 'crypto';
import express from 'express';
import {
  authRateLimit,
  requireUserSession,
} from './webauthn.js';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';
import type { RouterRequest } from './routerTypes.js';
import { signLiveJoinToken } from './liveJoinToken.js';
import { pushToUser } from './pushRoutes.js';
import { CONVERSATION_TOPICS, topicsForLevel } from './conversationTopics.js';
import { hasServerTurnConfigured, resolveLiveIceServers } from './liveIceConfig.js';
import {
  broadcastRoom,
  closeRoom,
  forceClearRoomScreenShare,
  getRoomLiveCount,
  isUserLiveNow,
  kickUser,
  notifyModerators,
  notifyUser,
  updateClientModerator,
  updateClientRole,
} from './liveSignaling.js';

// ---------------------------------------------------------------------------
// Schema + topic seeding (idempotent; mirrors schema.sql additions)
// ---------------------------------------------------------------------------

let liveTablesReady = false;
async function ensureLiveTables(): Promise<boolean> {
  if (liveTablesReady) return true;
  if (!isDatabaseConfigured()) return false;
  try {
    await query(`CREATE TABLE IF NOT EXISTS live_classes (
      id          bigserial PRIMARY KEY,
      teacher_id  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      title       text NOT NULL,
      description text NOT NULL DEFAULT '',
      created_at  timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE TABLE IF NOT EXISTS live_class_students (
      class_id   bigint NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
      student_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
      added_at   timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (class_id, student_id)
    )`);
    await query(`CREATE TABLE IF NOT EXISTS live_rooms (
      id             text PRIMARY KEY,
      owner_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      title          text NOT NULL,
      description    text NOT NULL DEFAULT '',
      room_type      text NOT NULL DEFAULT 'public' CHECK (room_type IN ('public','friends','class')),
      cefr           text NOT NULL DEFAULT 'mixed',
      topic          text NOT NULL DEFAULT '',
      language       text NOT NULL DEFAULT 'de',
      capacity       integer NOT NULL DEFAULT 12 CHECK (capacity BETWEEN 2 AND 50),
      allow_requests boolean NOT NULL DEFAULT true,
      status         text NOT NULL DEFAULT 'live' CHECK (status IN ('live','scheduled','ended')),
      class_id       bigint REFERENCES live_classes(id) ON DELETE SET NULL,
      scheduled_at   timestamptz,
      started_at     timestamptz,
      ended_at       timestamptz,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_rooms_status ON live_rooms(status, room_type)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_rooms_owner ON live_rooms(owner_id)`);
    await query(`CREATE TABLE IF NOT EXISTS live_room_participants (
      room_id      text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      user_id      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      role         text NOT NULL DEFAULT 'listener' CHECK (role IN ('host','speaker','listener')),
      joined_at    timestamptz NOT NULL DEFAULT now(),
      left_at      timestamptz,
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, user_id)
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_participant_user ON live_room_participants(user_id, left_at)`);
    await query(`CREATE TABLE IF NOT EXISTS live_speaking_requests (
      id         bigserial PRIMARY KEY,
      room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
      created_at timestamptz NOT NULL DEFAULT now(),
      handled_at timestamptz
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_requests_room ON live_speaking_requests(room_id, status)`);
    await query(`CREATE TABLE IF NOT EXISTS live_partner_invitations (
      id           text PRIMARY KEY,
      sender_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      recipient_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
      room_id      text REFERENCES live_rooms(id) ON DELETE SET NULL,
      message      text NOT NULL DEFAULT '',
      expires_at   timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
      created_at   timestamptz NOT NULL DEFAULT now(),
      handled_at   timestamptz
    )`);
    await query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_live_invite_pending
      ON live_partner_invitations (sender_id, recipient_id) WHERE status = 'pending'`);
    await query(`CREATE TABLE IF NOT EXISTS live_shared_vocab (
      id         bigserial PRIMARY KEY,
      room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      creator_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      phrase_key text NOT NULL,
      phrase     text NOT NULL,
      meaning    text NOT NULL DEFAULT '',
      article    text NOT NULL DEFAULT '',
      plural     text NOT NULL DEFAULT '',
      example    text NOT NULL DEFAULT '',
      note       text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (room_id, phrase_key)
    )`);
    await query(`CREATE TABLE IF NOT EXISTS live_teacher_feedback (
      id               bigserial PRIMARY KEY,
      room_id          text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      student_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      teacher_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      attended         boolean NOT NULL DEFAULT true,
      note             text NOT NULL DEFAULT '',
      rubric           jsonb NOT NULL DEFAULT '{}'::jsonb,
      duration_minutes integer,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (room_id, student_id)
    )`);
    await query(`CREATE TABLE IF NOT EXISTS live_topics (
      id        bigserial PRIMARY KEY,
      cefr      text NOT NULL,
      category  text NOT NULL,
      title_ar  text NOT NULL,
      title_de  text NOT NULL,
      title_en  text NOT NULL,
      prompts   jsonb NOT NULL DEFAULT '[]'::jsonb,
      active    boolean NOT NULL DEFAULT true,
      UNIQUE (cefr, category)
    )`);
    await query(`ALTER TABLE live_classes ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_class_students ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_rooms ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_room_participants ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_speaking_requests ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_partner_invitations ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_shared_vocab ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_teacher_feedback ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_topics ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS app_notifications (
      id         bigserial PRIMARY KEY,
      user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      kind       text NOT NULL CHECK (kind IN ('live-invite','live-invite-result','live-class','live-reminder','live-room')),
      title      text NOT NULL,
      body       text NOT NULL DEFAULT '',
      data       jsonb NOT NULL DEFAULT '{}'::jsonb,
      read_at    timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_app_notif_user ON app_notifications(user_id, created_at DESC)`);
    await query(`ALTER TABLE app_notifications ENABLE ROW LEVEL SECURITY`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS reminder_30_sent boolean NOT NULL DEFAULT false`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS cover_data text`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 60`);
    // §7 shareable room links: opaque room-scoped invitation tokens.
    await query(`CREATE TABLE IF NOT EXISTS live_room_invites (
      id          bigserial PRIMARY KEY,
      token       text NOT NULL UNIQUE,
      room_id     text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      created_by  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      expires_at  timestamptz,
      revoked_at  timestamptz,
      created_at  timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_room_invites_room ON live_room_invites(room_id)`);
    // §6 meeting recordings: consent-gated composite recordings (mesh
    // topology → recorded at the authorizing moderator's client, coordinated
    // + stored server-side; bytes PRIVATE, playback session-verified).
    await query(`CREATE TABLE IF NOT EXISTS live_recordings (
      id               text PRIMARY KEY,
      room_id          text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      room_title       text NOT NULL DEFAULT '',
      recorded_by      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      duration_seconds integer NOT NULL DEFAULT 0,
      size_bytes       integer NOT NULL DEFAULT 0,
      mime             text NOT NULL DEFAULT 'video/webm',
      participants     integer NOT NULL DEFAULT 0,
      status           text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','failed')),
      data             bytea NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_recordings_room ON live_recordings(room_id, created_at DESC)`);
    await query(`ALTER TABLE live_room_participants ADD COLUMN IF NOT EXISTS is_moderator boolean NOT NULL DEFAULT false`);
    await query(`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS interests text NOT NULL DEFAULT ''`);
    await query(`ALTER TABLE live_speaking_requests ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT ''`);
    await query(`ALTER TABLE live_teacher_feedback ADD COLUMN IF NOT EXISTS suggestions text NOT NULL DEFAULT ''`);
    // Ensure speaking request status constraint allows 'cancelled' cleanly on existing DBs
    await query(`DO $$
    BEGIN
      ALTER TABLE live_speaking_requests DROP CONSTRAINT IF EXISTS live_speaking_requests_status_check;
      ALTER TABLE live_speaking_requests ADD CONSTRAINT live_speaking_requests_status_check
        CHECK (status IN ('pending','approved','declined','cancelled'));
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$`);
    await query(`CREATE TABLE IF NOT EXISTS live_stage_invitations (
      id             bigserial PRIMARY KEY,
      room_id        text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      target_user_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      invited_by     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
      created_at     timestamptz NOT NULL DEFAULT now(),
      responded_at   timestamptz
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_stage_invites_target ON live_stage_invitations(room_id, target_user_id, status)`);
    await query(`ALTER TABLE live_stage_invitations ENABLE ROW LEVEL SECURITY`);
    await seedTopics();
    liveTablesReady = true;
    return true;
  } catch (err) {
    console.warn('[live] table setup failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

let topicsSeeded = false;
async function seedTopics(): Promise<void> {
  if (topicsSeeded) return;
  topicsSeeded = true;
  try {
    for (const t of CONVERSATION_TOPICS) {
      await query(
        `INSERT INTO live_topics (cefr, category, title_ar, title_de, title_en, prompts)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (cefr, category) DO NOTHING`,
        [t.cefr, t.category, t.titleAr, t.titleDe, t.titleEn, JSON.stringify({
          ar: t.promptsAr, de: t.promptsDe, en: t.promptsEn,
        })]
      );
    }
  } catch {
    // seeding is best-effort; the API degrades to an empty library
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function newId(): string {
  return crypto.randomBytes(9).toString('base64url');
}

function sanitize(raw: unknown, max: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .trim()
    .slice(0, max);
}

const CEFR_LEVELS = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'mixed']);

/** Write ONE inbox row (the 🔔 notification center) + device push + a live
 *  WebSocket nudge. This is how invitations, results, class sessions and
 *  scheduled reminders actually reach the user (owner request: the request
 *  must arrive AT the bell with accept/decline available in place). */
export async function pushInbox(userId: string, kind: string, title: string, body: string, data: Record<string, unknown> = {}): Promise<void> {
  try {
    await query(
      `INSERT INTO app_notifications (user_id, kind, title, body, data) VALUES ($1,$2,$3,$4,$5::jsonb)`,
      [userId, kind, title, body, JSON.stringify(data)]
    );
  } catch {
    // inbox write failure must never break the action itself
  }
  pushToUser(userId, { title, message: body, tag: `df-live-${kind}`, kind: 'live', deepLink: '/#notifications' });
  notifyUser(userId, { type: 'inbox_new', kind, title, body, data });
}

interface RoomRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  room_type: 'public' | 'friends' | 'class';
  cefr: string;
  topic: string;
  language: string;
  capacity: number;
  duration_minutes?: number | null;
  allow_requests: boolean;
  status: 'live' | 'scheduled' | 'ended';
  class_id: number | null;
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

function publicRoom(r: RoomRow, extra: Record<string, unknown> = {}) {
  return {
    id: r.id,
    ownerId: r.owner_id,
    title: r.title,
    description: r.description || '',
    roomType: r.room_type,
    cefr: r.cefr,
    topic: r.topic || '',
    language: r.language,
    capacity: r.capacity,
    durationMinutes: Number(r.duration_minutes) || 60,
    allowRequests: r.allow_requests,
    status: r.status,
    classId: r.class_id,
    scheduledAt: r.scheduled_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    createdAt: r.created_at,
    ...extra,
  };
}

async function loadRoom(roomId: string): Promise<RoomRow | null> {
  const res = await query<RoomRow>(`SELECT * FROM live_rooms WHERE id = $1`, [roomId]);
  return res.rows[0] || null;
}

/** Active participants (joined, not left) with profile names & moderator status. */
async function activeParticipants(roomId: string): Promise<Array<{
  userId: string;
  username: string;
  displayName: string;
  name: string;
  role: string;
  isModerator: boolean;
  avatarV: number;
  joinedAt: string;
}>> {
  const res = await query<{
    user_id: string;
    username: string;
    display_name: string | null;
    role: string;
    is_moderator: boolean;
    updated_at: string | null;
    joined_at: string;
  }>(
    `SELECT p.user_id, up.username, up.display_name, p.role, p.is_moderator, up.updated_at, p.joined_at
     FROM live_room_participants p
     JOIN user_profiles up ON up.user_id = p.user_id
     WHERE p.room_id = $1 AND p.left_at IS NULL
     ORDER BY p.joined_at ASC`,
    [roomId]
  );
  return res.rows.map((r) => ({
    userId: r.user_id,
    username: r.username,
    displayName: r.display_name || r.username,
    name: r.display_name || r.username,
    role: r.role,
    isModerator: r.role === 'host' ? true : Boolean(r.is_moderator),
    avatarV: Date.parse(String(r.updated_at || '')) || 0,
    joinedAt: r.joined_at,
  }));
}

async function canModerateRoom(room: RoomRow, userId: string): Promise<boolean> {
  if (room.owner_id === userId) return true;
  const mod = await tryQuery<{ is_moderator: boolean }>(
    `SELECT is_moderator FROM live_room_participants WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
    [room.id, userId]
  );
  return Boolean(mod?.rows[0]?.is_moderator);
}

/** Are two users accepted friends (either direction)? */
async function areFriends(a: string, b: string): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM friendships WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1) LIMIT 1`,
    [a, b]
  );
  return res.rows.length > 0;
}

/** Is the user an active member of the class? */
async function isClassMember(classId: number, userId: string): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM live_class_students WHERE class_id = $1 AND student_id = $2 AND status = 'active' LIMIT 1`,
    [classId, userId]
  );
  return res.rows.length > 0;
}

/** Expire stale pending invitations (honest lifecycle). */
async function expireInvitations(): Promise<void> {
  await tryQuery(
    `UPDATE live_partner_invitations SET status = 'expired', handled_at = now()
     WHERE status = 'pending' AND expires_at <= now()`
  );
}

/** Close-out helper: mark remaining participants as left + log learning history. */
async function closeParticipantRows(roomId: string, exceptUserId: string | null = null): Promise<void> {
  const res = await query<{ user_id: string; role: string; joined_at: string }>(
    `SELECT user_id, role, joined_at FROM live_room_participants
     WHERE room_id = $1 AND left_at IS NULL ${exceptUserId ? 'AND user_id <> $2' : ''}`,
    exceptUserId ? [roomId, exceptUserId] : [roomId]
  );
  for (const row of res.rows) {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(row.joined_at).getTime()) / 60000));
    await tryQuery(
      `UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [roomId, row.user_id]
    );
    if (minutes >= 1) {
      // §7D speaking activity history — real participation only, no skill scores
      await tryQuery(
        `INSERT INTO learning_history (user_id, activity_type, details)
         VALUES ($1, 'live_speaking', $2::jsonb)`,
        [row.user_id, JSON.stringify({ roomId, minutes, role: row.role, at: new Date().toISOString() })]
      );
    }
  }
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------

export function createLiveCommunityRouter(): express.Router {
  const router = express.Router();

  // ----- capability probe -----
  router.get('/api/live/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      enabled: isDatabaseConfigured(),
      topics: true,
      audio: 'webrtc-mesh',
      hasTurn: hasServerTurnConfigured(),
    });
  });

  // ----- authenticated ICE / TURN server resolver (never exposes secrets publicly) -----
  router.get('/api/live/ice-servers', requireUserSession, async (req: RouterRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = req.userSession!;
    try {
      const config = await resolveLiveIceServers(session.sub);
      res.json({
        iceServers: config.iceServers,
        hasTurn: config.hasTurn,
        ttlSeconds: config.ttlSeconds,
      });
    } catch {
      res.json({
        iceServers: [
          { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
        ],
        hasTurn: false,
        ttlSeconds: 300,
      });
    }
  });

  // ----- conversation topic library (§7A) -----
  router.get('/api/live/topics', requireUserSession, async (req, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ topics: [] });
      return;
    }
    const cefr = sanitize(req.query.cefr, 8) || 'mixed';
    const res2 = await tryQuery<{
      id: number; cefr: string; category: string; title_ar: string; title_de: string; title_en: string; prompts: { ar: string[]; de: string[]; en: string[] };
    }>(
      `SELECT id, cefr, category, title_ar, title_de, title_en, prompts FROM live_topics
       WHERE active = true AND (cefr = $1 OR cefr = 'mixed') ORDER BY id`,
      [cefr]
    );
    const rows = res2?.rows || [];
    // Fallback to the in-code library if the DB seed is unavailable
    const topics = rows.length > 0
      ? rows.map((r) => ({
          id: r.id, cefr: r.cefr, category: r.category,
          title: { ar: r.title_ar, de: r.title_de, en: r.title_en },
          prompts: r.prompts || { ar: [], de: [], en: [] },
        }))
      : topicsForLevel(cefr).map((t, i) => ({
          id: -1 - i, cefr: t.cefr, category: t.category,
          title: { ar: t.titleAr, de: t.titleDe, en: t.titleEn },
          prompts: { ar: t.promptsAr, de: t.promptsDe, en: t.promptsEn },
        }));
    res.json({ topics });
  });

  // ----- rooms: create -----
  router.post('/api/live/rooms', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const body = (req.body || {}) as Record<string, unknown>;
    const title = sanitize(body.title, 80);
    if (!title) {
      res.status(400).json({ error: 'اكتب عنوان الغرفة أولاً.' });
      return;
    }
    const roomType = ['public', 'friends', 'class'].includes(String(body.roomType)) ? String(body.roomType) : 'public';
    const cefr = CEFR_LEVELS.has(String(body.cefr)) ? String(body.cefr) : 'mixed';
    const capacity = Math.min(50, Math.max(2, Number(body.capacity) || 12));
    const durationMinutes = Math.min(240, Math.max(10, Number(body.durationMinutes) || 60));
    const allowRequests = body.allowRequests !== false;
    const rawSched = body.scheduledAt ? new Date(String(body.scheduledAt)) : null;
    const scheduledAt = rawSched && Number.isFinite(rawSched.getTime()) ? rawSched : null;
    const description = sanitize(body.description, 300);
    const topic = sanitize(body.topic, 160);
    // Cover visual: JPG/PNG/WEBP data URL up to ~280 KB of base64.
    let coverData = '';
    const rawCover = String(body.coverData || '');
    if (rawCover.startsWith('data:image/') && rawCover.length <= 280_000) {
      coverData = rawCover;
    }
    let classId: number | null = null;
    if (roomType === 'class') {
      classId = Number(body.classId) || null;
      if (!classId) {
        res.status(400).json({ error: 'اختر الفصل الدراسي لهذه الغرفة.' });
        return;
      }
      const own = await query(`SELECT 1 FROM live_classes WHERE id = $1 AND teacher_id = $2`, [classId, session.sub]);
      if (own.rows.length === 0) {
        res.status(403).json({ error: 'هذا الفصل لا يخصك — لا يمكن إنشاء غرفة صفية له.' });
        return;
      }
    }
    const id = newId();
    const status = scheduledAt && scheduledAt.getTime() > Date.now() ? 'scheduled' : 'live';
    await query(
      `INSERT INTO live_rooms (id, owner_id, title, description, room_type, cefr, topic, capacity, duration_minutes, allow_requests, status, class_id, scheduled_at, started_at, cover_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, session.sub, title, description, roomType, cefr, topic, capacity, durationMinutes, allowRequests, status, classId,
       status === 'scheduled' ? scheduledAt : null, status === 'live' ? new Date().toISOString() : null, coverData]
    );
    await query(
      `INSERT INTO live_room_participants (room_id, user_id, role, is_moderator) VALUES ($1,$2,'host',true)`,
      [id, session.sub]
    );
    const room = await loadRoom(id);
    res.status(201).json({ ok: true, room: room ? publicRoom(room, { participants: 1, liveCount: 1, hasCover: Boolean(coverData) }) : null });
  });

  // ----- rooms: discovery (visibility enforced server-side) -----
  router.get('/api/live/rooms', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ rooms: [] });
      return;
    }
    await expireInvitations();
    const session = req.userSession!;
    const cefr = sanitize(req.query.cefr, 8);
    const type = sanitize(req.query.type, 12);
    const qText = sanitize(req.query.q, 60);
    const params: unknown[] = [session.sub];
    let visibility = `(r.room_type = 'public'
        OR (r.room_type = 'friends' AND (r.owner_id = $1 OR EXISTS (
          SELECT 1 FROM friendships f WHERE (f.user_id = $1 AND f.friend_id = r.owner_id) OR (f.user_id = r.owner_id AND f.friend_id = $1)
        )))
        OR (r.room_type = 'class' AND (r.owner_id = $1 OR (r.class_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM live_class_students cs WHERE cs.class_id = r.class_id AND cs.student_id = $1 AND cs.status = 'active'
        )))))`;
    params.push(cefr);
    visibility += ` AND ($2 = '' OR ($2 = 'C1+' AND r.cefr IN ('C1','C2')) OR r.cefr = $2)`;
    params.push(type);
    visibility += ` AND ($3 = '' OR r.room_type = $3)`;
    params.push(qText);
    visibility += ` AND ($4 = '' OR r.title ILIKE '%' || $4 || '%' OR r.topic ILIKE '%' || $4 || '%' OR r.description ILIKE '%' || $4 || '%' OR up.username ILIKE '%' || $4 || '%' OR up.display_name ILIKE '%' || $4 || '%')`;

    const rows = await query<Record<string, unknown>>(
      `SELECT r.*, up.username AS owner_username, up.display_name AS owner_name, up.updated_at AS owner_updated_at,
              (SELECT count(*) FROM live_room_participants p WHERE p.room_id = r.id AND p.left_at IS NULL) AS participant_count,
              (SELECT count(*) FROM live_room_participants p WHERE p.room_id = r.id AND p.left_at IS NULL AND p.role IN ('host','speaker')) AS speaker_count,
              (SELECT coalesce(json_agg(sub ORDER BY sub."joinedAt" ASC), '[]'::json) FROM (
                SELECT p2.user_id AS "userId", up2.username, coalesce(up2.display_name, up2.username) AS "displayName", p2.role,
                       floor(extract(epoch from up2.updated_at)*1000)::bigint AS "avatarV", p2.joined_at AS "joinedAt"
                FROM live_room_participants p2
                JOIN user_profiles up2 ON up2.user_id = p2.user_id
                WHERE p2.room_id = r.id AND p2.left_at IS NULL
                ORDER BY (p2.role = 'host') DESC, (p2.role = 'speaker') DESC, p2.joined_at ASC
                LIMIT 4
              ) sub) AS participant_previews
       FROM live_rooms r JOIN user_profiles up ON up.user_id = r.owner_id
       WHERE r.status IN ('live','scheduled') AND ${visibility}
       ORDER BY (r.owner_id = $1 AND r.status = 'live') DESC, r.status = 'live' DESC, r.created_at DESC
       LIMIT 60`,
      params
    );
    const rooms = rows.rows.map((r) => {
      const room = r as unknown as RoomRow & {
        owner_username: string;
        owner_name: string | null;
        owner_updated_at: string | null;
        participant_count: string;
        speaker_count: string;
        participant_previews: Array<{ userId: string; username: string; displayName: string; role: string; avatarV: number }>;
        cover_data?: string;
      };
      const hasCover = Boolean(room.cover_data && room.cover_data.length > 0);
      delete room.cover_data;
      return publicRoom(room, {
        isOwner: room.owner_id === session.sub,
        hostName: room.owner_name || room.owner_username,
        hostUsername: room.owner_username,
        hostAvatarV: Date.parse(String(room.owner_updated_at || '')) || 0,
        participants: Number(room.participant_count) || 0,
        speakerCount: Number(room.speaker_count) || 0,
        liveCount: getRoomLiveCount(room.id),
        hasCover,
        participantPreviews: Array.isArray(room.participant_previews) ? room.participant_previews : [],
      });
    });
    res.json({ rooms });
  });

  // ----- rooms: settings update (host or moderator) -----
  router.patch('/api/live/rooms/:id', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status === 'ended') {
      res.status(404).json({ error: 'الغرفة غير متاحة.' });
      return;
    }
    if (!(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'تعديل إعدادات الغرفة يخص المضيف أو المشرف فقط.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const title = body.title !== undefined ? (sanitize(body.title, 80) || room.title) : room.title;
    const topic = body.topic !== undefined ? sanitize(body.topic, 160) : room.topic;
    const description = body.description !== undefined ? sanitize(body.description, 300) : room.description;
    const cefr = body.cefr !== undefined && CEFR_LEVELS.has(String(body.cefr)) ? String(body.cefr) : room.cefr;
    const capacity = body.capacity !== undefined ? Math.min(50, Math.max(2, Number(body.capacity) || room.capacity)) : room.capacity;
    const durationMinutes = body.durationMinutes !== undefined
      ? Math.min(240, Math.max(10, Number(body.durationMinutes) || Number(room.duration_minutes) || 60))
      : (Number(room.duration_minutes) || 60);
    const allowRequests = body.allowRequests !== undefined ? body.allowRequests !== false : room.allow_requests;

    await query(
      `UPDATE live_rooms
       SET title = $2, topic = $3, description = $4, cefr = $5, capacity = $6, duration_minutes = $7, allow_requests = $8, updated_at = now()
       WHERE id = $1`,
      [room.id, title, topic, description, cefr, capacity, durationMinutes, allowRequests]
    );
    const updated = await loadRoom(room.id);
    if (updated) {
      const payloadRoom = publicRoom(updated);
      broadcastRoom(room.id, { type: 'room_updated', room: payloadRoom });
      res.json({ ok: true, room: payloadRoom });
    } else {
      res.json({ ok: true });
    }
  });

  // ----- rooms: cover visual bytes (public image URL for <img> tags) -----
  router.get('/api/live/rooms/:id/cover', async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(404).end();
      return;
    }
    try {
      const row = await query<{ cover_data: string | null }>(
        `SELECT cover_data FROM live_rooms WHERE id = $1`,
        [sanitize(req.params.id, 40)]
      );
      const data = row.rows[0]?.cover_data || '';
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(data);
      if (!m) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', m[1]);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(m[2], 'base64'));
    } catch {
      res.status(404).end();
    }
  });

  // ----- rooms: join authorization → short-lived token (§9) -----
  router.post('/api/live/rooms/:id/join', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.' });
      return;
    }
    if (room.status === 'ended') {
      res.status(410).json({ error: 'انتهت هذه الغرفة بالفعل.', code: 'ROOM_ENDED' });
      return;
    }
    if (room.status === 'scheduled') {
      res.status(409).json({ error: 'هذه الغرفة مجدولة بعد — ستصلك إشعاراتها.', code: 'ROOM_SCHEDULED' });
      return;
    }
    // Type-based membership checks (server-enforced)
    if (room.room_type === 'friends' && room.owner_id !== session.sub && !(await areFriends(session.sub, room.owner_id))) {
      // An explicitly invited participant (host-selected at invite time, e.g.
      // an accepted partner invitation) may enter without being a friend.
      const invited = await query(
        `SELECT 1 FROM live_room_participants WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL LIMIT 1`,
        [room.id, session.sub]
      );
      if (invited.rows.length === 0) {
        res.status(403).json({ error: 'هذه غرفة أصدقاء خاصة — الدخول للأصدقاء فقط.', code: 'NOT_FRIEND' });
        return;
      }
    }
    if (room.room_type === 'class' && room.class_id && room.owner_id !== session.sub && !(await isClassMember(room.class_id, session.sub))) {
      res.status(403).json({ error: 'هذه غرفة صفية — الدخول لطلاب الفصل فقط.', code: 'NOT_STUDENT' });
      return;
    }
    // Capacity (host reconnect always allowed)
    const existing = await query<{ role: string; is_moderator: boolean; left_at: string | null }>(
      `SELECT role, is_moderator, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    const isHost = room.owner_id === session.sub;
    if (!isHost && (!existing.rows[0] || existing.rows[0].left_at)) {
      const liveCount = getRoomLiveCount(room.id);
      const rowsActive = await query<{ c: string }>(
        `SELECT count(*)::text AS c FROM live_room_participants WHERE room_id = $1 AND left_at IS NULL`,
        [room.id]
      );
      const active = Math.max(liveCount, Number(rowsActive.rows[0]?.c) || 0);
      if (active >= room.capacity) {
        res.status(409).json({ error: 'الغرفة ممتلئة — لا توجد أماكن الآن.', code: 'ROOM_FULL' });
        return;
      }
    }
    const role: 'host' | 'speaker' | 'listener' = isHost ? 'host' : ((existing.rows[0]?.role as 'speaker' | 'listener') || 'listener');
    const isModerator = isHost ? true : Boolean(existing.rows[0]?.is_moderator);
    if (existing.rows[0]) {
      await query(
        `UPDATE live_room_participants SET left_at = NULL, role = $3, is_moderator = $4, joined_at = now(), last_seen_at = now()
         WHERE room_id = $1 AND user_id = $2`,
        [room.id, session.sub, role, isModerator]
      );
    } else {
      await query(
        `INSERT INTO live_room_participants (room_id, user_id, role, is_moderator) VALUES ($1,$2,$3,$4)`,
        [room.id, session.sub, role, isModerator]
      );
    }
    const hostProf = await query<{ display_name: string | null; username: string; updated_at: string | null }>(
      `SELECT display_name, username, updated_at FROM user_profiles WHERE user_id = $1`,
      [room.owner_id]
    );
    const token = signLiveJoinToken({ roomId: room.id, userId: session.sub, role, isModerator });
    const participants = await activeParticipants(room.id);
    const pendingInviteRes =
      role === 'listener'
        ? await tryQuery<{ id: number; invited_by: string; by_name: string | null; by_username: string }>(
            `SELECT s.id, s.invited_by, up.display_name AS by_name, up.username AS by_username
             FROM live_stage_invitations s
             JOIN user_profiles up ON up.user_id = s.invited_by
             WHERE s.room_id = $1 AND s.target_user_id = $2 AND s.status = 'pending'
             ORDER BY s.created_at DESC LIMIT 1`,
            [room.id, session.sub]
          )
        : null;
    const invRow = pendingInviteRes?.rows?.[0];
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({
      ok: true,
      joinToken: token,
      role,
      isModerator,
      wsPath: '/ws/live',
      pendingStageInvite: invRow
        ? {
            inviteId: Number(invRow.id),
            roomId: room.id,
            roomTitle: room.title,
            byUserId: invRow.invited_by,
            byName: invRow.by_name || invRow.by_username || '',
          }
        : null,
      room: publicRoom(room, {
        hostName: hostProf.rows[0]?.display_name || hostProf.rows[0]?.username || '',
        hostUsername: hostProf.rows[0]?.username || '',
        hostAvatarV: Date.parse(String(hostProf.rows[0]?.updated_at || '')) || 0,
        hasCover: Boolean((room as unknown as { cover_data?: string }).cover_data),
        participants: participants.length,
        liveCount: getRoomLiveCount(room.id),
        participantList: participants,
      }),
    });
  });

  // ----- rooms: leave (even Host temporary leave preserves the live room!) -----
  router.post('/api/live/rooms/:id/leave', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room) {
      res.json({ ok: true });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (body.endRoom === true && room.owner_id === session.sub && room.status === 'live') {
      await query(`UPDATE live_rooms SET status = 'ended', ended_at = now(), updated_at = now() WHERE id = $1`, [room.id]);
      await closeParticipantRows(room.id, session.sub);
      await query(`UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2`, [room.id, session.sub]);
      closeRoom(room.id, 'host_ended');
      res.json({ ok: true, ended: true });
      return;
    }
    await query(
      `UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [room.id, session.sub]
    );
    const participants = await activeParticipants(room.id);
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({ ok: true, ended: false });
  });

  // ----- rooms: end (host) -----
  router.post('/api/live/rooms/:id/end', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.' });
      return;
    }
    if (room.owner_id !== session.sub) {
      res.status(403).json({ error: 'إغلاق الغرفة يخص المضيف فقط.' });
      return;
    }
    await query(`UPDATE live_rooms SET status = 'ended', ended_at = now(), updated_at = now() WHERE id = $1`, [room.id]);
    await closeParticipantRows(room.id, session.sub);
    closeRoom(room.id, 'host_ended');
    res.json({ ok: true });
  });

  // ----- rooms: guaranteed REST fallback to stop active screen share / toggle host lock -----
  router.post('/api/live/rooms/:id/screen-share/stop', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة لم تعد نشطة.' });
      return;
    }
    const isHost = room.owner_id === session.sub;
    const targetUserId =
      typeof (req.body || {}).targetUserId === 'string' && (req.body || {}).targetUserId
        ? String((req.body || {}).targetUserId)
        : undefined;
    const lockRoom =
      typeof (req.body || {}).lockRoom === 'boolean' ? Boolean((req.body || {}).lockRoom) : undefined;
    forceClearRoomScreenShare(room.id, session.sub, { isHost, targetUserId, lockRoom });
    res.json({ ok: true });
  });

  // ----- rooms: participant role change (host or moderator) -----
  router.post('/api/live/rooms/:id/role', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'إدارة الأدوار تخص المضيف أو المشرف فقط.' });
      return;
    }
    const target = String((req.body || {}).target || '');
    const role = String((req.body || {}).role || '') as 'speaker' | 'listener';
    if (!target || target === room.owner_id || !['speaker', 'listener'].includes(role)) {
      res.status(400).json({ error: 'طلب تغيير دور غير صالح.' });
      return;
    }
    await query(
      `UPDATE live_room_participants SET role = $3, last_seen_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [room.id, target, role]
    );
    if (role === 'speaker') {
      await query(
        `UPDATE live_speaking_requests SET status = 'approved', handled_at = now()
         WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`,
        [room.id, target]
      );
      const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; note: string }>(
        `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.note FROM live_speaking_requests q
         JOIN user_profiles up ON up.user_id = q.user_id
         WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
        [room.id]
      );
      notifyModerators(room.id, {
        type: 'queue',
        items: pending.rows.map((r) => ({
          id: Number(r.id),
          userId: r.user_id,
          name: r.display_name || r.username,
          username: r.username,
          germanLevel: r.german_level || '',
          note: String(r.note || ''),
        })),
      });
    }
    updateClientRole(room.id, target, role);
    broadcastRoom(room.id, { type: 'role_change', userId: target, role });
    const participants = await activeParticipants(room.id);
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({ ok: true });
  });

  // ----- rooms: host/mod sends a stage invitation (listener accepts or declines) -----
  router.post('/api/live/rooms/:id/stage-invite', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'دعوة المشاركين للمسرح تخص المضيف أو المشرف فقط.' });
      return;
    }
    const target = String((req.body || {}).target || '');
    if (!target || target === session.sub || target === room.owner_id) {
      res.status(400).json({ error: 'حدد مستمعاً صالحاً لدعوته للمسرح.' });
      return;
    }
    const targetRow = await query<{ role: string; left_at: string | null }>(
      `SELECT role, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, target]
    );
    if (!targetRow.rows[0] || targetRow.rows[0].left_at) {
      res.status(404).json({ error: 'المشارك غير موجود في الغرفة حالياً.' });
      return;
    }
    if (targetRow.rows[0].role !== 'listener') {
      res.status(409).json({ error: 'المشارك على المسرح بالفعل.' });
      return;
    }
    await query(
      `UPDATE live_stage_invitations SET status = 'cancelled', responded_at = now()
       WHERE room_id = $1 AND target_user_id = $2 AND status = 'pending'`,
      [room.id, target]
    );
    const ins = await query<{ id: number }>(
      `INSERT INTO live_stage_invitations (room_id, target_user_id, invited_by) VALUES ($1,$2,$3) RETURNING id`,
      [room.id, target, session.sub]
    );
    const inviteId = Number(ins.rows[0].id);
    const inviter = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const byName = inviter.rows[0]?.display_name || inviter.rows[0]?.username || 'المضيف';
    notifyUser(target, {
      type: 'stage_invite',
      inviteId,
      roomId: room.id,
      roomTitle: room.title,
      byUserId: session.sub,
      byName,
    });
    await pushInbox(
      target,
      'live-room',
      'دعوة للصعود إلى المسرح 🎙️',
      `${byName} يدعوك للصعود إلى المسرح والتحدث في "${room.title}".`,
      { roomId: room.id, inviteId }
    );
    res.json({ ok: true, inviteId });
  });

  // ----- rooms: listener accepts or declines a stage invitation -----
  router.post('/api/live/rooms/:id/stage-invite/respond', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة لم تعد نشطة.' });
      return;
    }
    const inviteId = Number((req.body || {}).inviteId) || 0;
    const decision = String((req.body || {}).decision || '');
    if (!inviteId || !['accepted', 'declined'].includes(decision)) {
      res.status(400).json({ error: 'قرار غير صالح.' });
      return;
    }
    const upd = await query<{ id: number }>(
      `UPDATE live_stage_invitations SET status = $4, responded_at = now()
       WHERE id = $1 AND room_id = $2 AND target_user_id = $3 AND status = 'pending'
       RETURNING id`,
      [inviteId, room.id, session.sub, decision]
    );
    if (upd.rows.length === 0) {
      res.status(404).json({ error: 'الدعوة غير موجودة أو تم الرد عليها.' });
      return;
    }
    const prof = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const targetName = prof.rows[0]?.display_name || prof.rows[0]?.username || 'مشارك';
    if (decision === 'accepted') {
      await query(
        `UPDATE live_room_participants SET role = 'speaker', last_seen_at = now()
         WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
        [room.id, session.sub]
      );
      await query(
        `UPDATE live_speaking_requests SET status = 'approved', handled_at = now()
         WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`,
        [room.id, session.sub]
      );
      updateClientRole(room.id, session.sub, 'speaker');
      broadcastRoom(room.id, { type: 'role_change', userId: session.sub, role: 'speaker' });
      const participants = await activeParticipants(room.id);
      broadcastRoom(room.id, {
        type: 'presence',
        participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
      });
      const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; note: string }>(
        `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.note FROM live_speaking_requests q
         JOIN user_profiles up ON up.user_id = q.user_id
         WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
        [room.id]
      );
      notifyModerators(room.id, {
        type: 'queue',
        items: pending.rows.map((r) => ({
          id: Number(r.id),
          userId: r.user_id,
          name: r.display_name || r.username,
          username: r.username,
          germanLevel: r.german_level || '',
          note: String(r.note || ''),
        })),
      });
    }
    notifyModerators(room.id, {
      type: 'stage_invite_result',
      inviteId,
      targetUserId: session.sub,
      targetName,
      decision,
    });
    res.json({ ok: true, decision });
  });

  // ----- rooms: speaker voluntarily returns from stage to listener mode -----
  router.post('/api/live/rooms/:id/step-down', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة لم تعد نشطة.' });
      return;
    }
    if (room.owner_id === session.sub) {
      res.status(400).json({ error: 'لا يمكن للمضيف مغادرة دوره كمضيف في الغرفة.' });
      return;
    }
    const mine = await query<{ role: string; left_at: string | null }>(
      `SELECT role, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    if (!mine.rows[0] || mine.rows[0].left_at || mine.rows[0].role !== 'speaker') {
      res.status(409).json({ error: 'أنت لست متحدثاً على المسرح حالياً.' });
      return;
    }
    await query(
      `UPDATE live_room_participants SET role = 'listener', last_seen_at = now()
       WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [room.id, session.sub]
    );
    updateClientRole(room.id, session.sub, 'listener');
    broadcastRoom(room.id, { type: 'role_change', userId: session.sub, role: 'listener' });
    const participants = await activeParticipants(room.id);
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({ ok: true, role: 'listener' });
  });

  // ----- rooms: assign or remove moderator (host-only) -----
  router.post('/api/live/rooms/:id/moderator', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.owner_id !== session.sub) {
      res.status(403).json({ error: 'تعيين المشرفين يخص المضيف فقط.' });
      return;
    }
    const target = String((req.body || {}).target || '');
    const isModerator = Boolean((req.body || {}).isModerator);
    if (!target || target === room.owner_id) {
      res.status(400).json({ error: 'حدد مشاركاً صالحاً.' });
      return;
    }
    const upd = await query(
      `UPDATE live_room_participants SET is_moderator = $3, last_seen_at = now()
       WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [room.id, target, isModerator]
    );
    if ((upd.rowCount || 0) === 0) {
      res.status(404).json({ error: 'المشارك غير موجود في الغرفة حالياً.' });
      return;
    }
    await updateClientModerator(room.id, target, isModerator);
    broadcastRoom(room.id, { type: 'moderator_change', userId: target, isModerator });
    const participants = await activeParticipants(room.id);
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({ ok: true, isModerator });
  });

  // ----- rooms: remove participant (host or moderator) -----
  router.post('/api/live/rooms/:id/remove', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'الإخراج من الغرفة يخص المضيف أو المشرف فقط.' });
      return;
    }
    const target = String((req.body || {}).target || '');
    if (!target || target === session.sub || target === room.owner_id) {
      res.status(400).json({ error: 'حدد مشاركاً صالحاً.' });
      return;
    }
    await query(
      `UPDATE live_room_participants SET left_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [room.id, target]
    );
    await query(`UPDATE live_speaking_requests SET status = 'declined', handled_at = now() WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`, [room.id, target]);
    kickUser(room.id, target, 'removed_by_host');
    const participants = await activeParticipants(room.id);
    broadcastRoom(room.id, {
      type: 'presence',
      participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
    });
    res.json({ ok: true });
  });

  // ----- speaking requests (hand-raise queue) -----
  router.post('/api/live/rooms/:id/hand', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة غير متاحة.' });
      return;
    }
    if (!room.allow_requests) {
      res.status(403).json({ error: 'هذه الغرفة لا تسمح بطلبات الكلام.' });
      return;
    }
    const mine = await query<{ role: string; left_at: string | null }>(
      `SELECT role, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    if (!mine.rows[0] || mine.rows[0].left_at || mine.rows[0].role !== 'listener') {
      res.status(409).json({ error: 'أنت متحدث بالفعل أو لست في الغرفة.' });
      return;
    }
    const note = sanitize((req.body || {}).note, 140);
    const dup = await query(`SELECT 1 FROM live_speaking_requests WHERE room_id = $1 AND user_id = $2 AND status = 'pending'`, [room.id, session.sub]);
    if (dup.rows.length === 0) {
      await query(`INSERT INTO live_speaking_requests (room_id, user_id, note) VALUES ($1,$2,$3)`, [room.id, session.sub, note]);
    }
    const profile = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`, [session.sub]
    );
    const displayName = profile.rows[0]?.display_name || profile.rows[0]?.username || '';
    const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; note: string }>(
      `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.note FROM live_speaking_requests q
       JOIN user_profiles up ON up.user_id = q.user_id
       WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
      [room.id]
    );
    const items = pending.rows.map((r) => ({
      id: Number(r.id),
      userId: r.user_id,
      name: r.display_name || r.username,
      username: r.username,
      germanLevel: r.german_level || '',
      note: String(r.note || ''),
    }));
    broadcastRoom(room.id, { type: 'queue_update', by: session.sub, name: displayName }, session.sub);
    notifyModerators(room.id, { type: 'queue', items });
    notifyModerators(room.id, { type: 'hand_raised', roomId: room.id, userId: session.sub, name: displayName, note });
    res.json({ ok: true });
  });

  router.post('/api/live/rooms/:id/queue/decide', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'إدارة طوابير الكلام تخص المضيف أو المشرف فقط.' });
      return;
    }
    const requestId = Number((req.body || {}).requestId) || 0;
    const decision = String((req.body || {}).decision || '');
    if (!requestId || !['approved', 'declined'].includes(decision)) {
      res.status(400).json({ error: 'قرار غير صالح.' });
      return;
    }
    const reqRow = await query<{ user_id: string }>(
      `SELECT user_id FROM live_speaking_requests WHERE id = $1 AND room_id = $2 AND status = 'pending'`,
      [requestId, room.id]
    );
    if (!reqRow.rows[0]) {
      res.status(404).json({ error: 'الطلب غير موجود أو تم معالجته.' });
      return;
    }
    const targetUserId = reqRow.rows[0].user_id;
    await query(
      `UPDATE live_speaking_requests SET status = $3, handled_at = now() WHERE id = $1 AND room_id = $2`,
      [requestId, room.id, decision]
    );
    if (decision === 'approved') {
      await query(
        `UPDATE live_room_participants SET role = 'speaker', last_seen_at = now() WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL`,
        [room.id, targetUserId]
      );
      updateClientRole(room.id, targetUserId, 'speaker');
      broadcastRoom(room.id, { type: 'role_change', userId: targetUserId, role: 'speaker' });
      const participants = await activeParticipants(room.id);
      broadcastRoom(room.id, {
        type: 'presence',
        participants: participants.map((p) => ({ ...p, live: isUserLiveNow(p.userId) })),
      });
      notifyUser(targetUserId, { type: 'request_result', status: 'approved', roomId: room.id });
    } else {
      notifyUser(targetUserId, { type: 'request_result', status: 'declined', roomId: room.id });
    }
    const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; note: string }>(
      `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.note FROM live_speaking_requests q
       JOIN user_profiles up ON up.user_id = q.user_id
       WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
      [room.id]
    );
    notifyModerators(room.id, {
      type: 'queue',
      items: pending.rows.map((r) => ({
        id: Number(r.id),
        userId: r.user_id,
        name: r.display_name || r.username,
        username: r.username,
        germanLevel: r.german_level || '',
        note: String(r.note || ''),
      })),
    });
    res.json({ ok: true });
  });

  // Listener cancels their own pending request (persisted as 'cancelled', distinct from host 'declined')
  router.post('/api/live/rooms/:id/queue/cancel', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة غير نشطة.' });
      return;
    }
    const res2 = await query(
      `UPDATE live_speaking_requests SET status = 'cancelled', handled_at = now()
       WHERE room_id = $1 AND user_id = $2 AND status = 'pending' RETURNING id`,
      [room.id, session.sub]
    );
    if (res2.rows.length === 0) {
      res.json({ ok: true, cancelled: false });
      return;
    }
    notifyUser(session.sub, { type: 'request_result', status: 'cancelled', roomId: room.id });
    const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; note: string }>(
      `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.note FROM live_speaking_requests q
       JOIN user_profiles up ON up.user_id = q.user_id
       WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
      [room.id]
    );
    const items = pending.rows.map((r) => ({
      id: Number(r.id),
      userId: r.user_id,
      name: r.display_name || r.username,
      username: r.username,
      germanLevel: r.german_level || '',
      note: String(r.note || ''),
    }));
    notifyModerators(room.id, { type: 'queue', items });
    sendToUserQueueSafe(session.sub, items.filter((q) => q.userId === session.sub));
    res.json({ ok: true, cancelled: true });
  });

  function sendToUserQueueSafe(userId: string, items: Array<Record<string, unknown>>): void {
    notifyUser(userId, { type: 'queue', items });
  }

  router.get('/api/live/rooms/:id/queue', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'طابور الكلام مرئي للمضيف والمشرف فقط.' });
      return;
    }
    const pending = await query<{ id: number; user_id: string; username: string; display_name: string | null; german_level: string | null; created_at: string; note: string }>(
      `SELECT q.id, q.user_id, up.username, up.display_name, up.german_level, q.created_at, q.note FROM live_speaking_requests q
       JOIN user_profiles up ON up.user_id = q.user_id
       WHERE q.room_id = $1 AND q.status = 'pending' ORDER BY q.created_at ASC`,
      [room.id]
    );
    res.json({
      queue: pending.rows.map((r) => ({
        id: Number(r.id),
        userId: r.user_id,
        name: r.display_name || r.username,
        username: r.username,
        germanLevel: r.german_level || '',
        note: String(r.note || ''),
        createdAt: r.created_at,
      })),
    });
  });

  // ----- Find a Partner (respects privacy prefs + real session recency) -----
  router.get('/api/live/partners', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ partners: [] });
      return;
    }
    const session = req.userSession!;
    const cefr = sanitize(req.query.cefr, 8).toUpperCase();
    const onlyFriends = sanitize(req.query.onlyFriends, 6) === '1';
    const friendsFirst = sanitize(req.query.friendsFirst, 6) === '1';
    const timeFilter = sanitize(req.query.time, 12).toLowerCase();
    const interest = sanitize(req.query.interest, 40);
    const q = sanitize(req.query.q, 40);
    try {
      const rows = await query<Record<string, unknown>>(
        `SELECT up.user_id, up.username, up.display_name, up.country, up.german_level, up.total_xp, up.streak_current, up.updated_at, up.interests,
                coalesce((sp.prefs->>'showLevel')::boolean, true) AS show_level,
                coalesce((sp.prefs->>'showDisplayName')::boolean, true) AS show_display_name,
                coalesce((sp.prefs->>'friendRequestsEnabled')::boolean, true) AS friend_requests_enabled,
                (SELECT max(ls.last_seen_at) FROM learning_sessions ls WHERE ls.user_id = up.user_id) AS last_seen_at,
                EXISTS (
                  SELECT 1 FROM friendships f
                  WHERE (f.user_id = $1 AND f.friend_id = up.user_id)
                     OR (f.user_id = up.user_id AND f.friend_id = $1)
                ) AS is_friend
         FROM user_profiles up
         LEFT JOIN social_prefs sp ON sp.user_id = up.user_id
         WHERE up.user_id <> $1
           AND coalesce((sp.prefs->>'friendRequestsEnabled')::boolean, true) = true
           AND ($2 = ''
             OR up.username ILIKE '%' || $2 || '%'
             OR coalesce(up.display_name, '') ILIKE '%' || $2 || '%'
             OR coalesce(up.country, '') ILIKE '%' || $2 || '%'
             OR coalesce(up.interests, '') ILIKE '%' || $2 || '%')
           AND ($3 = '' OR coalesce(up.interests, '') ILIKE '%' || $3 || '%')
         ORDER BY up.total_xp DESC, up.updated_at DESC
         LIMIT 80`,
        [session.sub, q, interest]
      );
      let partners = rows.rows.map((r) => {
        const showLevel = r.show_level !== false;
        const showName = r.show_display_name !== false;
        const userId = String(r.user_id);
        return {
          userId,
          username: String(r.username),
          displayName: showName ? String(r.display_name || r.username) : String(r.username),
          country: String(r.country || ''),
          germanLevel: showLevel ? String(r.german_level || '') : '',
          totalXp: Number(r.total_xp) || 0,
          streak: Number(r.streak_current) || 0,
          isFriend: r.is_friend === true,
          avatarV: Date.parse(String(r.updated_at || '')) || 0,
          interests: String(r.interests || ''),
          liveNow: isUserLiveNow(userId),
          lastSeenAt: r.last_seen_at ? String(r.last_seen_at) : null,
        };
      });
      if (cefr && CEFR_LEVELS.has(cefr) && cefr !== 'mixed') {
        partners = partners.filter((p) => p.germanLevel === cefr);
      }
      if (onlyFriends) {
        partners = partners.filter((p) => p.isFriend);
      }
      if (timeFilter === 'online') {
        partners = partners.filter((p) => p.liveNow);
      } else if (timeFilter === 'today') {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        partners = partners.filter((p) => p.liveNow || (p.lastSeenAt && Date.parse(p.lastSeenAt) >= cutoff));
      } else if (timeFilter === 'week') {
        const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
        partners = partners.filter((p) => p.liveNow || (p.lastSeenAt && Date.parse(p.lastSeenAt) >= cutoff));
      }
      partners.sort((a, b) => {
        if (friendsFirst && a.isFriend !== b.isFriend) return a.isFriend ? -1 : 1;
        if (a.liveNow !== b.liveNow) return a.liveNow ? -1 : 1;
        const aSeen = a.lastSeenAt ? Date.parse(a.lastSeenAt) : 0;
        const bSeen = b.lastSeenAt ? Date.parse(b.lastSeenAt) : 0;
        if (aSeen !== bSeen) return bSeen - aSeen;
        return b.totalXp - a.totalXp;
      });
      res.json({ partners });
    } catch (err) {
      console.warn('[live] /api/live/partners failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'تعذر تحميل قائمة المتعلمين.', partners: [] });
    }
  });

  // §8 interests: user-editable comma tags shown on partner cards.
  router.post('/api/live/interests', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const interests = sanitize((req.body || {}).interests, 120);
    try {
      await query(`UPDATE user_profiles SET interests = $1, updated_at = now() WHERE user_id = $2`, [interests, session.sub]);
      res.json({ ok: true, interests });
    } catch {
      res.status(502).json({ error: 'تعذر حفظ الاهتمامات.' });
    }
  });

  router.post('/api/live/invitations', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    await expireInvitations();
    const session = req.userSession!;
    const recipientId = String((req.body || {}).recipientId || '');
    if (!recipientId || recipientId === session.sub) {
      res.status(400).json({ error: 'حدد مستخدماً آخر لإرسال الدعوة.' });
      return;
    }
    const recipient = await query<{ username: string; display_name: string | null }>(
      `SELECT username, display_name FROM user_profiles WHERE user_id = $1`,
      [recipientId]
    );
    if (!recipient.rows[0]) {
      res.status(404).json({ error: 'المستخدم غير موجود.' });
      return;
    }
    const dup = await query(
      `SELECT 1 FROM live_partner_invitations
       WHERE status = 'pending'
         AND ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1))
       LIMIT 1`,
      [session.sub, recipientId]
    );
    if (dup.rows.length > 0) {
      res.status(409).json({ error: 'توجد دعوة قائمة بينكما بالفعل.', code: 'INVITE_EXISTS' });
      return;
    }
    const sender = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`, [session.sub]
    );
    const id = newId();
    await query(
      `INSERT INTO live_partner_invitations (id, sender_id, recipient_id) VALUES ($1,$2,$3)`,
      [id, session.sub, recipientId]
    );
    const senderName = sender.rows[0]?.display_name || sender.rows[0]?.username || 'مستخدم';
    // The request lands in the 🔔 inbox (badge + list) with accept/decline
    // available in place, plus device push and a live WS nudge.
    await pushInbox(recipientId, 'live-invite',
      'دعوة تحدث صوتي 🎙️',
      `${senderName} يدعوك إلى جلسة تحدث ألمانية خاصة — الموافقة تفتحان غرفة فورية.`,
      { invitationId: id, senderName, status: 'pending' });
    notifyUser(recipientId, {
      type: 'live_invitation',
      invitationId: id,
      from: senderName,
      senderId: session.sub,
    });
    res.status(201).json({ ok: true, invitationId: id, expiresInSeconds: 300 });
  });

  router.get('/api/live/invitations', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ incoming: [], outgoing: [] });
      return;
    }
    await expireInvitations();
    const session = req.userSession!;
    const incoming = await query<{ id: string; sender_id: string; created_at: string; username: string; display_name: string | null }>(
      `SELECT i.id, i.sender_id, i.created_at, up.username, up.display_name
       FROM live_partner_invitations i JOIN user_profiles up ON up.user_id = i.sender_id
       WHERE i.recipient_id = $1 AND i.status = 'pending' ORDER BY i.created_at DESC`,
      [session.sub]
    );
    const outgoing = await query<{ id: string; recipient_id: string; created_at: string; username: string; display_name: string | null; status: string }>(
      `SELECT i.id, i.recipient_id, i.created_at, i.status, up.username, up.display_name
       FROM live_partner_invitations i JOIN user_profiles up ON up.user_id = i.recipient_id
       WHERE i.sender_id = $1 AND i.status = 'pending' ORDER BY i.created_at DESC`,
      [session.sub]
    );
    res.json({
      incoming: incoming.rows.map((r) => ({ id: r.id, senderId: r.sender_id, name: r.display_name || r.username, username: r.username, createdAt: r.created_at })),
      outgoing: outgoing.rows.map((r) => ({ id: r.id, recipientId: r.recipient_id, name: r.display_name || r.username, status: r.status, createdAt: r.created_at })),
    });
  });

  router.post('/api/live/invitations/:id/respond', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const decision = String((req.body || {}).decision || '');
    if (!['accepted', 'declined'].includes(decision)) {
      res.status(400).json({ error: 'قرار غير صالح.' });
      return;
    }
    const inv = await query<{ sender_id: string; status: string; expires_at: string }>(
      `SELECT sender_id, status, expires_at FROM live_partner_invitations WHERE id = $1 AND recipient_id = $2`,
      [req.params.id, session.sub]
    );
    if (!inv.rows[0]) {
      res.status(404).json({ error: 'الدعوة غير موجودة.' });
      return;
    }
    if (inv.rows[0].status !== 'pending') {
      res.status(409).json({ error: 'تمت معالجة هذه الدعوة بالفعل.', code: 'INVITE_HANDLED' });
      return;
    }
    if (new Date(inv.rows[0].expires_at).getTime() <= Date.now()) {
      await query(`UPDATE live_partner_invitations SET status = 'expired', handled_at = now() WHERE id = $1`, [req.params.id]);
      res.status(410).json({ error: 'انتهت صلاحية الدعوة.', code: 'INVITE_EXPIRED' });
      return;
    }
    if (decision === 'declined') {
      await query(`UPDATE live_partner_invitations SET status = 'declined', handled_at = now() WHERE id = $1`, [req.params.id]);
      const me2 = await query<{ display_name: string | null; username: string }>(`SELECT display_name, username FROM user_profiles WHERE user_id = $1`, [session.sub]);
      await pushInbox(inv.rows[0].sender_id, 'live-invite-result', 'تم رفض دعوتك',
        `${me2.rows[0]?.display_name || me2.rows[0]?.username || 'المستخدم'} رفض دعوة التحدث — يمكنك دعوته لاحقاً.`,
        { invitationId: req.params.id, result: 'declined' });
      res.json({ ok: true });
      return;
    }
    // Accept → create the private one-to-one room and put both inside
    const busyRoom = await query<{ room_id: string | null }>(
      `SELECT room_id FROM live_partner_invitations WHERE id = $1`, [req.params.id]
    );
    const roomId = newId();
    await query(
      `INSERT INTO live_rooms (id, owner_id, title, description, room_type, cefr, topic, capacity, allow_requests, status, started_at)
       VALUES ($1,$2,$3,'','friends','mixed',$4,2,false,'live',now())`,
      [roomId, inv.rows[0].sender_id, 'جلسة تحدث خاصة', 'محادثة ثنائية']
    );
    await query(`INSERT INTO live_room_participants (room_id, user_id, role) VALUES ($1,$2,'host'), ($1,$3,'speaker')`, [roomId, inv.rows[0].sender_id, session.sub]);
    await query(`UPDATE live_partner_invitations SET status = 'accepted', room_id = $2, handled_at = now() WHERE id = $1`, [req.params.id, roomId]);
    const me3 = await query<{ display_name: string | null; username: string }>(`SELECT display_name, username FROM user_profiles WHERE user_id = $1`, [session.sub]);
    await pushInbox(inv.rows[0].sender_id, 'live-invite-result', 'اقبلوا دعوتك ✓',
      `${me3.rows[0]?.display_name || me3.rows[0]?.username || 'المستخدم'} قبل دعوتك — الغرفة الخاصة جاهزة الآن.`,
      { invitationId: req.params.id, result: 'accepted', roomId });
    notifyUser(inv.rows[0].sender_id, { type: 'live_invitation_result', result: 'accepted', roomId });
    broadcastRoom(roomId, { type: 'presence', participants: [] });
    res.json({ ok: true, roomId });
  });

  router.delete('/api/live/invitations/:id', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const upd = await query(
      `UPDATE live_partner_invitations SET status = 'cancelled', handled_at = now()
       WHERE id = $1 AND sender_id = $2 AND status = 'pending'`,
      [req.params.id, session.sub]
    );
    res.json({ ok: (upd.rowCount || 0) > 0 });
  });

  // ----- 🔔 Inbox: the notification-center surface for Live Community -----
  // Every invitation, result, class session and scheduled reminder lands here
  // with server-side read state; pending invitations carry accept/decline in
  // the payload so the bell can act in place (owner request).
  router.get('/api/live/inbox', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ items: [], unread: 0 });
      return;
    }
    await expireInvitations();
    const session = req.userSession!;
    const rows = await query<Record<string, unknown>>(
      `SELECT id, kind, title, body, data, read_at, created_at FROM app_notifications
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 60`,
      [session.sub]
    );
    const unread = await query<{ c: string }>(
      `SELECT count(*)::text AS c FROM app_notifications WHERE user_id = $1 AND read_at IS NULL`,
      [session.sub]
    );
    // Enrich pending invitations with the LIVE status (may have been handled
    // through the community tab already).
    const items = [];
    for (const r of rows.rows) {
      const data = (r.data && typeof r.data === 'object') ? r.data as Record<string, unknown> : {};
      if (r.kind === 'live-invite' && data.invitationId) {
        const inv = await query<{ status: string }>(
          `SELECT status FROM live_partner_invitations WHERE id = $1`,
          [String(data.invitationId)]
        );
        data.status = inv.rows[0]?.status || 'expired';
      }
      items.push({
        id: Number(r.id),
        kind: String(r.kind),
        title: String(r.title),
        body: String(r.body || ''),
        data,
        readAt: r.read_at || null,
        createdAt: String(r.created_at),
      });
    }
    res.json({ items, unread: Number(unread.rows[0]?.c) || 0 });
  });

  router.post('/api/live/inbox/read', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const body = (req.body || {}) as { ids?: unknown };
    if (body.ids === 'all' || !body.ids) {
      await query(`UPDATE app_notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [session.sub]);
      res.json({ ok: true });
      return;
    }
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0) : [];
    if (ids.length === 0) {
      res.json({ ok: true });
      return;
    }
    await query(
      `UPDATE app_notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::bigint[]) AND read_at IS NULL`,
      [session.sub, ids]
    );
    res.json({ ok: true });
  });

  // ----- Teacher classes (enriched teacher portrait, student previews, active room) -----
  router.get('/api/live/classes', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ teaching: [], attending: [] });
      return;
    }
    const session = req.userSession!;
    const teaching = await query<Record<string, unknown>>(
      `SELECT c.id, c.title, c.description, c.created_at,
              up.username AS teacher_username, up.display_name AS teacher_name,
              floor(extract(epoch from up.updated_at)*1000)::bigint AS teacher_avatar_v,
              (SELECT count(*) FROM live_class_students s WHERE s.class_id = c.id AND s.status = 'active') AS student_count,
              (SELECT coalesce(json_agg(st), '[]'::json) FROM (
                SELECT s.student_id AS "userId", u2.username, coalesce(u2.display_name, u2.username) AS "displayName",
                       floor(extract(epoch from u2.updated_at)*1000)::bigint AS "avatarV"
                FROM live_class_students s
                JOIN user_profiles u2 ON u2.user_id = s.student_id
                WHERE s.class_id = c.id AND s.status = 'active'
                ORDER BY s.added_at DESC LIMIT 5
              ) st) AS student_previews,
              (SELECT json_build_object(
                'id', r.id, 'title', r.title, 'topic', r.topic, 'cefr', r.cefr,
                'status', r.status, 'scheduledAt', r.scheduled_at, 'startedAt', r.started_at,
                'durationMinutes', coalesce(r.duration_minutes, 60)
              ) FROM live_rooms r
               WHERE r.class_id = c.id AND r.status IN ('live','scheduled')
               ORDER BY (r.status = 'live') DESC, r.scheduled_at ASC NULLS LAST, r.created_at DESC
               LIMIT 1) AS active_room
       FROM live_classes c
       JOIN user_profiles up ON up.user_id = c.teacher_id
       WHERE c.teacher_id = $1 ORDER BY c.created_at DESC`,
      [session.sub]
    );
    const attending = await query<Record<string, unknown>>(
      `SELECT c.id, c.title, c.description, c.created_at,
              up.username AS teacher_username, up.display_name AS teacher_name,
              floor(extract(epoch from up.updated_at)*1000)::bigint AS teacher_avatar_v,
              (SELECT count(*) FROM live_class_students s2 WHERE s2.class_id = c.id AND s2.status = 'active') AS student_count,
              (SELECT coalesce(json_agg(st), '[]'::json) FROM (
                SELECT s3.student_id AS "userId", u2.username, coalesce(u2.display_name, u2.username) AS "displayName",
                       floor(extract(epoch from u2.updated_at)*1000)::bigint AS "avatarV"
                FROM live_class_students s3
                JOIN user_profiles u2 ON u2.user_id = s3.student_id
                WHERE s3.class_id = c.id AND s3.status = 'active'
                ORDER BY s3.added_at DESC LIMIT 5
              ) st) AS student_previews,
              (SELECT json_build_object(
                'id', r.id, 'title', r.title, 'topic', r.topic, 'cefr', r.cefr,
                'status', r.status, 'scheduledAt', r.scheduled_at, 'startedAt', r.started_at,
                'durationMinutes', coalesce(r.duration_minutes, 60)
              ) FROM live_rooms r
               WHERE r.class_id = c.id AND r.status IN ('live','scheduled')
               ORDER BY (r.status = 'live') DESC, r.scheduled_at ASC NULLS LAST, r.created_at DESC
               LIMIT 1) AS active_room
       FROM live_class_students s
       JOIN live_classes c ON c.id = s.class_id
       JOIN user_profiles up ON up.user_id = c.teacher_id
       WHERE s.student_id = $1 AND s.status = 'active' ORDER BY c.created_at DESC`,
      [session.sub]
    );
    res.json({ teaching: teaching.rows, attending: attending.rows });
  });

  // Class student roster (accessible to teacher OR enrolled active student)
  router.get('/api/live/classes/:id/roster', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const cls = await query<{ id: number; title: string; description: string; teacher_id: string }>(
      `SELECT id, title, description, teacher_id FROM live_classes WHERE id = $1`,
      [req.params.id]
    );
    if (!cls.rows[0]) {
      res.status(404).json({ error: 'الفصل غير موجود.' });
      return;
    }
    const isTeacher = cls.rows[0].teacher_id === session.sub;
    if (!isTeacher && !(await isClassMember(cls.rows[0].id, session.sub))) {
      res.status(403).json({ error: 'قائمة الفصل متاحة للمعلم وطلاب الفصل فقط.' });
      return;
    }
    const students = await query<{
      user_id: string;
      username: string;
      display_name: string | null;
      german_level: string | null;
      updated_at: string | null;
      added_at: string;
    }>(
      `SELECT u.user_id, u.username, u.display_name, u.german_level, u.updated_at, s.added_at
       FROM live_class_students s
       JOIN user_profiles u ON u.user_id = s.student_id
       WHERE s.class_id = $1 AND s.status = 'active'
       ORDER BY s.added_at DESC`,
      [cls.rows[0].id]
    );
    res.json({
      isTeacher,
      students: students.rows.map((s) => ({
        userId: s.user_id,
        username: s.username,
        displayName: s.display_name || s.username,
        germanLevel: s.german_level || '',
        avatarV: Date.parse(String(s.updated_at || '')) || 0,
        addedAt: s.added_at,
      })),
    });
  });

  router.post('/api/live/classes', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const title = sanitize((req.body || {}).title, 80);
    if (!title) {
      res.status(400).json({ error: 'اكتب اسم الفصل.' });
      return;
    }
    const created = await query<{ id: number }>(
      `INSERT INTO live_classes (teacher_id, title, description) VALUES ($1,$2,$3) RETURNING id`,
      [session.sub, title, sanitize((req.body || {}).description, 300)]
    );
    res.status(201).json({ ok: true, classId: created.rows[0].id });
  });

  router.post('/api/live/classes/:id/students', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const cls = await query(`SELECT 1 FROM live_classes WHERE id = $1 AND teacher_id = $2`, [req.params.id, session.sub]);
    if (cls.rows.length === 0) {
      res.status(403).json({ error: 'إدارة طلاب الفصل تخص المعلم فقط.' });
      return;
    }
    const username = sanitize((req.body || {}).username, 40).toLowerCase();
    if (!username) {
      res.status(400).json({ error: 'اكتب اسم المستخدم الطالب.' });
      return;
    }
    const student = await query<{ user_id: string }>(`SELECT user_id FROM user_profiles WHERE lower(username) = $1`, [username]);
    if (!student.rows[0]) {
      res.status(404).json({ error: 'لا يوجد مستخدم بهذا الاسم.' });
      return;
    }
    if (student.rows[0].user_id === session.sub) {
      res.status(400).json({ error: 'لا يمكنك إضافة نفسك كطالب.' });
      return;
    }
    await query(
      `INSERT INTO live_class_students (class_id, student_id, status) VALUES ($1,$2,'active')
       ON CONFLICT (class_id, student_id) DO UPDATE SET status = 'active', added_at = now()`,
      [req.params.id, student.rows[0].user_id]
    );
    res.json({ ok: true });
  });

  router.delete('/api/live/classes/:id/students/:studentId', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const upd = await query(
      `UPDATE live_class_students s SET status = 'removed'
       FROM live_classes c WHERE s.class_id = c.id AND s.class_id = $1 AND s.student_id = $2 AND c.teacher_id = $3`,
      [req.params.id, req.params.studentId, session.sub]
    );
    res.json({ ok: (upd.rowCount || 0) > 0 });
  });

  // Teacher creates a speaking session for a class (start now or schedule)
  router.post('/api/live/classes/:id/sessions', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const cls = await query<{ id: number; title: string }>(`SELECT id, title FROM live_classes WHERE id = $1 AND teacher_id = $2`, [req.params.id, session.sub]);
    if (!cls.rows[0]) {
      res.status(403).json({ error: 'إنشاء جلسة تخص معلم الفصل فقط.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const title = sanitize(body.title, 80) || `جلسة تحدث — ${cls.rows[0].title}`;
    const cefr = CEFR_LEVELS.has(String(body.cefr)) ? String(body.cefr) : 'mixed';
    const topic = sanitize(body.topic, 160);
    const durationMinutes = Math.min(240, Math.max(10, Number(body.durationMinutes) || 60));
    const rawSched = body.scheduledAt ? new Date(String(body.scheduledAt)) : null;
    const scheduledAt = rawSched && Number.isFinite(rawSched.getTime()) ? rawSched : null;
    const id = newId();
    const status = scheduledAt && scheduledAt.getTime() > Date.now() ? 'scheduled' : 'live';
    await query(
      `INSERT INTO live_rooms (id, owner_id, title, room_type, cefr, topic, capacity, duration_minutes, allow_requests, status, class_id, scheduled_at, started_at)
       VALUES ($1,$2,$3,'class',$4,$5,30,$6,true,$7,$8,$9,$10)`,
      [id, session.sub, title, cefr, topic, durationMinutes, status, cls.rows[0].id,
       status === 'scheduled' ? scheduledAt : null, status === 'live' ? new Date().toISOString() : null]
    );
    await query(`INSERT INTO live_room_participants (room_id, user_id, role, is_moderator) VALUES ($1,$2,'host',true)`, [id, session.sub]);
    const students = await query<{ student_id: string }>(
      `SELECT student_id FROM live_class_students WHERE class_id = $1 AND status = 'active'`,
      [cls.rows[0].id]
    );
    for (const st of students.rows) {
      await pushInbox(st.student_id, 'live-class',
        status === 'scheduled' ? '📅 جلسة تحدث مجدولة' : '🎙️ جلسة تحدث تبدأ الآن',
        `${title} — المعلم فتح غرفة صفية. افتح «فصولي» في المجتمع الحي.`,
        { roomId: id, title, scheduled: status === 'scheduled' });
      notifyUser(st.student_id, { type: 'live_class_session', roomId: id, title });
    }
    const room = await loadRoom(id);
    res.status(201).json({ ok: true, room: room ? publicRoom(room) : null, notified: students.rows.length });
  });

  // ----- Shared vocabulary board -----
  router.get('/api/live/rooms/:id/vocab', requireUserSession, async (req: RouterRequest, res) => {
    const rows = await tryQuery<Record<string, unknown>>(
      `SELECT v.*, coalesce(up.display_name, up.username) AS creator_name FROM live_shared_vocab v
       JOIN user_profiles up ON up.user_id = v.creator_id
       WHERE v.room_id = $1 ORDER BY v.created_at DESC LIMIT 100`,
      [req.params.id]
    );
    res.json({
      items: (rows?.rows || []).map((r) => ({
        id: Number(r.id), phrase: String(r.phrase), meaning: String(r.meaning || ''),
        article: String(r.article || ''), plural: String(r.plural || ''),
        example: String(r.example || ''), note: String(r.note || ''),
        creator: String(r.creator_name || ''),
      })),
    });
  });

  router.post('/api/live/rooms/:id/vocab', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة غير متاحة.' });
      return;
    }
    const mine = await query<{ role: string; left_at: string | null }>(
      `SELECT role, left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    if (!mine.rows[0] || mine.rows[0].left_at || !['host', 'speaker'].includes(mine.rows[0].role)) {
      res.status(403).json({ error: 'إضافة المفردات للمضيف والمتحدثين فقط.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const phrase = sanitize(body.phrase, 80);
    if (!phrase) {
      res.status(400).json({ error: 'اكتب الكلمة أو العبارة الألمانية.' });
      return;
    }
    const phraseKey = phrase.toLowerCase();
    const ins = await query(
      `INSERT INTO live_shared_vocab (room_id, creator_id, phrase_key, phrase, meaning, article, plural, example, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (room_id, phrase_key) DO NOTHING`,
      [room.id, session.sub, phraseKey, phrase, sanitize(body.meaning, 200), sanitize(body.article, 10), sanitize(body.plural, 40), sanitize(body.example, 300), sanitize(body.note, 200)]
    );
    const created = (ins.rowCount || 0) > 0;
    const rowRes = await query<Record<string, unknown>>(
      `SELECT v.*, coalesce(up.display_name, up.username) AS creator_name
       FROM live_shared_vocab v
       JOIN user_profiles up ON up.user_id = v.creator_id
       WHERE v.room_id = $1 AND v.phrase_key = $2`,
      [room.id, phraseKey]
    );
    const r = rowRes.rows[0];
    const mapped = r ? {
      id: Number(r.id),
      phrase: String(r.phrase),
      meaning: String(r.meaning || ''),
      article: String(r.article || ''),
      plural: String(r.plural || ''),
      example: String(r.example || ''),
      note: String(r.note || ''),
      creator: String(r.creator_name || ''),
    } : null;
    if (created && mapped) {
      broadcastRoom(room.id, { type: 'vocab_new', item: mapped });
    }
    res.status(created ? 201 : 200).json({ ok: true, created, item: mapped, duplicate: !created });
  });

  // Teacher's rooms for a class (any status) with the students who joined
  router.get('/api/live/classes/:id/rooms', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const cls = await query(`SELECT 1 FROM live_classes WHERE id = $1 AND teacher_id = $2`, [req.params.id, session.sub]);
    if (cls.rows.length === 0) {
      res.status(403).json({ error: 'غرف الفصل مرئية للمعلم فقط.' });
      return;
    }
    const rooms = await query<Record<string, unknown>>(
      `SELECT r.id, r.title, r.topic, r.status, r.started_at, r.ended_at,
              (SELECT json_agg(json_build_object('userId', p.user_id, 'name', coalesce(up.display_name, up.username), 'username', up.username, 'role', p.role, 'minutes',
                CASE WHEN p.left_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (p.left_at - p.joined_at))/60)::int ELSE NULL END))
               FROM live_room_participants p JOIN user_profiles up ON up.user_id = p.user_id
               WHERE p.room_id = r.id AND p.user_id <> $2) AS participants
       FROM live_rooms r WHERE r.class_id = $1 ORDER BY r.created_at DESC LIMIT 30`,
      [req.params.id, session.sub]
    );
    const existing = await query<{ room_id: string; student_id: string }>(
      `SELECT room_id, student_id FROM live_teacher_feedback WHERE room_id IN (SELECT id FROM live_rooms WHERE class_id = $1)`,
      [req.params.id]
    );
    const saved = new Set(existing.rows.map((r) => `${r.room_id}:${r.student_id}`));
    res.json({
      rooms: rooms.rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        topic: String(r.topic || ''),
        status: String(r.status),
        startedAt: r.started_at,
        endedAt: r.ended_at,
        participants: ((r.participants as Array<Record<string, unknown>>) || []).map((p) => ({
          userId: String(p.userId),
          name: String(p.name || ''),
          username: String(p.username || ''),
          role: String(p.role || 'listener'),
          minutes: p.minutes as number | null,
          feedbackSaved: saved.has(`${String(r.id)}:${String(p.userId)}`),
        })),
      })),
    });
  });

  // ----- Teacher feedback (6-score rubric + general comments + suggestions) -----
  // ----- §7 shareable room links (existing invite system, token-based) ----
  router.post('/api/live/rooms/:id/invites', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.owner_id !== session.sub) {
      res.status(403).json({ error: 'المضيف فقط يمكنه إنشاء روابط الدعوة.' });
      return;
    }
    if (room.status === 'ended') {
      res.status(409).json({ error: 'الغرفة منتهية — لا يمكن إنشاء رابط لها.' });
      return;
    }
    // Rotate: revoke previous active tokens for this room (§7 lifecycle).
    const rotate = (req.body || {}).rotate !== false;
    if (rotate) {
      await query(`UPDATE live_room_invites SET revoked_at = now() WHERE room_id = $1 AND revoked_at IS NULL`, [room.id]);
    }
    const token = crypto.randomBytes(24).toString('base64url'); // opaque, unguessable
    const expiresInDays = Math.min(30, Math.max(1, Number((req.body || {}).expiresInDays) || 7));
    await query(
      `INSERT INTO live_room_invites (token, room_id, created_by, expires_at)
       VALUES ($1, $2, $3, now() + ($4 || ' days')::interval)`,
      [token, room.id, session.sub, String(expiresInDays)]
    );
    res.status(201).json({ ok: true, token, expiresInDays });
  });

  router.delete('/api/live/rooms/:id/invites/:token', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.owner_id !== session.sub) {
      res.status(403).json({ error: 'المضيف فقط يمكنه إبطال روابط الدعوة.' });
      return;
    }
    const upd = await query(
      `UPDATE live_room_invites SET revoked_at = now() WHERE token = $1 AND room_id = $2 AND revoked_at IS NULL RETURNING id`,
      [sanitize(req.params.token, 64), room.id]
    );
    res.json({ ok: true, revoked: upd.rows.length > 0 });
  });

  router.get('/api/live/invite/:token', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    await expireInvitations();
    const session = req.userSession!;
    const token = sanitize(req.params.token, 64);
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) {
      res.status(400).json({ error: 'رابط الدعوة غير صالح.' });
      return;
    }
    const rows = await query<Record<string, unknown>>(
      `SELECT r.id, r.title, r.status, r.room_type, r.cefr, r.capacity, r.scheduled_at,
              up.username AS host_username, up.display_name AS host_name,
              i.expires_at, i.revoked_at
       FROM live_room_invites i
       JOIN live_rooms r ON r.id = i.room_id
       JOIN user_profiles up ON up.user_id = r.owner_id
       WHERE i.token = $1
       ORDER BY i.created_at DESC LIMIT 1`,
      [token]
    );
    const row = rows.rows[0];
    if (!row) {
      res.status(404).json({ error: 'رابط الدعوة غير موجود.' });
      return;
    }
    const expired = row.expires_at ? new Date(String(row.expires_at)).getTime() < Date.now() : false;
    if (row.revoked_at || expired) {
      res.status(410).json({ error: expired ? 'انتهت صلاحية رابط الدعوة.' : 'أبطل المضيف رابط الدعوة.' });
      return;
    }
    const liveCount = getRoomLiveCount(String(row.id));
    if (row.status === 'ended') {
      res.status(410).json({ error: 'انتهت هذه الغرفة.' });
      return;
    }
    const inviteSummary = {
      roomId: String(row.id),
      title: String(row.title),
      status: String(row.status),
      hostName: row.host_name || row.host_username,
      cefr: String(row.cefr || ''),
    };
    if (row.status === 'live' && liveCount >= Number(row.capacity || 0)) {
      res.status(409).json({ error: 'الغرفة ممتلئة الآن.', invite: inviteSummary });
      return;
    }
    // Visibility policy: friends rooms resolve only for accepted friends/host.
    if (row.room_type === 'friends') {
      const vis = await query(
        `SELECT 1 FROM friendships f
         WHERE ((f.user_id = $1 AND f.friend_id = (SELECT owner_id FROM live_rooms WHERE id = $2))
             OR (f.friend_id = $1 AND f.user_id = (SELECT owner_id FROM live_rooms WHERE id = $2)))
         LIMIT 1`,
        [session.sub, String(row.id)]
      );
      if (vis.rows.length === 0) {
        const own = await query(`SELECT 1 FROM live_rooms WHERE id = $1 AND owner_id = $2`, [String(row.id), session.sub]);
        if (own.rows.length === 0) {
          res.status(403).json({ error: 'هذه غرفة أصدقاء — الرابط يعمل لأصدقاء المضيف فقط.' });
          return;
        }
      }
    }
    res.json({ ok: true, invite: { ...inviteSummary, scheduledAt: row.scheduled_at || null, liveCount, capacity: Number(row.capacity || 0) } });
  });

  // ----- §6 meeting recordings: consented, private, session-verified -----
  router.post('/api/live/rooms/:id/recording', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.owner_id !== session.sub) {
      res.status(403).json({ error: 'المضيف فقط يمكنه حفظ تسجيل الغرفة.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const dataB64 = String(body.data || '');
    const recM = /^data:(video\/webm|video\/mp4);base64,([A-Za-z0-9+/=]+)$/.exec(dataB64);
    if (!recM) {
      res.status(400).json({ error: 'بيانات التسجيل غير صالحة.' });
      return;
    }
    const bytes = Buffer.from(recM[2], 'base64');
    const MAX_BYTES = 64 * 1024 * 1024;
    if (bytes.length === 0 || bytes.length > MAX_BYTES) {
      res.status(413).json({ error: 'حجم التسجيل يتجاوز الحد الأقصى (64MB).' });
      return;
    }
    const mime = recM[1];
    const duration = Math.min(7200, Math.max(1, Number(body.durationSeconds) || 0));
    const participants = Math.min(50, Math.max(1, Number(body.participants) || 1));
    const title = sanitize(body.title, 80) || room.title;
    const recId = newId();
    await query(
      `INSERT INTO live_recordings (id, room_id, room_title, recorded_by, duration_seconds, size_bytes, mime, participants, status, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ready',$9)`,
      [recId, room.id, title, session.sub, duration, bytes.length, mime, participants, bytes]
    );
    res.status(201).json({ ok: true, id: recId, sizeBytes: bytes.length });
  });

  router.get('/api/live/recordings', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ recordings: [] });
      return;
    }
    const session = req.userSession!;
    // Visible when I recorded it, hosted the room, or joined that room (§6
    // authorized playback only — never public by default).
    const rows = await query<Record<string, unknown>>(
      `SELECT g.id, g.room_id, g.room_title, g.duration_seconds, g.size_bytes, g.mime, g.participants, g.status, g.created_at,
              up.username AS recorded_by_username, up.display_name AS recorded_by_name,
              (g.recorded_by = $1) AS mine
       FROM live_recordings g
       JOIN user_profiles up ON up.user_id = g.recorded_by
       WHERE g.status = 'ready' AND (
         g.recorded_by = $1
         OR EXISTS (SELECT 1 FROM live_rooms r WHERE r.id = g.room_id AND r.owner_id = $1)
         OR EXISTS (SELECT 1 FROM live_room_participants p WHERE p.room_id = g.room_id AND p.user_id = $1)
       )
       ORDER BY g.created_at DESC LIMIT 50`,
      [session.sub]
    );
    res.json({
      recordings: rows.rows.map((r) => ({
        id: String(r.id),
        roomId: String(r.room_id),
        roomTitle: String(r.room_title),
        durationSeconds: Number(r.duration_seconds) || 0,
        sizeBytes: Number(r.size_bytes) || 0,
        mime: String(r.mime),
        participants: Number(r.participants) || 0,
        createdAt: String(r.created_at),
        recordedByName: r.recorded_by_name || r.recorded_by_username,
        mine: r.mine === true,
      })),
    });
  });

  router.get('/api/live/recordings/:id', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).end();
      return;
    }
    const session = req.userSession!;
    const recPk = sanitize(req.params.id, 40);
    const rows = await query<Record<string, unknown>>(
      `SELECT g.data, g.mime, g.size_bytes
       FROM live_recordings g
       WHERE g.id = $1 AND g.status = 'ready' AND (
         g.recorded_by = $2
         OR EXISTS (SELECT 1 FROM live_rooms r WHERE r.id = g.room_id AND r.owner_id = $2)
         OR EXISTS (SELECT 1 FROM live_room_participants p WHERE p.room_id = g.room_id AND p.user_id = $2)
       )`,
      [recPk, session.sub]
    );
    const recRow = rows.rows[0];
    if (!recRow) {
      res.status(404).json({ error: 'التسجيل غير موجود أو لا تملك صلاحية الوصول.' });
      return;
    }
    const recData = recRow.data as Buffer;
    res.setHeader('Content-Type', String(recRow.mime || 'video/webm'));
    res.setHeader('Content-Length', String(recData.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(recData);
  });

  router.delete('/api/live/recordings/:id', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const del = await query(
      `DELETE FROM live_recordings g USING live_rooms r
       WHERE g.id = $1 AND g.room_id = r.id AND (g.recorded_by = $2 OR r.owner_id = $2) RETURNING g.id`,
      [sanitize(req.params.id, 40), session.sub]
    );
    res.json({ ok: true, deleted: del.rows.length > 0 });
  });

  router.post('/api/live/rooms/:id/feedback', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.room_type !== 'class' || room.owner_id !== session.sub) {
      res.status(403).json({ error: 'التغذية الراجعة تخص معلم الغرفة الصفية فقط.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const studentId = String(body.studentId || '');
    if (!studentId) {
      res.status(400).json({ error: 'حدد الطالب.' });
      return;
    }
    const member = await query(
      `SELECT 1 FROM live_class_students WHERE class_id = $1 AND student_id = $2 AND status = 'active'`,
      [room.class_id, studentId]
    );
    if (member.rows.length === 0) {
      res.status(403).json({ error: 'الطالب غير مسجل في هذا الفصل.' });
      return;
    }
    const rubric = (body.rubric && typeof body.rubric === 'object') ? body.rubric as Record<string, unknown> : {};
    const cleanRubric: Record<string, number> = {};
    for (const k of ['confidence', 'vocabulary', 'grammar', 'pronunciation', 'fluency', 'participation', 'interaction']) {
      const v = Number(rubric[k]);
      if (v >= 1 && v <= 5) cleanRubric[k] = Math.round(v);
    }
    const duration = room.started_at ? Math.max(0, Math.round(((room.ended_at ? new Date(room.ended_at).getTime() : Date.now()) - new Date(room.started_at).getTime()) / 60000)) : null;
    await query(
      `INSERT INTO live_teacher_feedback (room_id, student_id, teacher_id, attended, note, suggestions, rubric, duration_minutes)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       ON CONFLICT (room_id, student_id) DO UPDATE SET
         attended = $4, note = $5, suggestions = $6, rubric = $7::jsonb, duration_minutes = $8, created_at = now()`,
      [room.id, studentId, session.sub, body.attended !== false, sanitize(body.note, 600), sanitize(body.suggestions, 600), JSON.stringify(cleanRubric), duration]
    );
    res.json({ ok: true });
  });

  router.get('/api/live/feedback/mine', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const rows = await query<Record<string, unknown>>(
      `SELECT f.*, r.title AS room_title, r.topic AS room_topic, r.class_id, coalesce(up.display_name, up.username) AS teacher_name
       FROM live_teacher_feedback f
       JOIN live_rooms r ON r.id = f.room_id
       JOIN user_profiles up ON up.user_id = f.teacher_id
       WHERE f.student_id = $1
       ORDER BY f.created_at DESC LIMIT 100`,
      [session.sub]
    );
    res.json({
      feedback: rows.rows.map((r) => ({
        id: Number(r.id), roomId: String(r.room_id), roomTitle: String(r.room_title || ''),
        topic: String(r.room_topic || ''), attended: r.attended === true,
        note: String(r.note || ''), suggestions: String(r.suggestions || ''),
        rubric: r.rubric || {},
        durationMinutes: r.duration_minutes, teacher: String(r.teacher_name || ''),
        createdAt: String(r.created_at),
      })),
    });
  });

  // ----- Speaking activity history (real participation metrics only) -----
  router.get('/api/live/history', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const rows = await query<Record<string, unknown>>(
      `SELECT p.role, p.joined_at, p.left_at, r.id AS room_id, r.title, r.topic, r.cefr, r.room_type, r.status,
              coalesce(up2.display_name, up2.username) AS host_name, c.title AS class_title
       FROM live_room_participants p
       JOIN live_rooms r ON r.id = p.room_id
       JOIN user_profiles up2 ON up2.user_id = r.owner_id
       LEFT JOIN live_classes c ON c.id = r.class_id
       WHERE p.user_id = $1
       ORDER BY p.joined_at DESC LIMIT 100`,
      [session.sub]
    );
    const feedbackCount = await tryQuery<{ c: string }>(
      `SELECT count(*)::text AS c FROM live_teacher_feedback WHERE student_id = $1`, [session.sub]
    );
    let totalMinutes = 0;
    const uniqueRooms = new Set<string>();
    const topicsSet = new Set<string>();
    const items = rows.rows.map((r) => {
      const joined = new Date(String(r.joined_at)).getTime();
      const left = r.left_at ? new Date(String(r.left_at)).getTime() : null;
      const mins = joined && left ? Math.max(0, Math.round((left - joined) / 60000)) : null;
      if (mins !== null) totalMinutes += mins;
      uniqueRooms.add(String(r.room_id));
      const tp = String(r.topic || '').trim();
      if (tp) topicsSet.add(tp);
      return {
        roomId: String(r.room_id),
        title: String(r.title),
        topic: tp,
        cefr: String(r.cefr),
        roomType: String(r.room_type),
        status: String(r.status),
        role: String(r.role),
        host: String(r.host_name || ''),
        classTitle: r.class_title ? String(r.class_title) : null,
        joinedAt: String(r.joined_at),
        durationMinutes: mins,
      };
    });
    res.json({
      sessions: items,
      totalSessions: items.length,
      totalMinutes,
      roomsAttended: uniqueRooms.size,
      topicsPracticed: [...topicsSet].slice(0, 12),
      feedbackCount: Number(feedbackCount?.rows[0]?.c) || 0,
    });
  });

  // ----- My rooms (host) -----
  router.get('/api/live/rooms/mine', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const rows = await query<Record<string, unknown>>(
      `SELECT r.*, (SELECT count(*) FROM live_room_participants p WHERE p.room_id = r.id AND p.left_at IS NULL) AS participant_count
       FROM live_rooms r WHERE r.owner_id = $1 AND r.status IN ('live','scheduled')
       ORDER BY r.created_at DESC LIMIT 30`,
      [session.sub]
    );
    res.json({
      rooms: rows.rows.map((r) => {
        const room = r as unknown as RoomRow & { participant_count: string };
        return publicRoom(room, { participants: Number(room.participant_count) || 0, liveCount: getRoomLiveCount(room.id) });
      }),
    });
  });

  return router;
}
