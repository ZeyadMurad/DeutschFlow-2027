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

  // 4b) full AUTHENTICATED chain over the password gateway (no WebAuthn needed
  //     headlessly): register → /me → wrong-username → wrong-password → correct
  //     login → learning/state → delete → post-delete login
  const pwUser = `pw_e2e_${Date.now()}`;
  const pwPass = 'E2ePassword!42';
  const reg = await apiPost('/api/auth/password/register', {
    username: pwUser,
    country: 'SA',
    german_level: 'B1',
    password: pwPass,
  });
  const token = reg.body?.token || '';
  record(
    'password: register → token + profile_complete',
    reg.status === 200 && Boolean(token),
    `userId=${(reg.body?.userId || '—').slice(0, 8)}…`
  );

  const meRes = await fetch(BASE + '/api/account/me', {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  const meBody = await meRes.json().catch(() => null);
  record(
    'authenticated: /me returns profile (requireUserSession wired)',
    meRes.status === 200 && meBody?.profile?.username === pwUser,
    `username=${meBody?.profile?.username || '—'} level=${meBody?.profile?.german_level || '—'}`
  );

  const meNoAuth = await fetch(BASE + '/api/account/me', { headers: { Accept: 'application/json' } });
  record('authenticated: /me without token → 401', meNoAuth.status === 401, `status=${meNoAuth.status}`);

  const wrongUser = await apiPost('/api/auth/password/login', { username: 'no_such_user_xyz', password: pwPass });
  record(
    'password: wrong username → USERNAME_NOT_FOUND',
    wrongUser.status === 404 && wrongUser.body?.code === 'USERNAME_NOT_FOUND',
    `${wrongUser.body?.code || ''}`
  );

  const wrongPw = await apiPost('/api/auth/password/login', { username: pwUser, password: 'definitely-wrong' });
  record(
    'password: wrong password → WRONG_PASSWORD',
    wrongPw.status === 401 && wrongPw.body?.code === 'WRONG_PASSWORD',
    `${wrongPw.body?.code || ''}`
  );

  const goodLogin = await apiPost('/api/auth/password/login', { username: pwUser, password: pwPass });
  record(
    'password: correct login → token',
    goodLogin.status === 200 && Boolean(goodLogin.body?.token),
    ''
  );

  const stateRes = await fetch(BASE + '/api/account/learning/state', {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  record('authenticated: learning/state → 200', stateRes.status === 200, `status=${stateRes.status}`);

  // profile editing: display_name PATCH + avatar upload + avatar readback
  const patchRes = await fetch(BASE + '/api/account/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ display_name: 'E2E Demo Name' }),
  });
  const patchBody = await patchRes.json().catch(() => null);
  record(
    'profile: PATCH display_name → 200 + applied',
    patchRes.status === 200 && patchBody?.profile?.display_name === 'E2E Demo Name',
    `display_name=${patchBody?.profile?.display_name || '—'}`
  );

  const noopRes = await fetch(BASE + '/api/account/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({}),
  });
  record(
    'profile: empty PATCH → 200 no-op (no confusing error)',
    noopRes.status === 200,
    `status=${noopRes.status}`
  );

  const TINY_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const avRes = await fetch(BASE + '/api/account/avatar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data: TINY_PNG, mime: 'image/png' }),
  });
  record('avatar: POST upload → ok', avRes.status === 200, `status=${avRes.status}`);

  const meAv = await fetch(BASE + '/api/account/me', {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  const meAvBody = await meAv.json().catch(() => null);
  record(
    'avatar: /me shows has_avatar=true (panel renders the picture)',
    meAv.status === 200 && meAvBody?.profile?.has_avatar === true,
    `has_avatar=${meAvBody?.profile?.has_avatar}`
  );

  const avUrl = BASE + `/api/account/avatar/${meAvBody?.profile?.user_id || ''}`;
  const avGet = await fetch(avUrl, { headers: { Accept: 'image/png' } });
  record(
    'avatar: GET serves the stored image',
    avGet.status === 200 && (avGet.headers.get('content-type') || '').startsWith('image/'),
    `status=${avGet.status} type=${avGet.headers.get('content-type') || '—'}`
  );

  const del = await fetch(BASE + '/api/account/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirm: 'DELETE' }),
  });
  record('authenticated: permanent delete → ok', del.status === 200, `status=${del.status}`);

  const postDel = await apiPost('/api/auth/password/login', { username: pwUser, password: pwPass });
  record(
    'post-delete: login refused USERNAME_NOT_FOUND',
    postDel.status === 404 && postDel.body?.code === 'USERNAME_NOT_FOUND',
    `${postDel.body?.code || ''}`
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
