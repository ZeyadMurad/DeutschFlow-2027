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
  extractSessionToken,
  requireUserSession,
  verifyUserSession,
} from './webauthn.js';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';
import type { RouterRequest } from './routerTypes.js';
import { signLiveJoinToken } from './liveJoinToken.js';
import { pushToUser } from './pushRoutes.js';
import { CONVERSATION_TOPICS, topicsForLevel } from './conversationTopics.js';
import { hasServerTurnConfigured, resolveLiveIceServers } from './liveIceConfig.js';
import {
  cleanupTempChunks,
  deleteLocalRecordingFile,
  deleteS3RecordingObject,
  finalizeUploadedRecording,
  generateS3PresignedGetUrl,
  getMaxRecordingBytes,
  getRecordingRetentionDays,
  isS3RecordingConfigured,
  sanitizeRecordingId,
  signRecordingStreamToken,
  streamLocalRecordingFile,
  verifyRecordingStreamToken,
  writeRecordingChunk,
} from './liveRecordingStorage.js';
import {
  broadcastRoom,
  closeRoom,
  forceClearRoomScreenShare,
  forceStopUserCamera,
  getRoomLiveCount,
  getRoomRecordingSnapshot,
  isUserAuthorizedToShareScreen,
  isUserLiveNow,
  kickUser,
  notifyModerators,
  notifyUser,
  setRoomRecordingState,
  syncRoomCameraLock,
  updateClientModerator,
  updateClientRole,
  updateRoomRecordingConsent,
  type RoomRecordingState,
} from './liveSignaling.js';

// ---------------------------------------------------------------------------
// Recording authorization helper (§09 — Host / Owner / Moderator only)
// ---------------------------------------------------------------------------

export function isAuthorizedForRecordingAccess(params: {
  viewerUserId: string;
  hostId: string;
  roomOwnerId: string;
  participantRole?: string | null;
  participantIsModerator?: boolean | null;
}): boolean {
  if (!params.viewerUserId) return false;
  if (params.viewerUserId === params.hostId) return true;
  if (params.viewerUserId === params.roomOwnerId) return true;
  if (params.participantRole === 'host') return true;
  if (params.participantIsModerator === true) return true;
  return false;
}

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
    await query(`DO $$
    BEGIN
      ALTER TABLE app_notifications DROP CONSTRAINT IF EXISTS app_notifications_kind_check;
      ALTER TABLE app_notifications ADD CONSTRAINT app_notifications_kind_check
        CHECK (kind IN ('live-invite','live-invite-result','live-class','live-reminder','live-room'));
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS reminder_30_sent boolean NOT NULL DEFAULT false`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS cover_data text`);
    await query(`ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 60`);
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
    await query(`CREATE TABLE IF NOT EXISTS live_camera_invitations (
      id             bigserial PRIMARY KEY,
      room_id        text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      target_user_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      invited_by     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
      created_at     timestamptz NOT NULL DEFAULT now(),
      responded_at   timestamptz
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_cam_invites_target ON live_camera_invitations(room_id, target_user_id, status, created_at DESC)`);
    await query(`ALTER TABLE live_camera_invitations ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS live_camera_locks (
      room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      target_id  text NOT NULL,
      locked_by  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      locked     boolean NOT NULL DEFAULT true,
      reason     text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, target_id)
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_cam_locks_room ON live_camera_locks(room_id, locked)`);
    await query(`ALTER TABLE live_camera_locks ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS live_moderation_events (
      id         bigserial PRIMARY KEY,
      room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      actor_id   uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      target_id  text NOT NULL DEFAULT '',
      action     text NOT NULL,
      details    jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_mod_events_room ON live_moderation_events(room_id, created_at DESC)`);
    await query(`ALTER TABLE live_moderation_events ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS live_room_links (
      id             text PRIMARY KEY,
      room_id        text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      token_hash     text NOT NULL UNIQUE,
      token_prefix   text NOT NULL DEFAULT '',
      created_by     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      access_policy  text NOT NULL DEFAULT 'room_default' CHECK (access_policy IN ('room_default','friends','invite_only')),
      max_uses       integer CHECK (max_uses IS NULL OR max_uses > 0),
      use_count      integer NOT NULL DEFAULT 0 CHECK (use_count >= 0),
      expires_at     timestamptz,
      revoked_at     timestamptz,
      last_used_at   timestamptz,
      created_at     timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_room_links_room ON live_room_links(room_id, revoked_at, expires_at)`);
    await query(`ALTER TABLE live_room_links ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS live_recordings (
      id               text PRIMARY KEY,
      room_id          text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
      host_id          uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      title            text NOT NULL DEFAULT '',
      status           text NOT NULL DEFAULT 'consent_pending' CHECK (status IN ('consent_pending','recording','paused','processing','ready','failed','expired','deleted')),
      storage_driver   text NOT NULL DEFAULT 'local' CHECK (storage_driver IN ('local','s3')),
      storage_key      text NOT NULL DEFAULT '',
      mime_type        text NOT NULL DEFAULT 'video/webm',
      duration_seconds integer NOT NULL DEFAULT 0,
      file_size_bytes  bigint NOT NULL DEFAULT 0,
      consent_policy   text NOT NULL DEFAULT 'exclude_declined' CHECK (consent_policy IN ('exclude_declined','require_all')),
      error_reason     text NOT NULL DEFAULT '',
      started_at       timestamptz,
      ended_at         timestamptz,
      expires_at       timestamptz,
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now()
    )`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS host_id uuid REFERENCES user_profiles(user_id) ON DELETE CASCADE`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT ''`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS storage_driver text NOT NULL DEFAULT 'local'`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS storage_key text NOT NULL DEFAULT ''`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS mime_type text NOT NULL DEFAULT 'video/webm'`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS file_size_bytes bigint NOT NULL DEFAULT 0`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS consent_policy text NOT NULL DEFAULT 'exclude_declined'`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS error_reason text NOT NULL DEFAULT ''`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS started_at timestamptz`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS ended_at timestamptz`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS expires_at timestamptz`);
    await query(`ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`);
    await query(`DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'live_recordings' AND column_name = 'recorded_by'
      ) THEN
        EXECUTE 'ALTER TABLE live_recordings ALTER COLUMN recorded_by DROP NOT NULL';
        EXECUTE 'UPDATE live_recordings SET host_id = recorded_by WHERE host_id IS NULL AND recorded_by IS NOT NULL';
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'live_recordings' AND column_name = 'room_title'
      ) THEN
        EXECUTE 'UPDATE live_recordings SET title = room_title WHERE (title IS NULL OR title = '''') AND room_title IS NOT NULL';
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'live_recordings' AND column_name = 'size_bytes'
      ) THEN
        EXECUTE 'UPDATE live_recordings SET file_size_bytes = size_bytes WHERE file_size_bytes = 0 AND size_bytes > 0';
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'live_recordings' AND column_name = 'mime'
      ) THEN
        EXECUTE 'UPDATE live_recordings SET mime_type = mime WHERE mime_type = ''video/webm'' AND mime IS NOT NULL AND mime <> ''''';
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'live_recordings' AND column_name = 'data'
      ) THEN
        EXECUTE 'ALTER TABLE live_recordings ALTER COLUMN data DROP NOT NULL';
      END IF;
      ALTER TABLE live_recordings DROP CONSTRAINT IF EXISTS live_recordings_status_check;
      ALTER TABLE live_recordings ADD CONSTRAINT live_recordings_status_check
        CHECK (status IN ('consent_pending','recording','paused','processing','ready','failed','expired','deleted'));
      ALTER TABLE live_recordings DROP CONSTRAINT IF EXISTS live_recordings_storage_driver_check;
      ALTER TABLE live_recordings ADD CONSTRAINT live_recordings_storage_driver_check
        CHECK (storage_driver IN ('local','s3'));
      ALTER TABLE live_recordings DROP CONSTRAINT IF EXISTS live_recordings_consent_policy_check;
      ALTER TABLE live_recordings ADD CONSTRAINT live_recordings_consent_policy_check
        CHECK (consent_policy IN ('exclude_declined','require_all'));
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_recordings_room ON live_recordings(room_id, created_at DESC)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_recordings_host ON live_recordings(host_id, created_at DESC)`);
    await query(`ALTER TABLE live_recordings ENABLE ROW LEVEL SECURITY`);
    await query(`CREATE TABLE IF NOT EXISTS live_recording_consents (
      recording_id text NOT NULL REFERENCES live_recordings(id) ON DELETE CASCADE,
      user_id      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
      decision     text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','accepted','declined')),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (recording_id, user_id)
    )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_live_rec_consents_user ON live_recording_consents(recording_id, decision)`);
    await query(`ALTER TABLE live_recording_consents ENABLE ROW LEVEL SECURITY`);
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
const SAFE_INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;

function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`df_room_link:${rawToken}`).digest('hex');
}

async function logModerationEvent(
  roomId: string,
  actorId: string,
  targetId: string,
  action: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  try {
    await query(
      `INSERT INTO live_moderation_events (room_id, actor_id, target_id, action, details) VALUES ($1,$2,$3,$4,$5::jsonb)`,
      [roomId, actorId, targetId, sanitize(action, 60), JSON.stringify(details)]
    );
  } catch {
    // audit write failure never blocks moderation action
  }
}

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

// ===========================================================================
// Public room-invite share preview (used by /join/:token link unfurling — OG
// meta for WhatsApp/Telegram) + guest entry: mints a short-lived LISTENER join
// token for account-less visitors arriving through a shared public-room link.
// ===========================================================================

export interface RoomInviteSharePreview {
  roomId: string;
  title: string;
  hostName: string;
  cefr: string;
  topic: string;
  status: string;
  capacity: number;
  liveCount: number;
  hasCover: boolean;
  canJoin: boolean;
  code: string;
}

export async function resolveRoomInviteSharePreview(rawToken: string): Promise<RoomInviteSharePreview | null> {
  const token = String(rawToken || '').trim();
  if (!SAFE_INVITE_TOKEN_RE.test(token)) return null;
  if (!(await ensureLiveTables())) return null;
  const found = await query<{
    room_id: string;
    max_uses: number | null;
    use_count: number;
    expires_at: string | null;
    revoked_at: string | null;
    cover_data: string | null;
    title: string;
    room_type: 'public' | 'friends' | 'class';
    cefr: string;
    topic: string;
    capacity: number;
    status: 'live' | 'scheduled' | 'ended';
  }>(
    `SELECT l.room_id, l.max_uses, l.use_count, l.expires_at, l.revoked_at,
            r.cover_data, r.title, r.room_type, r.cefr, r.topic, r.capacity, r.status
     FROM live_room_links l
     JOIN live_rooms r ON r.id = l.room_id
     WHERE l.token_hash = $1
     LIMIT 1`,
    [hashInviteToken(token)]
  );
  const row = found.rows[0];
  if (!row) return null;
  const dbCount = await tryQuery<{ c: string }>(
    `SELECT count(*)::text AS c FROM live_room_participants WHERE room_id = $1 AND left_at IS NULL`,
    [row.room_id]
  );
  const liveCount = Math.max(getRoomLiveCount(row.room_id), Number(dbCount?.rows[0]?.c) || 0);
  let canJoin = true;
  let code = 'READY';
  if (row.revoked_at) {
    canJoin = false;
    code = 'LINK_REVOKED';
  } else if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    canJoin = false;
    code = 'LINK_EXPIRED';
  } else if (row.max_uses !== null && row.use_count >= row.max_uses) {
    canJoin = false;
    code = 'LINK_EXHAUSTED';
  } else if (row.status === 'ended') {
    canJoin = false;
    code = 'ROOM_ENDED';
  } else if (row.status === 'scheduled') {
    canJoin = false;
    code = 'ROOM_SCHEDULED';
  } else if (row.room_type !== 'public') {
    canJoin = false;
    code = 'ACCOUNT_REQUIRED';
  }
  return {
    roomId: row.room_id,
    title: row.title,
    hostName: '',
    cefr: row.cefr,
    topic: row.topic || '',
    status: row.status,
    capacity: row.capacity,
    liveCount,
    hasCover: Boolean(row.cover_data && row.cover_data.length > 0),
    canJoin,
    code,
  };
}

