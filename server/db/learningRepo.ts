// DeutschFlow — learner data persistence (Brief §8, §11, §13).
//
// The server database is the authoritative record; browser storage is cache.
// This module:
//   - merges client-synced learner state into the DB without ever silently
//     discarding records (per-item newest-update-wins, unions for events),
//   - keeps structured vocabulary rows with the full SM-2 review state,
//   - records qualifying activity with SERVER-side timestamps and streaks,
//   - enforces the seven-day inactivity policy: after 7 full consecutive
//     calendar days without a qualifying activity (server UTC dates), the
//     active streak and *temporary* rewards reset; permanent achievements,
//     CEFR milestones, exam results, history and curriculum progress stay.
import type {
  LearnerProfileState,
  UserAchievement,
  UserMistake,
  VocabItem,
  XPTransaction,
  LearningActivityEvent,
} from '../../src/types/media.js';
import { withClient, query, tryQuery } from './pool.js';

const MAX_EVENTS = 500;
const MAX_XP_TX = 500;
const MAX_MISTAKES = 300;
const MAX_ACTIVE_DATES = 400;
const INACTIVITY_RESET_DAYS = 7; // consecutive full calendar days without activity

function utcDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, todayIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Merge two LearnerProfileState objects (server authoritative on conflicts)
// ---------------------------------------------------------------------------

function newerIso(a?: string, b?: string): number {
  const ta = a ? Date.parse(a) || 0 : 0;
  const tb = b ? Date.parse(b) || 0 : 0;
  return ta - tb;
}

export function mergeVocabulary(server: VocabItem[], client: VocabItem[]): VocabItem[] {
  const byId = new Map<string, VocabItem>();
  for (const item of [...server, ...client]) {
    if (!item?.id) continue;
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item });
      continue;
    }
    // Newest item wins per vocabulary id; SM-2 fields travel with it.
    const cmp = newerIso(item.updatedAt || item.createdAt, existing.updatedAt || existing.createdAt);
    byId.set(item.id, cmp >= 0 ? { ...item } : { ...existing });
  }
  return Array.from(byId.values());
}

export function mergeAchievements(server: UserAchievement[], client: UserAchievement[]): UserAchievement[] {
  const byId = new Map<string, UserAchievement>();
  for (const a of [...server, ...client]) {
    if (!a?.id) continue;
    const existing = byId.get(a.id);
    if (!existing) {
      byId.set(a.id, { ...a });
      continue;
    }
    const chosen = a.unlocked && !existing.unlocked
      ? a
      : existing.unlocked && !a.unlocked
        ? existing
        : newerIso(a.unlockedAt, existing.unlockedAt) >= 0
          ? a
          : existing;
    // Progress counters take the maximum (monotonic)
    byId.set(a.id, {
      ...chosen,
      unlocked: chosen.unlocked || a.unlocked || existing.unlocked,
      progressCurrent: Math.max(chosen.progressCurrent || 0, a.progressCurrent || 0, existing.progressCurrent || 0),
      unlockedAt: chosen.unlockedAt || a.unlockedAt || existing.unlockedAt,
    });
  }
  return Array.from(byId.values());
}

function unionById<T extends { id?: string }>(server: T[], client: T[], cap: number): T[] {
  const byId = new Map<string, T>();
  for (const item of [...server, ...client]) {
    if (!item?.id) continue;
    const existing = byId.get(item.id);
    if (!existing || newerIso((item as { updatedAt?: string }).updatedAt, (existing as { updatedAt?: string }).updatedAt) >= 0) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).slice(-cap);
}

