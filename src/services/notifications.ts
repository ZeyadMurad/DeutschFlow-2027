// DeutschFlow Phase 3 — PWA notification engine (client side).
//
// Capability model (Brief §7, honest by design):
// - Local scheduled reminders: computed from real learning data (due SM-2
//   reviews, goals, streaks) and delivered through the service worker or the
//   Notification API when the tab/app is alive. Works everywhere.
// - Server push: available only when VAPID keys are configured server-side;
//   the subscription endpoints report capability and the UI adapts.
// - Permission is NEVER requested on page load (§7.2): the settings panel
//   explains the value first, then triggers the browser prompt.

import { updateLearnerProfilePreferences } from './api';
import { fetchPushCapabilities, subscribePush, unsubscribePush } from './phase3Api';
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from '../types/media';

const PREFS_CACHE_KEY = 'df_notification_prefs_v1';
const FIRED_LOG_KEY = 'df_notification_fired_v1';
const PUSH_ENABLED_KEY = 'df_push_enabled_v1';

function swRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker
    .getRegistration()
    .then((reg) => reg || null)
    .catch(() => null);
}

// ---------------------------------------------------------------------------
// Capability probes
// ---------------------------------------------------------------------------

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function currentPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function serviceWorkerAvailable(): Promise<boolean> {
  return (await swRegistration()) !== null;
}

export async function pushServerEnabled(): Promise<boolean> {
  try {
    const cap = await fetchPushCapabilities();
    return cap.pushEnabled;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Preferences (cached locally, synced with the learner profile server-side)
// ---------------------------------------------------------------------------

export function loadCachedPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_CACHE_KEY);
    if (raw) {
      return { ...DEFAULT_NOTIFICATION_PREFS, ...(JSON.parse(raw) as Partial<NotificationPrefs>) };
    }
  } catch {
    /* fall through to defaults */
  }
  return { ...DEFAULT_NOTIFICATION_PREFS };
}

export function cachePrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_CACHE_KEY, JSON.stringify(prefs));
  } catch {
    /* non-fatal */
  }
}

/** Persist prefs to the learner profile (authoritative) + local cache. */
export async function persistPrefs(prefs: NotificationPrefs): Promise<NotificationPrefs> {
  cachePrefs(prefs);
  try {
    const res = await updateLearnerProfilePreferences({ notificationPrefs: prefs });
    if (res.profile?.notificationPrefs) {
      cachePrefs(res.profile.notificationPrefs);
      return res.profile.notificationPrefs;
    }
  } catch {
    /* offline — cached prefs remain authoritative locally */
  }
  return prefs;
}

