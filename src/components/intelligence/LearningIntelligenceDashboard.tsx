// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Pillar 4: Learning Intelligence dashboard
// The intelligence layer made visible: learning profile (assigned vs
// demonstrated), vocabulary mastery distribution, grammar weaknesses with
// trends, evidence-based recommendations with understandable reasons, today's
// priorities and skill balance. Fully deterministic — built from the student's
// real data via buildLearningIntelligence.
// ---------------------------------------------------------------------------

import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  ArrowUpRight,
  BarChart3,
  Brain,
  Ear,
  Flame,
  GraduationCap,
  Lightbulb,
  Map,
  MessagesSquare,
  Newspaper,
  Radio,
  Scale,
  Sparkles,
  Target,
  Volume2,
} from 'lucide-react';
import { useUserData } from '../../context/UserDataContext';
import {
  buildLearningIntelligence,
  MASTERY_TIER_LABELS,
  MASTERY_TIER_ORDER,
  mistakeCategoryLabelAr,
} from '../../services/learningIntelligence';
import type { AdaptiveRecommendation } from '../../types/intelligence';
import type { AppSectionId, UILanguage } from '../../types/media';
import { VocabularyPracticeModal } from '../sections/VocabularyPracticeModal';
import type { PracticeExerciseMode } from '../sections/VocabularyPracticeModal';

const L = {
  ar: {
    title: 'المراقب الذكي',
    subtitle: 'محرك التعلم التكيفي — يفهم أدائك الحقيقي ويوجه خطوتك التالية',
    readiness: 'جاهزية التعلم',
    readinessHint: 'مركّبة من إتقانك، انتظام مراجعاتك، جودة دقتك وتوازن مهاراتك',
    profile: 'ملفك التعليمي',
    assigned: 'المستوى الرسمي (المنهج)',
    demonstrated: 'القدرة المُبيَّنة (الأدلة)',
    demonstratedHint: 'تقدير مُبيَّن من أدلتك الفعلية — لا يغيّر مستواك الرسمي تلقائياً',
    vocabIntel: 'ذكاء المفردات',
    total: 'كلمة', due: 'مستحقة', added7: 'أُضيفت (7 أيام)', reviewed7: 'مراجعات (7 أيام)', avg: 'متوسط الإتقان',
    grammarIntel: 'ذكاء القواعد',
    mistakesTotal: 'خطأ مُتابَع', prompts: 'نقطة ضعف مكتشفة', recurring: 'متكرر', isolated: 'معزول',
    noWeaknesses: 'لا توجد نقاط ضعف مسجلة بعد — أكمل تمرينات لتُغذّي المحرك التحليلي.',
    rising: 'في تصاعد', improving: 'في تحسن', stable: 'مستقر', fresh: 'جديد',
    recommendations: 'توصياتك الشخصية',
    reasonLabel: 'السبب:',
    priorities: 'أولويات اليوم',
    skills: 'توازن المهارات (7 أيام)',
    reading: 'قراءة', listening: 'استماع', vocabulary: 'مفردات', grammar: 'قواعد', writing: 'كتابة',
    minutes: 'د',
    startPractice: 'ابدأ',
    practiceModalTitle: 'تدريب موجّه من توصياتك',
    empty: 'ابدأ بالتعلم — حفظ الكلمات، المراجعات والتمرينات ستولّد هنا أدلة يفهمها المحرك.',
    goToMining: 'افتح ترجمة الجمل',
  },
  de: {
    title: 'Lern-Monitor',
    subtitle: 'Die adaptive Engine versteht deinen echten Fortschritt und lenkt deinen nächsten Schritt',
    readiness: 'Lernbereitschaft',
    readinessHint: 'Aus Meisterschaft, Review-Disziplin, Genauigkeit und Skill-Balance',
    profile: 'Dein Lernprofil',
    assigned: 'Offizielles Niveau (Kurs)',
    demonstrated: 'Nachgewiesene Fähigkeit (Evidenz)',
    demonstratedHint: 'Evidenzbasierte Schätzung — ändert dein offizielles Niveau nie automatisch',
    vocabIntel: 'Vokabel-Intelligenz',
    total: 'Wörter', due: 'fällig', added7: 'hinzugefügt (7 Tage)', reviewed7: 'Reviews (7 Tage)', avg: 'Ø Meisterschaft',
    grammarIntel: 'Grammatik-Intelligenz',
    mistakesTotal: 'verfolgte Fehler', prompts: 'erkannte Schwachstellen', recurring: 'wiederkehrend', isolated: 'einzeln',
    noWeaknesses: 'Noch keine Schwachstellen — absolviere Übungen, um die Analyse zu speisen.',
    rising: 'steigend', improving: 'verbessernd', stable: 'stabil', fresh: 'neu',
    recommendations: 'Deine persönlichen Empfehlungen',
    reasonLabel: 'Grund:',
    priorities: 'Heutige Prioritäten',
    skills: 'Skill-Balance (7 Tage)',
    reading: 'Lesen', listening: 'Hören', vocabulary: 'Vokabeln', grammar: 'Grammatik', writing: 'Schreiben',
    minutes: 'Min',
    startPractice: 'Starten',
    practiceModalTitle: 'Gezieltes Training aus deinen Empfehlungen',
    empty: 'Beginne zu lernen — gespeicherte Wörter, Reviews und Übungen erzeugen hier die Evidenz.',
    goToMining: 'Zur Satzübersetzung',
  },
  en: {
    title: 'Smart Observer',
    subtitle: 'The adaptive engine understands your real performance and directs your next step',
    readiness: 'Learning readiness',
    readinessHint: 'Composed from mastery, review discipline, accuracy quality and skill balance',
    profile: 'Your learning profile',
    assigned: 'Assigned level (course)',
    demonstrated: 'Demonstrated ability (evidence)',
    demonstratedHint: 'Evidence-based estimate — never changes your official level automatically',
    vocabIntel: 'Vocabulary intelligence',
    total: 'words', due: 'due', added7: 'added (7 days)', reviewed7: 'reviews (7 days)', avg: 'avg mastery',
    grammarIntel: 'Grammar intelligence',
    mistakesTotal: 'tracked mistakes', prompts: 'detected weak spots', recurring: 'recurring', isolated: 'isolated',
    noWeaknesses: 'No weaknesses recorded yet — complete exercises to feed the analysis.',
    rising: 'rising', improving: 'improving', stable: 'stable', fresh: 'new',
    recommendations: 'Your personalized recommendations',
    reasonLabel: 'Why:',
    priorities: 'Today\'s priorities',
    skills: 'Skill balance (7 days)',
    reading: 'Reading', listening: 'Listening', vocabulary: 'Vocabulary', grammar: 'Grammar', writing: 'Writing',
    minutes: 'min',
    startPractice: 'Start',
    practiceModalTitle: 'Targeted practice from your recommendations',
    empty: 'Start learning — saved words, reviews and exercises generate the evidence here.',
    goToMining: 'Open Sentence Translation',
  },
} as const;

