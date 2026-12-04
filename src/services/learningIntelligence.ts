// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Learning Intelligence Engine (Pillar 4)
// Fully deterministic: derives mastery tiers, grammar weaknesses, adaptive
// recommendations and today's priorities from REAL learning evidence
// (SM-2 state, recorded mistakes, activity events, curriculum progress).
// No AI here — per Phase 2 Part 9, deterministic operations stay in code.
// ---------------------------------------------------------------------------

import type {
  CEFRLevel,
  LearningActivityEvent,
  UserMistake,
  VocabItem,
} from '../types/media.js';
import type {
  AdaptiveRecommendation,
  DemonstratedCefrEstimate,
  GrammarIntelligenceSummary,
  GrammarWeakness,
  LearningIntelligenceProfile,
  SkillPerformance,
  TodayPriority,
  VocabIntelligenceSummary,
  VocabMasteryTier,
} from '../types/intelligence.js';

const DAY_MS = 86_400_000;

const CEFR_ORDER: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// ---------------------------------------------------------------------------
// Mastery tiers (7.3) — a word only becomes "Mastered" through sustained
// spaced-repetition evidence, never through a single correct answer.
// ---------------------------------------------------------------------------

export function deriveMasteryTier(v: VocabItem): VocabMasteryTier {
  const score = v.masteryScore ?? 0;
  const reps = v.repetitions ?? 0;
  const lapses = v.lapses ?? 0;
  const status: VocabItem['status'] = v.status ?? 'new';

  if (!v.lastReviewedAt && reps === 0 && score <= 0) return 'new';
  // Server marks `mastered` at reps>=3 && score>=75 — we additionally require a
  // high score and a controlled lapse history for the top tier.
  if (status === 'mastered' && score >= 85 && lapses <= 2) return 'mastered';
  if (status === 'mastered' || score >= 65) return 'well_known';
  if (score >= 45 && reps >= 2) return 'practicing';
  if (score >= 22) return 'familiar';
  return 'learning';
}

export const MASTERY_TIER_ORDER: VocabMasteryTier[] = [
  'new',
  'learning',
  'familiar',
  'practicing',
  'well_known',
  'mastered',
];

export const MASTERY_TIER_LABELS: Record<VocabMasteryTier, { ar: string; en: string; color: string }> = {
  new: { ar: 'جديدة', en: 'New', color: '#52615D' },
  learning: { ar: 'قيد التعلّم', en: 'Learning', color: '#D85A40' },
  familiar: { ar: 'مألوفة', en: 'Familiar', color: '#C8962E' },
  practicing: { ar: 'قيد التمرين', en: 'Practicing', color: '#E8C35A' },
  well_known: { ar: 'معروفة جيداً', en: 'Well Known', color: '#3EA79B' },
  mastered: { ar: 'متقَنة', en: 'Mastered', color: '#2E9E6B' },
};

// ---------------------------------------------------------------------------
// Vocabulary intelligence (dashboard section 7.6)
// ---------------------------------------------------------------------------

export function isDueForReview(v: VocabItem, nowMs: number = Date.now()): boolean {
  // Evidence-based: only words the SM-2 scheduler has explicitly queued are
  // due. No schedule recorded → not due (no fabricated review pressure).
  if (!v.nextReviewAt) return false;
  return new Date(v.nextReviewAt).getTime() <= nowMs;
}

