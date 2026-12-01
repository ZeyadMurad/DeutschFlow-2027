// DeutschFlow Phase 3 — Web Push infrastructure (Brief §7).
//
// Honest capability model: server-delivered push requires VAPID keys. When
// VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are configured, subscriptions are
// stored and notifications can be delivered (e.g. friend requests). Without
// them the endpoints report `pushEnabled: false` and the UI falls back to
// local scheduled notifications — the push layer is never claimed to work.

import express from 'express';
import { authRateLimit, requireUserSession } from './webauthn.js';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';
import { getProfileByUsername } from './db/accountsRepo.js';
import type { RouterRequest } from './routerTypes.js';

interface SubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

type WebPushModule = typeof import('web-push');

let webPushCache: WebPushModule | null = null;
async function loadWebPush(): Promise<WebPushModule | null> {
  if (webPushCache) return webPushCache;
  try {
    webPushCache = (await import('web-push')) as WebPushModule;
    return webPushCache;
  } catch {
    return null;
  }
}

export function pushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim() &&
      process.env.VAPID_SUBJECT?.trim()
  );
}

async function sendToUser(userId: string, payload: Record<string, unknown>): Promise<number> {
  if (!pushConfigured() || !isDatabaseConfigured()) return 0;
  const wp = await loadWebPush();
  if (!wp) return 0;
  wp.setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    process.env.VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim()
  );
  const subs = await tryQuery<SubscriptionRow>(
    `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1`,
    [userId]
  );
  if (!subs?.rows?.length) return 0;
  let delivered = 0;
  for (const row of subs.rows) {
    try {
      await wp.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload)
      );
      delivered += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // Subscription expired — prune it (standard Web Push lifecycle)
        await tryQuery(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [row.endpoint]);
      }
    }
  }
  return delivered;
}

/** Fire-and-forget push used by other modules (e.g. social friend requests). */
export function pushToUser(userId: string, payload: Record<string, unknown>): void {
  void sendToUser(userId, payload).catch(() => undefined);
}

export function createPushRouter(): express.Router {
  const router = express.Router();

  // Public capability probe (no secrets returned)
  router.get('/api/push/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      pushEnabled: pushConfigured() && isDatabaseConfigured(),
      vapidPublicKey: pushConfigured() ? process.env.VAPID_PUBLIC_KEY!.trim() : null,
    });
  });

  // Save/replace the current browser subscription for this account
  router.post('/api/push/subscribe', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!pushConfigured() || !isDatabaseConfigured()) {
      res.status(503).json({ error: 'خدمة الإشعارات الفورية غير مُفعّلة على الخادم.', code: 'PUSH_NOT_CONFIGURED' });
      return;
    }
    const body = (req.body || {}) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const endpoint = String(body.endpoint || '').trim();
    const p256dh = String(body.keys?.p256dh || '').trim();
    const auth = String(body.keys?.auth || '').trim();
    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      res.status(400).json({ error: 'بيانات الاشتراك غير مكتملة.' });
      return;
    }
    try {
      await query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4`,
        [req.userSession!.sub, endpoint, p256dh, auth]
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: 'تعذر حفظ الاشتراك.', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  router.post('/api/push/unsubscribe', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    const body = (req.body || {}) as { endpoint?: string };
    const endpoint = String(body.endpoint || '').trim();
    if (!endpoint) {
      res.status(400).json({ error: 'endpoint مطلوب.' });
      return;
    }
    try {
      await query(`DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2`, [req.userSession!.sub, endpoint]);
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'تعذر إلغاء الاشتراك.' });
    }
  });

  // Internal helper route: notify a user about a social event (kept minimal).
  // Called by socialRoutes through pushToUser() — this route is only for tests.
  router.post('/api/push/test', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!pushConfigured() || !isDatabaseConfigured()) {
      res.status(503).json({ error: 'خدمة الإشعارات غير مُفعّلة.', code: 'PUSH_NOT_CONFIGURED' });
      return;
    }
    const body = (req.body || {}) as { title?: string; message?: string; username?: string };
    let targetId = req.userSession!.sub;
    if (body.username) {
      const t = await getProfileByUsername(body.username.toLowerCase());
      if (!t) {
        res.status(404).json({ error: 'المستخدم غير موجود.' });
        return;
      }
      targetId = t.user_id;
    }
    const delivered = await sendToUser(targetId, {
      title: String(body.title || 'DeutschFlow'),
      message: String(body.message || 'تذكير تعلم جديد!'),
      deepLink: '/home',
    });
    res.json({ ok: true, delivered });
  });

  return router;
}
