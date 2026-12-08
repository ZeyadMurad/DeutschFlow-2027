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

// --- persistent JSON store (same pattern as the other data/ stores) ---------

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SUPPORT_STORE_PATH = path.join(DATA_DIR, 'deutschflow-support.json');
const TOMBSTONE_PATH = path.join(DATA_DIR, 'deutschflow-deleted-accounts.json');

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

interface SupportStore {
  threads: SupportThread[];
  notices: GeneralNotice[];
}

interface TombstoneRecord {
  userId: string;
  username: string;
  deletedAt: string;
}

let cachedStore: SupportStore | null = null;
let cachedTombstones: TombstoneRecord[] | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

function readStore(): SupportStore {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(SUPPORT_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SUPPORT_STORE_PATH, 'utf8')) as Partial<SupportStore>;
      cachedStore = {
        threads: Array.isArray(parsed.threads) ? parsed.threads : [],
        notices: Array.isArray(parsed.notices) ? parsed.notices : [],
      };
      return cachedStore;
    }
  } catch {
    // fall through to a fresh store
  }
  cachedStore = { threads: [], notices: [] };
  return cachedStore;
}

function writeStore(store: SupportStore): void {
  cachedStore = store;
  try {
    ensureDataDir();
    const tmp = `${SUPPORT_STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, SUPPORT_STORE_PATH);
  } catch {
    // read-only FS: keep operating on the in-memory copy
  }
}

function readTombstones(): TombstoneRecord[] {
  if (cachedTombstones) return cachedTombstones;
  try {
    if (fs.existsSync(TOMBSTONE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TOMBSTONE_PATH, 'utf8'));
      cachedTombstones = Array.isArray(parsed) ? (parsed as TombstoneRecord[]) : [];
      return cachedTombstones;
    }
  } catch {
    // fall through
  }
  cachedTombstones = [];
  return cachedTombstones;
}

function writeTombstones(list: TombstoneRecord[]): void {
  cachedTombstones = list;
  try {
    ensureDataDir();
    const tmp = `${TOMBSTONE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, TOMBSTONE_PATH);
  } catch {
    // in-memory only
  }
}