export function buildVocabIntelligence(vocab: VocabItem[], nowMs: number = Date.now()): VocabIntelligenceSummary {
  const distribution: Record<VocabMasteryTier, number> = {
    new: 0,
    learning: 0,
    familiar: 0,
    practicing: 0,
    well_known: 0,
    mastered: 0,
  };
  let due = 0;
  let added7 = 0;
  let added30 = 0;
  let reviewed7 = 0;
  let masterySum = 0;
  let masteryCount = 0;

  for (const v of vocab) {
    distribution[deriveMasteryTier(v)] += 1;
    if (isDueForReview(v, nowMs)) due += 1;
    const created = new Date(v.createdAt).getTime();
    if (nowMs - created <= 7 * DAY_MS) added7 += 1;
    if (nowMs - created <= 30 * DAY_MS) added30 += 1;
    const last = v.lastReviewedAt ? new Date(v.lastReviewedAt).getTime() : 0;
    if (last && nowMs - last <= 7 * DAY_MS) reviewed7 += 1;
    if (v.lastReviewedAt) {
      masterySum += v.masteryScore ?? 0;
      masteryCount += 1;
    }
  }

  const recent = [...vocab]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 12);

  const dueWords = vocab.filter((v) => isDueForReview(v, nowMs));
  const nextDue = [...dueWords].sort(
    (a, b) => new Date(a.nextReviewAt || 0).getTime() - new Date(b.nextReviewAt || 0).getTime()
  )[0];

  const collectionCounts = new Map<string, number>();
  for (const v of vocab) {
    for (const c of v.collections || []) {
      collectionCounts.set(c, (collectionCounts.get(c) || 0) + 1);
    }
  }

  return {
    total: vocab.length,
    distribution,
    dueForReview: due,
    addedLast7Days: added7,
    addedLast30Days: added30,
    reviewedLast7Days: reviewed7,
    averageMasteryScore: masteryCount ? Math.round(masterySum / masteryCount) : 0,
    nextDueWordId: nextDue?.id ?? null,
    recentWordIds: recent.map((v) => v.id),
    collections: [...collectionCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  };
}

// ---------------------------------------------------------------------------
// Grammar / error intelligence (5.4) — recurring problems vs isolated slips.
// One wrong answer is never assumed to be a permanent weakness.
// ---------------------------------------------------------------------------

export function buildGrammarIntelligence(mistakes: UserMistake[], nowMs: number = Date.now()): GrammarIntelligenceSummary {
  const grouped = new Map<
    string,
    { occurrences: number; promptCount: number; lastSeenAt: string; recent: number; prev: number; example?: UserMistake }
  >();

  for (const m of mistakes) {
    const g = grouped.get(m.category) || {
      occurrences: 0,
      promptCount: 0,
      lastSeenAt: m.lastSeenAt,
      recent: 0,
      prev: 0,
      example: undefined as UserMistake | undefined,
    };
    g.occurrences += m.count;
    g.promptCount += 1;
    if (!g.example || m.count > g.example.count) g.example = m;
    if (m.lastSeenAt > g.lastSeenAt) g.lastSeenAt = m.lastSeenAt;
    const seen = new Date(m.lastSeenAt).getTime();
    if (nowMs - seen <= 14 * DAY_MS) g.recent += m.count;
    else if (nowMs - seen <= 28 * DAY_MS) g.prev += m.count;
    grouped.set(m.category, g);
  }

  const weaknesses: GrammarWeakness[] = [...grouped.entries()].map(([category, g]) => {
    let trend: GrammarWeakness['trend'] = 'fresh';
    if (g.prev > 0) {
      if (g.recent > g.prev) trend = 'rising';
      else if (g.recent < g.prev) trend = 'improving';
      else trend = 'stable';
    } else if (g.recent > 0) {
      trend = 'rising';
    }
    return {
      category,
      totalCount: g.occurrences,
      occurrences: g.recent,
      promptCount: g.promptCount,
      recurring: g.promptCount >= 2 || g.occurrences >= 3,
      trend,
      examplePromptDe: g.example?.promptDe || '',
      exampleExpected: g.example?.expected || '',
      exampleUserAnswer: g.example?.userAnswer || '',
      lastSeenAt: g.lastSeenAt,
    };
  });

  weaknesses.sort((a, b) => {
    if (a.recurring !== b.recurring) return a.recurring ? -1 : 1;
    return b.totalCount - a.totalCount;
  });

  // Review accuracy from SM-2 history carried on the items themselves.
  const tracked = mistakes.length;

  return {
    totalMistakes: mistakes.reduce((acc, m) => acc + m.count, 0),
    trackedPrompts: tracked,
    weaknesses,
    strongCategories: [],
    reviewAccuracyPct: null,
  };
}

/** Human-readable Arabic label for a mistake category (graceful fallback). */
export function mistakeCategoryLabelAr(category: string): string {
  const map: Record<string, string> = {
    article: 'الأدوات (der/die/das)',
    plural: 'صيغ الجمع',
    grammar: 'قواعد عامة',
    vocabulary: 'المفردات',
    comprehension: 'الفهم',
    spelling: 'الإملاء',
    dativ: 'حالة الجر Dativ',
    akkusativ: 'حالة النصب Akkusativ',
    adjective_declension: 'تصريف الصفات',
    verb_conjugation: 'تصريف الأفعال',
    word_order: 'ترتيب الكلمات',
    prepositions: 'حروف الجر',
    tenses: 'الأزمنة',
    sentence_construction: 'بناء الجملة',
  };
  return map[category] || category;
}

