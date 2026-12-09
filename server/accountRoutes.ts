// DeutschFlow — account routes (Brief §4/§7/§8/§9/§10).
// Every user-owned route resolves the canonical user_id ONLY from the
// verified session token — never from request bodies.
import express from 'express';
import { authRateLimit, requireUserSession, extractSessionToken, verifyUserSession } from './webauthn.js';
import { databaseStatus, isDatabaseConfigured } from './db/pool.js';
import {
  deleteAccount,
  getAccountSummary,
  getAvatar,
  getProfile,
  getProfileByUsername,
  revokeAllUserSessions,
  revokeSession,
  setAvatar,
  touchLastActive,
  updateProfile,
  usernameAvailable,
} from './db/accountsRepo.js';
import { loadLearnerState, mergeLearnerStates, persistLearnerState, recordQualifyingActivity, type SyncExtras } from './db/learningRepo.js';
import { validateProfilePatch, GERMAN_LEVELS, COUNTRIES } from './profileValidation.js';
import { registerPasswordAuthRoutes } from './passwordAuth.js';
import { googleOAuthConfigured, handleGoogleStart, handleGoogleCallback } from './googleOAuth.js';
import { bootstrapDatabase } from './db/migrate.js';
import { refreshUserProfileInRooms } from './liveSignaling.js';
import type { LearnerProfileState } from '../src/types/media.js';

interface RouterRequest extends express.Request {
  userSession?: { sub: string; displayName: string; exp: number };
}

const MAX_AVATAR_BASE64 = 600_000; // ~450 KB decoded
const AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function dbConfigured(res: express.Response): boolean {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'قاعدة البيانات الدائمة غير مُفعّلة على هذا الخادم. أضف DATABASE_URL ثم أعد النشر.',
      code: 'DB_NOT_CONFIGURED',
    });
    return false;
  }
  return true;
}