export function mergeCurriculumProgress(server: LearnerProfileState['curriculumProgress'], client: LearnerProfileState['curriculumProgress']) {
  const lessonScores: Record<string, number> = { ...server.lessonScores };
  for (const [k, v] of Object.entries(client.lessonScores || {})) {
    lessonScores[k] = Math.max(lessonScores[k] ?? 0, v);
  }
  const unitScores: Record<string, number> = { ...server.unitScores };
  for (const [k, v] of Object.entries(client.unitScores || {})) {
    unitScores[k] = Math.max(unitScores[k] ?? 0, v);
  }
  const placement = client.placementTaken
    ? {
        placementTaken: true,
        placementLevel: client.placementLevel,
        placementScorePct: client.placementScorePct,
        placementNote: client.placementNote,
      }
    : {
        placementTaken: server.placementTaken,
        placementLevel: server.placementLevel,
        placementScorePct: server.placementScorePct,
        placementNote: server.placementNote,
      };
  return {
    completedLessonIds: Array.from(new Set([...(server.completedLessonIds || []), ...(client.completedLessonIds || [])])),
    lessonScores,
    passedUnitIds: Array.from(new Set([...(server.passedUnitIds || []), ...(client.passedUnitIds || [])])),
    unitScores,
    ...placement,
  };
}

export function mergeLearnerStates(server: LearnerProfileState | null, client: LearnerProfileState): LearnerProfileState {
  if (!server) return { ...client };
  const clientNewer = newerIso(client.updatedAt, server.updatedAt) >= 0;
  const merged: LearnerProfileState = {
    ...server,
    ...client,
    profileId: client.profileId || server.profileId,
    syncCode: client.syncCode || server.syncCode,
    timezone: client.timezone || server.timezone,
    cefrLevel: clientNewer ? client.cefrLevel : server.cefrLevel,
    cefrEstimatedOnly: clientNewer ? client.cefrEstimatedOnly : server.cefrEstimatedOnly,
    dailyGoalMinutes: client.dailyGoalMinutes || server.dailyGoalMinutes,
    weeklyGoalMinutes: client.weeklyGoalMinutes || server.weeklyGoalMinutes,
    totalXp: Math.max(server.totalXp || 0, client.totalXp || 0),
    totalArticlesCompleted: Math.max(server.totalArticlesCompleted || 0, client.totalArticlesCompleted || 0),
    totalVideosWatched: Math.max(server.totalVideosWatched || 0, client.totalVideosWatched || 0),
    totalListeningSeconds: Math.max(server.totalListeningSeconds || 0, client.totalListeningSeconds || 0),
    totalReadingSeconds: Math.max(server.totalReadingSeconds || 0, client.totalReadingSeconds || 0),
    xpTransactions: unionById<XPTransaction>(server.xpTransactions || [], client.xpTransactions || [], MAX_XP_TX),
    activityEvents: unionById<LearningActivityEvent>(server.activityEvents || [], client.activityEvents || [], MAX_EVENTS),
    mistakes: unionById<UserMistake>(server.mistakes || [], client.mistakes || [], MAX_MISTAKES),
    achievements: mergeAchievements(server.achievements || [], client.achievements || []),
    vocabulary: mergeVocabulary(server.vocabulary || [], client.vocabulary || []),
    completedEngineLessonIds: Array.from(
      new Set([...(server.completedEngineLessonIds || []), ...(client.completedEngineLessonIds || [])])
    ),
    curriculumProgress: mergeCurriculumProgress(server.curriculumProgress, client.curriculumProgress),
    streak: {
      currentStreak: Math.max(server.streak?.currentStreak || 0, client.streak?.currentStreak || 0),
      longestStreak: Math.max(server.streak?.longestStreak || 0, client.streak?.longestStreak || 0),
      lastActiveDateKey: clientNewer ? client.streak?.lastActiveDateKey : server.streak?.lastActiveDateKey,
      activeDates: Array.from(
        new Set([...(server.streak?.activeDates || []), ...(client.streak?.activeDates || [])])
      ).sort().slice(-MAX_ACTIVE_DATES),
    },
    updatedAt: new Date().toISOString(),
  };
  return merged;
}

// ---------------------------------------------------------------------------
// Persistence — write merged state + structured mirrors in one transaction
// ---------------------------------------------------------------------------

