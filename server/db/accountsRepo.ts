// DeutschFlow — canonical account repository (Brief §2/§3/§7).
// Every function throws on DB errors; callers decide whether to fall back to
// the legacy JSON stores. Ownership is enforced by the caller (route layer)
// with the canonical user_id taken ONLY from the verified session token.
import crypto from 'crypto';
import { query } from './pool.js';

export interface DbUserProfile {
  user_id: string;
  username: string;
  display_name: string;
  email: string | null;
  country: string | null;
  german_level: string | null;
  avatar_mime: string | null;
  has_avatar: boolean;
  streak_current: number;
  streak_best: number;
  total_xp: number;
  coins: number;
  last_active_date: string | null;
  profile_complete: boolean;
  created_at: string;
  updated_at: string;
}

const PROFILE_COLUMNS = `
  user_id, username, display_name, email, country, german_level,
  (avatar_data IS NOT NULL) AS has_avatar, avatar_mime,
  streak_current, streak_best, total_xp, coins,
  last_active_date, profile_complete, created_at, updated_at
`;

export interface AccountIdentity {
  identity_type: 'passkey' | 'google';
  identity_key: string;
  provider: string;
  linked_at: string;
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export async function getProfile(userId: string): Promise<DbUserProfile | null> {
  const res = await query<Record<string, unknown>>(
    `SELECT ${PROFILE_COLUMNS} FROM user_profiles WHERE user_id = $1`,
    [userId]
  );
  return res.rows[0] ? (rowToProfile(res.rows[0]) as unknown as DbUserProfile) : null;
}

export async function getProfileByUsername(username: string): Promise<DbUserProfile | null> {
  const res = await query<Record<string, unknown>>(
    `SELECT ${PROFILE_COLUMNS} FROM user_profiles WHERE username = $1`,
    [username]
  );
  return res.rows[0] ? (rowToProfile(res.rows[0]) as unknown as DbUserProfile) : null;
}

export async function usernameAvailable(username: string): Promise<boolean> {
  const res = await query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM user_profiles WHERE username = $1) AS exists`,
    [username]
  );
  return !res.rows[0]?.exists;
}

/** True when no OTHER account already uses this email. */
export async function emailAvailable(email: string): Promise<boolean> {
  const res = await query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM user_profiles WHERE lower(email) = lower($1)) AS exists`,
    [email]
  );
  return !res.rows[0]?.exists;
}

/** Store the scrypt "salt:hash" for an account (NULL clears the password). */
export async function setPasswordHash(userId: string, passwordHash: string | null): Promise<void> {
  await query(
    `UPDATE user_profiles SET password_hash = $2, updated_at = now() WHERE user_id = $1`,
    [userId, passwordHash]
  );
}

/** Read credentials for password sign-in. `identifier` matches the username
 *  OR the registered email (owner request: one field accepts both). */
export async function getCredentialsByUsername(
  username: string
): Promise<{ user_id: string; username?: string; display_name: string; profile_complete: boolean; password_hash: string | null } | null> {
  const res = await query<{
    user_id: string;
    username?: string;
    display_name: string;
    profile_complete: boolean;
    password_hash: string | null;
  }>(
    `SELECT user_id, username, display_name, profile_complete, password_hash
     FROM user_profiles
     WHERE username = $1 OR (email IS NOT NULL AND lower(email) = lower($1))
     LIMIT 1`,
    [username]
  );
  return res.rows[0] || null;
}

export async function createProfile(fields: {
  username: string;
  email?: string;
  display_name?: string;
  country?: string;
  german_level?: string;
  profile_complete?: boolean;
}): Promise<DbUserProfile> {
  const res = await query<Record<string, unknown>>(
    `INSERT INTO user_profiles (username, email, display_name, country, german_level, profile_complete)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${PROFILE_COLUMNS}`,
    [
      fields.username,
      fields.email ? fields.email.trim().toLowerCase() : null,
      // Owner request: the registration username is the DEFAULT display
      // name (identifiable in Live Community), changeable later in settings.
      fields.display_name || fields.username,
      fields.country || null,
      fields.german_level || null,
      fields.profile_complete ?? false,
    ]
  );
  return rowToProfile(res.rows[0]) as unknown as DbUserProfile;
}

export async function updateProfile(
  userId: string,
  patch: { username?: string; display_name?: string; country?: string; german_level?: string; profile_complete?: boolean }
): Promise<DbUserProfile | null> {
  const keys = Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined);
  if (keys.length === 0) return getProfile(userId);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  const values = keys.map((k) => (patch as Record<string, unknown>)[k]);
  const res = await query<Record<string, unknown>>(
    `UPDATE user_profiles SET ${sets.join(', ')}, updated_at = now()
     WHERE user_id = $1
     RETURNING ${PROFILE_COLUMNS}`,
    [userId, ...values]
  );
  return res.rows[0] ? (rowToProfile(res.rows[0]) as unknown as DbUserProfile) : null;
}

