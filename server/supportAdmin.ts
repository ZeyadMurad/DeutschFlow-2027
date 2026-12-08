// DeutschFlow — Support & Super Admin system.
//
// Private communication channels between every user and the designated site
// owner, plus full account administration for the owner only:
//   • Suggestions: a user opens a thread; ONLY that user and the super admin
//     can ever read or reply in it. The user sees the admin's answer in their
//     own drawer; no other member can see it.
//   • General notices: the super admin publishes an announcement every user
//     sees; each user may answer it privately — answers land in the super
//     admin's inbox only.
//   • Users: count, country/level breakdown, permanent deletion of violating
//     accounts (revokes sessions, blocks re-login and re-registration with a
//     clear "account deleted" answer).
//
// PERSISTENCE (owner requirement): threads, notices and deleted-account
// tombstones live in PostgreSQL — the same database as the accounts. The
// earlier JSON file on the local disk was EPHEMERAL on Render (every restart
// wiped conversations, so replied-to suggestions vanished from the owner's
// inbox). All support data now survives restarts, deploys and device changes.
//
// Secrets live in the environment only: SUPER_ADMIN_EMAIL and
// SUPER_ADMIN_USERNAMES are provisioned in the Render environment; nothing is
// hardcoded here. Access is dual-path: the owner's normal account session
// (username match against the environment list) OR the existing admin token
// issued by the password admin flow.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type express from 'express';
import { Router } from 'express';
import {
  extractSessionToken,
  requireUserSession,
  verifyUserSession,
} from './webauthn.js';
import { verifyAdminToken } from './admin.js';
import { isDatabaseConfigured, query } from './db/pool.js';
import {
  deleteAccount,
  listProfilesAdmin,
  revokeAllUserSessions,
} from './db/accountsRepo.js';

// --- schema ------------------------------------------------------------------

const LEGACY_DATA_DIR = path.resolve(process.cwd(), 'data');
const LEGACY_STORE_PATH = path.join(LEGACY_DATA_DIR, 'deutschflow-support.json');
const LEGACY_TOMBSTONE_PATH = path.join(LEGACY_DATA_DIR, 'deutschflow-deleted-accounts.json');

export interface SupportMessage {
  id: string;
  from: 'user' | 'admin';
  text: string;
  at: string;
}

export interface SupportThread {
  id: string;
  kind: 'suggestion' | 'notice-reply';
  userId: string;
  username: string;
  displayName: string;
  subject: string;
  category?: string;
  noticeId?: string;
  status: 'open' | 'answered';
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
}

export interface GeneralNotice {
  id: string;
  text: string;
  createdAt: string;
}

interface TombstoneRecord {
  userId: string;
  username: string;
  deletedAt: string;
}

