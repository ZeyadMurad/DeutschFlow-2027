-- ============================================================================
-- DeutschFlow — Persistent Learning Database Schema (PostgreSQL)
-- Works on Render PostgreSQL and Supabase PostgreSQL alike.
-- Idempotent: safe to run on every boot (CREATE IF NOT EXISTS / DO blocks).
--
-- Canonical identity model (per Master Implementation Brief §3):
--   user_profiles.user_id  = the single canonical user identity (uuid).
--   user_identities        = links external identities (passkey, google).
--   webauthn_credentials   = passkey public keys (never biometric data).
--   learning_sessions      = active server-side sessions (revocable).
--   learner_progress / vocabulary_items / learning_history / exam_results /
--   learning_achievements / activity_rewards / daily_activity /
--   user_favorites / user_preferences / learning_jobs = learner-owned data.
-- ============================================================================

-- Portable Supabase-compatible roles (no-op where they already exist)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END
$$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Canonical user profile
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username         text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_.]{3,32}$'),
  display_name     text NOT NULL DEFAULT 'DeutschFlow Learner',
  country          text,
  german_level     text CHECK (german_level IN ('A0','A1','A2','B1','B2','C1','C2')),
  avatar_mime      text,
  avatar_data      text,                       -- base64 (≤ 600KB app-enforced)
  password_hash    text,                       -- scrypt "salt:hash" hex (NULL = passwordless account)
  streak_current   integer NOT NULL DEFAULT 0,
  streak_best      integer NOT NULL DEFAULT 0,
  total_xp         integer NOT NULL DEFAULT 0,
  coins            integer NOT NULL DEFAULT 0,
  last_active_date date,
  profile_complete boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- Existing deployments: the CREATE TABLE above is a no-op, so the columns are
-- added idempotently here.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS password_hash text;
-- Email address (owner request: registration collects an email; sign-in works
-- with username OR email). Nullable for legacy accounts; unique when present.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS email text;
CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_email_unique
  ON user_profiles (lower(email)) WHERE email IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) External identities (passkey / google) linked to the canonical user
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_identities (
  id            bigserial PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  identity_type text NOT NULL CHECK (identity_type IN ('passkey','google')),
  identity_key  text NOT NULL UNIQUE,           -- google `sub` or webauthn credential id
  provider      text NOT NULL,                  -- 'webauthn' | 'google'
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  linked_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_identities_user ON user_identities(user_id);

-- ---------------------------------------------------------------------------
-- 3) WebAuthn credentials (passkeys)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  credential_id  text PRIMARY KEY,              -- base64url credential id
  user_id        uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  public_key_b64 text NOT NULL,
  counter        bigint NOT NULL DEFAULT 0,
  transports     jsonb NOT NULL DEFAULT '[]'::jsonb,
  device_name    text,
  registered_at  timestamptz NOT NULL DEFAULT now(),
  last_used_at   timestamptz
);
CREATE INDEX IF NOT EXISTS idx_webauthn_user ON webauthn_credentials(user_id);

-- ---------------------------------------------------------------------------
-- 4) Revocable server-side sessions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learning_sessions (
  token_hash   text PRIMARY KEY,                -- sha256(token) hex — raw token never stored
  user_id      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON learning_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON learning_sessions(expires_at);

-- ---------------------------------------------------------------------------
-- 5) Learner progress — structured columns + full profile state mirror
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learner_progress (
  user_id           uuid PRIMARY KEY REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  device_profile_id text,                      -- device profile linked during migration
  cefr_level        text,
  total_xp          integer NOT NULL DEFAULT 0,
  streak_current    integer NOT NULL DEFAULT 0,
  streak_best       integer NOT NULL DEFAULT 0,
  last_active_date  date,
  state             jsonb NOT NULL DEFAULT '{}'::jsonb,  -- full LearnerProfileState
  state_updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 6) Vocabulary with full SM-2 review state (never reset on update)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vocabulary_items (
  user_id         uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  vocab_id        text NOT NULL,
  word            text NOT NULL,
  translation     text,
  cefr_level      text,
  -- SM-2 state
  status          text,                         -- VocabMasteryStatus
  mastery_score   numeric,
  interval_days   integer,
  ease_factor     numeric,
  repetitions     integer NOT NULL DEFAULT 0,
  lapses          integer NOT NULL DEFAULT 0,
  last_reviewed_at timestamptz,
  next_review_at  timestamptz,
  correct_count   integer NOT NULL DEFAULT 0,
  wrong_count     integer NOT NULL DEFAULT 0,
  -- content
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vocab_id)
);
CREATE INDEX IF NOT EXISTS idx_vocab_due ON vocabulary_items(user_id, next_review_at);