/** Host name for a room (used by the share preview — small lookup). */
export async function roomHostDisplayName(roomId: string): Promise<string> {
  const res = await tryQuery<{ display_name: string | null; username: string }>(
    `SELECT up.display_name, up.username FROM live_rooms r
     JOIN user_profiles up ON up.user_id = r.owner_id
     WHERE r.id = $1 LIMIT 1`,
    [roomId]
  );
  return res?.rows[0]?.display_name || res?.rows[0]?.username || '';
}

export function createLiveCommunityRouter(): express.Router {
  const router = express.Router();

  // ----- capability probe -----
  router.get('/api/live/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      enabled: isDatabaseConfigured(),
      topics: true,
      audio: 'webrtc-mesh',
      video: true,
      hasTurn: hasServerTurnConfigured(),
      recordingStorage: isS3RecordingConfigured() ? 's3' : 'local-ephemeral',
      maxRecordingMb: Math.round(getMaxRecordingBytes() / (1024 * 1024)),
      retentionDays: getRecordingRetentionDays(),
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
      const buf = Buffer.from(m[2], 'base64');
      res.setHeader('Content-Type', m[1]);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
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
    const pendingCamRes = await tryQuery<{ id: number; invited_by: string; by_name: string | null; by_username: string }>(
      `SELECT c.id, c.invited_by, up.display_name AS by_name, up.username AS by_username
       FROM live_camera_invitations c
       JOIN user_profiles up ON up.user_id = c.invited_by
       WHERE c.room_id = $1 AND c.target_user_id = $2 AND c.status = 'pending'
       ORDER BY c.created_at DESC LIMIT 1`,
      [room.id, session.sub]
    );
    const camInvRow = pendingCamRes?.rows?.[0];
    const camLocksRes = await tryQuery<{ target_id: string }>(
      `SELECT target_id FROM live_camera_locks WHERE room_id = $1 AND locked = true`,
      [room.id]
    );
    const cameraAllLocked = Boolean(camLocksRes?.rows.some((l) => l.target_id === '__all__'));
    const lockedCameraUserIds = (camLocksRes?.rows || []).map((l) => l.target_id).filter((id) => id !== '__all__');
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
      pendingCameraInvite: camInvRow
        ? {
            inviteId: Number(camInvRow.id),
            roomId: room.id,
            roomTitle: room.title,
            byUserId: camInvRow.invited_by,
            byName: camInvRow.by_name || camInvRow.by_username || '',
          }
        : null,
      cameraAllLocked,
      lockedCameraUserIds,
      recording: getRoomRecordingSnapshot(room.id),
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
      await tryQuery(
        `UPDATE live_recordings SET status = 'failed', error_reason = 'ROOM_ENDED_BEFORE_CAPTURE', ended_at = now(), updated_at = now()
         WHERE room_id = $1 AND status = 'consent_pending'`,
        [room.id]
      );
      setRoomRecordingState(room.id, null);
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
    await tryQuery(
      `UPDATE live_recordings SET status = 'failed', error_reason = 'ROOM_ENDED_BEFORE_CAPTURE', ended_at = now(), updated_at = now()
       WHERE room_id = $1 AND status = 'consent_pending'`,
      [room.id]
    );
    setRoomRecordingState(room.id, null);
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
    const voluntary = Boolean((req.body || {}).voluntary) && !targetUserId && typeof lockRoom !== 'boolean';
    forceClearRoomScreenShare(room.id, session.sub, { isHost, targetUserId, lockRoom, voluntary });
    res.json({ ok: true });
  });

  // ----- rooms: scoped token for native Android MediaProjection / iOS ReplayKit screen publisher -----
  router.post('/api/live/rooms/:id/screen-share/native-token', requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live') {
      res.status(404).json({ error: 'الغرفة لم تعد نشطة.' });
      return;
    }
    const isHost = room.owner_id === session.sub;
    const auth = isUserAuthorizedToShareScreen(room.id, session.sub, isHost);
    if (!auth.ok) {
      if (auth.reason === 'busy') {
        res.status(409).json({
          error: 'توجد مشاركة شاشة نشطة حالياً.',
          code: 'busy',
          sharerName: auth.activeSharerName || '',
        });
        return;
      }
      res.status(403).json({
        error: auth.reason === 'locked' ? 'مشاركة الشاشة مقفلة من قِبل المضيف.' : 'غير مصرح لك بمشاركة الشاشة حالياً.',
        code: auth.reason || 'unauthorized',
      });
      return;
    }
    const publisherPeerId = `screen:${session.sub}`;
    const token = signLiveJoinToken({
      roomId: room.id,
      userId: publisherPeerId,
      role: auth.role || (isHost ? 'host' : 'listener'),
      isModerator: false,
      purpose: 'screen_publisher',
      ownerUserId: session.sub,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      token,
      wsPath: '/ws/live',
      roomId: room.id,
      ownerUserId: session.sub,
      publisherPeerId,
      expiresInSec: 600,
    });
  });

  // ----- native app publication status (truthful: never invents an APK URL) -----
  let nativeReleaseCache: { checkedAt: number; apkUrl: string | null } = { checkedAt: 0, apkUrl: null };
  router.get('/api/live/native-app-status', async (_req, res) => {
    const rawEnvUrl = String(process.env.ANDROID_APK_URL || '').trim();
    const validEnvUrl = /^https:\/\/\S+/i.test(rawEnvUrl) ? rawEnvUrl : null;
    const shaList = String(process.env.ANDROID_APP_SHA256_FINGERPRINTS || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){31}$/.test(s));

    let apkUrl: string | null = validEnvUrl;
    let source: 'env' | 'github-release' | 'none' = validEnvUrl ? 'env' : 'none';

    if (!apkUrl) {
      const now = Date.now();
      if (now - nativeReleaseCache.checkedAt > 5 * 60 * 1000) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 3500);
          const r = await fetch('https://api.github.com/repos/ZeyadMurad/DeutschFlow-2027/releases/latest', {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DeutschFlow-Server' },
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (r.ok) {
            const rel = (await r.json()) as {
              assets?: Array<{ name?: string; browser_download_url?: string }>;
            };
            const asset = (rel.assets || []).find(
              (a) =>
                typeof a.name === 'string' &&
                /\.apk$/i.test(a.name) &&
                typeof a.browser_download_url === 'string' &&
                /^https:\/\/github\.com\//i.test(a.browser_download_url)
            );
            nativeReleaseCache = { checkedAt: now, apkUrl: asset?.browser_download_url || null };
          } else {
            nativeReleaseCache = { checkedAt: now, apkUrl: null };
          }
        } catch {
          nativeReleaseCache = { checkedAt: now, apkUrl: null };
        }
      }
      if (nativeReleaseCache.apkUrl) {
        apkUrl = nativeReleaseCache.apkUrl;
        source = 'github-release';
      }
    }

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      packageId: 'com.deutschflow.live',
      appLinkScheme: 'deutschflow',
      androidApkAvailable: Boolean(apkUrl),
      androidApkUrl: apkUrl,
      androidApkSource: source,
      verifiedAppLinks: shaList.length > 0,
      iosReplayKitAvailable: false,
      ...(apkUrl ? {} : { reason: 'not_published' }),
    });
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

  // =========================================================================
  // Camera Moderation (§4 — invite/accept/decline/stop/lock; server-enforced)
  // =========================================================================

  router.post('/api/live/rooms/:id/camera-invite', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'دعوة تشغيل الكاميرا تخص المضيف أو المشرف فقط.' });
      return;
    }
    const target = sanitize((req.body || {}).target, 64);
    if (!target || target === session.sub) {
      res.status(400).json({ error: 'حدد مشاركاً صالحاً لدعوة الكاميرا.' });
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
    if (targetRow.rows[0].role === 'host' && room.owner_id !== session.sub) {
      res.status(403).json({ error: 'لا يمكن دعوة المضيف عبر هذا الإجراء.' });
      return;
    }
    // Check lock state first
    const lockRows = await tryQuery<{ target_id: string }>(
      `SELECT target_id FROM live_camera_locks WHERE room_id = $1 AND locked = true AND target_id IN ('__all__', $2)`,
      [room.id, target]
    );
    if (lockRows?.rows?.length && targetRow.rows[0].role !== 'host') {
      res.status(409).json({
        error: 'كاميرا هذا المشارك مقفلة حالياً — افتح القفل أولاً قبل إرسال الدعوة.',
        code: 'CAMERA_LOCKED',
      });
      return;
    }
    // Anti-spam cooldown: 20s after decline or recent pending invitation
    const recent = await query<{ id: number; status: string; created_at: string; responded_at: string | null }>(
      `SELECT id, status, created_at, responded_at FROM live_camera_invitations
       WHERE room_id = $1 AND target_user_id = $2 AND status IN ('pending','declined')
       ORDER BY created_at DESC LIMIT 1`,
      [room.id, target]
    );
    if (recent.rows[0]) {
      const refTime = recent.rows[0].responded_at || recent.rows[0].created_at;
      const elapsedSec = Math.floor((Date.now() - new Date(refTime).getTime()) / 1000);
      if (elapsedSec < 20) {
        const waitSeconds = Math.max(1, 20 - elapsedSec);
        res.status(429).json({
          error: `انتظر ${waitSeconds} ثانية قبل إعادة إرسال دعوة الكاميرا لهذا المشارك.`,
          code: 'COOLDOWN',
          waitSeconds,
        });
        return;
      }
    }
    await query(
      `UPDATE live_camera_invitations SET status = 'cancelled', responded_at = now()
       WHERE room_id = $1 AND target_user_id = $2 AND status = 'pending'`,
      [room.id, target]
    );
    const ins = await query<{ id: number }>(
      `INSERT INTO live_camera_invitations (room_id, target_user_id, invited_by) VALUES ($1,$2,$3) RETURNING id`,
      [room.id, target, session.sub]
    );
    const inviteId = Number(ins.rows[0].id);
    const inviter = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const byName = inviter.rows[0]?.display_name || inviter.rows[0]?.username || 'المضيف';
    await logModerationEvent(room.id, session.sub, target, 'camera_invite', { inviteId });
    notifyUser(target, {
      type: 'camera_invite',
      inviteId,
      roomId: room.id,
      roomTitle: room.title,
      byUserId: session.sub,
      byName,
    });
    await pushInbox(
      target,
      'live-room',
      'دعوة لتشغيل الكاميرا 📹',
      `${byName} يدعوك لتشغيل الكاميرا في "${room.title}". لن تُفتح الكاميرا إلا بعد موافقتك.`,
      { roomId: room.id, inviteId, kind: 'camera_invite' }
    );
    res.json({ ok: true, inviteId });
  });

  router.post('/api/live/rooms/:id/camera-invite/respond', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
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
      `UPDATE live_camera_invitations SET status = $4, responded_at = now()
       WHERE id = $1 AND room_id = $2 AND target_user_id = $3 AND status = 'pending'
       RETURNING id`,
      [inviteId, room.id, session.sub, decision]
    );
    if (upd.rows.length === 0) {
      res.status(404).json({ error: 'الدعوة غير موجودة أو تم الرد عليها مسبقاً.' });
      return;
    }
    const prof = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const targetName = prof.rows[0]?.display_name || prof.rows[0]?.username || 'مشارك';
    await logModerationEvent(room.id, session.sub, session.sub, `camera_invite_${decision}`, { inviteId });
    notifyModerators(room.id, {
      type: 'camera_invite_result',
      inviteId,
      targetUserId: session.sub,
      targetName,
      decision,
    });
    res.json({ ok: true, decision });
  });

  router.post('/api/live/rooms/:id/camera-stop', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'إيقاف كاميرا المشاركين يخص المضيف أو المشرف فقط.' });
      return;
    }
    const target = sanitize((req.body || {}).target, 64);
    if (!target || target === session.sub || target === room.owner_id) {
      res.status(400).json({ error: 'حدد مشاركاً صالحاً لإيقاف بث الكاميرا.' });
      return;
    }
    const modProf = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const byName = modProf.rows[0]?.display_name || modProf.rows[0]?.username || 'المضيف';
    forceStopUserCamera(room.id, target, byName);
    await logModerationEvent(room.id, session.sub, target, 'camera_stop', {});
    res.json({ ok: true });
  });

  router.post('/api/live/rooms/:id/camera-lock', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'قفل الكاميرا يخص المضيف أو المشرف فقط.' });
      return;
    }
    const body = (req.body || {}) as { targetUserId?: string; locked?: boolean; reason?: string };
    const targetId = sanitize(body.targetUserId || '__all__', 64) || '__all__';
    if (targetId === room.owner_id) {
      res.status(400).json({ error: 'لا يمكن قفل كاميرا المضيف.' });
      return;
    }
    const locked = Boolean(body.locked);
    const reason = sanitize(body.reason, 120);
    await query(
      `INSERT INTO live_camera_locks (room_id, target_id, locked_by, locked, reason, updated_at)
       VALUES ($1,$2,$3,$4,$5,now())
       ON CONFLICT (room_id, target_id) DO UPDATE SET
         locked_by = $3, locked = $4, reason = $5, updated_at = now()`,
      [room.id, targetId, session.sub, locked, reason]
    );
    const modProf = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const byName = modProf.rows[0]?.display_name || modProf.rows[0]?.username || 'المضيف';
    syncRoomCameraLock(room.id, targetId, locked, byName);
    await logModerationEvent(room.id, session.sub, targetId, locked ? 'camera_lock' : 'camera_unlock', { reason });
    res.json({ ok: true, targetId, locked });
  });

  // =========================================================================
  // Shareable Room Links (§7 — cryptographic token hashing, privacy & access checks)
  // =========================================================================

  router.post('/api/live/rooms/:id/invite-link', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status === 'ended') {
      res.status(404).json({ error: 'الغرفة غير موجودة أو انتهت بالفعل.' });
      return;
    }
    const isMod = await canModerateRoom(room, session.sub);
    if (!isMod) {
      if (room.room_type !== 'public') {
        res.status(403).json({ error: 'إنشاء رابط الدعوة للغرف الخاصة أو الصفية يخص المضيف أو المشرف فقط.' });
        return;
      }
      const part = await query<{ left_at: string | null }>(
        `SELECT left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
        [room.id, session.sub]
      );
      if (!part.rows[0] || part.rows[0].left_at) {
        res.status(403).json({ error: 'انضم إلى الغرفة أولاً لإنشاء رابط مشاركة.' });
        return;
      }
    }
    const body = (req.body || {}) as {
      expiresInHours?: number | null;
      maxUses?: number | null;
      regenerate?: boolean;
    };
    const regenerate = body.regenerate !== false;
    if (regenerate) {
      if (isMod) {
        await query(
          `UPDATE live_room_links SET revoked_at = now() WHERE room_id = $1 AND revoked_at IS NULL`,
          [room.id]
        );
      } else {
        await query(
          `UPDATE live_room_links SET revoked_at = now() WHERE room_id = $1 AND created_by = $2 AND revoked_at IS NULL`,
          [room.id, session.sub]
        );
      }
    }
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashInviteToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 6);
    const id = newId();
    const hoursRaw = body.expiresInHours;
    const expiresAt =
      hoursRaw === null
        ? null
        : new Date(Date.now() + Math.min(720, Math.max(1, Number(hoursRaw) || 24)) * 3_600_000).toISOString();
    const maxUses =
      body.maxUses && Number(body.maxUses) > 0 ? Math.min(500, Math.round(Number(body.maxUses))) : null;
    const accessPolicy =
      room.room_type === 'friends' ? 'friends' : room.room_type === 'class' ? 'invite_only' : 'room_default';

    await query(
      `INSERT INTO live_room_links (id, room_id, token_hash, token_prefix, created_by, access_policy, max_uses, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, room.id, tokenHash, tokenPrefix, session.sub, accessPolicy, maxUses, expiresAt]
    );
    await logModerationEvent(room.id, session.sub, id, 'invite_link_created', {
      maxUses,
      expiresAt,
      regenerate,
    });
    res.status(201).json({
      ok: true,
      link: {
        id,
        roomId: room.id,
        token: rawToken,
        sharePath: `/join/${rawToken}`,
        tokenPrefix,
        accessPolicy,
        maxUses,
        useCount: 0,
        expiresAt,
        createdAt: new Date().toISOString(),
      },
    });
  });

  router.get('/api/live/rooms/:id/invite-link', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ links: [] });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.' });
      return;
    }
    const isMod = await canModerateRoom(room, session.sub);
    if (!isMod) {
      const part = await query<{ left_at: string | null }>(
        `SELECT left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
        [room.id, session.sub]
      );
      if (!part.rows[0] || part.rows[0].left_at) {
        res.status(403).json({ error: 'لا تملك صلاحية عرض روابط هذه الغرفة.' });
        return;
      }
    }
    const rows = await query<{
      id: string;
      token_prefix: string;
      access_policy: string;
      max_uses: number | null;
      use_count: number;
      expires_at: string | null;
      revoked_at: string | null;
      last_used_at: string | null;
      created_at: string;
      created_by: string;
    }>(
      `SELECT id, token_prefix, access_policy, max_uses, use_count, expires_at, revoked_at, last_used_at, created_at, created_by
       FROM live_room_links
       WHERE room_id = $1 ${isMod ? '' : 'AND created_by = $2'}
       ORDER BY created_at DESC LIMIT 15`,
      isMod ? [room.id] : [room.id, session.sub]
    );
    res.json({
      links: rows.rows.map((r) => ({
        id: r.id,
        tokenPrefix: r.token_prefix,
        accessPolicy: r.access_policy,
        maxUses: r.max_uses,
        useCount: Number(r.use_count) || 0,
        expiresAt: r.expires_at,
        revokedAt: r.revoked_at,
        lastUsedAt: r.last_used_at,
        createdAt: r.created_at,
        active: !r.revoked_at && (!r.expires_at || new Date(r.expires_at).getTime() > Date.now()) && (r.max_uses === null || r.use_count < r.max_uses),
      })),
    });
  });

  router.delete('/api/live/rooms/:id/invite-link/:linkId', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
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
    const isMod = await canModerateRoom(room, session.sub);
    const upd = await query<{ id: string }>(
      `UPDATE live_room_links SET revoked_at = now()
       WHERE id = $1 AND room_id = $2 AND revoked_at IS NULL ${isMod ? '' : 'AND created_by = $3'}
       RETURNING id`,
      isMod ? [req.params.linkId, room.id] : [req.params.linkId, room.id, session.sub]
    );
    if (upd.rows.length === 0) {
      res.status(404).json({ error: 'الرابط غير موجود أو ملغى بالفعل.' });
      return;
    }
    await logModerationEvent(room.id, session.sub, req.params.linkId, 'invite_link_revoked', {});
    res.json({ ok: true });
  });

  // Authenticated eligibility evaluation (never exposes room metadata to unauthenticated visitors)
  // Public: unauthenticated visitors with a valid invite link may preview the
  // room (the handler itself answers AUTH_REQUIRED with a room preview).
  router.get('/api/live/invite/:token', authRateLimit, async (req: RouterRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const rawToken = String(req.params.token || '').trim();
    if (!SAFE_INVITE_TOKEN_RE.test(rawToken)) {
      res.status(404).json({ valid: false, code: 'INVALID_LINK', reason: 'رابط الدعوة غير صالح أو تالف.' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken);
    const found = await query<{
      link_id: string;
      room_id: string;
      max_uses: number | null;
      use_count: number;
      expires_at: string | null;
      revoked_at: string | null;
      title: string;
      room_type: 'public' | 'friends' | 'class';
      cefr: string;
      topic: string;
      capacity: number;
      status: 'live' | 'scheduled' | 'ended';
      owner_id: string;
      class_id: number | null;
      scheduled_at: string | null;
      host_name: string | null;
      host_username: string;
      has_cover: boolean;
    }>(
      `SELECT l.id AS link_id, l.room_id, l.max_uses, l.use_count, l.expires_at, l.revoked_at,
              r.title, r.room_type, r.cefr, r.topic, r.capacity, r.status, r.owner_id, r.class_id, r.scheduled_at,
              (r.cover_data IS NOT NULL AND length(r.cover_data) > 20) AS has_cover,
              up.display_name AS host_name, up.username AS host_username
       FROM live_room_links l
       JOIN live_rooms r ON r.id = l.room_id
       JOIN user_profiles up ON up.user_id = r.owner_id
       WHERE l.token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );
    const row = found.rows[0];
    if (!row) {
      res.status(404).json({ valid: false, canEnter: false, canJoin: false, code: 'NOT_FOUND', reason: 'رابط الدعوة غير موجود أو تم حذفه.' });
      return;
    }
    const hostName = row.host_name || row.host_username || '';
    const liveCountRes = await query<{ c: string }>(
      `SELECT count(*)::text AS c FROM live_room_participants WHERE room_id = $1 AND left_at IS NULL`,
      [row.room_id]
    );
    const activeCount = Math.max(getRoomLiveCount(row.room_id), Number(liveCountRes.rows[0]?.c) || 0);
    const roomPreview = {
      id: row.room_id,
      title: row.title,
      topic: row.topic || '',
      cefr: row.cefr,
      roomType: row.room_type,
      status: row.status,
      hostName,
      scheduledAt: row.scheduled_at,
      capacity: row.capacity,
      liveCount: activeCount,
      hasCover: Boolean(row.has_cover),
    };
    const basePreview = {
      roomId: row.room_id,
      roomTitle: row.title,
      hostName,
      roomType: row.room_type,
      cefr: row.cefr,
      topic: row.topic || '',
      status: row.status,
      scheduledAt: row.scheduled_at,
      capacity: row.capacity,
      participantCount: activeCount,
      liveCount: activeCount,
      hasCover: Boolean(row.has_cover),
      room: roomPreview,
    };
    if (row.revoked_at) {
      res.json({ authenticated: Boolean(verifyUserSession(extractSessionToken(req))), valid: false, canEnter: false, canJoin: false, code: 'LINK_REVOKED', reason: 'تم إلغاء رابط الدعوة من قِبل المضيف.', ...basePreview });
      return;
    }
    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      res.json({ authenticated: Boolean(verifyUserSession(extractSessionToken(req))), valid: false, canEnter: false, canJoin: false, code: 'LINK_EXPIRED', reason: 'انتهت صلاحية رابط الدعوة.', ...basePreview });
      return;
    }
    if (row.max_uses !== null && row.use_count >= row.max_uses) {
      res.json({ authenticated: Boolean(verifyUserSession(extractSessionToken(req))), valid: false, canEnter: false, canJoin: false, code: 'LINK_EXHAUSTED', reason: 'وصل هذا الرابط إلى الحد الأقصى لعدد مرات الاستخدام.', ...basePreview });
      return;
    }
    if (row.status === 'ended') {
      res.json({ authenticated: Boolean(verifyUserSession(extractSessionToken(req))), valid: false, canEnter: false, canJoin: false, code: 'ROOM_ENDED', reason: 'انتهت هذه الجلسة بالفعل.', ...basePreview });
      return;
    }

    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      if (row.status === 'scheduled') {
        res.json({
          authenticated: false,
          valid: true,
          canEnter: false,
          canJoin: false,
          code: 'ROOM_SCHEDULED',
          reason: 'هذه الجلسة مجدولة ولم تبدأ بعد.',
          ...basePreview,
        });
        return;
      }
      res.json({
        authenticated: false,
        valid: true,
        canEnter: row.room_type === 'public',
        canJoin: false,
        requiresAuth: row.room_type !== 'public',
        code: row.room_type === 'public' ? 'AUTH_REQUIRED' : row.room_type === 'friends' ? 'NOT_FRIEND' : 'NOT_STUDENT',
        reason:
          row.room_type === 'public'
            ? 'أدخل اسمك للانضمام المباشر بدون تسجيل دخول.'
            : row.room_type === 'friends'
              ? 'هذه غرفة أصدقاء خاصة — سجّل الدخول للمتابعة.'
              : 'هذه غرفة صفية خاصة — سجّل الدخول للمتابعة.',
        ...basePreview,
      });
      return;
    }

    if (row.status === 'scheduled') {
      res.json({
        authenticated: true,
        valid: true,
        canEnter: false,
        canJoin: false,
        code: 'ROOM_SCHEDULED',
        reason: 'هذه الجلسة مجدولة ولم تبدأ بعد.',
        ...basePreview,
      });
      return;
    }
    // Check privacy / access rules strictly
    if (row.room_type === 'friends' && row.owner_id !== session.sub && !(await areFriends(session.sub, row.owner_id))) {
      const pre = await query(
        `SELECT 1 FROM live_room_participants WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL LIMIT 1`,
        [row.room_id, session.sub]
      );
      if (pre.rows.length === 0) {
        res.json({
          authenticated: true,
          valid: true,
          canEnter: false,
          canJoin: false,
          code: 'NOT_FRIEND',
          reason: 'هذه غرفة أصدقاء خاصة — يتطلب الدخول أن تكون صديقاً للمضيف.',
          ...basePreview,
        });
        return;
      }
    }
    if (row.room_type === 'class' && row.class_id && row.owner_id !== session.sub && !(await isClassMember(row.class_id, session.sub))) {
      res.json({
        authenticated: true,
        valid: true,
        canEnter: false,
        canJoin: false,
        code: 'NOT_STUDENT',
        reason: 'هذه غرفة صفية مقصورة على طلاب الفصل المسجلين.',
        ...basePreview,
      });
      return;
    }
    const existing = await query<{ left_at: string | null }>(
      `SELECT left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [row.room_id, session.sub]
    );
    const isHostOrActive = row.owner_id === session.sub || Boolean(existing.rows[0] && !existing.rows[0].left_at);
    if (!isHostOrActive && activeCount >= row.capacity) {
      res.json({
        authenticated: true,
        valid: true,
        canEnter: false,
        canJoin: false,
        code: 'ROOM_FULL',
        reason: 'الغرفة ممتلئة حالياً — لا توجد أماكن متاحة.',
        ...basePreview,
      });
      return;
    }

    res.json({
      authenticated: true,
      valid: true,
      canEnter: true,
      canJoin: true,
      code: 'READY',
      ...basePreview,
    });
  });

  router.post('/api/live/invite/:token/accept', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const rawToken = String(req.params.token || '').trim();
    if (!SAFE_INVITE_TOKEN_RE.test(rawToken)) {
      res.status(404).json({ error: 'رابط الدعوة غير صالح.', code: 'INVALID_LINK' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken);
    const found = await query<{
      link_id: string;
      room_id: string;
      max_uses: number | null;
      use_count: number;
      expires_at: string | null;
      revoked_at: string | null;
    }>(
      `SELECT id AS link_id, room_id, max_uses, use_count, expires_at, revoked_at
       FROM live_room_links WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    const link = found.rows[0];
    if (!link) {
      res.status(404).json({ error: 'رابط الدعوة غير موجود.', code: 'NOT_FOUND' });
      return;
    }
    if (link.revoked_at) {
      res.status(410).json({ error: 'تم إلغاء رابط الدعوة من قِبل المضيف.', code: 'LINK_REVOKED' });
      return;
    }
    if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
      res.status(410).json({ error: 'انتهت صلاحية رابط الدعوة.', code: 'LINK_EXPIRED' });
      return;
    }
    if (link.max_uses !== null && link.use_count >= link.max_uses) {
      res.status(410).json({ error: 'استُهلكت جميع مرات استخدام هذا الرابط.', code: 'LINK_EXHAUSTED' });
      return;
    }

    const room = await loadRoom(link.room_id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.', code: 'NOT_FOUND' });
      return;
    }
    if (room.status === 'ended') {
      res.status(410).json({ error: 'انتهت هذه الغرفة بالفعل.', code: 'ROOM_ENDED' });
      return;
    }
    if (room.status === 'scheduled') {
      res.status(409).json({ error: 'هذه الغرفة مجدولة ولم تبدأ بعد.', code: 'ROOM_SCHEDULED' });
      return;
    }
    if (room.room_type === 'friends' && room.owner_id !== session.sub && !(await areFriends(session.sub, room.owner_id))) {
      const pre = await query(
        `SELECT 1 FROM live_room_participants WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL LIMIT 1`,
        [room.id, session.sub]
      );
      if (pre.rows.length === 0) {
        res.status(403).json({ error: 'هذه غرفة أصدقاء خاصة — الدخول للأصدقاء فقط.', code: 'NOT_FRIEND' });
        return;
      }
    }
    if (room.room_type === 'class' && room.class_id && room.owner_id !== session.sub && !(await isClassMember(room.class_id, session.sub))) {
      res.status(403).json({ error: 'هذه غرفة صفية — الدخول لطلاب الفصل المسجلين فقط.', code: 'NOT_STUDENT' });
      return;
    }
    const existing = await query<{ left_at: string | null }>(
      `SELECT left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    const isHostOrActive = room.owner_id === session.sub || Boolean(existing.rows[0] && !existing.rows[0].left_at);
    if (!isHostOrActive) {
      const activeCountRes = await query<{ c: string }>(
        `SELECT count(*)::text AS c FROM live_room_participants WHERE room_id = $1 AND left_at IS NULL`,
        [room.id]
      );
      const activeCount = Math.max(getRoomLiveCount(room.id), Number(activeCountRes.rows[0]?.c) || 0);
      if (activeCount >= room.capacity) {
        res.status(409).json({ error: 'الغرفة ممتلئة — لا توجد أماكن متاحة حالياً.', code: 'ROOM_FULL' });
        return;
      }
    }

    const upd = await query<{ id: string }>(
      `UPDATE live_room_links
       SET use_count = use_count + 1, last_used_at = now()
       WHERE id = $1
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > now())
         AND (max_uses IS NULL OR use_count < max_uses)
       RETURNING id`,
      [link.link_id]
    );
    if (upd.rows.length === 0) {
      res.status(410).json({ error: 'تعذر استخدام الرابط — ربما انتهت صلاحيته أو حده الأقصى.', code: 'LINK_EXHAUSTED' });
      return;
    }
    res.json({ ok: true, roomId: room.id });
  });

  // ----- guest entry through a shared invite link (no account required) -----
  // Public rooms only: mints a short-lived LISTENER join token bound to an
  // ephemeral guest identity. Friends/class rooms still require a real account.
  router.post('/api/live/invite/:token/guest', authRateLimit, async (req: RouterRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const rawToken = String(req.params.token || '').trim();
    if (!SAFE_INVITE_TOKEN_RE.test(rawToken)) {
      res.status(404).json({ error: 'رابط الدعوة غير صالح.', code: 'INVALID_LINK' });
      return;
    }
    const body = (req.body || {}) as { name?: string };
    const guestName = sanitize(body.name, 32) || 'زائر';
    const tokenHash = hashInviteToken(rawToken);
    const found = await query<{
      link_id: string;
      room_id: string;
      max_uses: number | null;
      use_count: number;
      expires_at: string | null;
      revoked_at: string | null;
    }>(
      `SELECT id AS link_id, room_id, max_uses, use_count, expires_at, revoked_at
       FROM live_room_links WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    const link = found.rows[0];
    if (!link) {
      res.status(404).json({ error: 'رابط الدعوة غير موجود.', code: 'NOT_FOUND' });
      return;
    }
    if (link.revoked_at) {
      res.status(410).json({ error: 'تم إلغاء رابط الدعوة من قِبل المضيف.', code: 'LINK_REVOKED' });
      return;
    }
    if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
      res.status(410).json({ error: 'انتهت صلاحية رابط الدعوة.', code: 'LINK_EXPIRED' });
      return;
    }
    if (link.max_uses !== null && link.use_count >= link.max_uses) {
      res.status(410).json({ error: 'استُهلكت جميع مرات استخدام هذا الرابط.', code: 'LINK_EXHAUSTED' });
      return;
    }
    const room = await loadRoom(link.room_id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.', code: 'NOT_FOUND' });
      return;
    }
    if (room.status === 'ended') {
      res.status(410).json({ error: 'انتهت هذه الغرفة بالفعل.', code: 'ROOM_ENDED' });
      return;
    }
    if (room.status === 'scheduled') {
      res.status(409).json({ error: 'هذه الغرفة مجدولة ولم تبدأ بعد.', code: 'ROOM_SCHEDULED' });
      return;
    }
    if (room.room_type !== 'public') {
      res.status(403).json({ error: 'الدخول كزائر متاح للغرف العامة فقط — سجّل الدخول للغرف الخاصة.', code: 'ACCOUNT_REQUIRED' });
      return;
    }
    const activeCountRes = await query<{ c: string }>(
      `SELECT count(*)::text AS c FROM live_room_participants WHERE room_id = $1 AND left_at IS NULL`,
      [room.id]
    );
    const activeCount = Math.max(getRoomLiveCount(room.id), Number(activeCountRes.rows[0]?.c) || 0);
    if (activeCount >= room.capacity) {
      res.status(409).json({ error: 'الغرفة ممتلئة — لا توجد أماكن متاحة حالياً.', code: 'ROOM_FULL' });
      return;
    }
    const upd = await query<{ id: string }>(
      `UPDATE live_room_links
       SET use_count = use_count + 1, last_used_at = now()
       WHERE id = $1
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > now())
         AND (max_uses IS NULL OR use_count < max_uses)
       RETURNING id`,
      [link.link_id]
    );
    if (upd.rows.length === 0) {
      res.status(410).json({ error: 'تعذر استخدام الرابط — ربما انتهت صلاحيته أو حده الأقصى.', code: 'LINK_EXHAUSTED' });
      return;
    }
    const guestUserId = `guest_${crypto.randomBytes(8).toString('hex')}`;
    const joinToken = signLiveJoinToken({
      roomId: room.id,
      userId: guestUserId,
      role: 'listener',
      isModerator: false,
    });
    res.json({
      ok: true,
      roomId: room.id,
      joinToken,
      wsPath: '/ws/live',
      guestUserId,
      name: guestName,
      room: {
        title: room.title,
        cefr: room.cefr,
        topic: room.topic,
      },
    });
  });

  // =========================================================================
  // Meeting Recording (§6 — explicit consent, validation, private signed playback)
  // =========================================================================

  router.post('/api/live/rooms/:id/recording/start', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'بدء تسجيل الاجتماع يخص المضيف أو المشرف فقط.' });
      return;
    }
    const activeExisting = await query<{ id: string }>(
      `SELECT id FROM live_recordings WHERE room_id = $1 AND status IN ('consent_pending','recording','paused','processing') LIMIT 1`,
      [room.id]
    );
    if (activeExisting.rows[0]) {
      res.status(409).json({ error: 'يوجد تسجيل نشط أو قيد المعالجة في هذه الغرفة بالفعل.', code: 'RECORDING_ACTIVE' });
      return;
    }
    const body = (req.body || {}) as { consentPolicy?: string; title?: string };
    const consentPolicy = body.consentPolicy === 'require_all' ? 'require_all' : 'exclude_declined';
    const title = sanitize(body.title, 90) || room.title;
    const recId = `rec_${crypto.randomBytes(9).toString('base64url')}`;
    const retentionDays = getRecordingRetentionDays();
    const expiresAt = new Date(Date.now() + retentionDays * 86_400_000).toISOString();

    await query(
      `INSERT INTO live_recordings (id, room_id, host_id, title, status, consent_policy, expires_at)
       VALUES ($1,$2,$3,$4,'consent_pending',$5,$6)`,
      [recId, room.id, session.sub, title, consentPolicy, expiresAt]
    );
    const active = await activeParticipants(room.id);
    const consents: Record<string, 'pending' | 'accepted' | 'declined'> = {};
    for (const p of active) {
      const dec: 'accepted' | 'pending' = p.userId === session.sub ? 'accepted' : 'pending';
      consents[p.userId] = dec;
      await query(
        `INSERT INTO live_recording_consents (recording_id, user_id, decision) VALUES ($1,$2,$3)
         ON CONFLICT (recording_id, user_id) DO UPDATE SET decision = $3, updated_at = now()`,
        [recId, p.userId, dec]
      );
    }
    const hostProf = await query<{ display_name: string | null; username: string }>(
      `SELECT display_name, username FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const hostName = hostProf.rows[0]?.display_name || hostProf.rows[0]?.username || 'المضيف';
    const state: RoomRecordingState = {
      recordingId: recId,
      title,
      hostUserId: session.sub,
      hostName,
      status: 'consent_pending',
      consentPolicy,
      startedAt: null,
      pausedAt: null,
      accumulatedMs: 0,
      consents,
    };
    setRoomRecordingState(room.id, state);
    await logModerationEvent(room.id, session.sub, recId, 'recording_consent_requested', { consentPolicy });
    res.status(201).json({ ok: true, recording: state });
  });

  router.post('/api/live/rooms/:id/recording/begin', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'تأكيد بدء التسجيل يخص المضيف أو المشرف فقط.' });
      return;
    }
    const snap = getRoomRecordingSnapshot(room.id);
    const recId = sanitize((req.body || {}).recordingId || snap?.recordingId || '', 64);
    if (!recId) {
      res.status(404).json({ error: 'لا توجد جلسة تسجيل جاهزة للبدء.' });
      return;
    }
    const dbRec = await query<{ status: string; consent_policy: string; title: string }>(
      `SELECT status, consent_policy, title FROM live_recordings WHERE id = $1 AND room_id = $2`,
      [recId, room.id]
    );
    if (!dbRec.rows[0] || dbRec.rows[0].status !== 'consent_pending') {
      res.status(409).json({ error: 'حالة التسجيل لم تعد بانتظار الموافقة.' });
      return;
    }
    const consentRows = await query<{ user_id: string; decision: string }>(
      `SELECT user_id, decision FROM live_recording_consents WHERE recording_id = $1`,
      [recId]
    );
    const consents: Record<string, 'pending' | 'accepted' | 'declined'> = { ...(snap?.consents || {}) };
    for (const r of consentRows.rows) {
      if (r.decision === 'accepted' || r.decision === 'declined' || r.decision === 'pending') {
        consents[r.user_id] = r.decision;
      }
    }
    if (dbRec.rows[0].consent_policy === 'require_all') {
      const blocked = Object.values(consents).some((v) => v !== 'accepted');
      if (blocked) {
        res.status(409).json({
          error: 'سياسة الغرفة تتطلب موافقة جميع المشاركين قبل بدء التسجيل.',
          code: 'CONSENT_REQUIRED',
        });
        return;
      }
    }
    const startedAt = Date.now();
    await query(
      `UPDATE live_recordings SET status = 'recording', started_at = now(), updated_at = now() WHERE id = $1`,
      [recId]
    );
    const nextState: RoomRecordingState = {
      recordingId: recId,
      title: snap?.title || dbRec.rows[0].title,
      hostUserId: snap?.hostUserId || session.sub,
      hostName: snap?.hostName || 'المضيف',
      status: 'recording',
      consentPolicy: dbRec.rows[0].consent_policy === 'require_all' ? 'require_all' : 'exclude_declined',
      startedAt,
      pausedAt: null,
      accumulatedMs: 0,
      consents,
    };
    setRoomRecordingState(room.id, nextState);
    await logModerationEvent(room.id, session.sub, recId, 'recording_started', { consentPolicy: nextState.consentPolicy });
    res.json({ ok: true, recording: nextState });
  });

  router.post('/api/live/rooms/:id/recording/consent', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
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
    const part = await query<{ left_at: string | null }>(
      `SELECT left_at FROM live_room_participants WHERE room_id = $1 AND user_id = $2`,
      [room.id, session.sub]
    );
    if (!part.rows[0] || part.rows[0].left_at) {
      res.status(403).json({ error: 'أنت لست مشاركاً نشطاً في هذه الغرفة.' });
      return;
    }
    const body = (req.body || {}) as { recordingId?: string; decision?: string };
    const snap = getRoomRecordingSnapshot(room.id);
    const recId = sanitize(body.recordingId || snap?.recordingId || '', 64);
    const decision = body.decision === 'accepted' ? 'accepted' : body.decision === 'declined' ? 'declined' : '';
    if (!recId || !decision) {
      res.status(400).json({ error: 'بيانات الموافقة على التسجيل غير صالحة.' });
      return;
    }
    const recCheck = await query<{ status: string }>(
      `SELECT status FROM live_recordings WHERE id = $1 AND room_id = $2`,
      [recId, room.id]
    );
    if (!recCheck.rows[0] || !['consent_pending', 'recording', 'paused'].includes(recCheck.rows[0].status)) {
      res.status(409).json({ error: 'جلسة التسجيل غير نشطة حالياً.' });
      return;
    }
    await query(
      `INSERT INTO live_recording_consents (recording_id, user_id, decision, updated_at)
       VALUES ($1,$2,$3,now())
       ON CONFLICT (recording_id, user_id) DO UPDATE SET decision = $3, updated_at = now()`,
      [recId, session.sub, decision]
    );
    updateRoomRecordingConsent(room.id, recId, session.sub, decision);
    res.json({ ok: true, decision });
  });

  router.post('/api/live/rooms/:id/recording/pause', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'إيقاف التسجيل مؤقتاً يخص المضيف أو المشرف فقط.' });
      return;
    }
    const snap = getRoomRecordingSnapshot(room.id);
    if (!snap || snap.status !== 'recording') {
      res.status(409).json({ error: 'التسجيل ليس في حالة بث حالياً.' });
      return;
    }
    const now = Date.now();
    const accumulatedMs = snap.accumulatedMs + (snap.startedAt ? Math.max(0, now - snap.startedAt) : 0);
    await query(`UPDATE live_recordings SET status = 'paused', updated_at = now() WHERE id = $1`, [snap.recordingId]);
    const next: RoomRecordingState = { ...snap, status: 'paused', pausedAt: now, accumulatedMs };
    setRoomRecordingState(room.id, next);
    res.json({ ok: true, recording: next });
  });

  router.post('/api/live/rooms/:id/recording/resume', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || room.status !== 'live' || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'استئناف التسجيل يخص المضيف أو المشرف فقط.' });
      return;
    }
    const snap = getRoomRecordingSnapshot(room.id);
    if (!snap || snap.status !== 'paused') {
      res.status(409).json({ error: 'التسجيل ليس متوقفاً مؤقتاً.' });
      return;
    }
    await query(`UPDATE live_recordings SET status = 'recording', updated_at = now() WHERE id = $1`, [snap.recordingId]);
    const next: RoomRecordingState = { ...snap, status: 'recording', startedAt: Date.now(), pausedAt: null };
    setRoomRecordingState(room.id, next);
    res.json({ ok: true, recording: next });
  });

  router.post('/api/live/rooms/:id/recording/stop', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'إنهاء التسجيل يخص المضيف أو المشرف فقط.' });
      return;
    }
    const snap = getRoomRecordingSnapshot(room.id);
    const recId = sanitize((req.body || {}).recordingId || snap?.recordingId || '', 64);
    if (!recId) {
      setRoomRecordingState(room.id, null);
      res.json({ ok: true, cancelled: true });
      return;
    }
    const dbRec = await query<{ status: string }>(
      `SELECT status FROM live_recordings WHERE id = $1 AND room_id = $2`,
      [recId, room.id]
    );
    if (!dbRec.rows[0]) {
      setRoomRecordingState(room.id, null);
      res.json({ ok: true, cancelled: true });
      return;
    }
    if (dbRec.rows[0].status === 'consent_pending') {
      await query(
        `UPDATE live_recordings SET status = 'failed', error_reason = 'CANCELLED_BEFORE_START', ended_at = now(), updated_at = now() WHERE id = $1`,
        [recId]
      );
      await cleanupTempChunks(recId);
      setRoomRecordingState(room.id, null);
      await logModerationEvent(room.id, session.sub, recId, 'recording_cancelled', {});
      res.json({ ok: true, cancelled: true });
      return;
    }
    const now = Date.now();
    const totalMs = snap
      ? snap.accumulatedMs + (snap.status === 'recording' && snap.startedAt ? Math.max(0, now - snap.startedAt) : 0)
      : 0;
    const durationSec = Math.max(0, Math.round(totalMs / 1000));
    await query(
      `UPDATE live_recordings SET status = 'processing', duration_seconds = $2, ended_at = now(), updated_at = now() WHERE id = $1`,
      [recId, durationSec]
    );
    if (snap) {
      setRoomRecordingState(room.id, { ...snap, status: 'processing', pausedAt: now, accumulatedMs: totalMs });
    }
    await logModerationEvent(room.id, session.sub, recId, 'recording_stopped', { durationSec });
    res.json({ ok: true, recordingId: recId, durationSeconds: durationSec });
  });

  // Binary chunk upload (strict raw middleware scoped to chunk route only)
  router.post(
    '/api/live/rooms/:id/recording/:recId/chunk',
    requireUserSession,
    express.raw({ type: ['application/octet-stream', 'video/webm', 'video/mp4'], limit: '15mb' }),
    async (req: RouterRequest, res) => {
      const session = req.userSession!;
      const room = await loadRoom(req.params.id);
      if (!room || !(await canModerateRoom(room, session.sub))) {
        res.status(403).json({ error: 'رفع أجزاء التسجيل يخص المضيف أو المشرف فقط.' });
        return;
      }
      const recId = sanitizeRecordingId(req.params.recId);
      if (!recId) {
        res.status(400).json({ error: 'معرف التسجيل غير صالح.' });
        return;
      }
      const rec = await query<{ status: string }>(
        `SELECT status FROM live_recordings WHERE id = $1 AND room_id = $2`,
        [recId, room.id]
      );
      if (!rec.rows[0] || !['recording', 'paused', 'processing'].includes(rec.rows[0].status)) {
        res.status(409).json({ error: 'التسجيل لا يقبل مقاطع جديدة في هذه الحالة.' });
        return;
      }
      const seq = Number(req.query.seq);
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!Number.isInteger(seq) || seq < 0 || buf.length === 0) {
        res.status(400).json({ error: 'بيانات المقطع غير صالحة.' });
        return;
      }
      try {
        const result = await writeRecordingChunk(recId, seq, buf);
        res.json({ ok: true, seq, totalBytes: result.totalBytes });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'CHUNK_FAILED';
        if (msg === 'RECORDING_SIZE_LIMIT_EXCEEDED') {
          res.status(413).json({ error: 'تجاوز التسجيل الحد الأقصى المسموح به للحجم.', code: msg });
          return;
        }
        res.status(500).json({ error: 'تعذر حفظ مقطع التسجيل.' });
      }
    }
  );

  router.post('/api/live/rooms/:id/recording/:recId/finalize', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room || !(await canModerateRoom(room, session.sub))) {
      res.status(403).json({ error: 'اعتماد التسجيل يخص المضيف أو المشرف فقط.' });
      return;
    }
    const recId = sanitizeRecordingId(req.params.recId);
    if (!recId) {
      res.status(400).json({ error: 'معرف التسجيل غير صالح.' });
      return;
    }
    const dbRec = await query<{ status: string; duration_seconds: number }>(
      `SELECT status, duration_seconds FROM live_recordings WHERE id = $1 AND room_id = $2`,
      [recId, room.id]
    );
    if (!dbRec.rows[0]) {
      res.status(404).json({ error: 'التسجيل غير موجود.' });
      return;
    }
    const body = (req.body || {}) as { mimeType?: string; durationSeconds?: number; abortedReason?: string };
    if (body.abortedReason) {
      await cleanupTempChunks(recId);
      await query(
        `UPDATE live_recordings SET status = 'failed', error_reason = $2, ended_at = coalesce(ended_at, now()), updated_at = now() WHERE id = $1`,
        [recId, sanitize(body.abortedReason, 120)]
      );
      setRoomRecordingState(room.id, null);
      res.status(422).json({ ok: false, status: 'failed', errorReason: sanitize(body.abortedReason, 120) });
      return;
    }

    const durationHint = Math.max(Number(dbRec.rows[0].duration_seconds) || 0, Number(body.durationSeconds) || 0);
    const mimeHint = sanitize(body.mimeType || 'video/webm', 40) || 'video/webm';
    const finalized = await finalizeUploadedRecording(recId, mimeHint, durationHint);
    if (!finalized.ok) {
      await query(
        `UPDATE live_recordings SET status = 'failed', error_reason = $2, ended_at = coalesce(ended_at, now()), updated_at = now() WHERE id = $1`,
        [recId, finalized.errorReason || 'VALIDATION_FAILED']
      );
      setRoomRecordingState(room.id, null);
      res.status(422).json({ ok: false, status: 'failed', errorReason: finalized.errorReason || 'VALIDATION_FAILED' });
      return;
    }
    await query(
      `UPDATE live_recordings
       SET status = 'ready', storage_driver = $2, storage_key = $3, mime_type = $4,
           duration_seconds = $5, file_size_bytes = $6, error_reason = '',
           ended_at = coalesce(ended_at, now()), updated_at = now()
       WHERE id = $1`,
      [recId, finalized.driver, finalized.storageKey, finalized.mimeType, finalized.durationSeconds, finalized.sizeBytes]
    );
    setRoomRecordingState(room.id, null);
    await logModerationEvent(room.id, session.sub, recId, 'recording_ready', {
      driver: finalized.driver,
      sizeBytes: finalized.sizeBytes,
      durationSeconds: finalized.durationSeconds,
    });
    res.json({
      ok: true,
      status: 'ready',
      storageDriver: finalized.driver,
      sizeBytes: finalized.sizeBytes,
      durationSeconds: finalized.durationSeconds,
      mimeType: finalized.mimeType,
    });
  });

  async function mapAuthorizedRecordings(rows: Array<Record<string, unknown>>, viewerUserId: string) {
    const now = Date.now();
    const out = [];
    for (const r of rows) {
      let status = String(r.status || 'failed');
      const expiresAt = r.expires_at ? String(r.expires_at) : null;
      if (status === 'ready' && expiresAt && new Date(expiresAt).getTime() <= now) {
        status = 'expired';
        await tryQuery(`UPDATE live_recordings SET status = 'expired', updated_at = now() WHERE id = $1`, [String(r.id)]);
      }
      const id = String(r.id);
      const canPlay = status === 'ready' && Boolean(r.storage_key);
      const playSig = canPlay ? signRecordingStreamToken({ recId: id, userId: viewerUserId, download: false }) : '';
      const dlSig = canPlay ? signRecordingStreamToken({ recId: id, userId: viewerUserId, download: true }) : '';
      out.push({
        id,
        roomId: String(r.room_id),
        roomTitle: String(r.room_title || r.title || ''),
        title: String(r.title || ''),
        hostId: String(r.host_id),
        hostName: String(r.host_name || r.host_username || ''),
        status,
        storageDriver: String(r.storage_driver || 'local'),
        mimeType: String(r.mime_type || 'video/webm'),
        durationSeconds: Number(r.duration_seconds) || 0,
        fileSizeBytes: Number(r.file_size_bytes) || 0,
        consentPolicy: String(r.consent_policy || 'exclude_declined'),
        errorReason: String(r.error_reason || ''),
        startedAt: r.started_at ? String(r.started_at) : null,
        endedAt: r.ended_at ? String(r.ended_at) : null,
        expiresAt,
        createdAt: String(r.created_at),
        canDelete: String(r.host_id) === viewerUserId,
        playUrl: canPlay ? `/api/live/recordings/${encodeURIComponent(id)}/stream?sig=${encodeURIComponent(playSig)}` : null,
        downloadUrl: canPlay ? `/api/live/recordings/${encodeURIComponent(id)}/stream?sig=${encodeURIComponent(dlSig)}` : null,
      });
    }
    return out;
  }

  router.get('/api/live/rooms/:id/recordings', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ recordings: [] });
      return;
    }
    const session = req.userSession!;
    const room = await loadRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'الغرفة غير موجودة.' });
      return;
    }
    const modRow = await query<{ role: string; is_moderator: boolean }>(
      `SELECT role, is_moderator FROM live_room_participants WHERE room_id = $1 AND user_id = $2 LIMIT 1`,
      [room.id, session.sub]
    );
    const isRecordingManager = isAuthorizedForRecordingAccess({
      viewerUserId: session.sub,
      hostId: room.owner_id,
      roomOwnerId: room.owner_id,
      participantRole: modRow.rows[0]?.role,
      participantIsModerator: modRow.rows[0]?.is_moderator,
    });
    if (!isRecordingManager) {
      res.status(403).json({ error: 'مكتبة تسجيلات الغرفة متاحة للمضيف أو المشرف المصرّح له فقط.' });
      return;
    }
    const rows = await query<Record<string, unknown>>(
      `SELECT rec.*, r.title AS room_title, up.display_name AS host_name, up.username AS host_username
       FROM live_recordings rec
       JOIN live_rooms r ON r.id = rec.room_id
       JOIN user_profiles up ON up.user_id = rec.host_id
       WHERE rec.room_id = $1 AND rec.status <> 'deleted'
       ORDER BY rec.created_at DESC LIMIT 30`,
      [room.id]
    );
    res.json({ recordings: await mapAuthorizedRecordings(rows.rows, session.sub) });
  });

  router.get('/api/live/recordings', requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.json({ recordings: [] });
      return;
    }
    const session = req.userSession!;
    const rows = await query<Record<string, unknown>>(
      `SELECT DISTINCT rec.*, r.title AS room_title, up.display_name AS host_name, up.username AS host_username
       FROM live_recordings rec
       JOIN live_rooms r ON r.id = rec.room_id
       JOIN user_profiles up ON up.user_id = rec.host_id
       LEFT JOIN live_room_participants p ON p.room_id = rec.room_id AND p.user_id = $1
       WHERE rec.status <> 'deleted'
         AND (
           rec.host_id = $1
           OR r.owner_id = $1
           OR p.role = 'host'
           OR p.is_moderator = true
         )
       ORDER BY rec.created_at DESC LIMIT 50`,
      [session.sub]
    );
    res.json({ recordings: await mapAuthorizedRecordings(rows.rows, session.sub) });
  });

  router.get('/api/live/recordings/:recId/stream', async (req: RouterRequest, res) => {
    const sig = String(req.query.sig || '');
    const claims = verifyRecordingStreamToken(sig);
    const recId = sanitizeRecordingId(req.params.recId);
    if (!claims || !recId || claims.recId !== recId) {
      res.status(403).json({ error: 'رابط التشغيل غير مصرح به أو منتهي الصلاحية.' });
      return;
    }
    if (!(await ensureLiveTables())) {
      res.status(503).end();
      return;
    }
    const row = await query<{
      status: string;
      storage_driver: string;
      storage_key: string;
      mime_type: string;
      title: string;
      expires_at: string | null;
      host_id: string;
      room_id: string;
      room_owner_id: string;
    }>(
      `SELECT rec.status, rec.storage_driver, rec.storage_key, rec.mime_type, rec.title, rec.expires_at,
              rec.host_id, rec.room_id, r.owner_id AS room_owner_id
       FROM live_recordings rec
       JOIN live_rooms r ON r.id = rec.room_id
       WHERE rec.id = $1 LIMIT 1`,
      [recId]
    );
    const rec = row.rows[0];
    if (!rec || rec.status !== 'ready' || !rec.storage_key) {
      res.status(404).json({ error: 'التسجيل غير متوفر.' });
      return;
    }
    if (rec.expires_at && new Date(rec.expires_at).getTime() <= Date.now()) {
      await tryQuery(`UPDATE live_recordings SET status = 'expired', updated_at = now() WHERE id = $1`, [recId]);
      res.status(410).json({ error: 'انتهت مدة الاحتفاظ بهذا التسجيل.' });
      return;
    }
    const modRow = await query<{ role: string; is_moderator: boolean }>(
      `SELECT role, is_moderator FROM live_room_participants WHERE room_id = $1 AND user_id = $2 LIMIT 1`,
      [rec.room_id, claims.userId]
    );
    const authorized = isAuthorizedForRecordingAccess({
      viewerUserId: claims.userId,
      hostId: rec.host_id,
      roomOwnerId: rec.room_owner_id,
      participantRole: modRow.rows[0]?.role,
      participantIsModerator: modRow.rows[0]?.is_moderator,
    });
    if (!authorized) {
      res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا التسجيل.' });
      return;
    }

    if (rec.storage_driver === 's3') {
      const signed = generateS3PresignedGetUrl(rec.storage_key, 300);
      if (!signed) {
        res.status(503).json({ error: 'خدمة التخزين السحابي غير مهيأة.' });
        return;
      }
      res.redirect(302, signed);
      return;
    }

    const ext = rec.mime_type.includes('mp4') ? 'mp4' : 'webm';
    const dlName = claims.download ? `DeutschFlow-${rec.title || recId}.${ext}` : undefined;
    const streamed = streamLocalRecordingFile(req, res, rec.storage_key, rec.mime_type, dlName);
    if (!streamed) {
      res.status(404).json({ error: 'ملف التسجيل غير متاح على وحدة التخزين الحالية.' });
    }
  });

  router.delete('/api/live/recordings/:recId', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!(await ensureLiveTables())) {
      res.status(503).json({ error: 'خدمة المجتمع غير مفعلة على الخادم.' });
      return;
    }
    const session = req.userSession!;
    const recId = sanitizeRecordingId(req.params.recId);
    if (!recId) {
      res.status(400).json({ error: 'معرف التسجيل غير صالح.' });
      return;
    }
    const row = await query<{ id: string; host_id: string; room_id: string; storage_driver: string; storage_key: string }>(
      `SELECT id, host_id, room_id, storage_driver, storage_key FROM live_recordings WHERE id = $1 AND status <> 'deleted'`,
      [recId]
    );
    const rec = row.rows[0];
    if (!rec) {
      res.status(404).json({ error: 'التسجيل غير موجود.' });
      return;
    }
    if (rec.host_id !== session.sub) {
      res.status(403).json({ error: 'حذف التسجيل يخص المضيف الذي سجّله فقط.' });
      return;
    }
    await cleanupTempChunks(recId);
    if (rec.storage_driver === 's3' && rec.storage_key) {
      await deleteS3RecordingObject(rec.storage_key);
    } else if (rec.storage_key) {
      await deleteLocalRecordingFile(rec.storage_key);
    }
    await query(
      `UPDATE live_recordings SET status = 'deleted', storage_key = '', updated_at = now() WHERE id = $1`,
      [recId]
    );
    await logModerationEvent(rec.room_id, session.sub, recId, 'recording_deleted', {});
    res.json({ ok: true });
  });

  return router;
}