let tablesReady = false;
async function ensureSupportTables(): Promise<boolean> {
  if (tablesReady) return true;
  if (!isDatabaseConfigured()) return false;
  try {
    await query(`CREATE TABLE IF NOT EXISTS support_threads (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      category TEXT,
      notice_id TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      messages JSONB NOT NULL DEFAULT '[]'::jsonb
    )`);
    await query(`CREATE INDEX IF NOT EXISTS support_threads_user_idx ON support_threads (user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS support_threads_notice_idx ON support_threads (notice_id)`);
    await query(`CREATE TABLE IF NOT EXISTS support_notices (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await query(`CREATE TABLE IF NOT EXISTS deleted_account_tombstones (
      user_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    tablesReady = true;
    return true;
  } catch (err) {
    console.warn('[support] table setup failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

// One-time import of a legacy JSON store (local dev machines that still hold
// real conversations from before the database migration).
let legacyImported = false;
async function importLegacyStoreOnce(): Promise<void> {
  if (legacyImported) return;
  legacyImported = true;
  try {
    if (!fs.existsSync(LEGACY_STORE_PATH)) return;
    const t = await query<{ c: string }>(`SELECT count(*)::text AS c FROM support_threads`);
    const n = await query<{ c: string }>(`SELECT count(*)::text AS c FROM support_notices`);
    if ((Number(t.rows[0]?.c) || 0) > 0 || (Number(n.rows[0]?.c) || 0) > 0) return;
    const parsed = JSON.parse(fs.readFileSync(LEGACY_STORE_PATH, 'utf8')) as Partial<{ threads: SupportThread[]; notices: GeneralNotice[] }>;
    for (const th of parsed.threads || []) {
      await query(
        `INSERT INTO support_threads (id, kind, user_id, username, display_name, subject, category, notice_id, status, created_at, updated_at, messages)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          th.id, th.kind, th.userId, th.username || '', th.displayName || '', th.subject || '',
          th.category || null, th.noticeId || null, th.status || 'open',
          th.createdAt || new Date().toISOString(), th.updatedAt || new Date().toISOString(),
          JSON.stringify(th.messages || []),
        ]
      );
    }
    for (const no of parsed.notices || []) {
      await query(
        `INSERT INTO support_notices (id, text, created_at) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`,
        [no.id, no.text, no.createdAt || new Date().toISOString()]
      );
    }
    if ((parsed.threads?.length || 0) > 0) console.log(`[support] imported legacy store: ${parsed.threads!.length} threads`);
  } catch {
    // legacy file is optional — never block the router on it
  }
}

function rowToThread(r: Record<string, unknown>): SupportThread {
  return {
    id: String(r.id),
    kind: r.kind as SupportThread['kind'],
    userId: String(r.user_id),
    username: String(r.username || ''),
    displayName: String(r.display_name || ''),
    subject: String(r.subject || ''),
    category: (r.category as string) || undefined,
    noticeId: (r.notice_id as string) || undefined,
    status: r.status as SupportThread['status'],
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
    messages: Array.isArray(r.messages) ? (r.messages as SupportMessage[]) : [],
  };
}

/** True when this username belongs to an account the super admin deleted. */
export async function isAccountDeleted(username: string): Promise<boolean> {
  const u = String(username || '').trim().toLowerCase();
  if (!u) return false;
  if (await ensureSupportTables()) {
    try {
      const res = await query(
        `SELECT 1 FROM deleted_account_tombstones WHERE lower(username) = lower($1) LIMIT 1`,
        [u]
      );
      return res.rows.length > 0;
    } catch {
      return false;
    }
  }
  // No database (rare local dev): fall back to the legacy JSON tombstone file.
  try {
    if (fs.existsSync(LEGACY_TOMBSTONE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_TOMBSTONE_PATH, 'utf8')) as TombstoneRecord[];
      return Array.isArray(parsed) && parsed.some((t) => String(t.username || '').toLowerCase() === u);
    }
  } catch {
    // ignore
  }
  return false;
}

/** Fire-and-forget email to the owner via the Resend account already
 *  provisioned in the environment. Never throws — the in-app inbox is the
 *  authoritative channel; email is a convenience push. */
async function notifyOwnerByEmail(params: { subject: string; text: string }): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = process.env.SUPER_ADMIN_EMAIL?.trim();
  if (!apiKey || !to) return;
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.SUGGESTIONS_FROM_EMAIL?.trim() || 'DeutschFlow <onboarding@resend.dev>',
      to,
      subject: params.subject,
      text: params.text,
    }),
  });
}

// --- super admin authority ---------------------------------------------------

function superAdminUsernames(): string[] {
  return (process.env.SUPER_ADMIN_USERNAMES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

async function usernameForSession(userId: string): Promise<string | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const res = await query<{ username: string }>(
      `SELECT username FROM user_profiles WHERE user_id = $1`,
      [userId]
    );
    return res.rows[0]?.username || null;
  } catch {
    return null;
  }
}

function superAdminEmails(): string[] {
  return (process.env.SUPER_ADMIN_EMAIL || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Owner recognition (owner requirement): the platform owner is recognised
 *  at sign-in by the account itself — the username listed in
 *  SUPER_ADMIN_USERNAMES OR the registered e-mail listed in
 *  SUPER_ADMIN_EMAIL (zeadmorud2030@gmail.com provisioned in the Render
 *  environment). Logging in with either identifier resolves to the same
 *  canonical account, so the Super Admin entry appears for that session
 *  only and no other member can ever obtain it. */
export async function isSuperAdminSessionToken(token: string | null): Promise<boolean> {
  const session = verifyUserSession(token);
  if (!session) return false;
  if (!isDatabaseConfigured()) {
    // Without the database the session payload is the only identity source;
    // a session whose subject matches the configured owner username still
    // counts (the username is part of the signed session subject on legacy
    // stores).
    return superAdminUsernames().includes(session.sub.toLowerCase());
  }
  try {
    const res = await query<{ username: string; email: string | null }>(
      `SELECT username, email FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    );
    const row = res.rows[0];
    if (!row) return false;
    const username = String(row.username || '').toLowerCase();
    const email = String(row.email || '').toLowerCase();
    return (
      superAdminUsernames().includes(username) ||
      (Boolean(email) && superAdminEmails().includes(email))
    );
  } catch {
    return false;
  }
}

/** Dual-path guard: the owner's account session OR the password-issued admin token. */
function requireSuperAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const bearer = /(?:^|\s)Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1] || null;
  if (bearer && verifyAdminToken(bearer)) {
    next();
    return;
  }
  void isSuperAdminSessionToken(bearer).then((ok) => {
    if (ok) {
      next();
      return;
    }
    res.status(403).json({ error: 'هذه الصلاحية تخص مالك المنصة فقط.' });
  });
}

// --- helpers -----------------------------------------------------------------

function sanitizeText(raw: unknown, max: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .trim()
    .slice(0, max);
}

function newId(): string {
  return crypto.randomBytes(9).toString('base64url');
}

function meOf(req: express.Request): { userId: string; username: string; displayName: string } | null {
  const session = verifyUserSession(extractSessionToken(req));
  if (!session) return null;
  return {
    userId: session.sub,
    username: (session as { username?: string }).username || '',
    displayName: session.displayName || '',
  };
}

// Light abuse limiter: max 6 new threads per user per hour.
const threadBuckets = new Map<string, { count: number; resetAt: number }>();
function threadRateLimit(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const key = verifyUserSession(extractSessionToken(req))?.sub || 'anon';
  const now = Date.now();
  const bucket = threadBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    threadBuckets.set(key, { count: 1, resetAt: now + 60 * 60 * 1000 });
    next();
    return;
  }
  bucket.count += 1;
  if (bucket.count > 6) {
    res.status(429).json({ error: 'أرسلت العديد من الرسائل مؤخراً. انتظر قليلاً ثم أعد المحاولة.' });
    return;
  }
  next();
}

function publicThread(t: SupportThread) {
  return {
    id: t.id,
    kind: t.kind,
    subject: t.subject,
    category: t.category || '',
    noticeId: t.noticeId || undefined,
    status: t.status,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    messages: t.messages.map((m) => ({ id: m.id, from: m.from, text: m.text, at: m.at })),
  };
}

function adminThread(t: SupportThread) {
  return { ...publicThread(t), userId: t.userId, username: t.username, displayName: t.displayName };
}

async function loadThreadById(id: string): Promise<SupportThread | null> {
  const res = await query<Record<string, unknown>>(`SELECT * FROM support_threads WHERE id = $1`, [id]);
  return res.rows[0] ? rowToThread(res.rows[0]) : null;
}

// --- router ------------------------------------------------------------------

export function createSupportRouter(): Router {
  const router = Router();

  // WHOAMI — lets the drawer decide whether to show the Super Admin entry.
  router.get('/api/support/whoami', requireUserSession, (req, res) => {
    void isSuperAdminSessionToken(extractSessionToken(req)).then((isSuperAdmin) => {
      const me = meOf(req);
      res.json({ isSuperAdmin, userId: me?.userId || null });
    });
  });

  // ----- user side (private) -----

  router.post('/api/support/threads', requireUserSession, threadRateLimit, async (req, res) => {
    if (!(await ensureSupportTables()) || !isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    await importLegacyStoreOnce();
    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind === 'notice-reply' ? 'notice-reply' : 'suggestion';
    const text = sanitizeText(body.text, 4000);
    if (!text) {
      res.status(400).json({ error: 'اكتب رسالتك أولاً.' });
      return;
    }
    let subject = sanitizeText(body.subject, 120) || (kind === 'suggestion' ? 'اقتراح' : 'رد على إشعار عام');
    let noticeId: string | undefined;
    if (kind === 'notice-reply') {
      noticeId = sanitizeText(body.noticeId, 40);
      const notice = await query(`SELECT 1 FROM support_notices WHERE id = $1`, [noticeId]);
      if (notice.rows.length === 0) {
        res.status(404).json({ error: 'الإشعار المطلوب الرد عليه غير موجود.' });
        return;
      }
      const row = await query<{ text: string }>(`SELECT text FROM support_notices WHERE id = $1`, [noticeId]);
      subject = `رد على إشعار: ${String(row.rows[0]?.text || '').slice(0, 60)}`;
    }
    const me = meOf(req);
    if (!me) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    const username = await usernameForSession(me.userId);
    const now = new Date().toISOString();
    const thread: SupportThread = {
      id: newId(),
      kind,
      userId: me.userId,
      username: username || me.username || 'unknown',
      displayName: me.displayName || 'مستخدم',
      subject,
      category: kind === 'suggestion' ? sanitizeText(body.category, 40) : undefined,
      noticeId,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      messages: [{ id: newId(), from: 'user', text, at: now }],
    };
    await query(
      `INSERT INTO support_threads (id, kind, user_id, username, display_name, subject, category, notice_id, status, created_at, updated_at, messages)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
      [
        thread.id, thread.kind, thread.userId, thread.username, thread.displayName, thread.subject,
        thread.category || null, thread.noticeId || null, thread.status, thread.createdAt, thread.updatedAt,
        JSON.stringify(thread.messages),
      ]
    );
    res.status(201).json({ ok: true, thread: publicThread(thread) });
    // Notify the platform owner BY EMAIL the moment a suggestion lands —
    // their address and sender identity live in the environment (Resend).
    if (kind === 'suggestion') {
      void notifyOwnerByEmail({
        subject: `اقتراح جديد من ${thread.displayName} (@${thread.username}) — DeutschFlow`,
        text: `${thread.subject}\n\n${text}\n\n— أرسل من حساب @${thread.username} عبر القائمة الجانبية ☰ → الإعدادات → مركز الدعم → الاقتراحات.\nافتح لوحة Super Admin للرد عليه سرّاً: https://deutschflow-304k.onrender.com/#superadmin`,
      }).catch(() => undefined);
    }
  });

  // The user's OWN threads only — never anyone else's. Persisted in the
  // database: they survive logout, app updates, device changes and server
  // restarts (owner requirement).
  router.get('/api/support/threads', requireUserSession, async (req, res) => {
    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    if (!(await ensureSupportTables())) {
      res.json({ threads: [] });
      return;
    }
    const mine = await query<Record<string, unknown>>(
      `SELECT * FROM support_threads WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 200`,
      [session.sub]
    );
    res.json({ threads: mine.rows.map(rowToThread).map(publicThread) });
  });

  router.post('/api/support/threads/:id/messages', requireUserSession, async (req, res) => {
    const session = verifyUserSession(extractSessionToken(req));
    const text = sanitizeText((req.body || {}).text, 4000);
    if (!session) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    if (!text) {
      res.status(400).json({ error: 'اكتب رسالتك أولاً.' });
      return;
    }
    if (!(await ensureSupportTables())) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    const thread = await loadThreadById(req.params.id);
    if (!thread || thread.userId !== session.sub) {
      res.status(404).json({ error: 'المحادثة غير موجودة.' });
      return;
    }
    const now = new Date().toISOString();
    const messages = [...thread.messages, { id: newId(), from: 'user' as const, text, at: now }];
    await query(
      `UPDATE support_threads SET messages = $2::jsonb, updated_at = $3, status = 'open' WHERE id = $1`,
      [thread.id, JSON.stringify(messages), now]
    );
    res.json({ ok: true, thread: publicThread({ ...thread, messages, updatedAt: now, status: 'open' }) });
  });

  // General notices a user should see (text + whether they answered already).
  router.get('/api/support/notices', requireUserSession, async (req, res) => {
    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    if (!(await ensureSupportTables())) {
      res.json({ notices: [] });
      return;
    }
    const notices = await query<{ id: string; text: string; created_at: string }>(
      `SELECT id, text, created_at FROM support_notices ORDER BY created_at DESC LIMIT 20`
    );
    const mine = await query<{ notice_id: string | null; messages: SupportMessage[]; updated_at: string }>(
      `SELECT notice_id, messages, updated_at FROM support_threads WHERE user_id = $1 AND kind = 'notice-reply' AND notice_id IS NOT NULL`,
      [session.sub]
    );
    const byNotice = new Map(mine.rows.map((r) => [String(r.notice_id), r]));
    res.json({
      notices: notices.rows.map((n) => {
        const my = byNotice.get(n.id);
        const adminAnswered = Boolean(my && (my.messages || []).some((m) => m.from === 'admin'));
        return {
          id: n.id,
          text: n.text,
          createdAt: new Date(n.created_at).toISOString(),
          replied: Boolean(my),
          adminReplied: adminAnswered,
          lastActivityAt: my ? new Date(my.updated_at).toISOString() : new Date(n.created_at).toISOString(),
        };
      }),
    });
  });

  // ----- super admin side -----

  router.get('/api/support/admin/overview', requireSuperAdmin, async (_req, res) => {
    if (!(await ensureSupportTables())) {
      res.json({ threads: [], notices: [], stats: null });
      return;
    }
    await importLegacyStoreOnce();
    const threadsRes = await query<Record<string, unknown>>(
      `SELECT * FROM support_threads ORDER BY updated_at DESC LIMIT 500`
    );
    const threads = threadsRes.rows.map(rowToThread);
    const noticesRes = await query<{ id: string; text: string; created_at: string }>(
      `SELECT id, text, created_at FROM support_notices ORDER BY created_at DESC LIMIT 100`
    );
    const notices = noticesRes.rows.map((n) => ({
      id: n.id,
      text: n.text,
      createdAt: new Date(n.created_at).toISOString(),
      replies: threads
        .filter((t) => t.kind === 'notice-reply' && t.noticeId === n.id)
        .map(adminThread),
    }));
    void buildUserStats()
      .then((stats) => res.json({ threads: threads.map(adminThread), notices, stats }))
      .catch(() => res.json({ threads: threads.map(adminThread), notices, stats: null }));
  });

  router.post('/api/support/admin/threads/:id/messages', requireSuperAdmin, async (req, res) => {
    const text = sanitizeText((req.body || {}).text, 4000);
    if (!text) {
      res.status(400).json({ error: 'اكتب الرد أولاً.' });
      return;
    }
    if (!(await ensureSupportTables())) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    const thread = await loadThreadById(req.params.id);
    if (!thread) {
      res.status(404).json({ error: 'المحادثة غير موجودة.' });
      return;
    }
    const now = new Date().toISOString();
    const messages = [...thread.messages, { id: newId(), from: 'admin' as const, text, at: now }];
    await query(
      `UPDATE support_threads SET messages = $2::jsonb, updated_at = $3, status = 'answered' WHERE id = $1`,
      [thread.id, JSON.stringify(messages), now]
    );
    res.json({ ok: true, thread: adminThread({ ...thread, messages, updatedAt: now, status: 'answered' }) });
  });

  router.post('/api/support/admin/notices', requireSuperAdmin, async (req, res) => {
    const text = sanitizeText((req.body || {}).text, 2000);
    if (!text) {
      res.status(400).json({ error: 'اكتب نص الإشعار أولاً.' });
      return;
    }
    if (!(await ensureSupportTables())) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    const id = newId();
    const createdAt = new Date().toISOString();
    await query(`INSERT INTO support_notices (id, text, created_at) VALUES ($1,$2,$3)`, [id, text, createdAt]);
    res.status(201).json({ ok: true, notice: { id, text, createdAt } });
  });

  router.delete('/api/support/admin/notices/:id', requireSuperAdmin, async (req, res) => {
    if (!(await ensureSupportTables())) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    const del = await query(`DELETE FROM support_notices WHERE id = $1`, [req.params.id]);
    res.json({ ok: (del.rowCount || 0) > 0 });
  });

  router.delete('/api/support/admin/threads/:id', requireSuperAdmin, async (req, res) => {
    if (!(await ensureSupportTables())) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    const del = await query(`DELETE FROM support_threads WHERE id = $1`, [req.params.id]);
    res.json({ ok: (del.rowCount || 0) > 0 });
  });

  // Permanent account deletion — the account disappears from the platform,
  // every session dies, and any future login/registration with that username
  // is refused with an explicit "account deleted" answer. The tombstone is
  // now stored in the DATABASE (it used to sit on the ephemeral disk and
  // vanished on restart, letting deleted usernames re-register).
  router.post('/api/support/admin/users/:userId/delete', requireSuperAdmin, (req, res) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    void (async () => {
      try {
        await ensureSupportTables();
        const found = await query<{ user_id: string; username: string }>(
          `SELECT user_id, username FROM user_profiles WHERE user_id = $1`,
          [req.params.userId]
        );
        const profile = found.rows[0];
        if (!profile) {
          res.status(404).json({ error: 'الحساب غير موجود.' });
          return;
        }
        await revokeAllUserSessions(profile.user_id);
        await deleteAccount(profile.user_id);
        // Social data is keyed independently — best-effort cleanup.
        for (const sql of [
          `DELETE FROM social_prefs WHERE user_id = $1`,
          `DELETE FROM social_points_events WHERE user_id = $1`,
          `DELETE FROM friendships WHERE requester_id = $1 OR addressee_id = $1`,
          `DELETE FROM friend_requests WHERE requester_id = $1 OR addressee_id = $1`,
        ]) {
          try {
            await query(sql, [profile.user_id]);
          } catch {
            // table may not exist on this deployment — ignore
          }
        }
        await query(
          `INSERT INTO deleted_account_tombstones (user_id, username, deleted_at)
           VALUES ($1,$2,now())
           ON CONFLICT (user_id) DO UPDATE SET username = $2, deleted_at = now()`,
          [profile.user_id, profile.username]
        );
        res.json({ ok: true, username: profile.username });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'تعذر حذف الحساب.' });
      }
    })();
  });

  return router;
}

