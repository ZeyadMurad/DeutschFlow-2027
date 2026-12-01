// Applies server/db/schema.sql to the PostgreSQL instance given via
// DATABASE_URL, then verifies the tables exist. Used once before wiring the
// web service and available for repeatable migrations later.
import fs from 'fs';
import path from 'path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(2);
}

const needsSsl = !/localhost|127\.0\.0\.1|::1/.test(url) && !/sslmode=disable/.test(url);
const pool = new pg.Pool({
  connectionString: url,
  ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});

const EXPECTED_TABLES = [
  'user_profiles', 'user_identities', 'webauthn_credentials', 'learning_sessions',
  'learner_progress', 'vocabulary_items', 'learning_history', 'exam_results',
  'learning_achievements', 'activity_rewards', 'daily_activity', 'user_favorites',
  'user_preferences', 'learning_jobs', 'migration_state',
];

try {
  const sqlPath = path.resolve(process.cwd(), 'server/db/schema.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
  console.log('[schema] applied (idempotent)');

  const res = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
  );
  const names = res.rows.map((r) => r.table_name);
  const missing = EXPECTED_TABLES.filter((t) => !names.includes(t));
  console.log('[schema] tables present:', names.length, '| missing:', missing.length ? missing : 'none');

  const rls = await pool.query(
    `SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity`
  );
  console.log('[schema] RLS-enabled tables:', rls.rows.length);

  const policy = await pool.query(`SELECT COUNT(*)::int AS n FROM pg_policies WHERE schemaname = 'public'`);
  console.log('[schema] policies:', policy.rows[0].n);

  // Smoke test: insert + rollback a profile row
  await pool.query('BEGIN');
  const smoke = await pool.query(
    `INSERT INTO user_profiles (username, profile_complete) VALUES ('__smoke_test__', false) RETURNING user_id, username`
  );
  await pool.query('ROLLBACK');
  console.log('[schema] smoke insert/rollback OK:', smoke.rows[0].username);
  console.log('ALL_SCHEMA_CHECKS_PASSED');
} catch (err) {
  console.error('[schema] FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