// ---------------------------------------------------------------------------
// Skill performance from activity events (reading/listening/vocabulary/…)
// ---------------------------------------------------------------------------

function buildSkillPerformance(events: LearningActivityEvent[], nowMs: number = Date.now()): SkillPerformance[] {
  const skills: SkillPerformance['skill'][] = ['reading', 'listening', 'vocabulary', 'grammar', 'writing'];
  return skills.map((skill) => {
    let minutes7 = 0;
    let minutesPrev = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    let events7 = 0;
    for (const e of events) {
      if (e.skill && e.skill !== skill) continue;
      // Activity types map onto skills when `skill` is absent.
      if (!e.skill) {
        const inferred: string =
          e.type === 'reading'
            ? 'reading'
            : e.type === 'listening' || e.type === 'watching'
              ? 'listening'
              : e.type === 'quiz_completed' || e.type === 'cefr_lesson_completed' || e.type === 'cefr_unit_passed'
                ? 'grammar'
                : e.type === 'writing_submitted'
                  ? 'writing'
                  : e.type === 'vocab_added' || e.type === 'vocab_reviewed'
                    ? 'vocabulary'
                    : '';
        if (inferred !== skill) continue;
      }
      const mins = Math.round((e.durationSeconds || 0) / 60);
      const age = nowMs - new Date(`${e.dateKey}T00:00:00Z`).getTime();
      if (age <= 7 * DAY_MS) {
        minutes7 += mins;
        events7 += 1;
        if (typeof e.scorePct === 'number') {
          scoreSum += e.scorePct;
          scoreCount += 1;
        }
      } else if (age <= 14 * DAY_MS) {
        minutesPrev += mins;
      }
    }
    return {
      skill,
      minutesLast7Days: minutes7,
      minutesPrev7Days: minutesPrev,
      avgScorePct: scoreCount ? Math.round(scoreSum / scoreCount) : null,
      eventsLast7Days: events7,
    };
  });
}

// ---------------------------------------------------------------------------
// Demonstrated CEFR (7.2) — clearly separated from the assigned level and
// never applied automatically to the official course level.
// ---------------------------------------------------------------------------

function estimateDemonstratedCefr(
  vocab: VocabItem[],
  events: LearningActivityEvent[],
  curriculum: { passedUnitIds: string[]; lessonScores: Record<string, number>; placementLevel?: CEFRLevel } | null,
  assignedCefr: CEFRLevel
): DemonstratedCefrEstimate {
  let evidencePoints = 0;
  let levelScore = 0;

  // Highest passed unit level carries strong weight.
  const passedLevels: CEFRLevel[] = [];
  for (const unitId of curriculum?.passedUnitIds || []) {
    const m = unitId.match(/unit_(a0|a1|a2|b1|b2|c1|c2)/i);
    if (m) passedLevels.push(m[1].toUpperCase() as CEFRLevel);
  }
  if (passedLevels.length) {
    const best = passedLevels.sort((a, b) => CEFR_ORDER.indexOf(b) - CEFR_ORDER.indexOf(a))[0];
    levelScore = Math.max(levelScore, CEFR_ORDER.indexOf(best) * 100);
    evidencePoints += 3;
  }
  if (curriculum?.placementLevel) {
    levelScore = Math.max(levelScore, CEFR_ORDER.indexOf(curriculum.placementLevel) * 100);
    evidencePoints += 2;
  }

  // Vocabulary mastery evidences roughly two levels below/above assigned.
  const reviewed = vocab.filter((v) => v.lastReviewedAt);
  if (reviewed.length >= 10) {
    const avgMastery = reviewed.reduce((a, v) => a + (v.masteryScore ?? 0), 0) / reviewed.length;
    const vocabLevelIndex = CEFR_ORDER.indexOf(assignedCefr) + (avgMastery >= 70 ? 1 : avgMastery <= 25 ? -1 : 0);
    levelScore = Math.max(levelScore, Math.max(0, vocabLevelIndex) * 80);
    evidencePoints += 2;
  }

  // Recent quiz accuracy at a stated CEFR level.
  const graded = events.filter(
    (e) => typeof e.scorePct === 'number' && e.cefrLevel && nowRecent(e.dateKey)
  );
  if (graded.length >= 3) {
    const byLevel = new Map<CEFRLevel, { sum: number; n: number }>();
    for (const e of graded) {
      const lv = e.cefrLevel as CEFRLevel;
      const cur = byLevel.get(lv) || { sum: 0, n: 0 };
      cur.sum += e.scorePct as number;
      cur.n += 1;
      byLevel.set(lv, cur);
    }
    let bestLv: CEFRLevel | null = null;
    let bestVal = 0;
    for (const [lv, agg] of byLevel) {
      const avg = agg.sum / agg.n;
      if (avg >= 65 && CEFR_ORDER.indexOf(lv) * avg > bestVal) {
        bestVal = CEFR_ORDER.indexOf(lv) * avg;
        bestLv = lv;
      }
    }
    if (bestLv) {
      levelScore = Math.max(levelScore, CEFR_ORDER.indexOf(bestLv) * 100);
      evidencePoints += 2;
    }
  }

  if (evidencePoints === 0 || levelScore <= 0) {
    return { level: null, confidence: 'low', basisAr: 'لا توجد أدلة كافية بعد — أكمل تمرينات ومراجعات لعرض تقدير مبني على الأدلة.' };
  }

  const idx = Math.min(CEFR_ORDER.length - 1, Math.max(0, Math.round(levelScore / 100)));
  const level = CEFR_ORDER[idx];
  const confidence: DemonstratedCefrEstimate['confidence'] = evidencePoints >= 5 ? 'high' : evidencePoints >= 3 ? 'medium' : 'low';
  return {
    level,
    confidence,
    basisAr: `مبني على ${evidencePoints === 1 ? 'دليل واحد' : `${evidencePoints} أدلة`}: المراجعات المتباعدة، نتائج الاختبارات، وتقدم المنهج.`,
  };
}

