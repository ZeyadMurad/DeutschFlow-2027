// Live verification of the patched pool against the real Render PostgreSQL:
// connect, read version, list tables, apply the schema, smoke-test a row.
process.env.DATABASE_URL =
  'postgresql://deutschflow_db_user:kcSNP3yhZUKKvEhEKotAUZbnhUYduDw4@dpg-dc6q6j6i0phs73fniml0-a.frankfurt-postgres.render.com:5432/deutschflow_db';

import fs from 'fs';
import { query, tryQuery } from '../server/db/pool.js';

console.log('START: verifying live database…');
const failsafe = setTimeout(() => {
  console.error('FAILSAFE: verification did not finish in 60s — killing');
  process.exit(3);
}, 60_000);

const main = async () => {
  console.log('STEP1: running SELECT version()…');
  const r = await query<{ v: string; db: string }>('SELECT version() AS v, current_database() AS db');
  console.log('POOL_OK:', r.rows[0].db, '|', r.rows[0].v.slice(0, 48));

  console.log('STEP2: applying schema…');
  // Apply the full schema (idempotent) — same file the server boots with
  const sql = fs.readFileSync('server/db/schema.sql', 'utf8');
  await query(sql);
  console.log('SCHEMA_APPLIED');

  const t = await query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
  );
  console.log('TABLES:', t.rows.map((x) => x.table_name).join(', '));

  const smoke = await tryQuery<{ user_id: string }>(
    `INSERT INTO user_profiles (username, profile_complete) VALUES ('__smoke__', false) RETURNING user_id`
  );
  if (smoke?.rows[0]) {
    await query(`DELETE FROM user_profiles WHERE username = '__smoke__'`);
    console.log('SMOKE_INSERT_DELETE_OK');
  } else {
    throw new Error('smoke insert failed');
  }
  clearTimeout(failsafe);
  console.log('ALL_LIVE_DB_CHECKS_PASSED');
  process.exit(0);
};

main().catch((e) => {
  console.error('LIVE_DB_FAIL:', e instanceof Error ? e.message : e);
  process.exit(1);
});