// --- user statistics for the admin panel -------------------------------------

async function buildUserStats(): Promise<{
  total: number;
  byCountry: Array<{ key: string; count: number; pct: number }>;
  byLevel: Array<{ key: string; count: number; pct: number }>;
  users: Array<{
    userId: string;
    username: string;
    displayName: string;
    country: string;
    germanLevel: string;
    totalXp: number;
    streak: number;
    createdAt: string;
    lastActiveDate: string | null;
  }>;
}> {
  const profiles = await listProfilesAdmin(1000);
  const total = profiles.length || 1;
  const tally = (key: (p: (typeof profiles)[number]) => string) => {
    const map = new Map<string, number>();
    for (const p of profiles) {
      const k = key(p) || 'غير محدد';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return [...map.entries()]
      .map(([k, count]) => ({ key: k, count, pct: Math.round((count / total) * 1000) / 10 }))
      .sort((a, b) => b.count - a.count);
  };
  return {
    total: profiles.length,
    byCountry: tally((p) => p.country || ''),
    byLevel: tally((p) => p.german_level || ''),
    users: profiles.map((p) => ({
      userId: p.user_id,
      username: p.username,
      displayName: p.display_name || p.username,
      country: p.country || '',
      germanLevel: p.german_level || '',
      totalXp: p.total_xp,
      streak: p.streak_current,
      createdAt: p.created_at,
      lastActiveDate: p.last_active_date,
    })),
  };
}
