// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Explain My Answer panel (Pillar 2 UI)
// Elegant contextual explanation experience: result analysis, error
// diagnosis, grammar visualization, rule explanation, examples, and an
// understanding check — with adaptive explanation language (5.3).
// ---------------------------------------------------------------------------

import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Check,
  ChevronDown,
  CircleAlert,
  Lightbulb,
  Loader2,
  MessagesSquare,
  RefreshCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  explainMyAnswer,
  getExplanationLanguagePref,
  setExplanationLanguagePref,
  type ExplainAnswerResponse,
  type ExplanationLanguagePref,
} from '../../services/explainAnswerApi';
import type { CEFRLevel, UILanguage } from '../../types/media';

const L = {
  ar: {
    title: 'اشرح إجابتي',
    subtitle: 'معلّمك الذكي يشرح سبب الخطأ بالضبط — لا مجرد "إجابة خاطئة"',
    yourAnswer: 'إجابتك',
    correctAnswer: 'الإجابة الصحيحة',
    wrongAnswerBadge: 'غير صحيحة',
    diagnosis: 'تشخيص الخطأ',
    rule: 'القاعدة وراء الإجابة',
    examples: 'أمثلة إضافية من القاعدة نفسها',
    understandingCheck: 'تحقّق من فهمك — سؤال موجّه للخطأ نفسه',
    followUpCorrect: 'أحسنت! فهمت القاعدة.',
    followUpWrong: 'ليس بعد — راجع القاعدة أعلاه ثم حاول مجدداً.',
    language: 'لغة الشرح',
    langAuto: 'تلقائي حسب مستواي',
    langAr: 'عربي أولاً',
    langBalanced: 'متوازن عربي/ألماني',
    langDe: 'ألماني أولاً',
    retry: 'أعد توليد الشرح',
    loading: 'يحلّل إجابتك…',
    error: 'تعذر توليد الشرح الآن — حاول مرة أخرى.',
    close: 'إغلاق',
    aiPowered: 'تحليل بالذكاء الاصطناعي',
    rulesPowered: 'تحليل بقواعد اللغة الحتمية',
    noFollowUp: '—',
  },
  de: {
    title: 'Erkläre meine Antwort',
    subtitle: 'Dein KI-Tutor erklärt genau, warum die Antwort falsch war',
    yourAnswer: 'Deine Antwort',
    correctAnswer: 'Richtige Antwort',
    wrongAnswerBadge: 'falsch',
    diagnosis: 'Fehlerdiagnose',
    rule: 'Die Regel dahinter',
    examples: 'Weitere Beispiele',
    understandingCheck: 'Verständnis-Check',
    followUpCorrect: 'Super — verstanden!',
    followUpWrong: 'Noch nicht — lies die Regel und versuche es erneut.',
    language: 'Erklärungssprache',
    langAuto: 'Automatisch (Niveau)', langAr: 'Arabisch zuerst', langBalanced: 'Balanciert', langDe: 'Deutsch zuerst',
    retry: 'Neu erklären', loading: 'Antwort wird analysiert…', error: 'Erklärung fehlgeschlagen — bitte erneut versuchen.',
    close: 'Schließen', aiPowered: 'KI-Analyse', rulesPowered: 'Deterministische Regel-Analyse', noFollowUp: '—',
  },
  en: {
    title: 'Explain My Answer',
    subtitle: 'Your AI tutor explains exactly why the answer was wrong',
    yourAnswer: 'Your answer',
    correctAnswer: 'Correct answer',
    wrongAnswerBadge: 'incorrect',
    diagnosis: 'Error diagnosis',
    rule: 'The rule behind it',
    examples: 'More examples of the same rule',
    understandingCheck: 'Understanding check — targeting this exact mistake',
    followUpCorrect: 'Well done — understood!',
    followUpWrong: 'Not yet — review the rule above and try again.',
    language: 'Explanation language',
    langAuto: 'Auto (by level)', langAr: 'Arabic-first', langBalanced: 'Balanced', langDe: 'German-first',
    retry: 'Regenerate', loading: 'Analyzing your answer…', error: 'Explanation failed — try again.',
    close: 'Close', aiPowered: 'AI analysis', rulesPowered: 'Deterministic rule analysis', noFollowUp: '—',
  },
} as const;