export interface SyncExtras {
  deviceProfileId?: string;
  favorites?: Array<{ id: string; type: string; title?: string; payload?: Record<string, unknown> }>;
  examResults?: Array<{
    examId?: string;
    examType?: string;
    cefrLevel?: string;
    scorePct?: number;
    totalQuestions?: number;
    correctAnswers?: number;
    passed?: boolean;
    createdAt?: string;
  }>;
  rewards?: Array<{ id: string; kind?: 'temporary' | 'permanent'; expiresAt?: string; meta?: Record<string, unknown> }>;
  /** device app-data blob (listening positions, custom sources, browse history) */
  appData?: Record<string, unknown>;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function persistLearnerState(
  userId: string,
  state: LearnerProfileState,
  extras: SyncExtras = {}
): Promise<{ vocabulary: number; achievements: number }> {
  const todayKey = utcDateKey(new Date());
  const vocab = state.vocabulary || [];
  const unlocked = (state.achievements || []).filter((a) => a.unlocked);

  // XP earned today, derived from the merged transaction log (server truth)
  const xpToday = (state.xpTransactions || [])
    .filter((tx) => String(tx.createdAt || '').slice(0, 10) === todayKey)
    .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);

  await withClient(async (client) => {
    await client.query('BEGIN');

    // 1) Full state mirror (authoritative LearnerProfileState)
    await client.query(
      `INSERT INTO learner_progress
         (user_id, device_profile_id, cefr_level, total_xp, streak_current, streak_best,
          last_active_date, state, state_updated_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, now(), now())
       ON CONFLICT (user_id) DO UPDATE SET
         device_profile_id = COALESCE(EXCLUDED.device_profile_id, learner_progress.device_profile_id),
         cefr_level = EXCLUDED.cefr_level,
         total_xp = GREATEST(EXCLUDED.total_xp, learner_progress.total_xp),
         streak_current = EXCLUDED.streak_current,
         streak_best = GREATEST(EXCLUDED.streak_best, learner_progress.streak_best),
         last_active_date = CASE
           WHEN EXCLUDED.last_active_date IS NOT NULL
                AND (learner_progress.last_active_date IS NULL OR EXCLUDED.last_active_date > learner_progress.last_active_date)
           THEN EXCLUDED.last_active_date
           ELSE learner_progress.last_active_date END,
         state = EXCLUDED.state,
         state_updated_at = now(),
         updated_at = now()`,
      [
        userId,
        extras.deviceProfileId || state.profileId || null,
        state.cefrLevel || null,
        Math.round(state.totalXp || 0),
        Math.round(state.streak?.currentStreak || 0),
        Math.round(state.streak?.longestStreak || 0),
        state.streak?.lastActiveDateKey || null,
        JSON.stringify(state),
      ]
    );

    // 2) Account-level aggregates (server-authoritative streak/XP snapshot)
    await client.query(
      `UPDATE user_profiles SET
         total_xp = GREATEST(total_xp, $2),
         streak_current = GREATEST(streak_current, $3),
         streak_best = GREATEST(streak_best, $4),
         german_level = COALESCE(german_level, $5),
         updated_at = now()
       WHERE user_id = $1`,
      [
        userId,
        Math.round(state.totalXp || 0),
        Math.round(state.streak?.currentStreak || 0),
        Math.round(state.streak?.longestStreak || 0),
        state.cefrLevel || null,
      ]
    );

    // 3) Structured vocabulary rows — full SM-2 state, never reset on update
    for (const part of chunk(vocab, 50)) {
      const values: unknown[] = [];
      const tuples = part.map((v, i) => {
        const base = i * 16;
        values.push(
          userId, v.id, v.word || '', v.translation || null, v.cefrLevel || null,
          v.status || null, v.masteryScore ?? null, v.intervalDays ?? null, v.easeFactor ?? null,
          v.repetitions ?? 0, v.lapses ?? 0, v.lastReviewedAt || null, v.nextReviewAt || null,
          JSON.stringify(v), v.createdAt || new Date().toISOString(), v.updatedAt || new Date().toISOString()
        );
        const p = (n: number) => `$${base + n}`;
        return `(${p(1)},${p(2)},${p(3)},${p(4)},${p(5)},${p(6)},${p(7)},${p(8)},${p(9)},${p(10)},${p(11)},${p(12)},${p(13)},${p(14)}::jsonb,${p(15)},${p(16)})`;
      });
      await client.query(
        `INSERT INTO vocabulary_items
           (user_id, vocab_id, word, translation, cefr_level, status, mastery_score,
            interval_days, ease_factor, repetitions, lapses, last_reviewed_at,
            next_review_at, payload, created_at, updated_at)
         VALUES ${tuples.join(',')}
         ON CONFLICT (user_id, vocab_id) DO UPDATE SET
           word = EXCLUDED.word,
           translation = EXCLUDED.translation,
           cefr_level = EXCLUDED.cefr_level,
           status = EXCLUDED.status,
           mastery_score = EXCLUDED.mastery_score,
           interval_days = EXCLUDED.interval_days,
           ease_factor = EXCLUDED.ease_factor,
           repetitions = EXCLUDED.repetitions,
           lapses = EXCLUDED.lapses,
           last_reviewed_at = EXCLUDED.last_reviewed_at,
           next_review_at = EXCLUDED.next_review_at,
           payload = EXCLUDED.payload,
           updated_at = EXCLUDED.updated_at`,
        values
      );
    }

    // 4) Permanent achievements
    for (const a of unlocked) {
      await client.query(
        `INSERT INTO learning_achievements (user_id, achievement_id, meta, unlocked_at)
         VALUES ($1, $2, $3::jsonb, COALESCE($4, now()))
         ON CONFLICT (user_id, achievement_id) DO NOTHING`,
        [userId, a.id || a.code, JSON.stringify({ code: a.code, xpBonus: a.xpBonus }), a.unlockedAt || null]
      );
    }

    // 5) Temporary/permanent rewards provided by the client or server
    for (const r of extras.rewards || []) {
      await client.query(
        `INSERT INTO activity_rewards (user_id, reward_id, kind, expires_at, meta)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (user_id, reward_id) DO NOTHING`,
        [userId, r.id, r.kind === 'permanent' ? 'permanent' : 'temporary', r.expiresAt || null, JSON.stringify(r.meta || {})]
      );
    }

    // 6) History events (deduped by eventId)
    const events = (state.activityEvents || []).slice(-MAX_EVENTS);
    if (events.length > 0) {
      const seen = await client.query<{ eid: string }>(
        `SELECT details->>'eventId' AS eid FROM learning_history
         WHERE user_id = $1 AND details->>'eventId' IS NOT NULL`,
        [userId]
      );
      const seenSet = new Set(seen.rows.map((r) => r.eid));
      for (const ev of events) {
        if (!ev.id || seenSet.has(ev.id)) continue;
        await client.query(
          `INSERT INTO learning_history
             (user_id, activity_type, skill, score_pct, cefr_level, source_id, source_title,
              duration_seconds, details, occurred_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, COALESCE($10, now()))`,
          [
            userId,
            ev.type || 'activity',
            (ev as { skill?: string }).skill || null,
            (ev as { scorePct?: number }).scorePct ?? null,
            (ev as { cefrLevel?: string }).cefrLevel || null,
            (ev as { sourceId?: string }).sourceId || null,
            (ev as { sourceTitle?: string }).sourceTitle || null,
            Math.round((ev as { durationSeconds?: number }).durationSeconds || 0),
            JSON.stringify({ eventId: ev.id, ...ev }),
            (ev as { createdAt?: string }).createdAt || null,
          ]
        );
      }
    }

    // 7) Exam results (deduped by examId)
    for (const ex of extras.examResults || []) {
      if (!ex.examId) continue;
      const exists = await client.query(
        `SELECT 1 FROM exam_results WHERE user_id = $1 AND details->>'examId' = $2 LIMIT 1`,
        [userId, ex.examId]
      );
      if (exists.rows.length > 0) continue;
      await client.query(
        `INSERT INTO exam_results
           (user_id, exam_type, cefr_level, score_pct, total_questions, correct_answers, passed, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, COALESCE($9, now()))`,
        [
          userId,
          ex.examType || 'assessment',
          ex.cefrLevel || null,
          ex.scorePct ?? null,
          ex.totalQuestions ?? null,
          ex.correctAnswers ?? null,
          ex.passed ?? null,
          JSON.stringify({ examId: ex.examId, ...ex }),
          ex.createdAt || null,
        ]
      );
    }

    // 8) Favorites and preferences
    for (const f of extras.favorites || []) {
      await client.query(
        `INSERT INTO user_favorites (user_id, item_id, item_type, title, payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (user_id, item_id) DO UPDATE SET
           item_type = EXCLUDED.item_type, title = EXCLUDED.title, payload = EXCLUDED.payload`,
        [userId, f.id, f.type || 'generic', f.title || null, JSON.stringify(f.payload || {})]
      );
    }

    await client.query(
      `INSERT INTO user_preferences (user_id, prefs, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (user_id) DO UPDATE SET prefs = $2::jsonb, updated_at = now()`,
      [
        userId,
        JSON.stringify({
          dailyGoalMinutes: state.dailyGoalMinutes,
          weeklyGoalMinutes: state.weeklyGoalMinutes,
          timezone: state.timezone,
          appData: extras.appData || {},
        }),
      ]
    );

    // 9) Today's daily activity roll-up
    await client.query(
      `INSERT INTO daily_activity (user_id, activity_date, xp, activity_count)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT (user_id, activity_date) DO UPDATE SET
         xp = GREATEST(daily_activity.xp, EXCLUDED.xp),
         activity_count = daily_activity.activity_count + 1`,
      [userId, todayKey, Math.max(0, Math.round(xpToday))]
    );

    await client.query('COMMIT');
  });

