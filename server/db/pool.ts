// DeutschFlow — PostgreSQL connection layer (Render PostgreSQL / Supabase).
//
// Design rule (Master Implementation Brief §3/§14): the database is the
// source of truth when configured; when DATABASE_URL is absent — or the
// database is briefly unreachable — every feature keeps working exactly as
// before via the existing JSON/local stores. Nothing here may crash the app.
import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { applyPgTlsPatch } from './pgTlsPatch.js';

// Render PostgreSQL compatibility: defer pg's protocol-parser attachment until
// after the TLS handshake completes (see pgTlsPatch.ts for the diagnosis).
applyPgTlsPatch();

let pool: Pool | null = null;
let lastError: string | null = null;
let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL;
  return typeof url === 'string' && url.trim().length > 0;
}

function connectionUrl(): string {
  const url = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL || '';
  if (!url) throw new Error('DATABASE_URL is not configured');
  return url.trim();
}

function buildPool(): Pool {
  const url = connectionUrl();
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = '';
  }
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  const isLocal = !hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || isIp;
  // Render INTERNAL database hostname is the bare instance id (e.g. "dpg-xxx-a",
  // no dots): private-network traffic is not TLS-terminated, so SSL must stay
  // off or the handshake is rejected. External hosts (…-postgres.render.com,
  // supabase poolers, any public host) require TLS.
  const isInternalRenderHost = /^dpg-[^.]+$/.test(hostname) || /\.render\.internal$/.test(hostname);
  const needsSsl = !isLocal && !isInternalRenderHost && !/sslmode=disable/.test(url);
  return new Pool({
    connectionString: url,
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
}

export function getPool(): Pool {
  if (!isDatabaseConfigured()) throw new Error('DATABASE_URL is not configured');
  if (!pool) {
    pool = buildPool();
    pool.on('error', (err) => {
      // Prevent an unhandled error event from crashing the process
      lastError = err.message;
      console.warn('[db] idle client error:', err.message);
    });
  }
  return pool;
}

export function databaseStatus(): { configured: boolean; healthy: boolean; lastError: string | null } {
  return {
    configured: isDatabaseConfigured(),
    healthy: isDatabaseConfigured() && lastError === null,
    lastError,
  };
}

/** Ensure the idempotent schema has been applied (once per process). */
export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (schemaReady) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const sqlPath = path.resolve(process.cwd(), 'server/db/schema.sql');
      const sql = fs.readFileSync(sqlPath, 'utf8');
      await getPool().query(sql);
      schemaReady = true;
      lastError = null;
      console.log('[db] schema ensured');
    })().catch((err) => {
      schemaPromise = null;
      lastError = err instanceof Error ? err.message : String(err);
      console.warn('[db] schema ensure failed:', lastError);
      throw err;
    });
  }
  return schemaPromise;
}

/** Run a query with a schema bootstrap attempt; throws on hard failure. */
const CONNECT_GUARD_MS = 12_000;

function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${CONNECT_GUARD_MS}ms`)), CONNECT_GUARD_MS)
    ),
  ]) as Promise<T>;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  await withTimeout(ensureSchema(), 'schema bootstrap');
  try {
    const res = await withTimeout(getPool().query<T>(text, params as never[]), 'database query');
    lastError = null;
    return res;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

/** Run a query; returns null when the DB is unavailable (graceful degradation). */
export async function tryQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T> | null> {
  try {
    return await query<T>(text, params);
  } catch (err) {
    console.warn('[db] query failed (graceful fallback):', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/** Test connectivity + schema (used by health checks and startup logs). */
export async function checkDatabaseConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    await query('SELECT 1 AS ok');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
