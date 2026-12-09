// DeutschFlow Phase 3 — Social Learning: Leaderboard & Friends (Brief §6).
//
// Design principles:
// - Fair scoring: the leaderboard aggregates ONLY real, server-recorded
//   learning activity — daily_activity.xp (lessons, reviews, reading,
//   listening, scenario completions) plus the social_points_events ledger
//   whose UNIQUE event_key makes duplicate rewards structurally impossible.
//   Nothing is awarded for page views or idle time (§6.3).
// - Privacy: display-name / leaderboard visibility / friend-request
//   availability are user-controlled; email and private data are never
//   exposed (§6.5).
// - Identity: every route resolves the canonical user_id from the verified
//   session token — never from request bodies (same rule as accountRoutes).

import express from 'express';
import { authRateLimit, requireUserSession, extractSessionToken, verifyUserSession } from './webauthn.js';
import { isDatabaseConfigured } from './db/pool.js';
import { query, tryQuery } from './db/pool.js';
import { getProfileByUsername } from './db/accountsRepo.js';
import { pushToUser } from './pushRoutes.js';
import { isUserLiveNow } from './liveSignaling.js';
import type { RouterRequest } from './routerTypes.js';

const PERIODS = new Set(['daily', 'weekly', 'monthly']);

interface SocialPrefs {
  leaderboardVisible: boolean;
  showDisplayName: boolean;
  showLevel: boolean;
  showStreak: boolean;
  friendRequestsEnabled: boolean;
}

const DEFAULT_SOCIAL_PREFS: SocialPrefs = {
  leaderboardVisible: true,
  showDisplayName: true,
  showLevel: true,
  showStreak: true,
  friendRequestsEnabled: true,
};

function dbConfigured(res: express.Response): boolean {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'الميزات الاجتماعية تتطلب قاعدة البيانات الدائمة (DATABASE_URL). أضفها ثم أعد النشر.',
      code: 'DB_NOT_CONFIGURED',
    });
    return false;
  }
  return true;
}

function normalizePrefs(raw: unknown): SocialPrefs {
  const p = (raw || {}) as Partial<SocialPrefs>;
  return {
    leaderboardVisible: p.leaderboardVisible !== false,
    showDisplayName: p.showDisplayName !== false,
    showLevel: p.showLevel !== false,
    showStreak: p.showStreak !== false,
    friendRequestsEnabled: p.friendRequestsEnabled !== false,
  };
}

async function getSocialPrefs(userId: string): Promise<SocialPrefs> {
  const res = await tryQuery<{ prefs: Record<string, unknown> }>(
    `SELECT prefs FROM social_prefs WHERE user_id = $1`,
    [userId]
  );
  return normalizePrefs(res?.rows?.[0]?.prefs);
}

async function setSocialPrefs(userId: string, prefs: SocialPrefs): Promise<void> {
  await query(
    `INSERT INTO social_prefs (user_id, prefs, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE SET prefs = $2::jsonb, updated_at = now()`,
    [userId, JSON.stringify(prefs)]
  );
}

// ---------------------------------------------------------------------------
// Period boundaries for the leaderboard (server-side, UTC date column)
// ---------------------------------------------------------------------------

function periodSql(period: string): string {
  if (period === 'daily') return `CURRENT_DATE`;
  if (period === 'weekly') return `date_trunc('week', CURRENT_DATE)`;
  return `date_trunc('month', CURRENT_DATE)`;
}