function nowRecent(dateKey: string): boolean {
  const t = new Date(`${dateKey}T00:00:00Z`).getTime();
  return Date.now() - t <= 30 * DAY_MS;
}

// ---------------------------------------------------------------------------
// Adaptive recommendations (7.4) — every recommendation carries a
// understandable reason drawn from the student's actual data.
// ---------------------------------------------------------------------------

function buildRecommendations(
  vocabSummary: VocabIntelligenceSummary,
  grammar: GrammarIntelligenceSummary,
  skills: SkillPerformance[],
  vocab: VocabItem[]
): AdaptiveRecommendation[] {
  const recs: AdaptiveRecommendation[] = [];

  // 1) Due reviews — the backbone of SM-2.
  if (vocabSummary.dueForReview > 0) {
    recs.push({
      id: 'rec_due_reviews',
      priority: 1,
      icon: 'review',
      titleAr: `راجع ${vocabSummary.dueForReview} كلمة مستحقة اليوم`,
      titleEn: `Review ${vocabSummary.dueForReview} due words`,
      reasonAr: 'نظام SM-2 حدّد موعد مراجعتها الآن — المراجعة في وقتها تضاعف ثبات الكلمة في الذاكرة.',
      action: { kind: 'open_sm2' },
    });
  }

  // 2) Recurring article weakness → article recall activities (7.4 example).
  const articleWeakness = grammar.weaknesses.find((w) => w.recurring && (w.category === 'article' || w.category === 'dativ' || w.category === 'akkusativ'));
  if (articleWeakness?.category === 'article') {
    recs.push({
      id: 'rec_article_challenge',
      priority: 2,
      icon: 'articles',
      titleAr: 'تحدّي الأدوات: der / die / das',
      titleEn: 'Article challenge: der / die / das',
      reasonAr: `كررت الخطأ في ${articleWeakness.promptCount} ${articleWeakness.promptCount === 1 ? 'حالة' : 'حالات'} مع أدوات التعريف — تمرين الأدوات يعالج هذا الضعف مباشرة.`,
      action: { kind: 'open_practice', mode: 'select_article' },
    });
  } else if (articleWeakness) {
    recs.push({
      id: 'rec_case_drill',
      priority: 2,
      icon: 'grammar',
      titleAr: articleWeakness.category === 'dativ' ? 'تدريب مركّز على Dativ' : 'تدريب مركّز على Akkusativ',
      titleEn: articleWeakness.category === 'dativ' ? 'Focused Dativ drill' : 'Focused Akkusativ drill',
      reasonAr: `لوحظ تكرار أخطاء ${mistakeCategoryLabelAr(articleWeakness.category)} في إجاباتك — استهدفه الآن قبل أن يترسخ.`,
      action: { kind: 'focus_weakness', category: articleWeakness.category },
    });
  }

  // 3) Words known passively but not yet produced in context → sentence use.
  const wellKnownCount = vocabSummary.distribution.well_known + vocabSummary.distribution.mastered;
  const sentenceReady = vocab.filter((v) => (v.masteryScore ?? 0) >= 45 && !!v.sentence).length;
  if (wellKnownCount >= 3 && sentenceReady >= 3) {
    recs.push({
      id: 'rec_sentence_application',
      priority: 3,
      icon: 'sentence',
      titleAr: 'طبّق كلماتك في جمل كاملة',
      titleEn: 'Apply your words in full sentences',
      reasonAr: `لديك ${wellKnownCount} كلمة معروفة جيداً — إنتاج الجمل يرفعها من «فهم» إلى «استخدام فعلي».`,
      action: { kind: 'open_practice', mode: 'complete_sentence' },
    });
  }

  // 4) Vocabulary recall strong but listening weak (7.4 example).
  const listening = skills.find((s) => s.skill === 'listening');
  const vocabSkill = skills.find((s) => s.skill === 'vocabulary');
  if (
    vocabSkill &&
    listening &&
    vocabSummary.total >= 5 &&
    (listening.minutesLast7Days < 10 || (vocabSkill.minutesLast7Days >= 20 && listening.minutesLast7Days < vocabSkill.minutesLast7Days / 2))
  ) {
    recs.push({
      id: 'rec_listening',
      priority: 4,
      icon: 'listening',
      titleAr: 'قوِّ استماعك بالألماني الحقيقي',
      titleEn: 'Strengthen listening with real German',
      reasonAr: `استدعاؤك للمفردات قوي، لكن دقائق الاستماع هذا الأسبوع (${listening.minutesLast7Days} د) أقل من تفاعلك مع المفردات — التعرف السمعي يحتاج تعرضاً.`,
      action: { kind: 'open_radio' },
    });
  }

  // 5) Reading/mining when new-word pipeline is dry.
  if (vocabSummary.addedLast7Days === 0 && vocabSummary.total > 0) {
    recs.push({
      id: 'rec_mining',
      priority: 5,
      icon: 'mining',
      titleAr: 'عُدّة كلماتك لم تُغذَّ هذا الأسبوع',
      titleEn: 'No new sentences translated this week',
      reasonAr: 'اقرأ نصاً ألمانياً واستخرج كلمات جديدة — الترجمة من سياق حقيقي أثبت أثراً أقوى من الحفظ المجرد.',
      action: { kind: 'open_mining' },
    });
  }

  // 6) New words piling up unreviewed.
  if (vocabSummary.distribution.new >= 5 && vocabSummary.dueForReview === 0) {
    recs.push({
      id: 'rec_new_words',
      priority: 6,
      icon: 'review',
      titleAr: `${vocabSummary.distribution.new} كلمة جديدة تنتظر أول مراجعة`,
      titleEn: `${vocabSummary.distribution.new} new words await first review`,
      reasonAr: 'بدء المراجعة المتباعدة مبكراً يمنع تراكم الكلمات غير المثبتة.',
      action: { kind: 'open_practice', mode: 'de_to_ar' },
    });
  }

  // 7) Fallback: keep learning through an authentic lesson.
  if (recs.length === 0) {
    recs.push({
      id: 'rec_lesson',
      priority: 7,
      icon: 'lesson',
      titleAr: 'ابدأ درساً تفاعلياً جديداً',
      titleEn: 'Start a new interactive lesson',
      reasonAr: 'لا توجد نقاط ضعف مسجلة بعد — درس من محتوى حقيقي يولّد أدلة تعلم جديدة لكي يوجه محركك التكيفي.',
      action: { kind: 'open_learning' },
    });
  }

  return recs.slice(0, 6);
}