/** True when this username belongs to an account the super admin deleted. */
export function isAccountDeleted(username: string): boolean {
  const u = username.trim().toLowerCase();
  return readTombstones().some((t) => t.username.toLowerCase() === u);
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

  router.post('/api/support/threads', requireUserSession, threadRateLimit, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind === 'notice-reply' ? 'notice-reply' : 'suggestion';
    const text = sanitizeText(body.text, 4000);
    if (!text) {
      res.status(400).json({ error: 'اكتب رسالتك أولاً.' });
      return;
    }
    const store = readStore();
    let subject = sanitizeText(body.subject, 120) || (kind === 'suggestion' ? 'اقتراح' : 'رد على إشعار عام');
    let noticeId: string | undefined;
    if (kind === 'notice-reply') {
      noticeId = sanitizeText(body.noticeId, 40);
      const notice = store.notices.find((n) => n.id === noticeId);
      if (!notice) {
        res.status(404).json({ error: 'الإشعار المطلوب الرد عليه غير موجود.' });
        return;
      }
      subject = `رد على إشعار: ${notice.text.slice(0, 60)}`;
    }
    const me = meOf(req);
    if (!me) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    void usernameForSession(me.userId).then((username) => {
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
      store.threads.unshift(thread);
      writeStore(store);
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
  });

  // The user's OWN threads only — never anyone else's.
  router.get('/api/support/threads', requireUserSession, (req, res) => {
    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    const mine = readStore()
      .threads.filter((t) => t.userId === session.sub)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(publicThread);
    res.json({ threads: mine });
  });

  router.post('/api/support/threads/:id/messages', requireUserSession, (req, res) => {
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
    const store = readStore();
    const thread = store.threads.find((t) => t.id === req.params.id && t.userId === session.sub);
    if (!thread) {
      res.status(404).json({ error: 'المحادثة غير موجودة.' });
      return;
    }
    const now = new Date().toISOString();
    thread.messages.push({ id: newId(), from: 'user', text, at: now });
    thread.updatedAt = now;
    thread.status = 'open';
    writeStore(store);
    res.json({ ok: true, thread: publicThread(thread) });
  });

  // General notices a user should see (text + whether they answered already).
  router.get('/api/support/notices', requireUserSession, (req, res) => {
    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      res.status(401).json({ error: 'جلسة غير صالحة.' });
      return;
    }
    const store = readStore();
    res.json({
      notices: store.notices
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 20)
        .map((n) => {
          const mine = store.threads.find((t) => t.kind === 'notice-reply' && t.noticeId === n.id && t.userId === session.sub);
          const adminAnswered = Boolean(mine && mine.messages.some((m) => m.from === 'admin'));
          return {
            id: n.id,
            text: n.text,
            createdAt: n.createdAt,
            replied: Boolean(mine),
            adminReplied: adminAnswered,
            lastActivityAt: mine?.updatedAt || n.createdAt,
          };
        }),
    });
  });

  // ----- super admin side -----

  router.get('/api/support/admin/overview', requireSuperAdmin, (_req, res) => {
    const store = readStore();
    const threads = store.threads
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(adminThread);
    const notices = store.notices
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((n) => ({
        ...n,
        replies: store.threads
          .filter((t) => t.kind === 'notice-reply' && t.noticeId === n.id)
          .map(adminThread),
      }));
    void buildUserStats()
      .then((stats) => res.json({ threads, notices, stats }))
      .catch(() => res.json({ threads, notices, stats: null }));
  });

  router.post('/api/support/admin/threads/:id/messages', requireSuperAdmin, (req, res) => {
    const text = sanitizeText((req.body || {}).text, 4000);
    if (!text) {
      res.status(400).json({ error: 'اكتب الرد أولاً.' });
      return;
    }
    const store = readStore();
    const thread = store.threads.find((t) => t.id === req.params.id);
    if (!thread) {
      res.status(404).json({ error: 'المحادثة غير موجودة.' });
      return;
    }
    const now = new Date().toISOString();
    thread.messages.push({ id: newId(), from: 'admin', text, at: now });
    thread.updatedAt = now;
    thread.status = 'answered';
    writeStore(store);
    res.json({ ok: true, thread: adminThread(thread) });
  });

  router.post('/api/support/admin/notices', requireSuperAdmin, (req, res) => {
    const text = sanitizeText((req.body || {}).text, 2000);
    if (!text) {
      res.status(400).json({ error: 'اكتب نص الإشعار أولاً.' });
      return;
    }
    const store = readStore();
    const notice: GeneralNotice = { id: newId(), text, createdAt: new Date().toISOString() };
    store.notices.unshift(notice);
    if (store.notices.length > 100) store.notices.length = 100;
    writeStore(store);
    res.status(201).json({ ok: true, notice });
  });

  router.delete('/api/support/admin/notices/:id', requireSuperAdmin, (req, res) => {
    const store = readStore();
    const before = store.notices.length;
    store.notices = store.notices.filter((n) => n.id !== req.params.id);
    writeStore(store);
    res.json({ ok: store.notices.length < before });
  });

  router.delete('/api/support/admin/threads/:id', requireSuperAdmin, (req, res) => {
    const store = readStore();
    const before = store.threads.length;
    store.threads = store.threads.filter((t) => t.id !== req.params.id);
    writeStore(store);
    res.json({ ok: store.threads.length < before });
  });

  // Permanent account deletion — the account disappears from the platform,
  // every session dies, and any future login/registration with that username
  // is refused with an explicit "account deleted" answer.
  router.post('/api/support/admin/users/:userId/delete', requireSuperAdmin, (req, res) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
      return;
    }
    void (async () => {
      try {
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
        const tombstones = readTombstones().filter((t) => t.username !== profile.username);
        tombstones.unshift({
          userId: profile.user_id,
          username: profile.username,
          deletedAt: new Date().toISOString(),
        });
        writeTombstones(tombstones.slice(0, 5000));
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