export async function setAvatar(userId: string, mime: string, base64: string): Promise<void> {
  await query(
    `UPDATE user_profiles SET avatar_mime = $2, avatar_data = $3, updated_at = now() WHERE user_id = $1`,
    [userId, mime, base64]
  );
}

export async function getAvatar(userId: string): Promise<{ mime: string; data: string } | null> {
  const res = await query<{ avatar_mime: string; avatar_data: string }>(
    `SELECT avatar_mime, avatar_data FROM user_profiles WHERE user_id = $1 AND avatar_data IS NOT NULL`,
    [userId]
  );
  if (!res.rows[0]) return null;
  return { mime: res.rows[0].avatar_mime || 'image/jpeg', data: res.rows[0].avatar_data };
}

// ---------------------------------------------------------------------------
// Identities (passkey / google → canonical user)
// ---------------------------------------------------------------------------

export async function linkIdentity(params: {
  userId: string;
  identityType: 'passkey' | 'google';
  identityKey: string;
  provider: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  const res = await query<{ user_id: string }>(
    `INSERT INTO user_identities (user_id, identity_type, identity_key, provider, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (identity_key) DO NOTHING
     RETURNING user_id`,
    [params.userId, params.identityType, params.identityKey, params.provider, JSON.stringify(params.details || {})]
  );
  if (res.rows.length === 0) {
    // Already linked — must belong to the same canonical user (anti-takeover)
    const existing = await query<{ user_id: string }>(
      `SELECT user_id FROM user_identities WHERE identity_key = $1`,
      [params.identityKey]
    );
    if (existing.rows[0]?.user_id !== params.userId) {
      throw new Error('IDENTITY_LINKED_TO_OTHER_USER');
    }
  }
}

export async function findUserIdByIdentityKey(identityKey: string): Promise<string | null> {
  const res = await query<{ user_id: string }>(
    `SELECT user_id FROM user_identities WHERE identity_key = $1`,
    [identityKey]
  );
  return res.rows[0]?.user_id || null;
}

export async function listIdentities(userId: string): Promise<AccountIdentity[]> {
  const res = await query<AccountIdentity>(
    `SELECT identity_type, identity_key, provider, linked_at FROM user_identities WHERE user_id = $1 ORDER BY linked_at`,
    [userId]
  );
  return res.rows;
}

// ---------------------------------------------------------------------------
// WebAuthn credentials
// ---------------------------------------------------------------------------

export interface DbCredential {
  credential_id: string;
  user_id: string;
  public_key_b64: string;
  counter: number;
  transports: string[];
  device_name: string | null;
  registered_at: string;
  last_used_at: string | null;
}

export async function upsertCredential(params: {
  credentialId: string;
  userId: string;
  publicKeyB64: string;
  counter: number;
  transports: string[];
  deviceName?: string;
}): Promise<void> {
  await query(
    `INSERT INTO webauthn_credentials
       (credential_id, user_id, public_key_b64, counter, transports, device_name)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (credential_id) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       public_key_b64 = EXCLUDED.public_key_b64,
       counter = EXCLUDED.counter,
       transports = EXCLUDED.transports,
       device_name = EXCLUDED.device_name`,
    [
      params.credentialId,
      params.userId,
      params.publicKeyB64,
      params.counter,
      JSON.stringify(params.transports),
      params.deviceName || null,
    ]
  );
}

export async function getCredential(credentialId: string): Promise<DbCredential | null> {
  const res = await query<DbCredential>(
    `SELECT credential_id, user_id, public_key_b64, counter, transports, device_name, registered_at, last_used_at
     FROM webauthn_credentials WHERE credential_id = $1`,
    [credentialId]
  );
  return res.rows[0] || null;
}

export async function listUserCredentials(userId: string): Promise<DbCredential[]> {
  const res = await query<DbCredential>(
    `SELECT credential_id, user_id, public_key_b64, counter, transports, device_name, registered_at, last_used_at
     FROM webauthn_credentials WHERE user_id = $1 ORDER BY registered_at`,
    [userId]
  );
  return res.rows;
}

export async function updateCredentialCounter(credentialId: string, counter: number): Promise<void> {
  await query(
    `UPDATE webauthn_credentials SET counter = $2, last_used_at = now() WHERE credential_id = $1`,
    [credentialId, counter]
  );
}

// ---------------------------------------------------------------------------
// Revocable sessions (Brief §7/§10)
// ---------------------------------------------------------------------------

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(params: {
  userId: string;
  token: string;
  expiresAt: Date;
}): Promise<void> {
  await query(
    `INSERT INTO learning_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)
     ON CONFLICT (token_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at, revoked_at = NULL`,
    [hashToken(params.token), params.userId, params.expiresAt]
  );
}

export async function isSessionActive(token: string): Promise<boolean> {
  const res = await query<{ active: boolean }>(
    `SELECT (revoked_at IS NULL AND expires_at > now()) AS active
     FROM learning_sessions WHERE token_hash = $1`,
    [hashToken(token)]
  );
  if (res.rows.length === 0) return false;
  return res.rows[0].active === true;
}

/** Self-healing session: a token whose HMAC verifies with the current secret
 *  and whose user still exists gets its learning_sessions row recreated.
 *  This rescues tokens minted before the database went live (or across a
 *  deploy window) so verified users are never logged out by infrastructure. */
export async function rescueSessionRow(userId: string, token: string): Promise<boolean> {
  try {
    const res = await query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM user_profiles WHERE user_id = $1) AS exists`,
      [userId]
    );
    if (!res.rows[0]?.exists) return false;
    await createSession({
      userId,
      token,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });
    return true;
  } catch {
    return false;
  }
}

export async function touchSession(token: string): Promise<void> {
  await query(`UPDATE learning_sessions SET last_seen_at = now() WHERE token_hash = $1`, [hashToken(token)]);
}

export async function revokeSession(token: string): Promise<void> {
  await query(
    `UPDATE learning_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(token)]
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await query(`UPDATE learning_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
}

// ---------------------------------------------------------------------------
// Activity timestamps (Brief §11 — server-controlled time)
// ---------------------------------------------------------------------------

export async function touchLastActive(userId: string, dateIso: string): Promise<void> {
  await query(
    `UPDATE user_profiles SET last_active_date = $2, updated_at = now() WHERE user_id = $1`,
    [userId, dateIso]
  );
}

// ---------------------------------------------------------------------------
// Account summary for the profile view (Brief §9)
// ---------------------------------------------------------------------------

export async function getAccountSummary(userId: string): Promise<{
  profile: DbUserProfile;
  identities: AccountIdentity[];
  counts: { vocabulary: number; achievements: number; activities: number; credentials: number };
} | null> {
  const profile = await getProfile(userId);
  if (!profile) return null;
  const [identities, vocab, ach, hist, creds] = await Promise.all([
    listIdentities(userId),
    query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM vocabulary_items WHERE user_id = $1`, [userId]),
    query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM learning_achievements WHERE user_id = $1`, [userId]),
    query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM learning_history WHERE user_id = $1`, [userId]),
    query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM webauthn_credentials WHERE user_id = $1`, [userId]),
  ]);
  return {
    profile,
    identities: identities.map((i) => ({ identity_type: i.identity_type, identity_key: '***', provider: i.provider, linked_at: i.linked_at })),
    counts: {
      vocabulary: Number(vocab.rows[0]?.n || 0),
      achievements: Number(ach.rows[0]?.n || 0),
      activities: Number(hist.rows[0]?.n || 0),
      credentials: Number(creds.rows[0]?.n || 0),
    },
  };
}

// ---------------------------------------------------------------------------
// Permanent account deletion (Brief §10)
// ---------------------------------------------------------------------------

export async function deleteAccount(userId: string): Promise<void> {
  // FK ON DELETE CASCADE removes: identities, credentials, sessions,
  // progress, vocabulary, history, exams, achievements, rewards, daily
  // activity, favorites, preferences, jobs. Profiles row goes last.
  await query(`DELETE FROM user_profiles WHERE user_id = $1`, [userId]);
}

/** Super-admin directory view: newest accounts first with the fields the
 *  administration panel shows (never secrets, never password hashes). */
export interface AdminProfileRow {
  user_id: string;
  username: string;
  display_name: string | null;
  country: string | null;
  german_level: string | null;
  total_xp: number;
  streak_current: number;
  profile_complete: boolean;
  created_at: string;
  last_active_date: string | null;
}

export async function listProfilesAdmin(limit = 1000): Promise<AdminProfileRow[]> {
  const res = await query<Record<string, unknown>>(
    `SELECT user_id, username, display_name, country, german_level,
            total_xp, streak_current, profile_complete, created_at, last_active_date
     FROM user_profiles ORDER BY created_at DESC LIMIT $1`,
    [Math.max(1, Math.min(1000, limit))]
  );
  return res.rows.map((row) => ({
    user_id: String(row.user_id),
    username: String(row.username),
    display_name: (row.display_name as string | null) ?? null,
    country: (row.country as string | null) ?? null,
    german_level: (row.german_level as string | null) ?? null,
    total_xp: Number(row.total_xp || 0),
    streak_current: Number(row.streak_current || 0),
    profile_complete: Boolean(row.profile_complete),
    created_at: String(row.created_at || ''),
    last_active_date: (row.last_active_date as string | null) ?? null,
  }));
}

function rowToProfile(row: Record<string, unknown>): Record<string, unknown> {
  return {
    ...row,
    streak_current: Number(row.streak_current || 0),
    streak_best: Number(row.streak_best || 0),
    total_xp: Number(row.total_xp || 0),
    coins: Number(row.coins || 0),
  };
}