  return { vocabulary: vocab.length, achievements: unlocked.length };
}

// ---------------------------------------------------------------------------
// Load canonical state + apply the seven-day inactivity policy (§11)
// ---------------------------------------------------------------------------

export async function loadLearnerState(userId: string): Promise<{
  state: LearnerProfileState | null;
  streakReset: boolean;
  lastActiveDate: string | null;
  appData: Record<string, unknown> | null;
  /** Favorites persisted in user_favorites — restored on every device so a
   *  new phone/browser rebuilds the exact same library (owner requirement). */
  favorites: Array<{ id: string; type: string; title: string | null; payload: Record<string, unknown> }>;
}> {
  const res = await query<{ state: LearnerProfileState; last_active_date: string | null; prefs: Record<string, unknown> | null }>(
    `SELECT lp.state,
       CASE
         WHEN lp.last_active_date IS NULL THEN up.last_active_date
         WHEN up.last_active_date IS NULL THEN lp.last_active_date
         WHEN lp.last_active_date > up.last_active_date THEN lp.last_active_date
         ELSE up.last_active_date
       END AS last_active_date,
       upp.prefs
     FROM learner_progress lp
     JOIN user_profiles up ON up.user_id = lp.user_id
     LEFT JOIN user_preferences upp ON upp.user_id = lp.user_id
     WHERE lp.user_id = $1`,
    [userId]
  );
  if (!res.rows[0]) {
    return { state: null, streakReset: false, lastActiveDate: null, appData: null, favorites: [] };
  }

  const state = res.rows[0].state;
  const lastActiveDate = res.rows[0].last_active_date;
  const appData = (res.rows[0].prefs?.appData as Record<string, unknown> | undefined) || null;
  const todayKey = utcDateKey(new Date());

  let streakReset = false;
  if (lastActiveDate) {
    const idleDays = daysBetween(lastActiveDate, todayKey);
    // 7 full consecutive inactive calendar days have elapsed (activity on day
    // D; days D+1..D+7 inactive; the check fires on D+8 and later).
    if (idleDays >= INACTIVITY_RESET_DAYS + 1 && (state.streak?.currentStreak || 0) > 0) {
      state.streak = {
        ...state.streak,
        currentStreak: 0,
        activeDates: state.streak?.activeDates || [],
      };
      streakReset = true;
      await query(`UPDATE user_profiles SET streak_current = 0, updated_at = now() WHERE user_id = $1`, [userId]);
      await query(`UPDATE learner_progress SET streak_current = 0, updated_at = now() WHERE user_id = $1`, [userId]);
      // Temporary rewards only — permanent achievements untouched (§11)
      await query(`DELETE FROM activity_rewards WHERE user_id = $1 AND kind = 'temporary'`, [userId]);
      await query(
        `INSERT INTO learning_history (user_id, activity_type, details)
         VALUES ($1, 'streak_inactivity_reset', $2::jsonb)`,
        [userId, JSON.stringify({ lastActiveDate, todayKey, idleDays })]
      );
    }
  }

  // Favorites live in their own table — always returned so every device
  // restores the same library (radio/articles/videos/podcasts/…).
  const favRows = await tryQuery<{ item_id: string; item_type: string; title: string | null; payload: Record<string, unknown> }>(
    `SELECT item_id, item_type, title, payload FROM user_favorites WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId]
  );
  const favorites = (favRows?.rows || []).map((f) => ({
    id: f.item_id,
    type: f.item_type,
    title: f.title,
    payload: (f.payload && typeof f.payload === 'object' ? f.payload : {}) as Record<string, unknown>,
  }));

  return { state, streakReset, lastActiveDate, appData, favorites };
}

// ---------------------------------------------------------------------------
// Qualifying activity — server-controlled timestamps & streak (§11)
// A qualifying activity = completion of a learning activity event (reading,
// listening, watching, vocabulary review, lesson, exam) — never a page visit.
// ---------------------------------------------------------------------------

export async function recordQualifyingActivity(
  userId: string,
  params: { xp?: number; minutes?: number }
): Promise<{ streakCurrent: number; streakBest: number; streakStartedToday: boolean }> {
  const todayKey = utcDateKey(new Date());
  const yesterdayKey = utcDateKey(new Date(Date.now() - 86_400_000));

  const prof = await query<{ last_active_date: string | null; streak_current: number; streak_best: number }>(
    `SELECT last_active_date, streak_current, streak_best FROM user_profiles WHERE user_id = $1`,
    [userId]
  );
  const row = prof.rows[0];
  const lastActive = row?.last_active_date || null;
  const alreadyToday = lastActive === todayKey;
  const continued = lastActive === yesterdayKey;

  const streakCurrent = alreadyToday
    ? Math.max(1, row?.streak_current || 1)
    : continued
      ? (row?.streak_current || 0) + 1
      : 1;
  const streakBest = Math.max(row?.streak_best || 0, streakCurrent);

  await query(
    `UPDATE user_profiles
     SET last_active_date = $2,
         streak_current = $3,
         streak_best = GREATEST(streak_best, $3),
         coins = coins + $4,
         updated_at = now()
     WHERE user_id = $1`,
    [userId, todayKey, streakCurrent, Math.max(0, Math.round((params.xp || 0) / 100))]
  );

  await query(
    `INSERT INTO daily_activity (user_id, activity_date, minutes, xp, activity_count)
     VALUES ($1, $2, $3, $4, 1)
     ON CONFLICT (user_id, activity_date) DO UPDATE SET
       minutes = daily_activity.minutes + EXCLUDED.minutes,
       xp = daily_activity.xp + EXCLUDED.xp,
       activity_count = daily_activity.activity_count + 1`,
    [userId, todayKey, Math.max(0, Math.round(params.minutes || 0)), Math.max(0, Math.round(params.xp || 0))]
  );

  return { streakCurrent, streakBest, streakStartedToday: !alreadyToday };
}

