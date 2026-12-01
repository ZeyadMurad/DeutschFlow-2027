// DeutschFlow Phase 3 — Real-Life Germany Scenarios (Brief §5).
// Immersive AI roleplay: scenario discovery, the conversation workspace with
// character identity and voice/text input, and the focused post-session
// learning report. Completion flows back into Phase 2 (activity, XP,
// mistakes → Explain My Answer / Adaptive Learning).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  Trophy,
  Volume2,
  X,
} from 'lucide-react';
import {
  fetchRoleplayCatalog,
  fetchRoleplayHistory,
  finishRoleplaySession,
  requestRoleplaySuggestion,
  sendRoleplayTurn,
  startRoleplaySession,
  type RoleplayCatalog,
  type RoleplayScenarioMeta,
  type RoleplayTurnResponse,
} from '../../services/phase3Api';
import { useUserData } from '../../context/UserDataContext';
import type { CEFRLevel, RoleplayFeedbackReport, RoleplaySessionRecord, UILanguage } from '../../types/media';

interface RoleplayHistoryPayload {
  sessions: RoleplaySessionRecord[];
  stats: { totalCompleted: number; averageScorePct: number | null; categoriesTouched: string[] };
}

const T = {
  ar: {
    title: 'سيناريوهات ألمانيا الواقعية',
    subtitle: 'تدرّب على محادثات حقيقية مع شخصيات AI في مواقف يومية ألمانية',
    categories: 'الفئات',
    allScenarios: 'كل السيناريوهات',
    level: 'المستوى',
    minutes: 'دقيقة',
    objective: 'الهدف التواصلي',
    vocab: 'مفردات مهمة',
    phrases: 'عبارات مفيدة',
    start: 'ابدأ السيناريو',
    loading: 'جاري التحميل…',
    charSpeaking: 'يتحدث الآن…',
    yourTurn: 'اكتب ردك بالألمانية…',
    send: 'إرسال',
    holdMic: 'اضغط للتحدث',
    listening: 'أستمع إليك…',
    voiceUnsupported: 'الإدخال الصوتي غير مدعوم في هذا المتصفح — استخدم الكتابة.',
    voiceError: 'لم أتمكن من التعرف على الكلام. حاول مرة أخرى أو اكتب.',
    hint: 'تلميح',
    phrase: 'عبارة مقترحة',
    vocabHint: 'مفردات',
    grammarHint: 'قاعدة',
    translation: 'ترجمة',
    finish: 'إنهاء وعرض التقرير',
    report: 'تقرير الأداء',
    reportScore: 'نجاح التواصل',
    vocabPerf: 'أداء المفردات',
    grammarIssues: 'ملاحظات القواعد',
    corrected: 'جمل مهمة مصحّحة',
    expressions: 'عبارات مفيدة من الجلسة',
    nextScenario: 'السيناريو المقترح',
    summary: 'الملخص',
    saved: 'تم الحفظ في مفرداتك ✓',
    saveWord: 'حفظ الكلمة',
    charRole: 'الشخصية',
    session: 'جلسة التدريب',
    exit: 'خروج',
    restart: 'إعادة',
    newSession: 'جلسة جديدة',
    history: 'جلساتي السابقة',
    noHistory: 'لا توجد جلسات مكتملة بعد — ابدأ أول سيناريو!',
    avgScore: 'متوسط الأداء',
    completed: 'جلسة مكتملة',
    translate: 'ترجم',
    hideTranslation: 'إخفاء',
    objectiveAchieved: 'تم تحقيق الهدف!',
    aiError: 'محادثة الذكاء الاصطناعي غير متاحة حالياً — أعد المحاولة بعد لحظات.',
    yourLast: 'ردك الأخير',
    correction: 'الصحيح',
    scenarioObjective: 'هدف السيناريو',
  },
  en: {
    title: 'Real-Life Germany Scenarios',
    subtitle: 'Practice real German conversations with AI characters in everyday situations',
    categories: 'Categories',
    allScenarios: 'All scenarios',
    level: 'Level',
    minutes: 'min',
    objective: 'Communication objective',
    vocab: 'Key vocabulary',
    phrases: 'Useful phrases',
    start: 'Start scenario',
    loading: 'Loading…',
    charSpeaking: 'Speaking…',
    yourTurn: 'Type your reply in German…',
    send: 'Send',
    holdMic: 'Tap to speak',
    listening: 'Listening…',
    voiceUnsupported: 'Voice input not supported in this browser — use typing.',
    voiceError: 'Speech not recognized. Try again or type instead.',
    hint: 'Hint',
    phrase: 'Phrase starter',
    vocabHint: 'Vocabulary',
    grammarHint: 'Grammar',
    translation: 'Translation',
    finish: 'Finish & view report',
    report: 'Performance report',
    reportScore: 'Communication success',
    vocabPerf: 'Vocabulary performance',
    grammarIssues: 'Grammar notes',
    corrected: 'Key corrected sentences',
    expressions: 'Useful expressions from the session',
    nextScenario: 'Recommended next scenario',
    summary: 'Summary',
    saved: 'Saved to your vocabulary ✓',
    saveWord: 'Save word',
    charRole: 'Character',
    session: 'Practice session',
    exit: 'Exit',
    restart: 'Restart',
    newSession: 'New session',
    history: 'My previous sessions',
    noHistory: 'No completed sessions yet — start your first scenario!',
    avgScore: 'Average score',
    completed: 'Completed',
    translate: 'Translate',
    hideTranslation: 'Hide',
    objectiveAchieved: 'Objective achieved!',
    aiError: 'The AI conversation is temporarily unavailable — please retry shortly.',
    yourLast: 'Your last reply',
    correction: 'Corrected',
    scenarioObjective: 'Scenario objective',
  },
  de: {
    title: 'Real-Life Deutschland Szenarien',
    subtitle: 'Übe echte deutsche Gespräche mit KI-Charakteren in alltäglichen Situationen',
    categories: 'Kategorien',
    allScenarios: 'Alle Szenarien',
    level: 'Niveau',
    minutes: 'Min',
    objective: 'Kommunikationsziel',
    vocab: 'Wichtiger Wortschatz',
    phrases: 'Nützliche Sätze',
    start: 'Szenario starten',
    loading: 'Lädt…',
    charSpeaking: 'Spricht…',
    yourTurn: 'Schreibe deine Antwort auf Deutsch…',
    send: 'Senden',
    holdMic: 'Zum Sprechen tippen',
    listening: 'Ich höre…',
    voiceUnsupported: 'Spracheingabe nicht unterstützt — bitte tippen.',
    voiceError: 'Sprache nicht erkannt. Versuche es erneut oder tippe.',
    hint: 'Tipp',
    phrase: 'Satzanfänger',
    vocabHint: 'Vokabeln',
    grammarHint: 'Grammatik',
    translation: 'Übersetzung',
    finish: 'Abschließen & Bericht',
    report: 'Leistungsbericht',
    reportScore: 'Kommunikationserfolg',
    vocabPerf: 'Wortschatz-Leistung',
    grammarIssues: 'Grammatik-Notizen',
    corrected: 'Korrigierte Schlüsselsätze',
    expressions: 'Nützliche Wendungen',
    nextScenario: 'Empfohlenes Szenario',
    summary: 'Zusammenfassung',
    saved: 'Zum Wortschatz gespeichert ✓',
    saveWord: 'Wort speichern',
    charRole: 'Charakter',
    session: 'Übungssitzung',
    exit: 'Beenden',
    restart: 'Neustart',
    newSession: 'Neue Sitzung',
    history: 'Meine Sitzungen',
    noHistory: 'Noch keine abgeschlossenen Sitzungen — starte dein erstes Szenario!',
    avgScore: 'Durchschnitt',
    completed: 'Abgeschlossen',
    translate: 'Übersetzen',
    hideTranslation: 'Ausblenden',
    objectiveAchieved: 'Ziel erreicht!',
    aiError: 'Die KI ist gerade nicht verfügbar — bitte kurz erneut versuchen.',
    yourLast: 'Deine letzte Antwort',
    correction: 'Korrektur',
    scenarioObjective: 'Szenarioziel',
  },
} as const;

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
};