const REC_ICON: Record<AdaptiveRecommendation['icon'], typeof Brain> = {
  review: GraduationCap,
  articles: Volume2,
  grammar: MessagesSquare,
  sentence: Newspaper,
  listening: Ear,
  reading: BookOpen,
  mining: Sparkles,
  lesson: Brain,
};

const SKILL_ICON: Record<string, typeof Brain> = {
  reading: Newspaper,
  listening: Ear,
  vocabulary: Sparkles,
  grammar: MessagesSquare,
  writing: Activity,
};

const PRACTICE_MODE_BY_REC: Record<string, PracticeExerciseMode> = {
  rec_article_challenge: 'select_article',
  rec_due_reviews: 'sm2_srs',
  rec_sentence_application: 'complete_sentence',
  rec_new_words: 'de_to_ar',
};

export const LearningIntelligenceDashboard: React.FC<{
  lang: UILanguage;
  onNavigate?: (section: AppSectionId) => void;
}> = ({ lang, onNavigate }) => {
  const t = L[lang];
  const { learnerProfile, data } = useUserData();
  const [practiceMode, setPracticeMode] = useState<PracticeExerciseMode | null>(null);

  const vocabList = learnerProfile?.vocabulary?.length ? learnerProfile.vocabulary : data.vocabulary;
  const mistakes = learnerProfile?.mistakes || [];
  const events = learnerProfile?.activityEvents || [];

  const intel = useMemo(
    () =>
      buildLearningIntelligence({
        vocabulary: vocabList,
        mistakes,
        activityEvents: events,
        curriculumProgress: learnerProfile?.curriculumProgress || null,
        assignedCefr: learnerProfile?.cefrLevel || 'A1',
      }),
    [vocabList, mistakes, events, learnerProfile?.cefrLevel, learnerProfile?.curriculumProgress]
  );

  const hasAnyData = vocabList.length > 0 || events.length > 0;

  const executeRec = (rec: AdaptiveRecommendation) => {
    switch (rec.action.kind) {
      case 'open_sm2':
      case 'open_practice': {
        const mode = rec.action.kind === 'open_sm2' ? 'sm2_srs' : PRACTICE_MODE_BY_REC[rec.id] || ((rec.action as { mode?: string }).mode as PracticeExerciseMode) || 'de_to_ar';
        setPracticeMode(mode);
        break;
      }
      case 'open_dictionary':
        onNavigate?.('dictionary');
        break;
      case 'open_mining':
        onNavigate?.('mining');
        break;
      case 'open_learning':
        onNavigate?.('learning');
        break;
      case 'open_reading':
        onNavigate?.('news');
        break;
      case 'open_radio':
        onNavigate?.('radio');
        break;
      case 'focus_weakness':
        onNavigate?.('flow-journey');
        break;
    }
  };

  const card = 'df-card rounded-2xl p-4';
  const skillMax = Math.max(10, ...intel.skills.map((s) => s.minutesLast7Days + s.minutesPrev7Days));

  return (
    <div className="space-y-4">
      {/* Header + readiness */}
      <div className="df-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#093D38] dark:text-white inline-flex items-center gap-2">
              <Brain className="w-5 h-5 text-[#E8C35A]" /> {t.title}
            </h2>
            <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5 max-w-xl">{t.subtitle}</p>
          </div>
          <div className="text-center">
            <div className="relative w-16 h-16 mx-auto">
              <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(13,74,66,0.12)" strokeWidth="4" className="dark:stroke-white/10" />
                <circle
                  cx="18" cy="18" r="15.5" fill="none"
                  stroke={intel.readinessScore >= 60 ? '#2E9E6B' : intel.readinessScore >= 30 ? '#E8C35A' : '#D85A40'}
                  strokeWidth="4" strokeLinecap="round"
                  strokeDasharray={`${(intel.readinessScore / 100) * 97.4} 97.4`}
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-sm font-extrabold font-mono-num text-[#093D38] dark:text-white">{intel.readinessScore}</span>
            </div>
            <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE] mt-1">{t.readiness}</p>
          </div>
        </div>
        <p className="text-[9px] text-[#52615D]/70 dark:text-[#9EC5BE]/70 mt-2">{t.readinessHint}</p>
      </div>

      {!hasAnyData ? (
        <div className="df-card rounded-3xl p-8 text-center space-y-3">
          <Brain className="w-10 h-10 text-[#0E4F47] dark:text-[#3EF2DF] mx-auto" />
          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] max-w-md mx-auto leading-relaxed">{t.empty}</p>
          {onNavigate && (
            <button type="button" onClick={() => onNavigate('mining')} className="rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 mx-auto cursor-pointer">
              <Sparkles className="w-4 h-4" /> {t.goToMining}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Learning profile: assigned vs demonstrated */}
          <div className={card}>
            <h3 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5 mb-2.5"><Map className="w-4 h-4" /> {t.profile}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3.5 py-3">
                <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.assigned}</p>
                <p className="text-2xl font-extrabold text-[#093D38] dark:text-white">{learnerProfile?.cefrLevel || 'A1'}</p>
              </div>
              <div className="rounded-xl bg-[#E8C35A]/10 px-3.5 py-3">
                <p className="text-[9px] font-bold text-[#6E4F12] dark:text-[#FBE8A6]">{t.demonstrated}</p>
                <p className="text-2xl font-extrabold text-[#6E4F12] dark:text-[#FBE8A6]">
                  {intel.demonstrated.level || '—'}
                  {intel.demonstrated.level && (
                    <span className={`text-[9px] font-bold ms-2 rounded-full px-2 py-0.5 ${intel.demonstrated.confidence === 'high' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-[#C8962E]/20 text-[#6E4F12] dark:text-[#FBE8A6]'}`}>
                      {intel.demonstrated.confidence}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <p className="text-[9px] text-[#52615D]/70 dark:text-[#9EC5BE]/70 mt-2">{t.demonstratedHint} — {intel.demonstrated.basisAr}</p>
          </div>

          {/* Vocabulary intelligence */}
          <div className={card}>
            <h3 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5 mb-2.5"><BarChart3 className="w-4 h-4" /> {t.vocabIntel}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
              {[
                { label: t.total, v: intel.vocab.total },
                { label: t.due, v: intel.vocab.dueForReview },
                { label: t.added7, v: intel.vocab.addedLast7Days },
                { label: t.reviewed7, v: intel.vocab.reviewedLast7Days },
                { label: t.avg, v: `${intel.vocab.averageMasteryScore}%` },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2 py-2 text-center">
                  <p className="text-base font-extrabold font-mono-num text-[#093D38] dark:text-white">{s.v}</p>
                  <p className="text-[8px] text-[#52615D] dark:text-[#9EC5BE]">{s.label}</p>
                </div>
              ))}
            </div>
            <div className="flex h-2.5 rounded-full overflow-hidden bg-[#0D4A42]/10 dark:bg-white/10">
              {MASTERY_TIER_ORDER.map((tier) => {
                const count = intel.vocab.distribution[tier];
                if (!count) return null;
                return <div key={tier} style={{ width: `${(count / Math.max(1, intel.vocab.total)) * 100}%`, background: MASTERY_TIER_LABELS[tier].color }} title={MASTERY_TIER_LABELS[tier].ar} />;
              })}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              {MASTERY_TIER_ORDER.map((tier) => (
                <span key={tier} className="text-[9px] font-bold inline-flex items-center gap-1 text-[#52615D] dark:text-[#9EC5BE]">
                  <span className="w-2 h-2 rounded-full" style={{ background: MASTERY_TIER_LABELS[tier].color }} />
                  {lang === 'ar' ? MASTERY_TIER_LABELS[tier].ar : MASTERY_TIER_LABELS[tier].en} · {intel.vocab.distribution[tier]}
                </span>
              ))}
            </div>
          </div>

          {/* Grammar intelligence */}
          <div className={card}>
            <h3 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5 mb-2.5"><Target className="w-4 h-4" /> {t.grammarIntel}</h3>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-3 py-2 text-center">
                <p className="text-base font-extrabold font-mono-num text-[#093D38] dark:text-white">{intel.grammar.totalMistakes}</p>
                <p className="text-[8px] text-[#52615D] dark:text-[#9EC5BE]">{t.mistakesTotal}</p>
              </div>
              <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-3 py-2 text-center">
                <p className="text-base font-extrabold font-mono-num text-[#093D38] dark:text-white">{intel.grammar.weaknesses.filter((w) => w.recurring).length}</p>
                <p className="text-[8px] text-[#52615D] dark:text-[#9EC5BE]">{t.prompts}</p>
              </div>
            </div>
            {intel.grammar.weaknesses.length === 0 ? (
              <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">{t.noWeaknesses}</p>
            ) : (
              <div className="space-y-1.5">
                {intel.grammar.weaknesses.slice(0, 6).map((w) => (
                  <div key={w.category} className="rounded-xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 px-3 py-2 flex items-center gap-2 flex-wrap">
                    <span className={`text-[9px] font-bold rounded-full px-2 py-0.5 ${w.recurring ? 'bg-[#D85A40]/15 text-[#D85A40]' : 'bg-[#0E4F47]/10 dark:bg-white/10 text-[#52615D] dark:text-[#9EC5BE]'}`}>
                      {w.recurring ? t.recurring : t.isolated}
                    </span>
                    <span className="text-xs font-bold text-[#093D38] dark:text-white">{mistakeCategoryLabelAr(w.category)}</span>
                    <span className="text-[10px] font-mono-num text-[#52615D] dark:text-[#9EC5BE]">×{w.totalCount}</span>
                    {w.trend !== 'fresh' && (
                      <span className={`text-[9px] font-bold inline-flex items-center gap-0.5 ${w.trend === 'improving' ? 'text-emerald-600 dark:text-emerald-400' : w.trend === 'rising' ? 'text-[#D85A40]' : 'text-[#52615D] dark:text-[#9EC5BE]'}`}>
                        {w.trend === 'rising' && <ArrowUpRight className="w-3 h-3" />}
                        {w.trend === 'rising' ? t.rising : w.trend === 'improving' ? t.improving : t.stable}
                      </span>
                    )}
                    {w.examplePromptDe && (
                      <span className="text-[10px] font-german text-[#52615D] dark:text-[#9EC5BE] truncate max-w-[46%]" dir="ltr" lang="de">
                        {w.examplePromptDe}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recommendations with reasons */}
          <div className={card}>
            <h3 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5 mb-2.5"><Lightbulb className="w-4 h-4" /> {t.recommendations}</h3>
            <div className="space-y-2">
              {intel.recommendations.map((rec, i) => {
                const Icon = REC_ICON[rec.icon] || Brain;
                return (
                  <div key={rec.id} className={`rounded-2xl border px-3.5 py-3 flex items-start gap-3 ${i === 0 ? 'border-[#E8C35A]/60 bg-[#FFF9E8]/50 dark:bg-[#3A2E05]/25' : 'border-[#0D4A42]/12 dark:border-[#3EF2DF]/20'}`}>
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${i === 0 ? 'bg-gradient-to-br from-[#E8C35A] to-[#C8962E] text-[#041B18]' : 'bg-[#0E4F47]/10 dark:bg-white/10 text-[#0E4F47] dark:text-[#3EF2DF]'}`}>
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-[#093D38] dark:text-white">{rec.titleAr}</p>
                      <p className="text-[10px] text-[#52615D] dark:text-[#9EC5BE] leading-relaxed mt-0.5">
                        <span className="font-bold">{t.reasonLabel}</span> {rec.reasonAr}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => executeRec(rec)}
                      className="rounded-xl bg-[#093D38] dark:bg-[#E8C35A] text-white dark:text-[#041B18] px-3 py-1.5 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {t.startPractice} <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Today's priorities */}
          {intel.todayPriorities.length > 0 && (
            <div className="rounded-3xl border-2 border-[#E8C35A]/50 bg-gradient-to-br from-[#FFF9E8] to-[#FAF7F0] dark:from-[#3A2E05]/30 dark:to-[#05231F] p-4 space-y-2">
              <h3 className="text-xs font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-center gap-1.5"><Flame className="w-4 h-4" /> {t.priorities}</h3>
              {intel.todayPriorities.map((p, i) => (
                <div key={p.id} className="flex items-start gap-2.5 rounded-xl bg-white/60 dark:bg-white/6 px-3 py-2">
                  <span className="w-5 h-5 rounded-full bg-[#E8C35A] text-[#041B18] text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold text-[#093D38] dark:text-white">{p.labelAr}</p>
                    <p className="text-[10px] text-[#52615D] dark:text-[#9EC5BE]">{p.detailAr}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Skill balance */}
          <div className={card}>
            <h3 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5 mb-3"><Scale className="w-4 h-4" /> {t.skills}</h3>
            <div className="space-y-2">
              {intel.skills.map((s) => {
                const Icon = SKILL_ICON[s.skill] || Activity;
                return (
                  <div key={s.skill} className="flex items-center gap-2.5">
                    <Icon className="w-3.5 h-3.5 text-[#52615D] dark:text-[#9EC5BE] shrink-0" />
                    <span className="text-[10px] font-bold text-[#093D38] dark:text-white w-14 shrink-0">{t[s.skill as keyof typeof t] as string}</span>
                    <div className="flex-1 h-2 rounded-full bg-[#0D4A42]/10 dark:bg-white/10 overflow-hidden flex">
                      <div className="h-full bg-[#0E4F47] dark:bg-[#3EF2DF]" style={{ width: `${(s.minutesLast7Days / skillMax) * 100}%` }} />
                      <div className="h-full bg-[#0E4F47]/30 dark:bg-[#3EF2DF]/30" style={{ width: `${(s.minutesPrev7Days / skillMax) * 100}%` }} />
                    </div>
                    <span className="text-[9px] font-mono-num text-[#52615D] dark:text-[#9EC5BE] w-16 text-end">{s.minutesLast7Days} {t.minutes}</span>
                    {typeof s.avgScorePct === 'number' && <span className="text-[9px] font-bold text-[#C8962E] w-9 text-end">{s.avgScorePct}%</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {practiceMode && (
        <VocabularyPracticeModal lang={lang} mode={practiceMode} words={vocabList} onClose={() => setPracticeMode(null)} />
      )}
    </div>
  );
};