function buildTodayPriorities(recs: AdaptiveRecommendation[], vocabSummary: VocabIntelligenceSummary, grammar: GrammarIntelligenceSummary): TodayPriority[] {
  const priorities: TodayPriority[] = recs.slice(0, 3).map((r) => ({
    id: `prio_${r.id}`,
    labelAr: r.titleAr,
    detailAr: r.reasonAr,
    recommendationId: r.id,
  }));
  if (vocabSummary.dueForReview >= 8 && !priorities.some((p) => p.recommendationId === 'rec_due_reviews')) {
    priorities.unshift({
      id: 'prio_due_first',
      labelAr: `أولوية قصوى: ${vocabSummary.dueForReview} مراجعة مستحقة`,
      detailAr: 'حجم المراجعات المتراكمة يتجاوز الحد المريح — ابدأ بها اليوم.',
      recommendationId: 'rec_due_reviews',
    });
  }
  if (grammar.weaknesses.some((w) => w.recurring && w.trend === 'rising') && !priorities.some((p) => p.id === 'prio_weakness')) {
    priorities.push({
      id: 'prio_weakness',
      labelAr: 'ضعف متكرر في تصاعد — عالجه قبل أن يترسخ',
      detailAr: 'فحص ذكاء الأخطاء رصد فئة قواعدية تكررت وتصاعدت خلال أسبوعين.',
      recommendationId: 'rec_article_challenge',
    });
  }
  return priorities.slice(0, 4);
}