interface LeaderboardRow {
  user_id: string;
  username: string;
  display_name: string;
  german_level: string | null;
  level?: string | null;
  streak_current: number;
  activity_points: number;
  scenario_points: number;
  total_points: number;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Route factory
// ---------------------------------------------------------------------------

export function createSocialRouter(): express.Router {
  const router = express.Router();

  // ---- My social identity + stats -----------------------------------------
  router.get('/api/social/me', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    try {
      const prof = await query<{
        user_id: string; username: string; display_name: string; german_level: string | null;
        streak_current: number; streak_best: number; total_xp: number; coins: number;
      }>(
        `SELECT user_id, username, display_name, german_level, streak_current, streak_best, total_xp, coins
         FROM user_profiles WHERE user_id = $1`,
        [userId]
      );
      if (!prof.rows[0]) {
        res.status(404).json({ error: 'لم يتم العثور على الملف الشخصي. أكمل إنشاء الحساب أولاً.', code: 'NO_PROFILE' });
        return;
      }
      const prefs = await getSocialPrefs(userId);
      const week = await query<{ xp: number; minutes: number }>(
        `SELECT COALESCE(SUM(xp),0)::int AS xp, COALESCE(SUM(minutes),0)::int AS minutes
         FROM daily_activity WHERE user_id = $1 AND activity_date >= date_trunc('week', CURRENT_DATE)`,
        [userId]
      );
      const friendCount = await query<{ n: string }>(
        `SELECT COUNT(DISTINCT CASE WHEN user_id = $1 THEN friend_id ELSE user_id END)::text AS n
         FROM friendships WHERE user_id = $1 OR friend_id = $1`,
        [userId]
      );
      const pendingCount = await query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM friend_requests WHERE addressee_id = $1 AND status = 'pending'`,
        [userId]
      );
      const rank = await query<{ r: string }>(
        `WITH scores AS (
           SELECT up.user_id,
             COALESCE((SELECT SUM(xp) FROM daily_activity da WHERE da.user_id = up.user_id AND da.activity_date >= date_trunc('week', CURRENT_DATE)),0)
             + COALESCE((SELECT SUM(points) FROM social_points_events e WHERE e.user_id = up.user_id AND e.occurred_at >= date_trunc('week', CURRENT_DATE)),0) AS score
           FROM user_profiles up
         ) SELECT (SELECT COUNT(*) + 1 FROM scores s2 WHERE s2.score > scores.score)::text AS r
           FROM scores WHERE user_id = $1`,
        [userId]
      );
      res.json({
        me: prof.rows[0],
        prefs,
        weekXp: week.rows[0]?.xp ?? 0,
        weekMinutes: week.rows[0]?.minutes ?? 0,
        friendsCount: Number(friendCount.rows[0]?.n || 0),
        pendingRequests: Number(pendingCount.rows[0]?.n || 0),
        weeklyRank: Number(rank.rows[0]?.r || 0) || null,
      });
    } catch (err) {
      res.status(502).json({ error: 'تعذر تحميل البيانات الاجتماعية.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Privacy controls -----------------------------------------------------
  router.patch('/api/social/privacy', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const body = (req.body || {}) as Partial<SocialPrefs>;
    const current = await getSocialPrefs(userId);
    const next = normalizePrefs({ ...current, ...body });
    await setSocialPrefs(userId, next);
    res.json({ ok: true, prefs: next });
  });

  // ---- Leaderboard ----------------------------------------------------------
  router.get('/api/social/leaderboard', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const period = PERIODS.has(String(req.query.period)) ? String(req.query.period) : 'weekly';
    const scope = req.query.scope === 'friends' ? 'friends' : 'global';
    const levelFilter = typeof req.query.level === 'string' && /^[A-C][12]$/.test(req.query.level) ? req.query.level : null;
    const limit = Math.min(50, Math.max(10, Number(req.query.limit) || 25));

    try {
      const since = periodSql(period);
      const params: unknown[] = [userId, limit];
      let friendJoin = '';
      let friendWhere = '';
      if (scope === 'friends') {
        friendJoin = `JOIN friendships f ON f.friend_id = up.user_id AND f.user_id = $1`;
        friendWhere = `OR up.user_id = $1`;
      }
      const levelWhere = levelFilter ? `AND up.german_level = $${params.length + 1}` : '';
      if (levelFilter) params.push(levelFilter);

      const sql = `
        WITH activity AS (
          SELECT user_id, COALESCE(SUM(xp),0)::int AS xp
          FROM daily_activity
          WHERE activity_date >= ${since}
          GROUP BY user_id
        ), scenario AS (
          SELECT user_id, COALESCE(SUM(points),0)::int AS pts
          FROM social_points_events
          WHERE occurred_at >= ${since}
          GROUP BY user_id
        ), scores AS (
          SELECT up.user_id, up.username, up.display_name, up.german_level, up.streak_current, up.updated_at,
                 COALESCE(a.xp,0) AS activity_points, COALESCE(s.pts,0) AS scenario_points,
                 COALESCE(a.xp,0) + COALESCE(s.pts,0) AS total_points
          FROM user_profiles up
          LEFT JOIN activity a ON a.user_id = up.user_id
          LEFT JOIN scenario s ON s.user_id = up.user_id
          ${friendJoin}
          WHERE (up.user_id = $1 ${friendWhere})
          ${levelWhere}
        ), ranked AS (
          SELECT *, DENSE_RANK() OVER (ORDER BY total_points DESC, username ASC) AS rank
          FROM scores
        )
        SELECT * FROM ranked ORDER BY rank ASC LIMIT $2`;
      const result = await query<LeaderboardRow & { rank: number }>(sql, params);
      const rows = result.rows;

      // Privacy filter: users who opted out never appear; the requester
      // always keeps their own entry so they can see their position.
      const optOut = await query<{ user_id: string }>(
        `SELECT user_id FROM social_prefs WHERE (prefs->>'leaderboardVisible') = 'false'`
      );
      const optOutSet = new Set(optOut.rows.map((r) => r.user_id));
      const entries = rows
        .filter((r) => r.user_id === userId || !optOutSet.has(r.user_id))
        .map((r) => ({
          rank: r.rank,
          userId: r.user_id === userId ? null : r.user_id, // never expose others' internal ids
          isMe: r.user_id === userId,
          username: r.username,
          displayName: r.display_name,
          avatarUrl: r.user_id === userId
            ? `/api/account/avatar?v=${Date.parse(String(r.updated_at || '')) || 0}`
            : `/api/social/avatar/${encodeURIComponent(r.username)}?v=${Date.parse(String(r.updated_at || '')) || 0}`,
          level: r.german_level,
          streak: r.streak_current,
          activityPoints: r.activity_points,
          scenarioPoints: r.scenario_points,
          points: r.total_points,
        }));

      const myRow = entries.find((e) => e.isMe) || null;
      res.json({
        period,
        scope,
        entries,
        me: myRow,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({ error: 'تعذر حساب لوحة الترتيب.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Friends list with public progress -----------------------------------
  router.get('/api/social/friends', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    try {
      // Self-heal any one-sided friendship rows or accepted friend_requests so
      // Main App and Live Community always see the exact same mutual friends list.
      await tryQuery(
        `INSERT INTO friendships (user_id, friend_id)
         SELECT requester_id, addressee_id FROM friend_requests
         WHERE status = 'accepted' AND (requester_id = $1 OR addressee_id = $1)
         ON CONFLICT DO NOTHING`,
        [userId]
      );
      await tryQuery(
        `INSERT INTO friendships (user_id, friend_id)
         SELECT addressee_id, requester_id FROM friend_requests
         WHERE status = 'accepted' AND (requester_id = $1 OR addressee_id = $1)
         ON CONFLICT DO NOTHING`,
        [userId]
      );
      await tryQuery(
        `INSERT INTO friendships (user_id, friend_id)
         SELECT friend_id, user_id FROM friendships WHERE friend_id = $1
         ON CONFLICT DO NOTHING`,
        [userId]
      );

      const friends = await query<{
        friend_id: string; username: string; display_name: string; german_level: string | null;
        country: string | null; streak_current: number; created_at: string; week_xp: number; updated_at: string;
      }>(
        `WITH week AS (
           SELECT user_id, COALESCE(SUM(xp),0)::int AS xp FROM daily_activity
           WHERE activity_date >= date_trunc('week', CURRENT_DATE) GROUP BY user_id
         )
         SELECT up.user_id AS friend_id, up.username, up.display_name, up.german_level, up.country,
                up.streak_current, fr.created_at, COALESCE(w.xp,0) AS week_xp, up.updated_at
         FROM friendships fr
         JOIN user_profiles up ON up.user_id = fr.friend_id
         LEFT JOIN week w ON w.user_id = up.user_id
         WHERE fr.user_id = $1
         ORDER BY COALESCE(w.xp,0) DESC, up.display_name ASC`,
        [userId]
      );
      const incoming = await query<{ id: number; requester_username: string; requester_display: string; created_at: string }>(
        `SELECT r.id, ru.username AS requester_username, ru.display_name AS requester_display, r.created_at
         FROM friend_requests r JOIN user_profiles ru ON ru.user_id = r.requester_id
         WHERE r.addressee_id = $1 AND r.status = 'pending' ORDER BY r.created_at DESC`,
        [userId]
      );
      const outgoing = await query<{ id: number; addressee_username: string; addressee_display: string; created_at: string }>(
        `SELECT r.id, au.username AS addressee_username, au.display_name AS addressee_display, r.created_at
         FROM friend_requests r JOIN user_profiles au ON au.user_id = r.addressee_id
         WHERE r.requester_id = $1 AND r.status = 'pending' ORDER BY r.created_at DESC`,
        [userId]
      );
      res.json({
        friends: friends.rows.map((f) => {
          const avatarV = Date.parse(String(f.updated_at || '')) || 0;
          return {
            userId: f.friend_id,
            username: f.username,
            displayName: f.display_name || f.username,
            avatarUrl: `/api/social/avatar/${encodeURIComponent(f.username)}?v=${avatarV}`,
            avatarV,
            level: f.german_level,
            country: f.country || '',
            streak: f.streak_current,
            weekXp: f.week_xp,
            liveNow: isUserLiveNow(f.friend_id),
            friendsSince: f.created_at,
          };
        }),
        incomingRequests: incoming.rows,
        outgoingRequests: outgoing.rows,
      });
    } catch (err) {
      res.status(502).json({ error: 'تعذر تحميل قائمة الأصدقاء.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Send a friend request (by public username) ---------------------------
  router.post('/api/social/friends/request', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const body = (req.body || {}) as { username?: string };
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'أدخل اسم مستخدم صالح.' });
      return;
    }
    try {
      const target = await getProfileByUsername(username);
      if (!target) {
        res.status(404).json({ error: 'لا يوجد متعلم بهذا الاسم على DeutschFlow.' });
        return;
      }
      if (target.user_id === userId) {
        res.status(400).json({ error: 'لا يمكنك إضافة نفسك كصديق.' });
        return;
      }
      const already = await query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM friendships WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)`,
        [userId, target.user_id]
      );
      if (Number(already.rows[0]?.n || 0) > 0) {
        res.status(409).json({ error: 'أنتما صديقان بالفعل.' });
        return;
      }
      const targetPrefs = await getSocialPrefs(target.user_id);
      if (!targetPrefs.friendRequestsEnabled) {
        res.status(403).json({ error: 'هذا المتعلم لا يستقبل طلبات صداقة حالياً.' });
        return;
      }
      const existing = await query<{ id: number; status: string; requester_id: string }>(
        `SELECT id, status, requester_id FROM friend_requests WHERE requester_id=$1 AND addressee_id=$2`,
        [userId, target.user_id]
      );
      if (existing.rows[0]?.status === 'pending') {
        res.status(409).json({ error: 'الطلب مُرسل بالفعل وبانتظار الرد.' });
        return;
      }
      // If the other side already requested, auto-accept (friendship is mutual)
      const reverse = await query<{ id: number }>(
        `SELECT id FROM friend_requests WHERE requester_id=$1 AND addressee_id=$2 AND status='pending'`,
        [target.user_id, userId]
      );
      if (reverse.rows[0]) {
        await query(`UPDATE friend_requests SET status='accepted', updated_at=now() WHERE id=$1`, [reverse.rows[0].id]);
        await query(
          `INSERT INTO friendships (user_id, friend_id) VALUES ($1,$2), ($2,$1) ON CONFLICT DO NOTHING`,
          [userId, target.user_id]
        );
        pushToUser(target.user_id, {
          title: 'DeutschFlow',
          message: 'تم قبول طلب الصداقة — أنتما صديقان الآن!',
          deepLink: '#social',
          kind: 'friend_request_accepted',
        });
        res.json({ ok: true, autoAccepted: true });
        return;
      }
      await query(
        `INSERT INTO friend_requests (requester_id, addressee_id, status)
         VALUES ($1, $2, 'pending')
         ON CONFLICT (requester_id, addressee_id) DO UPDATE SET status='pending', updated_at=now()`,
        [userId, target.user_id]
      );
      pushToUser(target.user_id, {
        title: 'DeutschFlow',
        message: 'لديك طلب صداقة جديد على DeutschFlow',
        deepLink: '#social',
        kind: 'friend_request',
      });
      res.json({ ok: true, pending: true });
    } catch (err) {
      res.status(502).json({ error: 'تعذر إرسال الطلب.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });
  // Cancel MY OWN outgoing pending friend request (§9 cancel invitation).
  router.delete('/api/social/friends/request/:id', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
      return;
    }
    try {
      const del = await query(
        `DELETE FROM friend_requests WHERE id = $1 AND requester_id = $2 AND status = 'pending' RETURNING id`,
        [id, userId]
      );
      res.json({ ok: true, cancelled: del.rows.length > 0 });
    } catch {
      res.status(502).json({ error: 'تعذر إلغاء الطلب.' });
    }
  });


  // ---- Respond to a request (accept / reject) -------------------------------
  router.post('/api/social/friends/respond', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const body = (req.body || {}) as { requestId?: number; action?: 'accept' | 'reject' };
    const requestId = Number(body.requestId || 0);
    const action = body.action === 'accept' ? 'accept' : body.action === 'reject' ? 'reject' : null;
    if (!requestId || !action) {
      res.status(400).json({ error: 'requestId و action (accept|reject) مطلوبان.' });
      return;
    }
    try {
      const row = await query<{ id: number; requester_id: string; addressee_id: string; status: string }>(
        `SELECT id, requester_id, addressee_id, status FROM friend_requests WHERE id=$1`,
        [requestId]
      );
      const r = row.rows[0];
      if (!r || r.addressee_id !== userId) {
        res.status(404).json({ error: 'لم يتم العثور على الطلب.' });
        return;
      }
      if (r.status !== 'pending') {
        res.status(409).json({ error: 'تم الرد على هذا الطلب مسبقاً.' });
        return;
      }
      if (action === 'accept') {
        await query(`UPDATE friend_requests SET status='accepted', updated_at=now() WHERE id=$1`, [requestId]);
        await query(
          `INSERT INTO friendships (user_id, friend_id) VALUES ($1,$2), ($2,$1) ON CONFLICT DO NOTHING`,
          [userId, r.requester_id]
        );
        pushToUser(r.requester_id, {
          title: 'DeutschFlow',
          message: 'تم قبول طلب الصداقة الخاص بك!',
          deepLink: '#social',
          kind: 'friend_request_accepted',
        });
        res.json({ ok: true, accepted: true });
      } else {
        await query(`UPDATE friend_requests SET status='rejected', updated_at=now() WHERE id=$1`, [requestId]);
        res.json({ ok: true, rejected: true });
      }
    } catch (err) {
      res.status(502).json({ error: 'تعذر تنفيذ العملية.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Remove a friend --------------------------------------------------------
  router.delete('/api/social/friends/:username', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const userId = req.userSession!.sub;
    const username = String(req.params.username || '').toLowerCase();
    try {
      const target = await getProfileByUsername(username);
      if (!target) {
        res.status(404).json({ error: 'المستخدم غير موجود.' });
        return;
      }
      await query(`DELETE FROM friendships WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)`, [
        userId,
        target.user_id,
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: 'تعذر حذف الصديق.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Public social profile (privacy-aware, no email) ------------------------
  router.get('/api/social/profile/:username', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const username = String(req.params.username || '').toLowerCase();
    try {
      const target = await getProfileByUsername(username);
      if (!target) {
        res.status(404).json({ error: 'المستخدم غير موجود.' });
        return;
      }
      const prefs = await getSocialPrefs(target.user_id);
      const week = await query<{ xp: number }>(
        `SELECT COALESCE(SUM(xp),0)::int AS xp FROM daily_activity
         WHERE user_id=$1 AND activity_date >= date_trunc('week', CURRENT_DATE)`,
        [target.user_id]
      );
      const viewerId = req.userSession!.sub;
      const friendship = await query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM friendships WHERE user_id=$1 AND friend_id=$2`,
        [viewerId, target.user_id]
      );
      res.json({
        profile: {
          username: target.username,
          displayName: prefs.showDisplayName ? target.display_name : target.username,
          avatarUrl: `/api/social/avatar/${encodeURIComponent(target.username)}`,
          level: prefs.showLevel ? target.german_level : null,
          streak: prefs.showStreak ? target.streak_current : null,
          weekXp: week.rows[0]?.xp ?? 0,
          friendsWithMe: Number(friendship.rows[0]?.n || 0) > 0,
        },
      });
    } catch (err) {
      res.status(502).json({ error: 'تعذر تحميل الملف.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // ---- Avatar proxy (public avatars for leaderboard entries) ------------------
  router.get('/api/social/avatar/:username', async (req, res) => {
    if (!dbConfigured(res)) return;
    const username = String(req.params.username || '').toLowerCase();
    try {
      const target = await getProfileByUsername(username);
      if (!target) {
        res.status(404).end();
        return;
      }
      const av = await query<{ avatar_mime: string | null; avatar_data: string | null }>(
        `SELECT avatar_mime, avatar_data FROM user_profiles WHERE user_id=$1`,
        [target.user_id]
      );
      const row = av.rows[0];
      if (!row?.avatar_data || !row.avatar_mime) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(row.avatar_data, 'base64');
      res.setHeader('Content-Type', row.avatar_mime);
      res.setHeader('Cache-Control', req.query.v ? 'public, max-age=3600' : 'no-cache');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  return router;
}

export function socialUserIdFrom(req: express.Request): string | null {
  try {
    const payload = verifyUserSession(extractSessionToken(req));
    return payload?.sub || null;
  } catch {
    return null;
  }
}
