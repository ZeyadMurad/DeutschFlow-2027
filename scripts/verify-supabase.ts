// Live verification of the connection pool against DATABASE_URL from env.
// Run with bun (same runtime as the Render service) or node.
import { query, tryQuery } from '../server/db/pool.js';

console.log('START: verifying live database…');
const failsafe = setTimeout(() => {
  console.error('FAILSAFE: verification did not finish in 45s — killing');
  process.exit(3);
}, 45_000);

const main = async () => {
  console.log('STEP1: running SELECT version()…');
  const r = await query<{ v: string; db: string }>('SELECT version() AS v, current_database() AS db');
  console.log('POOL_OK:', r.rows[0].db, '|', r.rows[0].v.slice(0, 48));

  const t = await query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
  );
  console.log('TABLES:', t.rows.length, 'present');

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