/** Ask the browser for permission — ONLY from a user gesture (settings panel). */
export async function requestPermissionFromUserGesture(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

// ---------------------------------------------------------------------------
// Local reminder scheduling
// ---------------------------------------------------------------------------

interface FiredLog {
  // key = `${reminderTime}|${dateKey}|${kind}` → true
  [key: string]: boolean;
}

function loadFiredLog(): FiredLog {
  try {
    const raw = localStorage.getItem(FIRED_LOG_KEY);
    if (raw) return JSON.parse(raw) as FiredLog;
  } catch {
    /* fresh log */
  }
  return {};
}

function pruneFiredLog(log: FiredLog): FiredLog {
  // Keep only the last two days of keys so the log cannot grow unbounded.
  const keep: FiredLog = {};
  const today = new Date().toISOString().slice(0, 10);
  for (const [k, v] of Object.entries(log)) {
    if (k.includes(today) || k.includes(dateKeyOffset(-1))) keep[k] = v;
  }
  return keep;
}

function dateKeyOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Fire a reminder now through the best available channel.
 * Returns false when no delivery channel is available or it was a duplicate.
 */
export async function showReminderNotification(params: {
  title: string;
  message: string;
  tag: string;
  deepLink?: string;
}): Promise<boolean> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return false;
  const payload = {
    title: params.title,
    message: params.message,
    tag: params.tag,
    deepLink: params.deepLink || '/#home',
    kind: 'reminder',
  };
  // Preferred channel: service worker (works while the app is closed-ish,
  // supports click deep links through our handler in sw-notifications.js).
  const reg = await swRegistration();
  if (reg?.active) {
    reg.active.postMessage({ kind: 'df-show-notification', payload });
    return true;
  }
  try {
    const n = new Notification(payload.title, {
      body: payload.message,
      tag: payload.tag,
      data: { deepLink: payload.deepLink },
      icon: '/pwa-192x192.png',
    });
    n.onclick = () => {
      window.focus();
      if (payload.deepLink) window.location.hash = payload.deepLink.replace(/^.*#/, '#');
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export interface ReminderContext {
  dueReviews: number;
  dailyGoalMinutes: number;
  completedMinutesToday: number;
  goalDone: boolean;
  activeToday: boolean;
  streak: number;
  weeklyXp: number;
}

function isQuietHours(prefs: NotificationPrefs, now: Date): boolean {
  const qh = prefs.quietHours;
  if (!qh) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const [fromH, fromM] = qh.from.split(':').map(Number);
  const [toH, toM] = qh.to.split(':').map(Number);
  const from = fromH * 60 + fromM;
  const to = toH * 60 + toM;
  if (from === to) return false;
  if (from < to) return minutes >= from && minutes < to;
  // Overnight quiet window (e.g. 22:00 → 07:00)
  return minutes >= from || minutes < to;
}

/**
 * Evaluate the local reminder plan. Called by the scheduler every minute.
 * Returns the reminder that fired, if any (dedup guarantees at most one per
 * time-slot per day per kind).
 */
export async function evaluateReminders(params: {
  prefs: NotificationPrefs;
  timezone: string;
  context: ReminderContext;
}): Promise<{ fired: boolean; kind?: string; message?: string }> {
  const prefs = params.prefs;
  if (!prefs.enabled || Notification.permission !== 'granted') return { fired: false };

  const now = new Date();
  if (isQuietHours(prefs, now)) return { fired: false };
  if (!prefs.studyDays.includes(now.getDay())) return { fired: false };

  const dateKey = now.toISOString().slice(0, 10);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const log = pruneFiredLog(loadFiredLog());

  const dueReviews = params.context.dueReviews;
  const goalDone = params.context.dailyGoalMinutes > 0 && params.context.completedMinutesToday >= params.context.dailyGoalMinutes;

  // Choose the highest-priority reminder that matches this minute.
  const candidates: Array<{ kind: string; message: string; title: string }> = [];
  for (const time of prefs.reminderTimes) {
    if (time !== hhmm) continue;
    const slotKey = `${time}|${dateKey}|`;
    if (prefs.categories.vocabReviews && dueReviews > 0 && !log[`${slotKey}reviews`]) {
      candidates.push({
        kind: 'reviews',
        title: 'مراجعة مفردات مستحقة',
        message: `لديك ${dueReviews} كلمة مستحقة للمراجعة الآن — دقيقتان تكفيان للحفاظ على تقدمك!`,
      });
    } else if (prefs.categories.learningReminders && !goalDone && !log[`${slotKey}learning`]) {
      candidates.push({
        kind: 'learning',
        title: 'وقت الألمانية!',
        message: `هدفك اليوم ${params.context.dailyGoalMinutes} دقيقة. سلسلتك ${params.context.streak} يوم — حافظ عليها 🔥`,
      });
    }
  }

  if (candidates.length === 0) return { fired: false };
  const chosen = candidates[0];
  const ok = await showReminderNotification({
    title: chosen.title,
    message: chosen.message,
    tag: `df-${chosen.kind}-${dateKey}-${hhmm}`,
  });
  if (ok) {
    log[`${hhmm}|${dateKey}|${chosen.kind}`] = true;
    try {
      localStorage.setItem(FIRED_LOG_KEY, JSON.stringify(log));
    } catch {
      /* non-fatal */
    }
    return { fired: true, kind: chosen.kind, message: chosen.message };
  }
  return { fired: false };
}

/**
 * Entry-time notification: the moment the app opens, tell the learner what
 * matters NOW (due reviews / streak at risk / goal still open in the
 * evening). Deduped per day+kind so re-entering the app never spams.
 * Quiet hours are respected; studyDays intentionally not required — the
 * learner is already inside the app.
 */
export async function evaluateEntryReminder(params: {
  prefs: NotificationPrefs;
  timezone: string;
  context: ReminderContext;
}): Promise<{ fired: boolean; kind?: string }> {
  const prefs = params.prefs;
  if (!prefs.enabled || Notification.permission !== 'granted') return { fired: false };
  if (!prefs.categories.vocabReviews && !prefs.categories.learningReminders && !prefs.categories.progress) {
    return { fired: false };
  }
  const now = new Date();
  if (isQuietHours(prefs, now)) return { fired: false };

  const dateKey = now.toISOString().slice(0, 10);
  const log = pruneFiredLog(loadFiredLog());
  const ctx = params.context;
  const hour = now.getHours();

  let kind = '';
  let title = '';
  let message = '';
  if (prefs.categories.vocabReviews && ctx.dueReviews > 0 && !log[`entry|${dateKey}|reviews`]) {
    kind = 'reviews';
    title = `لديك ${ctx.dueReviews} مراجعة مستحقة`;
    message = 'ابدأ بها الآن — دقيقتان تكفيان لتثبيت الكلمات قبل أن تتراكم.';
  } else if (prefs.categories.learningReminders && ctx.streak > 0 && !ctx.activeToday && hour >= 17 && !log[`entry|${dateKey}|streak`]) {
    kind = 'streak';
    title = `سلسلتك ${ctx.streak} يوم في خطر 🔥`;
    message = `لم تمارس اليوم — ${Math.max(5, (ctx.dailyGoalMinutes || 15) - ctx.completedMinutesToday)} دقائق فقط تحفظ سلسلتك.`;
  } else if (prefs.categories.progress && ctx.goalDone && !log[`entry|${dateKey}|congrats`]) {
    kind = 'congrats';
    title = 'هدف اليوم مكتمل 🎉';
    message = `أنجزت ${ctx.completedMinutesToday} دقيقة اليوم. أكمل بمراجعة سريعة أو محادثة لتثبيت المكسب.`;
  }
  if (!kind) return { fired: false };

  const ok = await showReminderNotification({ title, message, tag: `df-entry-${kind}-${dateKey}` });
  if (ok) {
    log[`entry|${dateKey}|${kind}`] = true;
    try {
      localStorage.setItem(FIRED_LOG_KEY, JSON.stringify(log));
    } catch {
      /* non-fatal */
    }
  }
  return { fired: ok, kind };
}

// ---------------------------------------------------------------------------
// Web Push subscription management (only when server push is enabled)
// ---------------------------------------------------------------------------

export async function enablePushSubscription(): Promise<{ ok: boolean; reason?: string }> {
  if (!notificationsSupported()) return { ok: false, reason: 'unsupported' };
  if (Notification.permission !== 'granted') return { ok: false, reason: 'permission' };
  const reg = await swRegistration();
  if (!reg) return { ok: false, reason: 'no_service_worker' };

  const cap = await fetchPushCapabilities();
  if (!cap.pushEnabled || !cap.vapidPublicKey) {
    return { ok: false, reason: 'server_not_configured' };
  }
  try {
    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cap.vapidPublicKey).buffer as ArrayBuffer,
      }));
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, reason: 'invalid_subscription' };
    }
    await subscribePush({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
    localStorage.setItem(PUSH_ENABLED_KEY, '1');
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message.slice(0, 120) : 'subscribe_failed' };
  }
}

export async function disablePushSubscription(): Promise<void> {
  try {
    const reg = await swRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await unsubscribePush(sub.endpoint).catch(() => undefined);
      await sub.unsubscribe();
    }
    localStorage.removeItem(PUSH_ENABLED_KEY);
  } catch {
    /* best effort */
  }
}

export function pushLocallyEnabled(): boolean {
  try {
    return localStorage.getItem(PUSH_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}
