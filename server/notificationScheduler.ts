// DeutschFlow Phase 3.1 — Server-side notification scheduler (Brief §7).
//
// Delivers Web Push reminders computed from REAL learning data for learners
// who opted in (notificationPrefs.enabled + a push subscription). Honest by
// design: nothing is sent to users without stored prefs + subscription, and
// every send is deduped per (user, day, kind) in notification_sent_log.
//
// Reminder selection mirrors the client engine (src/services/notifications.ts):
//   1. vocabReviews      — due SM-2 reviews exist right now
//   2. learningReminders — daily goal not yet done (streak-aware wording)
//   3. progress          — daily goal completed (congrats, once per day)
//   4. scenarios         — level-matched speaking practice suggestion
//   5. social            — delivered event-driven via pushToUser elsewhere
// Quiet hours, study days and reminder times are honored in the learner's
// own timezone. A 2-minute fire window + the dedup log make missed/looped
// ticks safe (no double sends, no reminders at 3 AM).

import express from 'express';
import { isDatabaseConfigured, query, tryQuery } from './db/pool.js';
import { loadLearnerState } from './db/learningRepo.js';
import { pushConfigured, pushToUser } from './pushRoutes.js';
import { requireUserSession } from './webauthn.js';
import type { RouterRequest } from './routerTypes.js';
import type { NotificationPrefs } from '../src/types/media.js';
import { phraseOfDay } from './dailyPhrases.js';
import { runContentSweep } from './contentWatch.js';

// ---------------------------------------------------------------------------
// Schema safety: sent-log table for dedup (idempotent, also added to schema.sql)
// ---------------------------------------------------------------------------