-- ---------------------------------------------------------------------------
-- 7) Learning history (activity events)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learning_history (
  id               bigserial PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  activity_type    text NOT NULL,
  skill            text,
  score_pct        numeric,
  cefr_level       text,
  source_id        text,
  source_title     text,
  duration_seconds integer NOT NULL DEFAULT 0,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_history_user_time ON learning_history(user_id, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- 8) Exam results
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_results (
  id             bigserial PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  exam_type      text NOT NULL,
  cefr_level     text,
  score_pct      numeric,
  total_questions integer,
  correct_answers integer,
  passed         boolean,
  details        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exams_user ON exam_results(user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 9) Achievements (permanent) and 10) activity rewards (temporary|permanent)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learning_achievements (
  user_id        uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  achievement_id text NOT NULL,
  meta           jsonb NOT NULL DEFAULT '{}'::jsonb,
  unlocked_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS activity_rewards (
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  reward_id  text NOT NULL,
  kind       text NOT NULL DEFAULT 'temporary' CHECK (kind IN ('temporary','permanent')),
  awarded_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  meta       jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (user_id, reward_id)
);
CREATE INDEX IF NOT EXISTS idx_rewards_temp ON activity_rewards(user_id) WHERE kind = 'temporary';

-- ---------------------------------------------------------------------------
-- 11) Daily activity (server-day resolution)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS daily_activity (
  user_id        uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  activity_date  date NOT NULL,
  minutes        integer NOT NULL DEFAULT 0,
  xp             integer NOT NULL DEFAULT 0,
  activity_count integer NOT NULL DEFAULT 0,
  tasks          jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (user_id, activity_date)
);

-- ---------------------------------------------------------------------------
-- 12) Favorites and 13) preferences
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_favorites (
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  item_id    text NOT NULL,
  item_type  text NOT NULL,
  title      text,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id    uuid PRIMARY KEY REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  prefs      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 14) Learning jobs mirror (lesson generation survives redeploys)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS learning_jobs (
  job_id     text PRIMARY KEY,
  user_id    uuid REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  job_type   text NOT NULL DEFAULT 'lesson',
  status     text NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  result     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jobs_user ON learning_jobs(user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Phase 3 — Roleplay sessions (real-life Germany scenarios)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roleplay_sessions (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  profile_id  text,
  scenario_id text NOT NULL,
  cefr_level  text,
  status      text NOT NULL DEFAULT 'active',
  turns       integer NOT NULL DEFAULT 0,
  transcript  jsonb NOT NULL DEFAULT '[]'::jsonb,
  feedback    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_roleplay_user ON roleplay_sessions(user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Phase 3 — Friendships (mutual, accepted edges) and friend requests
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS friendships (
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  friend_id  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id           bigserial PRIMARY KEY,
  requester_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  message      text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_frequest_addressee ON friend_requests(addressee_id, status);

-- ---------------------------------------------------------------------------
-- Phase 3 — Fair scoring ledger. One row per real learning event; the UNIQUE
-- event_key makes duplicate point rewards structurally impossible.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS social_points_events (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  event_key  text NOT NULL UNIQUE,
  category   text NOT NULL,
  points     integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_social_points_user_time ON social_points_events(user_id, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- Phase 3 — Social privacy preferences (leaderboard visibility, etc.)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS social_prefs (
  user_id    uuid PRIMARY KEY REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  prefs      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Phase 3 — Notification preferences (per canonical account)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id    uuid PRIMARY KEY REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  prefs      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Phase 3 — Web Push subscriptions (only stored when the user opted in)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  endpoint   text NOT NULL UNIQUE,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

-- ---------------------------------------------------------------------------
-- Phase 3.1 — scheduler dedup log (at most one push per user/day/kind)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_sent_log (
  user_id  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  day_key  text NOT NULL,
  kind     text NOT NULL,
  sent_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day_key, kind)
);

-- ---------------------------------------------------------------------------
-- Migration bookkeeping (idempotent one-time imports)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS migration_state (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security — deny-by-default for Supabase anon/authenticated roles.
-- The application connects with a privileged role (service_role on Supabase,
-- table owner on Render) which bypasses RLS and enforces ownership in code.
-- On Supabase (auth.uid() available): authenticated users see ONLY their own
-- rows. On plain PostgreSQL: authenticated/anon roles are denied entirely —
-- all access flows through the server, which enforces ownership per route.
-- ---------------------------------------------------------------------------
ALTER TABLE user_profiles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_identities      ENABLE ROW LEVEL SECURITY;
ALTER TABLE webauthn_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_sessions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_progress     ENABLE ROW LEVEL SECURITY;
ALTER TABLE vocabulary_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_history     ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_results         ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_rewards     ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_activity       ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_favorites       ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences     ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_jobs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE migration_state      ENABLE ROW LEVEL SECURITY;
ALTER TABLE roleplay_sessions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE friendships          ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_requests      ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_points_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_prefs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_prefs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions   ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
  has_auth_uid boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'uid'
  ) INTO has_auth_uid;

  -- migration_state is server-only: never exposed to client roles
  EXECUTE 'DROP POLICY IF EXISTS rls_server_only ON migration_state';
  EXECUTE 'CREATE POLICY rls_server_only ON migration_state FOR ALL TO authenticated USING (false) WITH CHECK (false)';

  FOREACH t IN ARRAY ARRAY[
    'user_identities','webauthn_credentials','learning_sessions',
    'learner_progress','vocabulary_items','learning_history','exam_results',
    'learning_achievements','activity_rewards','daily_activity','user_favorites',
    'user_preferences','learning_jobs',
    'roleplay_sessions','friendships','social_points_events',
    'social_prefs','notification_prefs','push_subscriptions','notification_sent_log'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS rls_owner_all ON %I', t);
    IF has_auth_uid THEN
      EXECUTE format(
        'CREATE POLICY rls_owner_all ON %I FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())', t);
    ELSE
      EXECUTE format(
        'CREATE POLICY rls_owner_all ON %I FOR ALL TO authenticated USING (false) WITH CHECK (false)', t);
    END IF;
  END LOOP;

  EXECUTE 'DROP POLICY IF EXISTS rls_owner_all ON user_profiles';
  IF has_auth_uid THEN
    EXECUTE 'CREATE POLICY rls_owner_all ON user_profiles FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
  ELSE
    EXECUTE 'CREATE POLICY rls_owner_all ON user_profiles FOR ALL TO authenticated USING (false) WITH CHECK (false)';
  END IF;

  -- friend_requests has NO user_id column: its ownership model is
  -- requester/addressee, so it gets a dedicated policy (both parties and
  -- the server role see the rows; everyone else is denied).
  EXECUTE 'DROP POLICY IF EXISTS rls_owner_all ON friend_requests';
  EXECUTE 'DROP POLICY IF EXISTS rls_party_visible ON friend_requests';
  IF has_auth_uid THEN
    EXECUTE 'CREATE POLICY rls_party_visible ON friend_requests FOR ALL TO authenticated USING (requester_id = auth.uid() OR addressee_id = auth.uid()) WITH CHECK (requester_id = auth.uid() OR addressee_id = auth.uid())';
  ELSE
    EXECUTE 'CREATE POLICY rls_party_visible ON friend_requests FOR ALL TO authenticated USING (false) WITH CHECK (false)';
  END IF;
END
$$;


-- ---------------------------------------------------------------------------
-- Live Community (§9 data model) — audio-only speaking rooms, partner
-- invitations, classes, shared vocabulary and teacher feedback.
-- All row access flows through the trusted Express server (service pool);
-- RLS is ENABLED on every new table with NO anon/authenticated policies, so
-- only the server connection can read or write these rows (both allowed and
-- denied paths documented in the delivery report). Transient room presence
-- lives in the WebSocket layer; only join/leave timestamps persist here for
-- discovery and history.
-- ---------------------------------------------------------------------------

-- Teacher classes (smallest additive capability — no verification program,
-- §6: reuse roles without inventing a teacher certification flow).
CREATE TABLE IF NOT EXISTS live_classes (
  id          bigserial PRIMARY KEY,
  teacher_id  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS live_class_students (
  class_id   bigint NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, student_id)
);

CREATE TABLE IF NOT EXISTS live_rooms (
  id               text PRIMARY KEY,
  owner_id         uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text NOT NULL DEFAULT '',
  room_type        text NOT NULL DEFAULT 'public' CHECK (room_type IN ('public','friends','class')),
  cefr             text NOT NULL DEFAULT 'mixed',
  topic            text NOT NULL DEFAULT '',
  language         text NOT NULL DEFAULT 'de',
  capacity         integer NOT NULL DEFAULT 12 CHECK (capacity BETWEEN 2 AND 50),
  duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 10 AND 240),
  allow_requests   boolean NOT NULL DEFAULT true,
  status           text NOT NULL DEFAULT 'live' CHECK (status IN ('live','scheduled','ended')),
  class_id         bigint REFERENCES live_classes(id) ON DELETE SET NULL,
  scheduled_at     timestamptz,
  started_at       timestamptz,
  ended_at         timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_live_rooms_status ON live_rooms(status, room_type);
CREATE INDEX IF NOT EXISTS idx_live_rooms_owner ON live_rooms(owner_id);

CREATE TABLE IF NOT EXISTS live_room_participants (
  room_id      text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'listener' CHECK (role IN ('host','speaker','listener')),
  is_moderator boolean NOT NULL DEFAULT false,
  joined_at    timestamptz NOT NULL DEFAULT now(),
  left_at      timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_participant_user ON live_room_participants(user_id, left_at);

CREATE TABLE IF NOT EXISTS live_speaking_requests (
  id         bigserial PRIMARY KEY,
  room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled')),
  note       text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_live_requests_room ON live_speaking_requests(room_id, status);

CREATE TABLE IF NOT EXISTS live_partner_invitations (
  id          text PRIMARY KEY,
  sender_id   uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  room_id     text REFERENCES live_rooms(id) ON DELETE SET NULL,
  message     text NOT NULL DEFAULT '',
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  created_at  timestamptz NOT NULL DEFAULT now(),
  handled_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_live_invite_pending
  ON live_partner_invitations (sender_id, recipient_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS live_shared_vocab (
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
);

CREATE TABLE IF NOT EXISTS live_teacher_feedback (
  id               bigserial PRIMARY KEY,
  room_id          text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  student_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  teacher_id       uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  attended         boolean NOT NULL DEFAULT true,
  note             text NOT NULL DEFAULT '',
  suggestions      text NOT NULL DEFAULT '',
  rubric           jsonb NOT NULL DEFAULT '{}'::jsonb,
  duration_minutes integer,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, student_id)
);

-- Curated conversation topic library (§7A) — seeded once, extensible in DB.
CREATE TABLE IF NOT EXISTS live_topics (
  id        bigserial PRIMARY KEY,
  cefr      text NOT NULL,
  category  text NOT NULL,
  title_ar  text NOT NULL,
  title_de  text NOT NULL,
  title_en  text NOT NULL,
  prompts   jsonb NOT NULL DEFAULT '[]'::jsonb,
  active    boolean NOT NULL DEFAULT true,
  UNIQUE (cefr, category)
);

ALTER TABLE live_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_speaking_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_partner_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_shared_vocab ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_teacher_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_topics ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_stage_invitations (
  id             bigserial PRIMARY KEY,
  room_id        text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  invited_by     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  responded_at   timestamptz
);
CREATE INDEX IF NOT EXISTS idx_live_stage_invites_target ON live_stage_invitations(room_id, target_user_id, status);
ALTER TABLE live_stage_invitations ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Live Community Professional Expansion (§9):
--   1. live_camera_invitations (host/mod invites participant to enable camera)
--   2. live_camera_locks (server-enforced room-wide & per-participant camera locks)
--   3. live_moderation_events (audit trail for role, mute, screen, camera, recording actions)
--   4. live_room_links (unguessable shareable invitation tokens with expiry/revocation/max-uses)
--   5. live_recordings & live_recording_consents (consent-enforced private recordings)
--
-- Rollback SQL (safe manual rollback if needed — preserves pre-existing tables):
--   DROP TABLE IF EXISTS live_recording_consents, live_recordings,
--     live_room_links, live_moderation_events, live_camera_locks, live_camera_invitations;
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS live_camera_invitations (
  id             bigserial PRIMARY KEY,
  room_id        text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  invited_by     uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  responded_at   timestamptz
);
CREATE INDEX IF NOT EXISTS idx_live_cam_invites_target ON live_camera_invitations(room_id, target_user_id, status, created_at DESC);
ALTER TABLE live_camera_invitations ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_camera_locks (
  room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  target_id  text NOT NULL, -- '__all__' for room-wide lock or user_id uuid string
  locked_by  uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  locked     boolean NOT NULL DEFAULT true,
  reason     text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, target_id)
);
CREATE INDEX IF NOT EXISTS idx_live_cam_locks_room ON live_camera_locks(room_id, locked);
ALTER TABLE live_camera_locks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_moderation_events (
  id         bigserial PRIMARY KEY,
  room_id    text NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  actor_id   uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  target_id  text NOT NULL DEFAULT '',
  action     text NOT NULL,
  details    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_live_mod_events_room ON live_moderation_events(room_id, created_at DESC);
ALTER TABLE live_moderation_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_room_links (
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
);
CREATE INDEX IF NOT EXISTS idx_live_room_links_room ON live_room_links(room_id, revoked_at, expires_at);
ALTER TABLE live_room_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_recordings (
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
);
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS host_id uuid REFERENCES user_profiles(user_id) ON DELETE CASCADE;
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS storage_driver text NOT NULL DEFAULT 'local';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS storage_key text NOT NULL DEFAULT '';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS mime_type text NOT NULL DEFAULT 'video/webm';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS file_size_bytes bigint NOT NULL DEFAULT 0;
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS consent_policy text NOT NULL DEFAULT 'exclude_declined';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS error_reason text NOT NULL DEFAULT '';
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE live_recordings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
DO $$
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
END $$;
CREATE INDEX IF NOT EXISTS idx_live_recordings_room ON live_recordings(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_recordings_host ON live_recordings(host_id, created_at DESC);
ALTER TABLE live_recordings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_recording_consents (
  recording_id text NOT NULL REFERENCES live_recordings(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
  decision     text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','accepted','declined')),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recording_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_rec_consents_user ON live_recording_consents(recording_id, decision);
ALTER TABLE live_recording_consents ENABLE ROW LEVEL SECURITY;