function TokenLine({ tokens, dir }: { tokens: Array<{ t: string; focus?: boolean; wrong?: boolean; correct?: boolean }>; dir: 'ltr' | 'rtl' }) {
  return (
    <p dir={dir} lang="de" className="font-german text-sm leading-loose">
      {tokens.map((tok, i) => {
        if (tok.wrong) {
          return (
            <span key={i} className="inline-flex flex-col items-center mx-0.5">
              <span className="bg-[#D85A40]/18 text-[#D85A40] rounded-md px-1.5 py-0.5 font-bold line-through decoration-[#D85A40]/70">{tok.t}</span>
              <span className="text-[8px] font-bold text-[#D85A40] mt-0.5">✕</span>
            </span>
          );
        }
        if (tok.correct) {
          return (
            <span key={i} className="inline-flex flex-col items-center mx-0.5">
              <span className="bg-emerald-500/16 text-emerald-700 dark:text-emerald-300 rounded-md px-1.5 py-0.5 font-bold">{tok.t}</span>
              <span className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">✓</span>
            </span>
          );
        }
        if (tok.focus) {
          return (
            <span key={i} className="bg-[#E8C35A]/22 text-[#6E4F12] dark:text-[#FBE8A6] rounded-md px-1.5 py-0.5 font-bold mx-0.5">{tok.t}</span>
          );
        }
        return <span key={i} className="mx-1 text-[#093D38] dark:text-white">{tok.t}</span>;
      })}
    </p>
  );
}

export interface ExplainMyAnswerPayload {
  promptDe: string;
  contextDe?: string;
  correctAnswer: string;
  userAnswer: string;
  cefrLevel?: CEFRLevel;
  sectionHint?: string;
}