let sentLogReady = false;
async function ensureSentLog(): Promise<boolean> {
  if (sentLogReady) return true;
  try {
    await query(`CREATE TABLE IF NOT EXISTS notification_sent_log (
      user_id  uuid NOT NULL,
      day_key  text NOT NULL,
      kind     text NOT NULL,
      sent_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, day_key, kind)
    )`);
    await query(`ALTER TABLE notification_sent_log ENABLE ROW LEVEL SECURITY`).catch(() => undefined);
    sentLogReady = true;
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Timezone-aware local time
// ---------------------------------------------------------------------------

export interface LocalNow {
  hhmm: string;
  minutesOfDay: number;
  /** 0 = Sunday … 6 = Saturday (same convention as prefs.studyDays) */
  dayIdx: number;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localNowInTz(timezone: string | undefined | null): LocalNow {
  const tz = timezone && timezone.length <= 64 ? timezone : 'UTC';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(new Date());
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(new Date());
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const hour = Number(get('hour')) || 0;
  const minute = Number(get('minute')) || 0;
  return {
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesOfDay: hour * 60 + minute,
    dayIdx: WEEKDAY_INDEX[get('weekday')] ?? new Date().getDay(),
  };
}

function isQuietHours(prefs: NotificationPrefs, now: LocalNow): boolean {
  const qh = prefs.quietHours;
  if (!qh || !qh.from || !qh.to) return false;
  const [fh, fm] = String(qh.from).split(':').map(Number);
  const [th, tm] = String(qh.to).split(':').map(Number);
  const from = (fh || 0) * 60 + (fm || 0);
  const to = (th || 0) * 60 + (tm || 0);
  if (from === to) return false;
  if (from < to) return now.minutesOfDay >= from && now.minutesOfDay < to;
  return now.minutesOfDay >= from || now.minutesOfDay < to; // overnight window
}

// ---------------------------------------------------------------------------
// Real learning context + reminder plan
// ---------------------------------------------------------------------------

export interface ReminderContext {
  dueReviews: number;
  dailyGoalMinutes: number;
  completedMinutesToday: number;
  goalDone: boolean;
  streak: number;
  weeklyXp: number;
  cefrLevel: string;
  activeToday: boolean;
}

export interface ReminderPlan {
  kind: string;
  category: keyof NotificationPrefs['categories'];
  title: string;
  message: string;
  tag: string;
}

function computeContext(state: NonNullable<Awaited<ReturnType<typeof loadLearnerState>>['state']>): ReminderContext {
  const dueReviews = (state.vocabulary || []).filter((v) => {
    if (!v.nextReviewAt) return false;
    try {
      return new Date(v.nextReviewAt).getTime() <= Date.now();
    } catch {
      return false;
    }
  }).length;
  const todayKey = new Date().toISOString().slice(0, 10);
  const completedMinutesToday = Math.round(
    (state.activityEvents || [])
      .filter((ev) => ev.dateKey === todayKey)
      .reduce((sum, ev) => sum + (ev.durationSeconds || 0), 0) / 60
  );
  const weeklyXp = (state.xpTransactions || [])
    .filter((tx) => {
      try {
        return Date.now() - new Date(tx.createdAt).getTime() < 7 * 86_400_000;
      } catch {
        return false;
      }
    })
    .reduce((sum, tx) => sum + tx.amount, 0);
  return {
    dueReviews,
    dailyGoalMinutes: state.dailyGoalMinutes || 0,
    completedMinutesToday,
    goalDone: (state.dailyGoalMinutes || 0) > 0 && completedMinutesToday >= state.dailyGoalMinutes,
    streak: state.streak?.currentStreak || 0,
    weeklyXp,
    cefrLevel: state.cefrLevel || 'A1',
    activeToday: completedMinutesToday > 0,
  };
}

const SCENARIO_SUGGESTIONS: Record<string, string> = {
  A1: 'محادثة قصيرة: التعريف بنفسك في مقهى',
  A2: 'محادثة: السؤال عن الطريق في المدينة',
  B1: 'محادثة: حجز موعد عند الطبيب',
  B2: 'مناقشة: إبداء الرأي في خبر اقتصادي',
  C1: 'نقاش متقدم: إقناع زميل بخطة عمل',
  C2: 'نقاش احترافي: تقديم عرض وتلقي اعتراضات',
};

/** Pick the highest-priority reminder for this local minute (or null). */
export function pickReminder(prefs: NotificationPrefs, ctx: ReminderContext, now: LocalNow): ReminderPlan | null {
  if (!prefs.enabled) return null;
  if (isQuietHours(prefs, now)) return null;
  if (Array.isArray(prefs.studyDays) && prefs.studyDays.length > 0 && !prefs.studyDays.includes(now.dayIdx)) return null;

  // Catch-up window per configured slot: 2 hours. The per-(user, day, kind)
  // dedup keeps every kind to a single send, so a Render restart, a missed
  // tick or a slow minute can no longer silently swallow the day's reminder
  // (owner requirement: reminders must actually arrive).
  const slotDue = (Array.isArray(prefs.reminderTimes) ? prefs.reminderTimes : []).some((t) => {
    const [h, m] = String(t).split(':').map(Number);
    const slot = (h || 0) * 60 + (m || 0);
    return now.minutesOfDay >= slot && now.minutesOfDay - slot < 120;
  });
  if (!slotDue) return null;

  const dateKey = new Date().toISOString().slice(0, 10);
  if (prefs.categories.vocabReviews && ctx.dueReviews > 0) {
    return {
      kind: 'reviews',
      category: 'vocabReviews',
      title: 'مراجعة مفردات مستحقة',
      message: `لديك ${ctx.dueReviews} كلمة وصل موعد مراجعتها الآن — جلسة قصيرة تحفظ تقدمك!`,
      tag: `df-reviews-${dateKey}`,
    };
  }
  if (prefs.categories.learningReminders && !ctx.goalDone) {
    return ctx.activeToday
      ? {
          kind: 'learning',
          category: 'learningReminders',
          title: 'أكمل هدف اليوم',
          message: `بقيت ${Math.max(1, (ctx.dailyGoalMinutes || 0) - ctx.completedMinutesToday)} دقيقة لهدفك اليوم — سلسلتك ${ctx.streak} يوم 🔥`,
          tag: `df-learning-${dateKey}`,
        }
      : {
          kind: 'learning',
          category: 'learningReminders',
          title: 'وقت الألمانية!',
          message: `هدفك اليوم ${ctx.dailyGoalMinutes} دقيقة ولم تبدأ بعد — سلسلتك ${ctx.streak} يوم تنتظرك 🔥`,
          tag: `df-learning-${dateKey}`,
        };
  }
  if (prefs.categories.progress && ctx.goalDone) {
    return {
      kind: 'progress',
      category: 'progress',
      title: 'هدف اليوم مكتمل 🎉',
      message: `أنجزت ${ctx.completedMinutesToday} دقيقة اليوم و${ctx.weeklyXp} XP هذا الأسبوع — ممتاز!`,
      tag: `df-progress-${dateKey}`,
    };
  }
  if (prefs.categories.scenarios) {
    return {
      kind: 'scenarios',
      category: 'scenarios',
      title: 'تدريب محادثة بمستواك',
      message: `اقتراح لمستوى ${ctx.cefrLevel}: ${SCENARIO_SUGGESTIONS[ctx.cefrLevel] || 'محادثة واقعية قصيرة'} — جرب قسم المحادثات.`,
      tag: `df-scenarios-${dateKey}`,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Send with per-(user, day, kind) dedup
// ---------------------------------------------------------------------------

async function sendWithDedup(userId: string, plan: ReminderPlan): Promise<boolean> {
  const dateKey = new Date().toISOString().slice(0, 10);
  const ins = await tryQuery(
    `INSERT INTO notification_sent_log (user_id, day_key, kind) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, day_key, kind) DO NOTHING`,
    [userId, dateKey, plan.kind]
  );
  if (!ins || ins.rowCount !== 1) return false; // already sent today (or log failure → skip, never double-send)
  pushToUser(userId, {
    title: plan.title,
    message: plan.message,
    tag: plan.tag,
    kind: plan.kind,
    deepLink: '/#home',
  });
  return true;
}

// ---------------------------------------------------------------------------
// Scheduler loop + diagnostic router
// ---------------------------------------------------------------------------

const TICK_MS = 60_000;
const CONTENT_SWEEP_INTERVAL_MS = 45 * 60 * 1000;
let schedulerTimer: NodeJS.Timeout | null = null;
let schedulerRunning = false;
let lastContentSweep = 0;

/** العبارة اليومية fires within a catch-up window after the EARLIEST slot. */
function phraseSlotDue(prefs: NotificationPrefs, now: LocalNow): boolean {
  const times = (Array.isArray(prefs.reminderTimes) ? prefs.reminderTimes : [])
    .map((t) => {
      const [h, m] = String(t).split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    })
    .sort((a, b) => a - b);
  if (times.length === 0) return false;
  const first = times[0];
  return now.minutesOfDay >= first && now.minutesOfDay - first < 120;
}

export function startNotificationScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runSchedulerTick();
  }, TICK_MS);
  schedulerTimer.unref();
  // First tick after a short delay so boot-time DB readiness is not raced
  setTimeout(() => void runSchedulerTick(), 25_000).unref();
}

export async function runSchedulerTick(): Promise<{ scanned: number; sent: number }> {
  if (schedulerRunning) return { scanned: 0, sent: 0 };
  if (!pushConfigured() || !isDatabaseConfigured()) return { scanned: 0, sent: 0 };
  if (!(await ensureSentLog())) return { scanned: 0, sent: 0 };
  schedulerRunning = true;
  let scanned = 0;
  let sent = 0;
  try {
    // Content watch (news/podcast «خبر جديد») — throttled to its own cadence
    if (Date.now() - lastContentSweep > CONTENT_SWEEP_INTERVAL_MS) {
      lastContentSweep = Date.now();
      void runContentSweep().catch(() => undefined);
    }
    const subs = await tryQuery<{ user_id: string }>(`SELECT DISTINCT user_id FROM push_subscriptions LIMIT 500`);
    const users = subs?.rows || [];
    for (const row of users) {
      try {
        const computed = await computePlanForUser(row.user_id);
        scanned += 1;
        if (computed?.plan) {
          // Owner requirement: at most ONE reminder push per learner per day
          // (any kind) — the 2-hour catch-up window must never cascade into
          // multiple reminders as the learning context changes.
          const dayKey = new Date().toISOString().slice(0, 10);
          const sentToday = await tryQuery<{ kind: string }>(
            `SELECT kind FROM notification_sent_log WHERE user_id = $1 AND day_key = $2`,
            [row.user_id, dayKey]
          );
          const reminderAlreadySent = (sentToday?.rows || []).some(
            (r) => r.kind !== 'phrase' && !r.kind.startsWith('content:')
          );
          if (!reminderAlreadySent && (await sendWithDedup(row.user_id, computed.plan))) sent += 1;
        }
        // العبارة اليومية في الحياة الألمانية — independent of the reminder
        // plan, once per day at the earliest slot, quiet hours respected.
        const prefs = computed?.prefs;
        const now = computed?.localNow;
        if (prefs?.enabled && prefs.categories?.dailyPhrase && now && !isQuietHours(prefs, now) && phraseSlotDue(prefs, now)) {
          const phrase = phraseOfDay();
          const dayKey = new Date().toISOString().slice(0, 10);
          if (
            await sendWithDedup(row.user_id, {
              kind: 'phrase',
              category: 'learningReminders',
              title: 'عبارة اليوم في الحياة الألمانية 💬',
              message: `${phrase.de}\n${phrase.ar} — ${phrase.hint}`,
              tag: `df-phrase-${dayKey}`,
            })
          ) {
            sent += 1;
          }
        }
      } catch {
        // One broken learner must never block the rest of the sweep
      }
    }
  } finally {
    schedulerRunning = false;
  }
  if (sent > 0) console.log(`[notifications] scheduler tick: scanned=${scanned} sent=${sent}`);
  return { scanned, sent };
}

/** Compute the full reminder decision for one learner (no side effects). */
export async function computePlanForUser(userId: string): Promise<{
  ctx: ReminderContext | null;
  plan: ReminderPlan | null;
  reason: string;
  localNow: LocalNow | null;
  prefs: NotificationPrefs | null;
} | null> {
  const { state } = await loadLearnerState(userId);
  if (!state) return { ctx: null, plan: null, reason: 'no_state', localNow: null, prefs: null };
  const prefs = (state as { notificationPrefs?: NotificationPrefs }).notificationPrefs || null;
  if (!prefs || !prefs.enabled) return { ctx: null, plan: null, reason: 'prefs_disabled', localNow: null, prefs: null };
  const now = localNowInTz(state.timezone);
  const ctx = computeContext(state);
  const plan = pickReminder(prefs, ctx, now);
  let reason = 'scheduled';
  if (!plan) {
    if (isQuietHours(prefs, now)) reason = 'quiet_hours';
    else if (Array.isArray(prefs.studyDays) && prefs.studyDays.length > 0 && !prefs.studyDays.includes(now.dayIdx)) reason = 'not_a_study_day';
    else reason = 'no_slot_now';
  }
  return { ctx, plan, reason, localNow: now, prefs };
}

export function createNotificationSchedulerRouter(): express.Router {
  const router = express.Router();

  // Diagnostic: what would (or did) the scheduler send this learner now?
  // Authenticated + no secrets; used by the settings panel "test" flow and ops.
  router.get('/api/notifications/plan', requireUserSession, async (req: RouterRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!pushConfigured() || !isDatabaseConfigured()) {
      res.json({ pushEnabled: false, reason: 'server_not_configured' });
      return;
    }
    if (!(await ensureSentLog())) {
      res.json({ pushEnabled: true, reason: 'sent_log_unavailable' });
      return;
    }
    try {
      const result = await computePlanForUser(req.userSession!.sub);
      const dateKey = new Date().toISOString().slice(0, 10);
      const alreadySent = result?.plan
        ? (
            await tryQuery(
              `SELECT 1 FROM notification_sent_log WHERE user_id = $1 AND day_key = $2 AND kind = $3`,
              [req.userSession!.sub, dateKey, result.plan.kind]
            )
          )?.rows?.length === 1
        : false;
      res.json({
        pushEnabled: true,
        localNow: result?.localNow || null,
        context: result?.ctx || null,
        plan: result?.plan || null,
        reason: result?.reason || null,
        alreadySentToday: alreadySent,
      });
    } catch (err) {
      res.status(502).json({ pushEnabled: true, reason: 'plan_failed', detail: err instanceof Error ? err.message.slice(0, 140) : undefined });
    }
  });

  // Manual "send me a test push now" (bypasses schedule, keeps dedup by kind=test+minute)
  router.post('/api/notifications/test', requireUserSession, async (req: RouterRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!pushConfigured() || !isDatabaseConfigured()) {
      res.status(503).json({ error: 'خدمة الإشعارات غير مُفعّلة على الخادم.', code: 'PUSH_NOT_CONFIGURED' });
      return;
    }
    const dateKey = new Date().toISOString().slice(0, 10);
    const stamp = new Date().toISOString().slice(11, 16);
    pushToUser(req.userSession!.sub, {
      title: 'اختبار إشعارات DeutschFlow',
      message: 'إشعار تجريبي — يعمل بنجاح! ستصلك تذكيرات مراجعتك في وقتك المحدد.',
      tag: `df-test-${dateKey}-${stamp}`,
      kind: 'test',
      deepLink: '/#home',
    });
    res.json({ ok: true });
  });

  return router;
}