function useSpeechRecognition(lang: 'ar' | 'en' | 'de') {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const start = useCallback(
    (onFinal: (text: string) => void) => {
      const w = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) return false;
      try {
        const rec = new Ctor();
        rec.lang = 'de-DE';
        rec.continuous = false;
        rec.interimResults = false;
        rec.onresult = (event) => {
          let text = '';
          for (let i = 0; i < event.results.length; i += 1) {
            const res = event.results[i];
            const alt = res && res[0];
            if (alt?.transcript) text += alt.transcript;
          }
          const clean = text.trim();
          setTranscript(clean);
          if (clean) onFinal(clean);
        };
        rec.onerror = () => {
          setListening(false);
        };
        rec.onend = () => setListening(false);
        recRef.current = rec;
        setTranscript('');
        rec.start();
        setListening(true);
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const stop = useCallback(() => {
    recRef.current?.stop();
    setListening(false);
  }, []);

  return { supported, listening, transcript, start, stop, clear: () => setTranscript('') };
}

function speakGerman(text: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch {
    /* voice playback unavailable */
  }
}

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const RoleplaySection: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  onNavigate?: (sec: 'dictionary' | 'mining' | 'library') => void;
}> = ({ lang, onBack, onNavigate }) => {
  const t = T[lang];
  const { learnerProfile, addVocab, logLearningActivity } = useUserData();
  const [catalog, setCatalog] = useState<RoleplayCatalog | null>(null);
  const [history, setHistory] = useState<RoleplayHistoryPayload | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Session state
  const [session, setSession] = useState<RoleplaySessionRecord | null>(null);
  const [scenario, setScenario] = useState<RoleplayScenarioMeta | null>(null);
  const [levelOverride, setLevelOverride] = useState<CEFRLevel | null>(null);
  const [busy, setBusy] = useState(false);
  const [inputText, setInputText] = useState('');
  const [turnHint, setTurnHint] = useState<{ de?: string; ar?: string } | null>(null);
  const [lastEval, setLastEval] = useState<RoleplayTurnResponse['evaluation'] | null>(null);
  const [objectivePct, setObjectivePct] = useState(0);
  const [objectiveDone, setObjectiveDone] = useState(false);
  const [report, setReport] = useState<RoleplayFeedbackReport | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<{ de: string; ar?: string } | null>(null);
  const [suggestionKind, setSuggestionKind] = useState<'phrase' | 'vocab' | 'grammar' | 'translation'>('phrase');
  const [showTranslations, setShowTranslations] = useState(true);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [turnError, setTurnError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const voice = useSpeechRecognition(lang);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cat, hist] = await Promise.all([
        fetchRoleplayCatalog(),
        fetchRoleplayHistory().catch(() => null),
      ]);
      setCatalog(cat);
      setHistory(hist);
    } catch (err) {
      setError((err as Error).message || 'Failed to load scenarios');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [session?.turns.length, busy]);

  const filteredScenarios = useMemo(() => {
    if (!catalog) return [];
    if (activeCategory === 'all') return catalog.scenarios;
    return catalog.scenarios.filter((s) => s.categoryId === activeCategory);
  }, [catalog, activeCategory]);

  const categoryById = useMemo(() => {
    const map = new Map<string, { icon: string; label: string }>();
    catalog?.categories.forEach((c) =>
      map.set(c.id, { icon: c.icon, label: lang === 'ar' ? c.labelAr : lang === 'de' ? c.labelDe : c.labelEn })
    );
    return map;
  }, [catalog, lang]);

  const startScenario = useCallback(
    async (sc: RoleplayScenarioMeta) => {
      setBusy(true);
      setError(null);
      try {
        const res = await startRoleplaySession({
          scenarioId: sc.id,
          cefrLevel: levelOverride || learnerProfile?.cefrLevel || undefined,
        });
        setSession(res.session);
        setScenario(sc);
        setObjectivePct(0);
        setObjectiveDone(false);
        setReport(null);
        setTurnHint(null);
        setLastEval(null);
        setTurnError(null);
        startedAtRef.current = Date.now();
      } catch (err) {
        setError((err as Error).message || t.aiError);
      } finally {
        setBusy(false);
      }
    },
    [levelOverride, learnerProfile?.cefrLevel, t.aiError]
  );

  const sendTurn = useCallback(
    async (text: string) => {
      if (!session || !text.trim() || busy) return;
      setBusy(true);
      setTurnError(null);
      try {
        const res = await sendRoleplayTurn({ sessionId: session.sessionId, text: text.trim() });
        setSession((prev) =>
          prev
            ? {
                ...prev,
                turns: [
                  ...prev.turns,
                  { role: 'learner', textDe: text.trim(), at: new Date().toISOString(), evaluation: res.evaluation },
                  { role: 'character', textDe: res.reply.textDe, translationAr: res.reply.translationAr, at: new Date().toISOString() },
                ],
              }
            : prev
        );
        setLastEval(res.evaluation);
        setTurnHint(res.hint);
        setObjectivePct(res.objectiveProgressPct);
        setObjectiveDone(res.objectiveAchieved);
        setInputText('');
        speakGerman(res.reply.textDe);
      } catch (err) {
        const code = (err as { code?: string }).code;
        setTurnError(code === 'AI_UNAVAILABLE' || code === 'AI_EMPTY' ? t.aiError : (err as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [session, busy, t.aiError]
  );

  const requestSuggestion = useCallback(
    async (kind: typeof suggestionKind) => {
      if (!session) return;
      setSuggestionKind(kind);
      try {
        const res = await requestRoleplaySuggestion(session.sessionId, kind);
        setSuggestion({ de: res.de, ar: res.ar });
      } catch {
        setSuggestion(null);
      }
    },
    [session]
  );

  const finishSession = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    try {
      const res = await finishRoleplaySession({
        sessionId: session.sessionId,
        durationSeconds: Math.round((Date.now() - startedAtRef.current) / 1000),
      });
      const fb = res.session.feedback;
      if (fb) setReport(fb);
      setReportOpen(true);
      void loadCatalog(); // refresh history stats
    } catch (err) {
      setTurnError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [session, loadCatalog]);

  const saveVocabFromReport = useCallback(
    (word: string) => {
      if (!scenario) return;
      addVocab({
        word,
        translation: '—',
        sentence: scenario.keyVocabulary.find((v) => v.de === word)?.de || '',
        sourceTitle: scenario.titleDe,
        collections: ['roleplay'],
      });
      setSavedKeys((prev) => new Set([...prev, word]));
    },
    [scenario, addVocab]
  );

  // ----------------------------- Discovery view -----------------------------
  if (!session) {
    return (
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-32">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 flex items-center justify-center cursor-pointer hover:border-[#C8962E]"
              aria-label="back"
            >
              {lang === 'ar' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
            <div>
              <h1 className="text-lg sm:text-xl font-editorial font-bold text-[#093D38] dark:text-white">{t.title}</h1>
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {CEFR_LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevelOverride(lv === levelOverride ? null : lv)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                  levelOverride === lv
                    ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                    : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE]'
                }`}
                title={`${t.level}: ${lv}`}
              >
                {lv}
              </button>
            ))}
          </div>
        </div>

        {levelOverride && (
          <div className="mb-3 rounded-xl bg-[#FFF9E8] dark:bg-[#3A2E05]/50 border border-[#C8962E]/30 px-3 py-2 text-xs text-[#6E4F12] dark:text-[#FBE8A6]">
            {lang === 'ar'
              ? `تم ضبط مستوى المحادثة على ${levelOverride} بدلاً من مستوى ملفك (${learnerProfile?.cefrLevel || 'A1'}).`
              : lang === 'de'
              ? `Gesprächsniveau auf ${levelOverride} gesetzt (Profil: ${learnerProfile?.cefrLevel || 'A1'}).`
              : `Conversation level set to ${levelOverride} (profile: ${learnerProfile?.cefrLevel || 'A1'}).`}
          </div>
        )}

        {/* Category chips */}
        <div className="flex flex-wrap gap-1.5 mb-4">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer border ${
              activeCategory === 'all'
                ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
            }`}
          >
            {t.allScenarios}
          </button>
          {catalog?.categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCategory(c.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer border ${
                activeCategory === c.id
                  ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                  : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
              }`}
            >
              <span className="me-1">{c.icon}</span>
              {lang === 'ar' ? c.labelAr : lang === 'de' ? c.labelDe : c.labelEn}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#52615D] dark:text-[#9EC5BE]">
            <Loader2 className="w-4 h-4 animate-spin" /> {t.loading}
          </div>
        ) : error ? (
          <div className="text-center py-16 text-sm text-[#B0463C] dark:text-[#FF957E]">{error}</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredScenarios.map((sc) => (
              <div key={sc.id} className="df-card rounded-2xl overflow-hidden border border-transparent hover:border-[#C8962E]/50 transition-colors">
                <div
                  className="h-20 flex items-center justify-center text-3xl relative"
                  style={{
                    background: `linear-gradient(135deg, ${categoryById.get(sc.categoryId)?.icon ? '' : '#0D4A42'}33, transparent)`,
                  }}
                >
                  <span className="text-4xl">{categoryById.get(sc.categoryId)?.icon || '🎬'}</span>
                  <span className="absolute top-2 end-2 px-2 py-0.5 rounded-full bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] text-[10px] font-bold font-mono-num">
                    {sc.cefrLevel}
                  </span>
                </div>
                <div className="p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#C8962E] dark:text-[#E8C35A] mb-1">
                    {categoryById.get(sc.categoryId)?.label}
                  </p>
                  <h3 className="text-sm font-bold text-[#093D38] dark:text-white font-german" dir="ltr">
                    {sc.titleDe}
                  </h3>
                  <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] line-clamp-2 mt-1">
                    {lang === 'ar' ? sc.descriptionAr : lang === 'de' ? sc.descriptionDe : sc.descriptionEn}
                  </p>
                  <div className="flex items-center gap-2 mt-2 text-[10px] font-mono-num text-[#52615D]/80 dark:text-[#9EC5BE]/80">
                    <Clock className="w-3 h-3" /> {sc.estimatedMinutes} {t.minutes}
                    <Target className="w-3 h-3 ms-2" /> {sc.character.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => void startScenario(sc)}
                    className="mt-3 w-full py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> {t.start}
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Session history */}
        {history && (
          <div className="mt-8">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-bold text-[#093D38] dark:text-white">{t.history}</h2>
              {history.stats.averageScorePct !== null && (
                <span className="text-xs font-mono-num text-[#52615D] dark:text-[#9EC5BE]">
                  {t.avgScore}: <strong className="text-[#C8962E] dark:text-[#E8C35A]">{history.stats.averageScorePct}%</strong>
                </span>
              )}
            </div>
            {history.sessions.length === 0 ? (
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.noHistory}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {history.sessions.slice(0, 10).map((s) => (
                  <span
                    key={s.sessionId}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border ${
                      s.finishedAt
                        ? 'border-[#1F7A46]/30 text-[#1F7A46] dark:text-[#7FE8B0]'
                        : 'border-[#C8962E]/40 text-[#C8962E] dark:text-[#E8C35A]'
                    }`}
                  >
                    {s.finishedAt ? <CheckCircle2 className="w-3 h-3" /> : <RotateCcw className="w-3 h-3" />}
                    {catalog?.scenarios.find((x) => x.id === s.scenarioId)?.titleDe || s.scenarioId}
                    {s.finishedAt && s.feedback ? ` · ${s.feedback.communicationSuccessPct}%` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --------------------------- Conversation view -----------------------------
  const charTurns = session.turns.filter((x) => x.role === 'character').length;
  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 pb-32">
      {/* Session header */}
      <div className="df-card rounded-2xl p-3.5 mb-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setSession(null)}
          className="w-8 h-8 rounded-lg bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 flex items-center justify-center cursor-pointer"
          aria-label={t.exit}
        >
          <X className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] uppercase tracking-wider text-[#C8962E] dark:text-[#E8C35A] font-bold">{t.session}</p>
          <h2 className="text-sm font-bold text-[#093D38] dark:text-white truncate font-german" dir="ltr">
            {scenario?.titleDe}
          </h2>
          <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">
            {t.charRole}: <strong>{scenario?.character.name}</strong> — {scenario?.character.role} · CEFR {session.cefrLevel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-24 h-2 rounded-full bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/12 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#3EF2DF] to-[#E8C35A] transition-all duration-500"
              style={{ width: `${objectivePct}%` }}
            />
          </div>
          <span className="text-[11px] font-mono-num font-bold text-[#093D38] dark:text-[#7FF9EB]">{objectivePct}%</span>
          <button
            type="button"
            onClick={() => void finishSession()}
            disabled={busy}
            className="px-3 py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t.finish}
          </button>
        </div>
      </div>

      {objectiveDone && (
        <div className="mb-3 rounded-xl bg-[#E9FBF0] dark:bg-[#0F3A28]/60 border border-[#1F7A46]/35 px-3.5 py-2.5 text-xs font-bold text-[#1F7A46] dark:text-[#7FE8B0] inline-flex items-center gap-2">
          <Trophy className="w-4 h-4" /> {t.objectiveAchieved}
        </div>
      )}

      {/* Scenario objective + key vocabulary (progressive disclosure) */}
      <details className="df-card rounded-xl px-3.5 py-2.5 mb-3 text-xs">
        <summary className="cursor-pointer font-bold text-[#093D38] dark:text-white inline-flex items-center gap-1.5">
          <Target className="w-3.5 h-3.5 text-[#C8962E]" /> {t.scenarioObjective}
        </summary>
        <p className="mt-2 text-[#52615D] dark:text-[#9EC5BE] leading-relaxed">
          {lang === 'ar' ? scenario?.objectiveAr : lang === 'de' ? scenario?.objectiveDe : scenario?.objectiveEn}
        </p>
        <div className="mt-2.5">
          <p className="font-bold text-[#093D38] dark:text-white mb-1">{t.vocab}</p>
          <div className="flex flex-wrap gap-1.5">
            {scenario?.keyVocabulary.map((v) => (
              <button
                key={v.de}
                type="button"
                onClick={() => {
                  addVocab({
                    word: v.de,
                    translation: v.ar,
                    sentence: '',
                    sourceTitle: scenario.titleDe,
                    collections: ['roleplay'],
                  });
                  setSavedKeys((prev) => new Set([...prev, v.de]));
                }}
                className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                  savedKeys.has(v.de)
                    ? 'border-[#1F7A46]/40 text-[#1F7A46] dark:text-[#7FE8B0]'
                    : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#172320] dark:text-[#E8F3F0] hover:border-[#C8962E]'
                }`}
                title={v.en}
              >
                <strong className="font-german" dir="ltr">{v.de}</strong> — {v.ar}
                {savedKeys.has(v.de) ? ' ✓' : ''}
              </button>
            ))}
          </div>
        </div>
      </details>

      {/* Conversation history */}
      <div ref={scrollRef} className="df-card rounded-2xl p-3.5 h-[46vh] overflow-y-auto df-scrollbar mb-3 space-y-2.5">
        {session.turns.map((turn, i) => (
          <div key={i} className={`flex ${turn.role === 'learner' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                turn.role === 'learner'
                  ? 'bg-[#093D38] text-white dark:bg-[#0A4A42]'
                  : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/12 dark:border-[#3EF2DF]/22'
              }`}
            >
              {turn.role === 'character' && (
                <p className="text-[10px] font-bold text-[#C8962E] dark:text-[#E8C35A] mb-1">{scenario?.character.name}</p>
              )}
              <p className="text-sm leading-relaxed font-german" dir="ltr">
                {turn.textDe}
              </p>
              {turn.role === 'character' && turn.translationAr && showTranslations && (
                <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-1.5 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-1.5">
                  {turn.translationAr}
                </p>
              )}
              {turn.evaluation && turn.evaluation.severity !== 'none' && (
                <div className="mt-1.5 rounded-lg bg-[#FFF9E8] dark:bg-[#3A2E05]/40 border border-[#C8962E]/30 px-2 py-1.5">
                  {turn.evaluation.correctionDe && (
                    <p className="text-[11px]">
                      <strong className="text-[#6E4F12] dark:text-[#FBE8A6]">{t.correction}:</strong>{' '}
                      <span className="font-german" dir="ltr">{turn.evaluation.correctionDe}</span>
                    </p>
                  )}
                  {turn.evaluation.noteAr && <p className="text-[11px] text-[#6E4F12] dark:text-[#FBE8A6]">{turn.evaluation.noteAr}</p>}
                </div>
              )}
              {turn.role === 'character' && (
                <button
                  type="button"
                  onClick={() => speakGerman(turn.textDe)}
                  className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-[#52615D] dark:text-[#9EC5BE] cursor-pointer hover:text-[#C8962E]"
                >
                  <Volume2 className="w-3 h-3" /> {lang === 'ar' ? 'استمع' : lang === 'de' ? 'Anhören' : 'Listen'}
                </button>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl px-3.5 py-2.5 bg-white dark:bg-[#062924] border border-[#3EF2DF]/22 inline-flex items-center gap-2 text-xs text-[#52615D] dark:text-[#9EC5BE]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.charSpeaking}
            </div>
          </div>
        )}
        {turnError && (
          <div className="rounded-xl bg-[#FDECEA] dark:bg-[#3A1208]/50 border border-[#B0463C]/35 px-3 py-2 text-xs text-[#B0463C] dark:text-[#FF957E]">
            {turnError}
            <button type="button" onClick={() => setTurnError(null)} className="ms-2 cursor-pointer underline">
              OK
            </button>
          </div>
        )}
      </div>

      {/* Translation toggle + suggestion chips */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        <button
          type="button"
          onClick={() => setShowTranslations((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer border ${
            showTranslations ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent' : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D]'
          }`}
        >
          <MessageSquareText className="w-3 h-3 inline me-1" />
          {showTranslations ? t.hideTranslation : t.translate}
        </button>
        {(['phrase', 'vocab', 'grammar', 'translation'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => void requestSuggestion(k)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0] inline-flex items-center gap-1 hover:border-[#C8962E]"
          >
            <Lightbulb className="w-3 h-3 text-[#C8962E]" />
            {k === 'phrase' ? t.phrase : k === 'vocab' ? t.vocabHint : k === 'grammar' ? t.grammarHint : t.translation}
          </button>
        ))}
      </div>
      {suggestion && (
        <div className="rounded-xl bg-[#F3F8F6] dark:bg-[#062924] border border-[#3EF2DF]/25 px-3 py-2 mb-2 text-xs">
          <p className="font-german text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
            {suggestion.de}
          </p>
          {suggestion.ar && <p className="text-[#52615D] dark:text-[#9EC5BE] mt-0.5">{suggestion.ar}</p>}
          <button
            type="button"
            onClick={() => {
              setInputText(suggestion.de);
              setSuggestion(null);
            }}
            className="mt-1 text-[11px] font-bold text-[#C8962E] dark:text-[#E8C35A] cursor-pointer hover:underline"
          >
            {lang === 'ar' ? 'استخدمه' : lang === 'de' ? 'Verwenden' : 'Use it'}
          </button>
        </div>
      )}
      {turnHint?.de && (
        <div className="rounded-xl bg-[#FFF9E8] dark:bg-[#3A2E05]/40 border border-[#C8962E]/30 px-3 py-2 mb-2 text-xs text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-start gap-2">
          <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="font-german" dir="ltr">{turnHint.de}</span>
        </div>
      )}

      {/* Input bar */}
      <div className="flex items-end gap-2">
        <textarea
          value={voice.transcript || inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendTurn(voice.transcript || inputText);
            }
          }}
          rows={2}
          dir="ltr"
          placeholder={t.yourTurn}
          className="flex-1 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-sm font-german focus:outline-none focus:border-[#C8962E] resize-none"
        />
        <button
          type="button"
          onClick={() => {
            if (voice.listening) {
              voice.stop();
            } else if (!voice.supported) {
              setTurnError(t.voiceUnsupported);
            } else {
              voice.start((text) => void sendTurn(text));
            }
          }}
          className={`w-11 h-11 rounded-2xl flex items-center justify-center cursor-pointer border transition-colors ${
            voice.listening
              ? 'bg-[#B0463C] border-[#B0463C] text-white animate-pulse'
              : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D]'
          }`}
          title={voice.supported ? t.holdMic : t.voiceUnsupported}
        >
          {voice.listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => void sendTurn(voice.transcript || inputText)}
          disabled={busy || !(voice.transcript || inputText).trim()}
          className="w-11 h-11 rounded-2xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] flex items-center justify-center cursor-pointer disabled:opacity-50"
          aria-label={t.send}
        >
          <Send className="w-5 h-5 rtl:-scale-x-100" />
        </button>
      </div>
      {voice.listening && <p className="text-[11px] text-[#B0463C] mt-1.5 font-bold">{t.listening}</p>}
      {!voice.supported && <p className="text-[11px] text-[#52615D] mt-1.5">{t.voiceUnsupported}</p>}

      {/* Report modal */}
      {reportOpen && report && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setReportOpen(false)}>
          <div className="df-card w-full max-w-lg rounded-2xl max-h-[85vh] overflow-y-auto df-scrollbar p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[#093D38] dark:text-white inline-flex items-center gap-2">
                <BookOpenText className="w-5 h-5 text-[#C8962E]" /> {t.report}
              </h3>
              <button type="button" onClick={() => { setReportOpen(false); setSession(null); }} className="cursor-pointer text-[#52615D]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-gradient-to-r from-[#052622] to-[#0A3730] text-white p-4 mb-4 flex items-center gap-4">
              <div className="w-16 h-16 rounded-full border-4 border-[#E8C35A] flex items-center justify-center font-mono-num text-xl font-bold">
                {report.communicationSuccessPct}%
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-[#E8C35A] font-bold">{t.reportScore}</p>
                <p className="text-sm text-[#DFECE9]">{report.summaryAr}</p>
              </div>
            </div>

            {report.correctedSentences.length > 0 && (
              <div className="mb-4">
                <h4 className="text-xs font-bold text-[#093D38] dark:text-white mb-2">{t.corrected}</h4>
                <div className="space-y-2">
                  {report.correctedSentences.map((c, i) => (
                    <div key={i} className="rounded-xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-2.5 text-xs">
                      <p className="text-[#B0463C] dark:text-[#FF957E] font-german" dir="ltr">✗ {c.originalDe}</p>
                      <p className="text-[#1F7A46] dark:text-[#7FE8B0] font-german mt-0.5" dir="ltr">✓ {c.correctedDe}</p>
                      {c.explanationAr && <p className="text-[#52615D] dark:text-[#9EC5BE] mt-1">{c.explanationAr}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.usefulExpressions.length > 0 && (
              <div className="mb-4">
                <h4 className="text-xs font-bold text-[#093D38] dark:text-white mb-2">{t.expressions}</h4>
                <div className="flex flex-wrap gap-1.5">
                  {report.usefulExpressions.map((e) => (
                    <span key={e} className="px-2.5 py-1 rounded-lg bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-xs font-german" dir="ltr">
                      {e}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {report.vocabularyPerformance && (
              <div className="mb-4">
                <h4 className="text-xs font-bold text-[#093D38] dark:text-white mb-1">{t.vocabPerf}</h4>
                <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] leading-relaxed">{report.vocabularyPerformance}</p>
              </div>
            )}

            {report.suggestedImprovements.length > 0 && (
              <div className="mb-4">
                <h4 className="text-xs font-bold text-[#093D38] dark:text-white mb-1">{lang === 'ar' ? 'اقتراحات للتحسين' : lang === 'de' ? 'Verbesserungsvorschläge' : 'Improvements'}</h4>
                <ul className="text-xs text-[#52615D] dark:text-[#9EC5BE] list-disc ps-4 space-y-1">
                  {report.suggestedImprovements.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15">
              {catalog && report.recommendedNextScenarioId && catalog.scenarios.find((s) => s.id === report.recommendedNextScenarioId) && (
                <button
                  type="button"
                  onClick={() => {
                    const next = catalog.scenarios.find((s) => s.id === report.recommendedNextScenarioId)!;
                    setReportOpen(false);
                    void startScenario(next);
                  }}
                  className="flex-1 min-w-[180px] py-2.5 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold cursor-pointer"
                >
                  {t.nextScenario}: {catalog.scenarios.find((s) => s.id === report.recommendedNextScenarioId)!.titleDe}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setReportOpen(false);
                  setSession(null);
                  void loadCatalog();
                }}
                className="flex-1 min-w-[140px] py-2.5 rounded-xl border border-[#C8962E]/40 text-[#C8962E] dark:text-[#E8C35A] text-xs font-bold cursor-pointer"
              >
                {t.newSession}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
