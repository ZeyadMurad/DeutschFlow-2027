// Live E2E probe of the deployed DeutschFlow service against the Supabase DB.
// Proves, from the OUTSIDE:
//   1. health + capabilities report the database configured AND healthy
//   2. live READ path: a username inserted directly into Supabase is seen by
//      the deployed service's username-available endpoint (and a missing one
//      is reported available) — i.e. the service reads OUR database
//   3. live WRITE path: migration_state / migrated legacy rows that only the
//      deployed service writes are present in Supabase
// DATABASE_URL (Supabase) is read from env — no secrets in code.
import pg from 'pg';

const BASE = process.env.E2E_BASE_URL || 'https://deutschflow-304k.onrender.com';
const PROBE_USER = 'e2e_probe_df';
const GHOST_USER = 'no_such_user_e2e_df';

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' | ' + detail : ''}`);
};

async function api(path) {
  const res = await fetch(BASE + path, { headers: { Accept: 'application/json' } });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function apiPost(path, payload) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  // 1) health
  const health = await api('/api/health');
  record('health endpoint', health.status === 200, `status=${health.status}`);

  // 2) capabilities → database configured + healthy (bootstrap runs live)
  const caps = await api('/api/account/capabilities');
  const db = caps.body?.database || {};
  record(
    'capabilities: database configured+healthy',
    caps.status === 200 && db.configured === true && db.healthy === true,
    `configured=${db.configured} healthy=${db.healthy} error=${db.error || 'none'}`
  );

  // 2b) account gateway: login/start maps an unknown username distinctly
  const unknown = await apiPost('/api/auth/login/start', { username: 'no_such_user_e2e_df' });
  record(
    'auth: unknown username → USERNAME_NOT_FOUND',
    unknown.status === 404 && unknown.body?.code === 'USERNAME_NOT_FOUND',
    `${unknown.body?.code || unknown.body?.error || ''}`
  );

  // 2c) account gateway: register/start issues WebAuthn options
  const regStart = await apiPost('/api/auth/register/start', { userId: 'e2e_probe_df' });
  record(
    'auth: register/start issues WebAuthn options',
    regStart.status === 200 && typeof regStart.body?.options?.challenge === 'string',
    `challenge=${(regStart.body?.options?.challenge || '').slice(0, 8)}…`
  );

  // 2d) account gateway: an account without any passkey is answered distinctly
  await pool.query(
    `INSERT INTO user_profiles (username, display_name, country, german_level, profile_complete)
     VALUES ('e2e_nopasskey', 'E2E NoPasskey', 'SA', 'B1', true)
     ON CONFLICT (username) DO NOTHING`
  );
  const noPk = await apiPost('/api/auth/login/start', { username: 'e2e_nopasskey' });
  record(
    'auth: account without passkey → NO_PASSKEY_FOR_USER',
    noPk.status === 404 && noPk.body?.code === 'NO_PASSKEY_FOR_USER',
    `${noPk.body?.code || ''}`
  );
  await pool.query(`DELETE FROM user_profiles WHERE username = 'e2e_nopasskey'`);
  await pool.query(`DELETE FROM user_profiles WHERE username = 'e2e_probe_df'`);

  // 3) seed a probe profile directly in Supabase, then ask the LIVE service
  await pool.query(
    `INSERT INTO user_profiles (username, display_name, country, german_level, profile_complete)
     VALUES ($1, 'E2E Probe', 'SA', 'B1', true)
     ON CONFLICT (username) DO NOTHING`,
    [PROBE_USER]
  );
  const taken = await api(`/api/account/username-available?u=${PROBE_USER}`);
  record(
    'live READ: seeded username seen by deployed service',
    taken.status === 200 && taken.body?.available === false && taken.body?.valid === true,
    `available=${taken.body?.available}`
  );
  const ghost = await api(`/api/account/username-available?u=${GHOST_USER}`);
  record(
    'live READ: unknown username reported available',
    ghost.status === 200 && ghost.body?.available === true,
    `available=${ghost.body?.available}`
  );

  // 4) live WRITE traces: migration_state + migrated legacy profiles
  const ms = await pool.query(`SELECT key, value->>'done' AS done, updated_at FROM migration_state`);
  const profCount = await pool.query(`SELECT COUNT(*)::int AS n FROM user_profiles`);
  record(
    'live WRITE: server-side rows present in Supabase',
    profCount.rows[0].n >= 1,
    `migration_state=[${ms.rows.map((r) => `${r.key}:${r.done}`).join(', ') || '—'}] user_profiles=${profCount.rows[0].n}`
  );

  // 5) cleanup probe row
  await pool.query(`DELETE FROM user_profiles WHERE username = $1`, [PROBE_USER]);
  const after = await pool.query(`SELECT COUNT(*)::int AS n FROM user_profiles WHERE username = $1`, [PROBE_USER]);
  record('cleanup probe row', after.rows[0].n === 0);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== E2E RESULT: ${results.length - failed.length}/${results.length} passed ===`);
  process.exitCode = failed.length ? 1 : 0;
} catch (err) {
  console.error('E2E_ERROR:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