export function createAccountRouter(): express.Router {
  const router = express.Router();

  // Username + password gateway (registration / sign-in / set) — complements
  // the passkey flow; see passwordAuth.ts for the scrypt implementation.
  registerPasswordAuthRoutes(router);

  // ----- capabilities (public; gates the UI) --------------------------------
  router.get('/api/account/capabilities', async (_req, res) => {
    let dbOk = false;
    let dbError: string | null = null;
    if (isDatabaseConfigured()) {
      const boot = await bootstrapDatabase();
      dbOk = boot.ok;
      dbError = boot.error || null;
    }
    res.json({
      database: {
        configured: isDatabaseConfigured(),
        healthy: dbOk,
        error: dbError,
        runtimeError: databaseStatus().lastError,
      },
      google: {
        enabled: googleOAuthConfigured(),
        redirectUri: `${String(_req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()}://${String(_req.headers.host || '')}/api/auth/google/callback`,
      },
      passkey: true,
      levels: GERMAN_LEVELS,
      countries: COUNTRIES,
    });
  });

  // ----- Google OAuth --------------------------------------------------------
  router.get('/api/auth/google/start', authRateLimit, (req, res) => {
    void handleGoogleStart(req, res);
  });
  router.get('/api/auth/google/callback', (req, res) => {
    void handleGoogleCallback(req, res);
  });

  // ----- username availability (public, no enumeration leak: silent 200s) ---
  router.get('/api/account/username-available', authRateLimit, async (req, res) => {
    if (!dbConfigured(res)) return;
    const u = String(req.query.u || '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(u)) {
      res.json({ available: false, valid: false });
      return;
    }
    try {
      res.json({ available: await usernameAvailable(u), valid: true });
    } catch {
      res.status(502).json({ error: 'تعذر الوصول لقاعدة البيانات.' });
    }
  });

  // ----- complete registration (onboarding wizard) --------------------------
  router.post('/api/account/register', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'يتطلب إنشاء الحساب جلسة دخول صالحة (بصمة أو Google).' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const validation = validateProfilePatch(body, { allowUsername: true });
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }
    if (!body.country || !body.german_level) {
      res.status(400).json({ error: 'يرجى اختيار الدولة والمستوى اللغوي لإكمال الحساب.' });
      return;
    }
    try {
      const username = validation.patch.username;
      if (!username) {
        res.status(400).json({ error: 'اسم المستخدم مطلوب.' });
        return;
      }
      const clash = await getProfileByUsername(username);
      if (clash && clash.user_id !== session.sub) {
        res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل. اختر اسماً آخر.' });
        return;
      }
      const updated = await updateProfile(session.sub, {
        username,
        display_name: validation.patch.display_name,
        country: validation.patch.country,
        german_level: validation.patch.german_level,
        profile_complete: true,
      });
      if (!updated) {
        res.status(404).json({ error: 'الحساب غير موجود.' });
        return;
      }
      res.json({ ok: true, profile: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('duplicate key')) {
        res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل. اختر اسماً آخر.' });
        return;
      }
      res.status(502).json({ error: 'تعذر إنشاء الحساب. أعد المحاولة.' });
    }
  });

  // ----- profile view / update ------------------------------------------------
  router.get('/api/account/me', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    try {
      const summary = await getAccountSummary(session.sub);
      if (!summary) {
        res.status(404).json({ error: 'الحساب غير موجود.' });
        return;
      }
      const learning = await loadLearnerState(session.sub);
      res.json({ ...summary, learning });
    } catch (err) {
      console.warn('[account] /me failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'تعذر تحميل بيانات الحساب.' });
    }
  });

  router.patch('/api/account/profile', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    // Idempotent no-op: a PATCH with no profile fields (e.g. an avatar-only
    // save from an older client) succeeds with the unchanged profile instead
    // of a confusing "no valid fields" error.
    const hasProfileFields = ['display_name', 'country', 'german_level'].some(
      (k) => body[k] !== undefined && body[k] !== null && body[k] !== ''
    );
    if (!hasProfileFields) {
      const current = await getProfile(session.sub);
      if (!current) {
        res.status(404).json({ error: 'الحساب غير موجود.' });
        return;
      }
      res.json({ ok: true, profile: current, noop: true });
      return;
    }
    const validation = validateProfilePatch(body, { allowUsername: false });
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }
    try {
      const updated = await updateProfile(session.sub, validation.patch);
      if (!updated) {
        res.status(404).json({ error: 'الحساب غير موجود.' });
        return;
      }
      refreshUserProfileInRooms(
        session.sub,
        updated.display_name,
        updated.username,
        Date.parse(String(updated.updated_at || '')) || Date.now()
      );
      res.json({ ok: true, profile: updated });
    } catch {
      res.status(502).json({ error: 'تعذر تحديث الملف الشخصي.' });
    }
  });

  // ----- avatar ----------------------------------------------------------------
  router.post('/api/account/avatar', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    const body = (req.body || {}) as { data?: string; mime?: string };
    const mime = String(body.mime || '').toLowerCase();
    const data = String(body.data || '');
    if (!AVATAR_MIMES.has(mime) || !data.startsWith('data:image/')) {
      res.status(400).json({ error: 'صيغة الصورة غير مدعومة (JPG أو PNG أو WEBP فقط).' });
      return;
    }
    const base64 = data.split(',')[1] || '';
    if (!base64 || base64.length > MAX_AVATAR_BASE64) {
      res.status(400).json({ error: 'حجم الصورة كبير جداً (الحد الأقصى ≈ 450 كيلوبايت).' });
      return;
    }
    try {
      await setAvatar(session.sub, mime, base64);
      const avatarV = Date.now();
      const profile = await getProfile(session.sub).catch(() => null);
      refreshUserProfileInRooms(session.sub, profile?.display_name, profile?.username, avatarV);
      res.json({ ok: true, avatarV });
    } catch {
      res.status(502).json({ error: 'تعذر حفظ الصورة.' });
    }
  });

  router.get('/api/account/avatar/:userId', async (req, res) => {
    try {
      const avatar = await getAvatar(String(req.params.userId || ''));
      if (!avatar) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', avatar.mime);
      res.setHeader('Cache-Control', req.query.v ? 'private, max-age=3600' : 'no-cache');
      res.end(Buffer.from(avatar.data, 'base64'));
    } catch {
      res.status(404).end();
    }
  });

  // ----- learning data sync (canonical, cross-device) --------------------------
  router.post('/api/account/learning/sync', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    const body = (req.body || {}) as {
      state?: Record<string, unknown>;
      qualifyingActivity?: { minutes?: number; xp?: number };
      extras?: SyncExtras;
    };
    const clientState = body.state as LearnerProfileState | undefined;
    if (!clientState || typeof clientState !== 'object' || !clientState.profileId) {
      res.status(400).json({ error: 'بيانات حالة التعلم مفقودة أو غير مكتملة.' });
      return;
    }
    try {
      const server = await loadLearnerState(session.sub);
      const merged = mergeLearnerStates(server.state, clientState as LearnerProfileState);
      const persisted = await persistLearnerState(session.sub, merged, body.extras || {});
      let activity: { streakCurrent: number; streakBest: number } | null = null;
      if (body.qualifyingActivity && (body.qualifyingActivity.minutes || body.qualifyingActivity.xp)) {
        activity = await recordQualifyingActivity(session.sub, body.qualifyingActivity);
        await touchLastActive(session.sub, new Date().toISOString().slice(0, 10));
      }
      res.json({ ok: true, state: merged, persisted, activity, streakReset: server.streakReset });
    } catch (err) {
      console.warn('[account] sync failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'تعذر حفظ بيانات التعلم. ستحتفظ بها محلياً على جهازك.' });
    }
  });

  router.get('/api/account/learning/state', requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    try {
      const server = await loadLearnerState(session.sub);
      res.json({
        ok: true,
        state: server.state,
        streakReset: server.streakReset,
        lastActiveDate: server.lastActiveDate,
        appData: server.appData,
        // Favorites come back on every device — the library is rebuilt from
        // the account (owner requirement: nothing lost on device change).
        favorites: server.favorites,
      });
    } catch (err) {
      console.warn('[account] state failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'تعذر تحميل بيانات التعلم من الخادم.' });
    }
  });

  // ----- logout with server-side revocation -------------------------------------
  router.post('/api/account/logout', async (req, res) => {
    const token = extractSessionToken(req);
    if (token && verifyUserSession(token) && isDatabaseConfigured()) {
      await revokeSession(token).catch(() => {});
    }
    res.json({ ok: true });
  });

  // ----- permanent account deletion (§10) ---------------------------------------
  router.post('/api/account/delete', authRateLimit, requireUserSession, async (req: RouterRequest, res) => {
    if (!dbConfigured(res)) return;
    const session = req.userSession;
    if (!session) {
      res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
      return;
    }
    const body = (req.body || {}) as { confirm?: string; username?: string };
    if (body.confirm !== 'DELETE') {
      res.status(400).json({ error: 'يرجى تأكيد الحذف بكتابة DELETE حرفياً.' });
      return;
    }
    try {
      const profile = await getProfile(session.sub);
      if (body.username && profile && body.username.toLowerCase() !== profile.username) {
        res.status(400).json({ error: 'اسم المستخدم المُدخل لا يطابق حسابك.' });
        return;
      }
      await revokeAllUserSessions(session.sub);
      await deleteAccount(session.sub);
      res.json({
        ok: true,
        note: 'تم حذف الحساب وجميع بياناته نهائياً. تُستبعد النسخ الاحتياطية للخادم وفق سياسة الاحتفاظ الخاصة بمزود الاستضافة (حتى 30 يوماً).',
      });
    } catch (err) {
      console.warn('[account] delete failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'تعذر حذف الحساب. أعد المحاولة.' });
    }
  });

  return router;
}
