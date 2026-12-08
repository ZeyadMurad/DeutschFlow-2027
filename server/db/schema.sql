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

