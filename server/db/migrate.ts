// DeutschFlow — database bootstrapping and legacy data migration (Brief §13).
//
// On boot with DATABASE_URL configured:
//   1. Apply the idempotent schema (server/db/schema.sql).
//   2. Import the legacy JSON WebAuthn store (data/deutschflow-webauthn.json)
//      into user_profiles / user_identities / webauthn_credentials exactly once.
//      Before importing, the source file is backed up (never destroyed).
//   3. Record migration progress in migration_state so repeated boots never
//      duplicate records.
// Any failure logs a warning and leaves the app fully functional on the
// legacy JSON stores — migration must never take the app down.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { query, tryQuery, ensureSchema, isDatabaseConfigured } from './pool.js';
import { sanitizeUsername } from '../profileValidation.js';

const LEGACY_WEBAUTHN_PATH = path.resolve(process.cwd(), 'data/deutschflow-webauthn.json');

interface LegacyCredential {
  id?: string;
  publicKeyB64?: string;
  publicKey?: Uint8Array;
  counter?: number;
  transports?: string[];
  deviceName?: string;
  registeredAt?: string;
  lastUsedAt?: string;
}

interface LegacyStore {
  users?: Record<
    string,
    { credentials?: LegacyCredential[]; createdAt?: string; displayName?: string }
  >;
}

let bootstrapped: Promise<{ ok: boolean; migratedUsers: number; migratedCredentials: number; error?: string }> | null =
  null;
let bootstrappedOk = false;

function publicKeyB64(cred: LegacyCredential): string | null {
  if (typeof cred.publicKeyB64 === 'string' && cred.publicKeyB64) return cred.publicKeyB64;
  if (cred.publicKey instanceof Uint8Array) return Buffer.from(cred.publicKey).toString('base64');
  return null;
}

async function runLegacyImport(): Promise<{ migratedUsers: number; migratedCredentials: number }> {
  if (!fs.existsSync(LEGACY_WEBAUTHN_PATH)) return { migratedUsers: 0, migratedCredentials: 0 };

  const marker = await tryQuery<{ done: string | null }>(
    `SELECT value->>'done' AS done FROM migration_state WHERE key = 'legacy_webauthn_import'`
  );
  if (marker?.rows[0]?.done === 'true') return { migratedUsers: 0, migratedCredentials: 0 };

  const raw = JSON.parse(fs.readFileSync(LEGACY_WEBAUTHN_PATH, 'utf8')) as LegacyStore;
  const users = raw.users && typeof raw.users === 'object' ? raw.users : {};

  let migratedUsers = 0;
  let migratedCredentials = 0;
  for (const [legacyId, user] of Object.entries(users)) {
    const credentials = Array.isArray(user.credentials) ? user.credentials : [];
    if (credentials.length === 0) continue;

    // Legacy ids were free-form (email-ish or learner_hex); normalise into the
    // canonical username space, de-duplicated with a deterministic suffix.
    const base = sanitizeUsername(legacyId) || `learner_${crypto.randomBytes(4).toString('hex')}`;
    let username = base;
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await query<{ user_id: string }>(
        `SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1`,
        [username]
      );
      if (clash.rows.length === 0) break;
      username = `${base.slice(0, 26)}_${crypto.randomBytes(2).toString('hex')}`;
    }

    const inserted = await query<{ user_id: string }>(
      `INSERT INTO user_profiles (username, display_name, profile_complete, created_at)
       VALUES ($1, $2, false, COALESCE($3, now()))
       ON CONFLICT (username) DO UPDATE SET updated_at = now()
       RETURNING user_id`,
      [username, user.displayName || 'DeutschFlow Learner', user.createdAt || null]
    );
    const userId = inserted.rows[0].user_id;
    migratedUsers += 1;

    await query(
      `INSERT INTO user_identities (user_id, identity_type, identity_key, provider, details)
       VALUES ($1, 'passkey', $2, 'webauthn', $3::jsonb)
       ON CONFLICT (identity_key) DO NOTHING`,
      [userId, `legacy:${legacyId}`, JSON.stringify({ legacyId })]
    );

    for (const cred of credentials) {
      const b64 = publicKeyB64(cred);
      if (!cred.id || !b64) continue;
      await query(
        `INSERT INTO webauthn_credentials
           (credential_id, user_id, public_key_b64, counter, transports, device_name, registered_at, last_used_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, COALESCE($7, now()), $8)
         ON CONFLICT (credential_id) DO NOTHING`,
        [
          cred.id,
          userId,
          b64,
          typeof cred.counter === 'number' ? cred.counter : 0,
          JSON.stringify(Array.isArray(cred.transports) ? cred.transports : []),
          cred.deviceName || null,
          cred.registeredAt || null,
          cred.lastUsedAt || null,
        ]
      );
      migratedCredentials += 1;
    }
  }

  await query(
    `INSERT INTO migration_state (key, value) VALUES ('legacy_webauthn_import', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_at = now()`,
    [JSON.stringify({ done: true, migratedUsers, migratedCredentials, at: new Date().toISOString() })]
  );

  // Backup the source file (Brief §13: back up source JSON, preserve data)
  try {
    fs.renameSync(LEGACY_WEBAUTHN_PATH, `${LEGACY_WEBAUTHN_PATH}.bak-${Date.now()}`);
  } catch {
    // Renaming is best-effort; the marker row already prevents re-import
  }

  console.log(`[migrate] imported legacy WebAuthn store: ${migratedUsers} users, ${migratedCredentials} credentials`);
  return { migratedUsers, migratedCredentials };
}

export function bootstrapDatabase(): Promise<{
  ok: boolean;
  migratedUsers: number;
  migratedCredentials: number;
  error?: string;
}> {
  // A failed attempt is NOT memoized: the next call retries (e.g. the
  // database came up moments after boot). Only success is sticky.
  if (!bootstrapped || !bootstrappedOk) {
    bootstrappedOk = false;
    bootstrapped = (async () => {
      if (!isDatabaseConfigured()) return { ok: false, migratedUsers: 0, migratedCredentials: 0 };
      await ensureSchema();
      const result = await runLegacyImport();
      bootstrappedOk = true;
      return { ok: true, ...result };
    })().catch((err) => ({
      ok: false,
      migratedUsers: 0,
      migratedCredentials: 0,
      error: err instanceof Error ? err.message : String(err),
    }));
  }
  return bootstrapped;
}