// ---------------------------------------------------------------------------
// Readiness score — deterministic composite of real evidence (no gaming).
// ---------------------------------------------------------------------------

function computeReadiness(vocabSummary: VocabIntelligenceSummary, grammar: GrammarIntelligenceSummary, skills: SkillPerformance[]): number {
  // Mastery mass (0..50): distribution weighted by tier depth.
  const weights: Record<VocabMasteryTier, number> = {
    new: 0.02,
    learning: 0.12,
    familiar: 0.28,
    practicing: 0.5,
    well_known: 0.75,
    mastered: 1,
  };
  const total = Math.max(1, vocabSummary.total);
  let mass = 0;
  for (const tier of MASTERY_TIER_ORDER) mass += vocabSummary.distribution[tier] * weights[tier];
  const masteryComponent = Math.min(50, (mass / total) * 50);

  // Discipline (0..25): reviews done in the last 7 days.
  const reviewComponent = Math.min(25, vocabSummary.reviewedLast7Days * 2.5);

  // Accuracy (0..15): fewer recurring weaknesses = healthier.
  const recurring = grammar.weaknesses.filter((w) => w.recurring).length;
  const accuracyComponent = Math.max(0, 15 - recurring * 3.5);

  // Exposure (0..10): balanced multi-skill activity.
  const activeSkills = skills.filter((s) => s.minutesLast7Days > 5).length;
  const exposureComponent = Math.min(10, activeSkills * 2.5);

  return Math.round(masteryComponent + reviewComponent + accuracyComponent + exposureComponent);
}

// ---------------------------------------------------------------------------
// Public facade — one call builds the entire intelligence profile.
// ---------------------------------------------------------------------------

export interface LearningIntelligenceInput {
  vocabulary: VocabItem[];
  mistakes: UserMistake[];
  activityEvents: LearningActivityEvent[];
  curriculumProgress?: {
    passedUnitIds: string[];
    lessonScores: Record<string, number>;
    unitScores?: Record<string, number>;
    placementTaken?: boolean;
    placementLevel?: CEFRLevel;
  } | null;
  assignedCefr: CEFRLevel;
}

export function buildLearningIntelligence(input: LearningIntelligenceInput, nowMs: number = Date.now()): LearningIntelligenceProfile {
  const vocabSummary = buildVocabIntelligence(input.vocabulary, nowMs);
  const grammar = buildGrammarIntelligence(input.mistakes, nowMs);
  const skills = buildSkillPerformance(input.activityEvents, nowMs);
  const demonstrated = estimateDemonstratedCefr(input.vocabulary, input.activityEvents, input.curriculumProgress || null, input.assignedCefr);
  const recommendations = buildRecommendations(vocabSummary, grammar, skills, input.vocabulary);
  const todayPriorities = buildTodayPriorities(recommendations, vocabSummary, grammar);
  const readinessScore = computeReadiness(vocabSummary, grammar, skills);

  return {
    assignedCefr: input.assignedCefr,
    demonstrated,
    vocab: vocabSummary,
    grammar,
    skills,
    recommendations,
    todayPriorities,
    readinessScore,
  };
}