export const ExplainMyAnswerPanel: React.FC<{ payload: ExplainMyAnswerPayload; lang: UILanguage; onClose: () => void }> = ({ payload, lang, onClose }) => {
  const t = L[lang];
  const [pref, setPref] = useState<ExplanationLanguagePref>(() => getExplanationLanguagePref());
  const [result, setResult] = useState<ExplainAnswerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [followUpPick, setFollowUpPick] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    explainMyAnswer({ ...payload, languagePref: pref })
      .then((res) => {
        if (alive) setResult(res);
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, pref]);

  const speak = (text: string) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'de-DE';
      u.rate = 0.88;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* TTS unavailable */
    }
  };

  const fu = result?.followUp || null;
  const followUpDone = followUpPick !== null;

  return (
    <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-xl max-h-[92vh] sm:max-h-[86vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#0D4A42]/25 dark:border-[#3EF2DF]/35 bg-[#FAF7F0] dark:bg-[#05231F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-gradient-to-br from-[#093D38] to-[#0D4A42] text-[#F7F3EA] p-4 rounded-t-3xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold inline-flex items-center gap-2">
                <MessagesSquare className="w-4.5 h-4.5 text-[#E8C35A]" /> {t.title}
              </h3>
              <p className="text-[10px] text-[#FBE8A6]/85 mt-0.5">{t.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <select
                  value={pref}
                  onChange={(e) => {
                    const v = e.target.value as ExplanationLanguagePref;
                    setPref(v);
                    setExplanationLanguagePref(v);
                  }}
                  className="appearance-none rounded-lg bg-white/12 text-[10px] font-bold text-white px-2.5 py-1.5 pe-6 focus:outline-none cursor-pointer [&>option]:text-[#093D38]"
                >
                  <option value="auto">{t.langAuto}</option>
                  <option value="ar_first">{t.langAr}</option>
                  <option value="balanced">{t.langBalanced}</option>
                  <option value="de_first">{t.langDe}</option>
                </select>
                <ChevronDown className="w-3 h-3 absolute end-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <button type="button" onClick={onClose} className="text-white/70 hover:text-white cursor-pointer" aria-label={t.close}><X className="w-4.5 h-4.5" /></button>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-3.5">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-bold text-[#52615D] dark:text-[#9EC5BE]">
              <Loader2 className="w-4 h-4 animate-spin" /> {t.loading}
            </div>
          )}

          {error && !loading && (
            <div className="text-center space-y-3 py-6">
              <CircleAlert className="w-6 h-6 text-[#D85A40] mx-auto" />
              <p className="text-xs font-bold text-[#D85A40]">{t.error}</p>
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="rounded-lg bg-[#093D38] text-white px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <RefreshCcw className="w-3.5 h-3.5" /> {t.retry}
              </button>
            </div>
          )}

          {result && !loading && (
            <>
              {/* 1 — Result analysis with grammar visualization */}
              <section className="rounded-2xl border border-[#D85A40]/30 bg-[#D85A40]/6 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold text-[#D85A40] inline-flex items-center gap-1.5"><CircleAlert className="w-4 h-4" /> {t.wrongAnswerBadge}</p>
                  <span className="text-[9px] font-bold rounded-full bg-white/50 dark:bg-white/10 px-2 py-0.5 text-[#52615D] dark:text-[#9EC5BE]">
                    {result.deterministic ? t.rulesPowered : t.aiPowered}
                  </span>
                </div>
                <div className="rounded-xl bg-white/70 dark:bg-[#03201D]/90 px-3 py-2.5 space-y-1.5">
                  <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.yourAnswer}:</p>
                  {result.wrongTokens.length ? (
                    <TokenLine tokens={result.wrongTokens} dir="ltr" />
                  ) : (
                    <p dir="ltr" className="font-german text-sm text-[#D85A40] font-bold">{payload.userAnswer}</p>
                  )}
                </div>
                <div className="rounded-xl bg-white/70 dark:bg-[#03201D]/90 px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300">{t.correctAnswer}:</p>
                    <button type="button" onClick={() => speak(payload.correctAnswer)} className="text-[#0E4F47] dark:text-[#3EF2DF] cursor-pointer"><Volume2 className="w-3.5 h-3.5" /></button>
                  </div>
                  {result.correctTokens.length ? (
                    <TokenLine tokens={result.correctTokens} dir="ltr" />
                  ) : (
                    <p dir="ltr" className="font-german text-sm text-emerald-700 dark:text-emerald-300 font-bold">{payload.correctAnswer}</p>
                  )}
                </div>
              </section>

              {/* 2 + 4 — Diagnosis and rule (language-adaptive) */}
              <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/25 bg-white/60 dark:bg-[#03201D]/80 p-3.5 space-y-2">
                <p className="text-[11px] font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5"><Lightbulb className="w-4 h-4" /> {t.diagnosis}</p>
                <p className="text-xs leading-relaxed text-[#093D38] dark:text-white">
                  {result.languageUsed === 'de_first' ? result.diagnosisDe : result.diagnosisAr}
                </p>
                {result.languageUsed === 'de_first' && result.diagnosisAr && (
                  <p className="text-[10px] text-[#52615D] dark:text-[#9EC5BE] border-t border-[#0D4A42]/10 dark:border-white/10 pt-1.5">{result.diagnosisAr}</p>
                )}
                <div className="border-t border-[#0D4A42]/10 dark:border-white/10 pt-2">
                  <p className="text-[11px] font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> {t.rule}</p>
                  <p className="text-xs leading-relaxed text-[#093D38] dark:text-white mt-1">
                    {result.languageUsed === 'de_first' ? result.ruleSummaryDe : result.ruleSummaryAr}
                  </p>
                  {result.languageUsed !== 'de_first' && result.ruleSummaryDe && result.languageUsed === 'balanced' && (
                    <p dir="ltr" className="text-[10px] font-german text-[#0E4B4B] dark:text-[#7FF9EB] mt-1">{result.ruleSummaryDe}</p>
                  )}
                </div>
              </section>

              {/* 5 — Additional examples */}
              {result.examples.length > 0 && (
                <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/25 p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold text-[#093D38] dark:text-[#E8C35A]">{t.examples}</p>
                  {result.examples.map((ex, i) => (
                    <div key={i} className="rounded-xl bg-white/70 dark:bg-[#03201D]/90 px-3 py-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p dir="ltr" lang="de" className="font-german text-xs font-bold text-[#0E4B4B] dark:text-[#7FF9EB]">{ex.de}</p>
                        {ex.ar && <p dir="rtl" className="text-[10px] text-[#D85A40] dark:text-[#FF957E] mt-0.5">{ex.ar}</p>}
                      </div>
                      <button type="button" onClick={() => speak(ex.de)} className="text-[#0E4F47] dark:text-[#3EF2DF] shrink-0 cursor-pointer"><Volume2 className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </section>
              )}

              {/* 6 — Understanding check */}
              {fu && (
                <section className="rounded-2xl border-2 border-[#E8C35A]/50 bg-[#FFF9E8]/60 dark:bg-[#3A2E05]/25 p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-center gap-1.5"><BadgeCheck className="w-4 h-4" /> {t.understandingCheck}</p>
                  <p dir="ltr" lang="de" className="font-german text-sm font-bold text-[#093D38] dark:text-white">{fu.questionDe}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {fu.options.map((opt, i) => {
                      const picked = followUpPick === i;
                      const isCorrect = i === fu.correctIndex;
                      const showState = followUpDone && (picked || isCorrect);
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => !followUpDone && setFollowUpPick(i)}
                          dir="ltr"
                          className={`rounded-lg border px-2 py-2 text-xs font-bold transition-colors ${
                            showState
                              ? isCorrect
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                : 'bg-[#D85A40]/12 text-[#D85A40] border-[#D85A40]/40'
                              : 'border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 text-[#093D38] dark:text-white hover:bg-[#0E4F47]/8 cursor-pointer'
                          } ${followUpDone ? 'cursor-default' : ''}`}
                        >
                          {opt} {showState && isCorrect && <Check className="w-3 h-3 inline" />}
                        </button>
                      );
                    })}
                  </div>
                  {followUpDone && (
                    <p className={`text-[11px] font-bold ${followUpPick === fu.correctIndex ? 'text-emerald-700 dark:text-emerald-300' : 'text-[#D85A40]'}`}>
                      {followUpPick === fu.correctIndex ? t.followUpCorrect : t.followUpWrong}
                      {followUpPick !== fu.correctIndex && fu.explanationAr ? ` — ${fu.explanationAr}` : ''}
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
