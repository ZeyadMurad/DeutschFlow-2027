import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  Flag,
  GraduationCap,
  Headphones,
  Layers,
  Loader2,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { MessagesSquare } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { ExplainMyAnswerPanel, type ExplainMyAnswerPayload } from '../explain/ExplainMyAnswerPanel';
import { useUserData } from '../../context/UserDataContext';
import {
  analyzeSentenceViaEngine,
  cancelLearningEngineJob,
  evaluateWritingViaEngine,
  pollLearningEngineJob,
  reportLearningEngineError,
  startLearningEngineJob,
} from '../../services/api';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import type {
  ExtractionStatus,
  LearningDifficulty,
  LearningJobStatus,
  LearningLesson,
  LessonQuizQuestion,
  SentenceAnalysisResult,
  TranscriptSegment,
  UserMistake,
  WritingEvaluationResult,
} from '../../types/media';

type EngineStep =
  | 'overview'
  | 'vocab'
  | 'grammar'
  | 'expressions'
  | 'sentences'
  | 'reading'
  | 'listening'
  | 'writing'
  | 'quiz';

function speakDe(text: string) {
  if (!text.trim() || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  utt.lang = 'de-DE';
  utt.rate = 0.92;
  window.speechSynthesis.speak(utt);
}

function formatTimestamp(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function normalizeAnswerText(val: string): string {
  return val
    .toLowerCase()
    .replace(/[.,!?;:„"«»'()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractionStatusMeta(status?: ExtractionStatus): {
  labelAr: string;
  badgeClass: string;
} {
  switch (status) {
    case 'COMPLETE':
      return {
        labelAr: 'استخراج كامل من المصدر الأصلي',
        badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'PARTIAL':
      return {
        labelAr: 'استخراج جزئي موثّق',
        badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
      };
    case 'ARTICLE_ACCESS_RESTRICTED':
      return {
        labelAr: 'محتوى محمي باشتراك الناشر',
        badgeClass: 'bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/30',
      };
    case 'TRANSCRIPT_UNAVAILABLE':
      return {
        labelAr: 'النص التفريغي الكامل غير متاح',
        badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
      };
    case 'AUDIO_UNAVAILABLE':
      return {
        labelAr: 'الملف الصوتي غير قابل للجلب المباشر',
        badgeClass: 'bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/30',
      };
    default:
      return {
        labelAr: 'تعذر الاستخراج الكامل',
        badgeClass: 'bg-[#D85A40]/15 text-[#D85A40] border-[#D85A40]/30',
      };
  }
}

function focusLabelAr(focus?: string): string {
  switch (focus) {
    case 'main_idea':
      return 'الفكرة الرئيسية';
    case 'detail':
      return 'تفصيل دقيق';
    case 'argument':
      return 'حجة وتحليل';
    case 'cause_effect':
      return 'سبب ونتيجة';
    case 'speaker_opinion':
      return 'موقف المتحدث';
    case 'paragraph_relation':
      return 'ترابط الفقرات';
    default:
      return '';
  }
}

const JOB_PIPELINE_STAGES = [
  { id: 'extracting', labelAr: 'الاستخراج' },
  { id: 'analyzing_language', labelAr: 'فهم المصدر' },
  { id: 'translating_arabic', labelAr: 'التحليل والترجمة' },
  { id: 'generating_modules', labelAr: 'الوحدات والأسئلة' },
  { id: 'validating', labelAr: 'التحقق' },
] as const;

export const LearningEngineModal: React.FC = () => {
  const { lang } = usePreferences();
  const {
    learningEngineInput,
    closeLearningEngine,
    addRichVocabItems,
    completeLearningEngineCourseClient,
    learnerProfile,
  } = useUserData();
  const { playDirectAudioUrl, mode: audioMode, currentTime: audioCurrentTime } = useGlobalAudio();

  const [difficulty, setDifficulty] = useState<LearningDifficulty>('original');
  const [lesson, setLesson] = useState<LearningLesson | null>(null);
  const [jobStatus, setJobStatus] = useState<LearningJobStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [step, setStep] = useState<EngineStep>('overview');

  // Saved word tracking & vocabulary row expansion
  const [savedWords, setSavedWords] = useState<Record<string, boolean>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [expandedVocab, setExpandedVocab] = useState<Record<string, boolean>>({});

  // Interactive Grammar / Comprehension / Final Quiz answers
  const [grammarAnswers, setGrammarAnswers] = useState<Record<number, number>>({});
  const [explainPayload, setExplainPayload] = useState<ExplainMyAnswerPayload | null>(null);
  const [readingAnswers, setReadingAnswers] = useState<Record<string, string>>({});
  const [readingShortRevealed, setReadingShortRevealed] = useState<Record<string, boolean>>({});
  const [listeningAnswers, setListeningAnswers] = useState<Record<string, string>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizOrderAnswers, setQuizOrderAnswers] = useState<Record<string, string[]>>({});
  const [quizTextAnswers, setQuizTextAnswers] = useState<Record<string, string>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScorePct, setQuizScorePct] = useState<number | null>(null);

  // Listening seek tracking & real-time auto-scroll refs
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const segRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number | null>(null);
  const [ytStartAt, setYtStartAt] = useState<number>(0);

  // Sentence Analyzer state
  const [selectedSentenceIdx, setSelectedSentenceIdx] = useState<number>(0);
  const [customSentence, setCustomSentence] = useState('');
  const [customAnalysis, setCustomAnalysis] = useState<SentenceAnalysisResult | null>(null);
  const [analyzingSentence, setAnalyzingSentence] = useState(false);
  const [sentenceError, setSentenceError] = useState('');

  // Writing Evaluator state
  const [writingText, setWritingText] = useState('');
  const [evaluatingWriting, setEvaluatingWriting] = useState(false);
  const [writingEval, setWritingEval] = useState<WritingEvaluationResult | null>(null);
  const [writingError, setWritingError] = useState('');

  // Report error drawer
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [reportSending, setReportSending] = useState(false);

  // Active polling / run cancellation guard
  const activeRunIdRef = useRef<number>(0);
  const pollTimerRef = useRef<number | null>(null);
  const activeJobIdRef = useRef<string | null>(null);

  const clearPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const resetLessonUiState = () => {
    setLesson(null);
    setJobStatus(null);
    setStep('overview');
    setSavedWords({});
    setExpandedVocab({});
    setGrammarAnswers({});
    setReadingAnswers({});
    setReadingShortRevealed({});
    setListeningAnswers({});
    setQuizAnswers({});
    setQuizOrderAnswers({});
    setQuizTextAnswers({});
    setQuizSubmitted(false);
    setQuizScorePct(null);
    setCustomAnalysis(null);
    setWritingText('');
    setWritingEval(null);
    setWritingError('');
    setActiveSegmentIdx(null);
    setYtStartAt(0);
  };

  const loadCourse = async (diff: LearningDifficulty, forceRefresh = false) => {
    if (!learningEngineInput) return;
    clearPolling();
    const runId = ++activeRunIdRef.current;
    activeJobIdRef.current = null;

    setLoading(true);
    setErrorMsg('');
    resetLessonUiState();

    try {
      const initialJob = await startLearningEngineJob({
        ...learningEngineInput,
        difficulty: diff,
        targetCefr: learnerProfile?.cefrLevel || learningEngineInput.targetCefr,
        forceRefresh,
      });

      if (activeRunIdRef.current !== runId) return;
      activeJobIdRef.current = initialJob.jobId;
      setJobStatus(initialJob);

      if (initialJob.status === 'completed' && initialJob.lesson) {
        setLesson(initialJob.lesson);
        setLoading(false);
        return;
      }
      if (initialJob.status === 'failed') {
        setErrorMsg(initialJob.error || 'تعذر توليد الدرس الذكي لهذا المحتوى.');
        setLoading(false);
        return;
      }
      if (initialJob.status === 'cancelled') {
        setLoading(false);
        return;
      }

      const startedAt = Date.now();
      const pollLoop = async () => {
        if (activeRunIdRef.current !== runId) return;
        if (Date.now() - startedAt > 110_000) {
          setErrorMsg('استغرق بناء الدرس وقتاً أطول من المعتاد. يرجى إعادة المحاولة.');
          setLoading(false);
          return;
        }
        try {
          const updated = await pollLearningEngineJob(initialJob.jobId);
          if (activeRunIdRef.current !== runId) return;
          setJobStatus(updated);

          if (updated.status === 'completed' && updated.lesson) {
            setLesson(updated.lesson);
            setLoading(false);
            return;
          }
          if (updated.status === 'failed') {
            setErrorMsg(updated.error || 'تعذر توليد الدرس الذكي لهذا المحتوى.');
            setLoading(false);
            return;
          }
          if (updated.status === 'cancelled') {
            setErrorMsg('تم إيقاف عملية بناء الدرس.');
            setLoading(false);
            return;
          }
          pollTimerRef.current = window.setTimeout(pollLoop, 900);
        } catch (err) {
          if (activeRunIdRef.current !== runId) return;
          setErrorMsg(err instanceof Error ? err.message : 'تعذر متابعة حالة الدرس.');
          setLoading(false);
        }
      };

      pollTimerRef.current = window.setTimeout(pollLoop, 750);
    } catch (err) {
      if (activeRunIdRef.current !== runId) return;
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل الدرس الذكي حالياً.');
      setLoading(false);
    }
  };

  const handleCancelJob = async () => {
    clearPolling();
    const jobId = activeJobIdRef.current;
    activeRunIdRef.current += 1;
    setLoading(false);
    setErrorMsg('تم إلغاء إنشاء الدرس.');
    if (jobId) {
      await cancelLearningEngineJob(jobId).catch(() => null);
    }
  };

  useEffect(() => {
    if (!learningEngineInput) {
      clearPolling();
      activeRunIdRef.current += 1;
      setLesson(null);
      setJobStatus(null);
      return;
    }
    setDifficulty(learningEngineInput.difficulty || 'original');
    void loadCourse(learningEngineInput.difficulty || 'original');

    return () => {
      clearPolling();
      activeRunIdRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [learningEngineInput?.sourceId, learningEngineInput?.title]);

  // Real-time audio-to-transcript highlight & auto-scroll sync when audio plays
  useEffect(() => {
    if (step !== 'listening' || audioMode !== 'podcast' || !lesson?.transcriptSegments?.length) {
      return;
    }
    const segs = lesson.transcriptSegments;
    const hasTimed = segs.some((s) => s.tSec > 0);
    if (!hasTimed) return;

    let matchedIdx: number | null = null;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const nextStart = segs[i + 1]?.tSec;
      const segEnd = seg.endSec ?? (nextStart !== undefined && nextStart > seg.tSec ? nextStart : seg.tSec + 8);
      if (audioCurrentTime >= seg.tSec && audioCurrentTime < segEnd) {
        matchedIdx = i;
        break;
      }
    }
    if (matchedIdx !== null && matchedIdx !== activeSegmentIdx) {
      setActiveSegmentIdx(matchedIdx);
      segRefs.current[matchedIdx]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [step, audioMode, audioCurrentTime, lesson, activeSegmentIdx]);

  if (!learningEngineInput) return null;

  const handleSaveSingleWord = async (
    word: string,
    meaningAr: string,
    exampleDe: string,
    opts?: {
      article?: string;
      plural?: string;
      lemma?: string;
      wordCategory?: 'noun' | 'verb' | 'adjective' | 'expression' | 'other';
      phonetic?: string;
      cefrLevel?: LearningLesson['overview']['cefrLevel'];
      exampleAr?: string;
      meaningEn?: string;
    }
  ) => {
    await addRichVocabItems([
      {
        word,
        translation: meaningAr,
        translationEn: opts?.meaningEn,
        sentence: exampleDe,
        sentenceTranslationAr: opts?.exampleAr,
        article: opts?.article,
        plural: opts?.plural,
        lemma: opts?.lemma || word,
        wordCategory: opts?.wordCategory || 'other',
        phonetic: opts?.phonetic,
        cefrLevel: opts?.cefrLevel || lesson?.overview.cefrLevel,
        sourceTitle: `${learningEngineInput.sourceName}: ${learningEngineInput.title}`,
        sourceUrl: learningEngineInput.sourceUrl,
      },
    ]);
    setSavedWords((prev) => ({ ...prev, [word]: true }));
  };

  const handleSaveAllVocab = async () => {
    if (!lesson || !lesson.importantVocabulary.length) return;
    setSavingAll(true);
    try {
      await addRichVocabItems(
        lesson.importantVocabulary.map((v) => ({
          word: v.word,
          translation: v.meaningAr,
          translationEn: v.meaningEn,
          sentence: v.exampleDe,
          sentenceTranslationAr: v.exampleAr,
          article: v.article,
          plural: v.plural,
          lemma: v.lemma || v.word,
          wordCategory: v.wordCategory,
          phonetic: v.phoneticHint,
          cefrLevel: v.cefrLevel || lesson.overview.cefrLevel,
          sourceTitle: `${learningEngineInput.sourceName}: ${learningEngineInput.title}`,
          sourceUrl: learningEngineInput.sourceUrl,
        }))
      );
      const next: Record<string, boolean> = {};
      for (const v of lesson.importantVocabulary) next[v.word] = true;
      setSavedWords((prev) => ({ ...prev, ...next }));
    } finally {
      setSavingAll(false);
    }
  };

  const handleAnalyzeCustomSentence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customSentence.trim()) return;
    setAnalyzingSentence(true);
    setSentenceError('');
    try {
      const res = await analyzeSentenceViaEngine(customSentence.trim());
      setCustomAnalysis(res);
    } catch (err) {
      setSentenceError(err instanceof Error ? err.message : 'تعذر تحليل الجملة.');
    } finally {
      setAnalyzingSentence(false);
    }
  };

  const handleEvaluateWriting = async () => {
    if (!lesson || !writingText.trim()) return;
    setEvaluatingWriting(true);
    setWritingError('');
    try {
      const ev = await evaluateWritingViaEngine({
        promptDe: lesson.writingPractice.promptDe,
        userText: writingText,
        targetWords: lesson.writingPractice.targetWords,
        cefrLevel: lesson.overview.cefrLevel,
      });
      setWritingEval(ev);
    } catch (err) {
      setWritingError(err instanceof Error ? err.message : 'تعذر تقييم الكتابة.');
    } finally {
      setEvaluatingWriting(false);
    }
  };

  const handleSeekTranscriptSegment = (seg: TranscriptSegment, idx: number) => {
    setActiveSegmentIdx(idx);
    if (lesson?.overview.videoId) {
      const win = youtubeIframeRef.current?.contentWindow;
      if (win) {
        win.postMessage(
          JSON.stringify({ event: 'command', func: 'seekTo', args: [seg.tSec, true] }),
          '*'
        );
        win.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
          '*'
        );
      } else {
        setYtStartAt(Math.max(0, Math.floor(seg.tSec)));
      }
      return;
    }
    if (lesson?.overview.audioUrl) {
      playDirectAudioUrl({
        id: lesson.sourceId,
        title: lesson.overview.titleDe,
        subtitle: lesson.overview.sourceName,
        audioUrl: lesson.overview.audioUrl,
        url: lesson.overview.sourceUrl,
        seekSeconds: seg.tSec,
      });
      return;
    }
    speakDe(seg.textDe);
  };

  const isQuizQuestionCorrect = (q: LessonQuizQuestion): { correct: boolean; userLabel: string; expectedLabel: string } => {
    const qType = q.questionType || 'mcq';
    if (qType === 'sentence_order' && q.orderedTokens?.length) {
      const chosenTokens = quizOrderAnswers[q.id] || [];
      const expected = q.orderedTokens.join(' ');
      const actual = chosenTokens.join(' ');
      return {
        correct: normalizeAnswerText(actual) === normalizeAnswerText(expected),
        userLabel: actual || 'Unanswered',
        expectedLabel: expected,
      };
    }
    if (qType === 'short_answer' && (!q.options || q.options.length === 0)) {
      const userVal = quizTextAnswers[q.id] || '';
      const normUser = normalizeAnswerText(userVal);
      const validSet = [
        ...(q.acceptableAnswers || []),
        ...(q.correctText ? [q.correctText] : []),
      ].map(normalizeAnswerText).filter(Boolean);
      const ok = Boolean(normUser && validSet.some((ans) => normUser === ans || normUser.includes(ans)));
      return {
        correct: ok,
        userLabel: userVal || 'Unanswered',
        expectedLabel: q.correctText || validSet[0] || '',
      };
    }
    const chosen = quizAnswers[q.id];
    const expected = q.options[q.correctIndex] || q.correctText || '';
    return {
      correct: chosen === q.correctIndex,
      userLabel: typeof chosen === 'number' ? q.options[chosen] || '—' : 'Unanswered',
      expectedLabel: expected,
    };
  };

  const handleSubmitFinalQuiz = async () => {
    if (!lesson || !lesson.finalQuiz.length) return;
    let correct = 0;
    const mistakes: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>> = [];

    for (const q of lesson.finalQuiz) {
      const outcome = isQuizQuestionCorrect(q);
      if (outcome.correct) {
        correct += 1;
      } else {
        mistakes.push({
          category:
            q.skill === 'grammar' || q.skill === 'syntax'
              ? 'grammar'
              : q.skill === 'comprehension' || q.skill === 'listening'
              ? 'comprehension'
              : 'vocabulary',
          promptDe: q.promptDe,
          expected: outcome.expectedLabel,
          userAnswer: outcome.userLabel,
          explanationAr: q.explanationAr,
          cefrLevel: lesson.overview.cefrLevel,
        });
      }
    }

    const score = Math.round((correct / lesson.finalQuiz.length) * 100);
    setQuizScorePct(score);
    setQuizSubmitted(true);

    try {
      await completeLearningEngineCourseClient({
        lessonId: lesson.lessonId,
        sourceTitle: lesson.overview.titleDe,
        cefrLevel: lesson.overview.cefrLevel,
        quizScorePct: score,
        mistakes,
      });
    } catch {
      // Offline non-blocking
    }
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportText.trim()) return;
    setReportSending(true);
    try {
      await reportLearningEngineError({
        lessonId: lesson?.lessonId || learningEngineInput.sourceId,
        sourceTitle: learningEngineInput.title,
        section: step,
        message: reportText.trim(),
      });
      setReportSent(true);
      setReportText('');
    } finally {
      setReportSending(false);
    }
  };

  const steps: Array<{ id: EngineStep; labelAr: string; labelEn: string }> = [
    { id: 'overview', labelAr: 'نظرة عامة', labelEn: 'Overview' },
    { id: 'vocab', labelAr: 'المفردات', labelEn: 'Vocabulary' },
    { id: 'grammar', labelAr: 'القواعد', labelEn: 'Grammar' },
    { id: 'expressions', labelAr: 'التعابير', labelEn: 'Expressions' },
    { id: 'sentences', labelAr: 'تحليل الجمل', labelEn: 'Sentences' },
    { id: 'reading', labelAr: 'فهم المقروء', labelEn: 'Reading' },
    { id: 'listening', labelAr: 'الاستماع', labelEn: 'Listening' },
    { id: 'writing', labelAr: 'الكتابة بالذكاء', labelEn: 'Writing AI' },
    { id: 'quiz', labelAr: 'الاختبار النهائي', labelEn: 'Final Test' },
  ];

  const writingWordCount = writingText.trim() ? writingText.trim().split(/\s+/).length : 0;
  const extBadge = extractionStatusMeta(lesson?.extractionReport?.status);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={learningEngineInput.title}
    >
      <div className="bg-[#FAF7F0] dark:bg-[#041D1A] text-[#172320] dark:text-[#F4EFE3] w-full max-w-5xl rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Top Banner Header */}
        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#093D38] via-[#0D4A42] to-[#062B27] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[11px] text-[#E8C35A] font-semibold">
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>DeutschFlow Learning Engine · From Content to Fluency</span>
            </div>
            <h2 className="text-sm sm:text-lg font-bold font-german truncate mt-0.5" dir="ltr">
              {learningEngineInput.title}
            </h2>
            <p className="text-[11px] text-[#DFECE9] truncate">
              {learningEngineInput.sourceName} · {learningEngineInput.contentType}
              {lesson ? ` · ${lesson.overview.cefrLevel} · ~${lesson.overview.estimatedMinutes} min` : ''}
              {lesson?.overview.sourceDurationLabel ? ` · ${lesson.overview.sourceDurationLabel}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* Difficulty Selector */}
            <div className="flex items-center bg-black/25 rounded-xl p-0.5 text-[11px] border border-white/15">
              {(
                [
                  { id: 'simplified', label: lang === 'ar' ? 'مبسّط' : 'Simplified' },
                  { id: 'original', label: lang === 'ar' ? 'أصلي' : 'Original' },
                  { id: 'advanced', label: lang === 'ar' ? 'متقدم' : 'Advanced' },
                ] as const
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setDifficulty(d.id);
                    void loadCourse(d.id);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    difficulty === d.id ? 'bg-[#E8C35A] text-[#041B18]' : 'text-white/85 hover:text-white'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {lesson && !loading && (
              <button
                type="button"
                onClick={() => void loadCourse(difficulty, true)}
                title="إعادة استخراج وتحديث الدرس"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#7FF9EB] cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setReportOpen((r) => !r);
                setReportSent(false);
              }}
              title="الإبلاغ عن خطأ تعليمي"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#FFE99E] cursor-pointer"
            >
              <Flag className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                clearPolling();
                activeRunIdRef.current += 1;
                closeLearningEngine();
              }}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Report Educational Error Inline Bar */}
        {reportOpen && (
          <form
            onSubmit={handleSendReport}
            className="px-4 sm:px-6 py-3 bg-[#D85A40]/12 border-b border-[#D85A40]/25 flex flex-wrap items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="اكتب ملاحظة حول خطأ في الترجمة أو القاعدة أو السؤال ليتم مراجعتها في لوحة الإدارة..."
              className="flex-1 min-w-[220px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#05231F] border border-[#D85A40]/30 text-xs"
            />
            <button
              type="submit"
              disabled={reportSending || !reportText.trim()}
              className="px-3.5 py-1.5 rounded-xl bg-[#D85A40] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {reportSending ? 'جارٍ الإرسال...' : reportSent ? 'تم استلام البلاغ' : 'إرسال البلاغ'}
            </button>
          </form>
        )}

        {/* Navigation Tabs */}
        {lesson && (
          <div className="px-4 sm:px-6 py-2.5 bg-white dark:bg-[#072B26] border-b border-[#0D4A42]/12 dark:border-[#3EF2DF]/22 flex gap-1.5 overflow-x-auto shrink-0">
            {steps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  step === s.id
                    ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                    : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#CFE5E0] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]'
                }`}
              >
                {lang === 'ar' ? s.labelAr : s.labelEn}
              </button>
            ))}
          </div>
        )}

        {/* Main Scrollable Course Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {loading ? (
            <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-4 max-w-lg mx-auto">
              <Loader2 className="w-10 h-10 animate-spin text-[#C8962E]" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#093D38] dark:text-[#7FF9EB]">
                  {jobStatus?.stageLabelAr || 'جارٍ تحويل المحتوى الألماني إلى درس تفاعلي متكامل...'}
                </p>
                <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                  {jobStatus?.stageLabelEn || 'Extracting real German text and constructing 9 interactive modules...'}
                </p>
              </div>

              {/* Progress Bar */}
              <div className="w-full space-y-2">
                <div className="w-full h-2.5 rounded-full bg-[#093D38]/12 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#C8962E] to-[#3EF2DF] transition-all duration-500"
                    style={{ width: `${Math.max(8, jobStatus?.progressPct || 12)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                  {JOB_PIPELINE_STAGES.map((st) => {
                    const done =
                      jobStatus?.completedStages?.includes(st.id) ||
                      (st.id === 'extracting' && jobStatus?.completedStages?.includes('transcribing'));
                    const active =
                      jobStatus?.stage === st.id ||
                      (st.id === 'extracting' && jobStatus?.stage === 'transcribing');
                    return (
                      <span
                        key={st.id}
                        className={`px-2 py-0.5 rounded-lg border ${
                          done
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : active
                            ? 'bg-[#E8C35A]/20 text-[#966C14] dark:text-[#E8C35A] border-[#E8C35A]/45 font-bold'
                            : 'bg-white/50 dark:bg-[#05231F] text-[#52615D] dark:text-[#9EC5BE] border-[#0D4A42]/10'
                        }`}
                      >
                        {st.labelAr}
                      </span>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCancelJob()}
                className="px-4 py-1.5 rounded-xl bg-white dark:bg-[#072B26] border border-[#D85A40]/35 text-[#D85A40] text-xs font-semibold cursor-pointer hover:bg-[#D85A40]/10"
              >
                إيقاف العملية
              </button>
            </div>
          ) : errorMsg ? (
            <div className="rounded-2xl bg-[#D85A40]/10 border border-[#D85A40]/30 p-6 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-[#D85A40] mx-auto" />
              <p className="text-sm font-semibold text-[#172320] dark:text-white">{errorMsg}</p>
              <button
                type="button"
                onClick={() => void loadCourse(difficulty, true)}
                className="px-4 py-2 rounded-xl bg-[#093D38] text-white text-xs font-semibold cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : lesson ? (
            <>
              {/* Honest Extraction, Multi-Provider AI & Quality Gate Status Strip */}
              <div className="rounded-2xl bg-white dark:bg-[#072B26] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/22 p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-lg border font-semibold ${extBadge.badgeClass}`}>
                      {extBadge.labelAr}
                      {lesson.extractionReport ? ` (${lesson.extractionReport.coveragePct}%)` : ''}
                    </span>

                    <span
                      className={`px-2.5 py-0.5 rounded-lg border font-semibold ${
                        lesson.aiStatus === 'gemini_verified' || lesson.aiStatus === 'ai_verified'
                          ? 'bg-[#093D38]/10 text-[#093D38] dark:bg-[#3EF2DF]/15 dark:text-[#7FF9EB] border-[#3EF2DF]/30'
                          : 'bg-[#C8962E]/15 text-[#7A560F] dark:text-[#FFE99E] border-[#C8962E]/35'
                      }`}
                    >
                      {lesson.aiStatus === 'gemini_verified' || lesson.aiStatus === 'ai_verified'
                        ? `${lesson.providerName || 'Cloud AI'}${lesson.aiModelUsed ? ` (${lesson.aiModelUsed})` : ''}`
                        : 'محلّل لغوي مدمج (وضع عدم الاتصال)'}
                    </span>

                    {lesson.failoverTriggered && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-semibold">
                        تحويل احتياطي تلقائي
                      </span>
                    )}

                    {lesson.qualityReport && (
                      <span
                        className={`px-2 py-0.5 rounded-lg border font-semibold font-mono-num ${
                          lesson.qualityReport.passed
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30'
                        }`}
                      >
                        جودة الدرس: {lesson.qualityReport.scorePct}%
                      </span>
                    )}

                    {lesson.cached && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#9EC5BE]">
                        محفوظ مسبقاً
                      </span>
                    )}
                  </div>

                  {lesson.extractionReport && (
                    <span className="text-[11px] font-mono-num text-[#52615D] dark:text-[#9EC5BE]">
                      {lesson.extractionReport.wordCount} كلمة أصلية
                    </span>
                  )}
                </div>

                {(lesson.aiStatusNoteAr || lesson.sourceLimitationNoteAr || lesson.coverageNoteAr) && (
                  <p className="text-[11px] text-[#52615D] dark:text-[#CFE5E0] leading-relaxed">
                    {lesson.sourceLimitationNoteAr || lesson.coverageNoteAr}
                    {lesson.aiStatus === 'offline_fallback' && lesson.aiStatusNoteAr
                      ? ` — ${lesson.aiStatusNoteAr}`
                      : ''}
                  </p>
                )}

                {((lesson.failoverNotes && lesson.failoverNotes.length > 0) ||
                  (lesson.qualityReport?.warnings && lesson.qualityReport.warnings.length > 0)) && (
                  <details className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">
                    <summary className="cursor-pointer font-semibold text-[#093D38] dark:text-[#E8C35A]">
                      تفاصيل المسار والتحقق من الجودة
                    </summary>
                    <div className="mt-1.5 space-y-1 ps-3 border-s-2 border-[#C8962E]/35">
                      {lesson.failoverNotes?.map((note, idx) => (
                        <p key={`fo_${idx}`}>{note}</p>
                      ))}
                      {lesson.qualityReport?.warnings?.map((w, idx) => (
                        <p key={`qw_${idx}`}>{w}</p>
                      ))}
                    </div>
                  </details>
                )}

                {lesson.extractionReport?.alternatives && lesson.extractionReport.alternatives.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {lesson.extractionReport.alternatives.map((alt, i) =>
                      alt.action === 'open_source' && alt.url ? (
                        <a
                          key={i}
                          href={alt.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-[#093D38] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{lang === 'ar' ? alt.labelAr : alt.labelEn}</span>
                        </a>
                      ) : alt.action === 'retry_simplified' ? (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setDifficulty('simplified');
                            void loadCourse('simplified');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#E8C35A]/25 text-[#093D38] dark:text-[#E8C35A] text-[11px] font-semibold cursor-pointer"
                        >
                          {lang === 'ar' ? alt.labelAr : alt.labelEn}
                        </button>
                      ) : null
                    )}
                  </div>
                )}
              </div>

              {/* STEP 1: OVERVIEW (GERMAN-FIRST + COLLAPSIBLE ARABIC SUPPORT) */}
              {step === 'overview' && (
                <div className="space-y-4">
                  <div className="df-card rounded-2xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-[#C8962E]">
                          {lesson.overview.topicAr} · مستوى المصدر: {lesson.overview.sourceCefrLevel || lesson.overview.cefrLevel}
                          {lesson.overview.learnerTargetCefr
                            ? ` · مستواك: ${lesson.overview.learnerTargetCefr}`
                            : ''}
                        </span>
                        <h3 className="text-lg font-bold font-german text-[#093D38] dark:text-white mt-0.5" dir="ltr">
                          {lesson.overview.titleDe}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => speakDe(lesson.overview.summaryDe)}
                        className="px-3 py-1.5 rounded-xl bg-[#093D38] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>استمع للملخص بالألمانية</span>
                      </button>
                    </div>

                    <p className="text-base font-german leading-relaxed text-[#172320] dark:text-[#F4EFE3]" dir="ltr" lang="de">
                      {lesson.overview.summaryDe}
                    </p>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#52615D] dark:text-[#CFE5E0] border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/20 pt-2.5">
                      {lesson.overview.summaryAr}
                    </p>

                    {((lesson.overview.learningObjectivesAr && lesson.overview.learningObjectivesAr.length > 0) ||
                      lesson.overview.personalizationNoteAr) && (
                      <details className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-3 text-xs">
                        <summary className="cursor-pointer font-bold text-[#093D38] dark:text-[#E8C35A]">
                          أهداف الدرس وتخصيص المسار (اضغط للعرض)
                        </summary>
                        <div className="mt-2 space-y-1.5">
                          {lesson.overview.learningObjectivesAr && lesson.overview.learningObjectivesAr.length > 0 && (
                            <ul className="space-y-1 text-[#52615D] dark:text-[#CFE5E0] list-disc ps-4">
                              {lesson.overview.learningObjectivesAr.map((obj, idx) => (
                                <li key={idx}>{obj}</li>
                              ))}
                            </ul>
                          )}
                          {lesson.overview.personalizationNoteAr && (
                            <p className="text-[#C8962E] font-medium pt-1">
                              {lesson.overview.personalizationNoteAr}
                            </p>
                          )}
                        </div>
                      </details>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => setStep('vocab')}
                      className="df-card rounded-2xl p-4 text-start hover:border-[#C8962E] cursor-pointer"
                    >
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">المفردات المستخرجة</p>
                      <p className="text-xl font-bold font-mono-num text-[#093D38] dark:text-[#7FF9EB] mt-1">
                        {lesson.importantVocabulary.length}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('grammar')}
                      className="df-card rounded-2xl p-4 text-start hover:border-[#C8962E] cursor-pointer"
                    >
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">قواعد في السياق</p>
                      <p className="text-xl font-bold font-mono-num text-[#C8962E] mt-1">
                        {lesson.grammarInContext.length}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('sentences')}
                      className="df-card rounded-2xl p-4 text-start hover:border-[#C8962E] cursor-pointer"
                    >
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">جمل محللة</p>
                      <p className="text-xl font-bold font-mono-num text-[#D85A40] mt-1">
                        {lesson.sentenceAnalysisBank.length}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('quiz')}
                      className="df-card rounded-2xl p-4 text-start hover:border-[#C8962E] cursor-pointer"
                    >
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">أسئلة الاختبار</p>
                      <p className="text-xl font-bold font-mono-num text-[#093D38] dark:text-[#7FF9EB] mt-1">
                        {lesson.finalQuiz.length}
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: STRUCTURED VOCABULARY TABLE/LIST + ONE-CLICK SAVE ALL */}
              {step === 'vocab' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-[#093D38] dark:text-[#E8C35A]">
                        المفردات الأساسية من هذا المحتوى ({lesson.importantVocabulary.length})
                      </h3>
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                        جدول منظم للكلمات والأدوات مع حفظ مباشر في بنك المفردات للمراجعة المتباعدة SM-2.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingAll}
                      onClick={() => void handleSaveAllVocab()}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:brightness-105"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>{savingAll ? 'جارٍ الحفظ...' : 'حفظ كل الكلمات المهمة'}</span>
                    </button>
                  </div>

                  {/* Desktop Structured Table */}
                  <div className="hidden md:block overflow-hidden rounded-2xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/24 bg-white dark:bg-[#072B26]">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#9EC5BE]">
                        <tr>
                          <th className="py-2.5 px-3 text-start font-semibold">الكلمة والأداة</th>
                          <th className="py-2.5 px-3 text-start font-semibold">التصنيف والصيغ</th>
                          <th className="py-2.5 px-3 text-start font-semibold">المعنى العربي</th>
                          <th className="py-2.5 px-3 text-end font-semibold">إجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#0D4A42]/10 dark:divide-[#3EF2DF]/15">
                        {lesson.importantVocabulary.map((v) => {
                          const isSaved = Boolean(savedWords[v.word]);
                          const isExpanded = Boolean(expandedVocab[v.word]);
                          return (
                            <React.Fragment key={v.word}>
                              <tr className="hover:bg-[#FAF7F0]/60 dark:hover:bg-[#05231F]/60">
                                <td className="py-2.5 px-3 align-middle">
                                  <div className="flex items-center gap-2" dir="ltr">
                                    <button
                                      type="button"
                                      onClick={() => speakDe(v.article ? `${v.article} ${v.word}` : v.word)}
                                      className="p-1 rounded-lg bg-[#F7F3EA] dark:bg-[#041B18] text-[#093D38] dark:text-[#7FF9EB] cursor-pointer shrink-0"
                                      title="نطق"
                                    >
                                      <Volume2 className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="text-sm font-bold font-german text-[#093D38] dark:text-[#7FF9EB]">
                                      {v.article ? `${v.article} ` : ''}
                                      {v.word}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-middle text-[#52615D] dark:text-[#9EC5BE]">
                                  <span>
                                    {v.wordCategory} · {v.cefrLevel}
                                    {v.plural ? ` · Pl.: ${v.plural}` : ''}
                                  </span>
                                  {v.verbForms && (v.verbForms.presentConjugation || v.verbForms.pastParticiple) && (
                                    <span className="block text-[11px] font-german text-[#093D38] dark:text-[#CFE5E0]" dir="ltr">
                                      {[v.verbForms.presentConjugation, v.verbForms.pastParticiple].filter(Boolean).join(' · ')}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 align-middle font-semibold text-[#D85A40] dark:text-[#FF957E]">
                                  {v.meaningAr}
                                </td>
                                <td className="py-2.5 px-3 align-middle">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedVocab((prev) => ({ ...prev, [v.word]: !prev[v.word] }))
                                      }
                                      className="px-2 py-1 rounded-lg bg-[#F7F3EA] dark:bg-[#041B18] text-[11px] font-semibold cursor-pointer"
                                    >
                                      {isExpanded ? 'إخفاء المثال' : 'مثال'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleSaveSingleWord(v.word, v.meaningAr, v.exampleDe, {
                                          article: v.article,
                                          plural: v.plural,
                                          lemma: v.lemma,
                                          wordCategory: v.wordCategory,
                                          phonetic: v.phoneticHint,
                                          cefrLevel: v.cefrLevel,
                                          exampleAr: v.exampleAr,
                                          meaningEn: v.meaningEn,
                                        })
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                        isSaved
                                          ? 'bg-[#093D38] text-[#7FF9EB]'
                                          : 'bg-[#D85A40] text-white hover:brightness-105'
                                      }`}
                                    >
                                      {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                                      <span>{isSaved ? 'في مفرداتي' : 'حفظ'}</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr className="bg-[#FAF7F0] dark:bg-[#041B18]">
                                  <td colSpan={4} className="px-4 py-2.5 text-xs space-y-1">
                                    <p className="font-german text-[#172320] dark:text-[#F4EFE3]" dir="ltr">
                                      {v.exampleDe}
                                    </p>
                                    <p className="text-[#52615D] dark:text-[#9EC5BE]">{v.exampleAr}</p>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Compact Vocabulary List */}
                  <div className="md:hidden space-y-2.5">
                    {lesson.importantVocabulary.map((v) => {
                      const isSaved = Boolean(savedWords[v.word]);
                      const isExpanded = Boolean(expandedVocab[v.word]);
                      return (
                        <article key={v.word} className="df-card rounded-2xl p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5" dir="ltr">
                                <button
                                  type="button"
                                  onClick={() => speakDe(v.article ? `${v.article} ${v.word}` : v.word)}
                                  className="p-1 rounded-lg bg-[#F7F3EA] dark:bg-[#041B18] text-[#093D38] dark:text-[#7FF9EB] cursor-pointer shrink-0"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                </button>
                                <span className="text-sm font-bold font-german text-[#093D38] dark:text-[#7FF9EB] truncate">
                                  {v.article ? `${v.article} ` : ''}
                                  {v.word}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">
                                {v.wordCategory} · {v.cefrLevel}
                                {v.plural ? ` · Pl.: ${v.plural}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void handleSaveSingleWord(v.word, v.meaningAr, v.exampleDe, {
                                  article: v.article,
                                  plural: v.plural,
                                  lemma: v.lemma,
                                  wordCategory: v.wordCategory,
                                  phonetic: v.phoneticHint,
                                  cefrLevel: v.cefrLevel,
                                  exampleAr: v.exampleAr,
                                  meaningEn: v.meaningEn,
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                                isSaved ? 'bg-[#093D38] text-[#7FF9EB]' : 'bg-[#D85A40] text-white'
                              }`}
                            >
                              {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              <span>{isSaved ? 'محفوظ' : 'حفظ'}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#D85A40] dark:text-[#FF957E]">{v.meaningAr}</p>
                            <button
                              type="button"
                              onClick={() => setExpandedVocab((prev) => ({ ...prev, [v.word]: !prev[v.word] }))}
                              className="text-[11px] text-[#093D38] dark:text-[#7FF9EB] font-semibold cursor-pointer"
                            >
                              {isExpanded ? 'إخفاء المثال' : 'عرض المثال'}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-2.5 text-xs space-y-1">
                              <p className="font-german text-[#172320] dark:text-[#F4EFE3]" dir="ltr">
                                {v.exampleDe}
                              </p>
                              <p className="text-[#52615D] dark:text-[#9EC5BE]">{v.exampleAr}</p>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 3: GRAMMAR IN CONTEXT */}
              {step === 'grammar' && (
                <div className="space-y-4">
                  {lesson.grammarInContext.map((g, idx) => {
                    const selectedIdx = grammarAnswers[idx];
                    return (
                      <div key={idx} className="df-card rounded-2xl p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-[#093D38] dark:text-[#E8C35A]" dir="ltr">
                            {g.titleDe} — <span dir="rtl">{g.titleAr}</span>
                          </h3>
                          {g.structureFormula && (
                            <code className="px-2.5 py-1 rounded-lg bg-[#F7F3EA] dark:bg-[#041B18] text-xs font-mono-num text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                              {g.structureFormula}
                            </code>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm leading-relaxed">{g.explanationAr}</p>
                        {g.reasonUsedAr && (
                          <details className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                            <summary className="cursor-pointer font-semibold text-[#093D38] dark:text-[#E8C35A]">
                              لماذا استُخدمت هذه القاعدة هنا؟
                            </summary>
                            <p className="mt-1">{g.reasonUsedAr}</p>
                          </details>
                        )}
                        <div className="space-y-1.5">
                          {g.examples.map((ex, i) => (
                            <div key={i} className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] px-3 py-2 text-xs space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-german font-semibold" dir="ltr">
                                  {ex.de}
                                </span>
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/70 dark:bg-[#072B26] text-[#52615D] dark:text-[#9EC5BE]">
                                  {ex.origin === 'ai_supplementary'
                                    ? 'مثال تدريبي إضافي'
                                    : `من المصدر الأصلي${ex.sourceRef ? ` (${ex.sourceRef})` : ''}`}
                                </span>
                              </div>
                              <p className="text-[#52615D] dark:text-[#9EC5BE]">{ex.ar}</p>
                            </div>
                          ))}
                        </div>

                        {g.practiceQuestion?.options?.length > 0 && (
                          <div className="pt-3 border-t border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 space-y-2">
                            <p className="text-xs font-bold text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                              تطبيق سريع: {g.practiceQuestion.prompt}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {g.practiceQuestion.options.map((opt, oIdx) => {
                                const picked = selectedIdx === oIdx;
                                const correct = oIdx === g.practiceQuestion.correctIndex;
                                return (
                                  <button
                                    key={oIdx}
                                    type="button"
                                    onClick={() => setGrammarAnswers((p) => ({ ...p, [idx]: oIdx }))}
                                    className={`px-3 py-2 rounded-xl text-xs text-start font-german border cursor-pointer ${
                                      selectedIdx === undefined
                                        ? 'bg-white dark:bg-[#05231F] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25'
                                        : correct
                                        ? 'bg-[#093D38] text-[#7FF9EB] border-[#3EF2DF]'
                                        : picked
                                        ? 'bg-[#D85A40]/20 text-[#D85A40] border-[#D85A40]'
                                        : 'opacity-65 bg-white dark:bg-[#05231F]'
                                    }`}
                                    dir="ltr"
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {selectedIdx !== undefined && selectedIdx !== g.practiceQuestion.correctIndex && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExplainPayload({
                                    promptDe: g.practiceQuestion.prompt,
                                    contextDe: g.examples?.[0]?.de || g.explanationAr,
                                    correctAnswer: g.practiceQuestion.options[g.practiceQuestion.correctIndex],
                                    userAnswer: g.practiceQuestion.options[selectedIdx],
                                    cefrLevel: lesson?.overview?.cefrLevel,
                                    sectionHint: 'grammar',
                                  })
                                }
                                className="w-full rounded-xl border-2 border-[#E8C35A]/60 bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/35 px-3 py-2 text-[11px] font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] hover:border-[#C8962E] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <MessagesSquare className="w-3.5 h-3.5" /> اشرح إجابتي — لماذا هذا الخطأ؟
                              </button>
                            )}
                            {selectedIdx !== undefined && (
                              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                                {g.practiceQuestion.explanationAr}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* STEP 4: EXPRESSIONS */}
              {step === 'expressions' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {lesson.importantExpressions.map((exp, idx) => (
                    <article key={idx} className="df-card rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold text-[#C8962E] uppercase">
                            {exp.register}
                            {exp.sourceRef ? ` · ${exp.sourceRef}` : ''}
                          </span>
                          <h4 className="text-base font-bold font-german text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                            {exp.expressionDe}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSaveSingleWord(exp.expressionDe, exp.meaningAr, exp.exampleDe, {
                              wordCategory: 'expression',
                              exampleAr: exp.exampleAr,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            savedWords[exp.expressionDe]
                              ? 'bg-[#093D38] text-[#7FF9EB]'
                              : 'bg-[#D85A40] text-white'
                          }`}
                        >
                          {savedWords[exp.expressionDe] ? 'محفوظ' : '+ أضف لمفرداتي'}
                        </button>
                      </div>
                      <p className="text-sm font-semibold text-[#D85A40] dark:text-[#FF957E]">
                        {exp.meaningAr}
                      </p>
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{exp.usageNoteAr}</p>
                      <div className="bg-[#F7F3EA] dark:bg-[#041B18] rounded-xl px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-german" dir="ltr">
                            {exp.exampleDe}
                          </span>
                          <button
                            type="button"
                            onClick={() => speakDe(exp.exampleDe)}
                            className="p-1 text-[#093D38] dark:text-[#7FF9EB] cursor-pointer shrink-0"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {exp.exampleAr && (
                          <p className="text-[#52615D] dark:text-[#9EC5BE]">{exp.exampleAr}</p>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {/* STEP 5: INTERACTIVE SENTENCE ANALYZER */}
              {step === 'sentences' && (
                <div className="space-y-4">
                  <form onSubmit={handleAnalyzeCustomSentence} className="df-card rounded-2xl p-4 space-y-3">
                    <h3 className="text-sm font-bold text-[#093D38] dark:text-[#E8C35A] flex items-center gap-2">
                      <Sparkles className="w-4 h-4" />
                      <span>محلل الجمل الألمانية التفاعلي (Interactive Sentence Analyzer)</span>
                    </h3>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={customSentence}
                        onChange={(e) => setCustomSentence(e.target.value)}
                        placeholder="الصق أو اكتب أي جملة ألمانية لتحليل مفرداتها وأفعالها وحالاتها الإعرابية..."
                        dir="ltr"
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 text-sm font-german"
                      />
                      <button
                        type="submit"
                        disabled={analyzingSentence || !customSentence.trim()}
                        className="px-4 py-2 rounded-xl bg-[#093D38] dark:bg-[#E8C35A] text-white dark:text-[#041B18] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {analyzingSentence ? 'جارٍ التحليل...' : 'حلّل الجملة'}
                      </button>
                    </div>
                    {sentenceError && <p className="text-xs text-[#D85A40]">{sentenceError}</p>}
                    {customAnalysis && (
                      <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-4 space-y-2.5 text-xs">
                        <p className="font-bold text-sm text-[#093D38] dark:text-[#7FF9EB]">
                          {customAnalysis.translationAr}
                        </p>
                        <p><strong>البنية النحوية:</strong> {customAnalysis.grammarStructureAr}</p>
                        <p><strong>الفعل الأساسي:</strong> <span className="font-german" dir="ltr">{customAnalysis.verbIdentified}</span> · <strong>الحالات:</strong> {customAnalysis.caseAnalysisAr}</p>
                        <p><strong>ترتيب الجملة:</strong> {customAnalysis.wordOrderNoteAr}</p>
                        <div className="flex flex-wrap gap-2 pt-2">
                          {customAnalysis.wordByWord.map((w, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                void handleSaveSingleWord(w.token, w.meaningAr, customAnalysis.sentenceDe, {
                                  lemma: w.lemma,
                                })
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#072B26] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-start cursor-pointer hover:border-[#C8962E]"
                              title="اضغط للحفظ في مفرداتي"
                            >
                              <span className="font-german font-bold block" dir="ltr">{w.token}</span>
                              <span className="text-[10px] text-[#D85A40] block">{w.meaningAr} ({w.role})</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </form>

                  {lesson.sentenceAnalysisBank.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {lesson.sentenceAnalysisBank.map((sent, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedSentenceIdx(idx)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                              selectedSentenceIdx === idx
                                ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                                : 'bg-white dark:bg-[#072B26] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25'
                            }`}
                          >
                            جملة {idx + 1}
                            {sent.sourceRef ? ` (${sent.sourceRef})` : ''}
                          </button>
                        ))}
                      </div>

                      {lesson.sentenceAnalysisBank[selectedSentenceIdx] && (
                        <div className="df-card rounded-2xl p-5 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-base font-bold font-german text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                              {lesson.sentenceAnalysisBank[selectedSentenceIdx].sentenceDe}
                            </p>
                            <button
                              type="button"
                              onClick={() => speakDe(lesson.sentenceAnalysisBank[selectedSentenceIdx].sentenceDe)}
                              className="p-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] cursor-pointer shrink-0"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-sm font-semibold text-[#D85A40] dark:text-[#FF957E]">
                            {lesson.sentenceAnalysisBank[selectedSentenceIdx].translationAr}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-3">
                              <strong>الفعل:</strong>{' '}
                              <span className="font-german" dir="ltr">
                                {lesson.sentenceAnalysisBank[selectedSentenceIdx].verbIdentified || '—'}
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-3">
                              <strong>الحالات الإعرابية:</strong>{' '}
                              {lesson.sentenceAnalysisBank[selectedSentenceIdx].caseAnalysisAr || '—'}
                            </div>
                          </div>
                          {(lesson.sentenceAnalysisBank[selectedSentenceIdx].grammarNoteAr ||
                            lesson.sentenceAnalysisBank[selectedSentenceIdx].wordOrderNoteAr) && (
                            <details className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                              <summary className="cursor-pointer font-semibold text-[#093D38] dark:text-[#E8C35A]">
                                شرح القاعدة وترتيب الجملة
                              </summary>
                              <p className="mt-1">
                                {lesson.sentenceAnalysisBank[selectedSentenceIdx].grammarNoteAr}{' '}
                                {lesson.sentenceAnalysisBank[selectedSentenceIdx].wordOrderNoteAr}
                              </p>
                            </details>
                          )}
                          {lesson.sentenceAnalysisBank[selectedSentenceIdx].wordByWord.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-2">
                              {lesson.sentenceAnalysisBank[selectedSentenceIdx].wordByWord.map((w, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() =>
                                    void handleSaveSingleWord(
                                      w.token,
                                      w.meaningAr,
                                      lesson.sentenceAnalysisBank[selectedSentenceIdx].sentenceDe,
                                      { lemma: w.lemma }
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0D4A42]/12 dark:border-[#3EF2DF]/22 text-xs text-start cursor-pointer hover:border-[#C8962E]"
                                >
                                  <span className="font-german font-bold block" dir="ltr">{w.token}</span>
                                  <span className="text-[10px] text-[#52615D] dark:text-[#9EC5BE]">{w.meaningAr}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 6: READING COMPREHENSION */}
              {step === 'reading' && (
                <div className="space-y-4">
                  <div className="df-card rounded-2xl p-4 space-y-2">
                    <h3 className="text-sm font-bold flex items-center gap-2 text-[#093D38] dark:text-[#E8C35A]">
                      <BookOpen className="w-4 h-4" />
                      <span>أسئلة فهم المقروء ({lesson.readingComprehension.length})</span>
                    </h3>
                    <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                      اختر الإجابة الصحيحة أو اكتب إجابتك القصيرة بناءً على النص الفعلي للمحتوى:
                    </p>
                  </div>
                  {lesson.readingComprehension.map((q) => {
                    const chosen = readingAnswers[q.id];
                    const isShort = q.type === 'short_answer' || (!q.options?.length && q.type !== 'true_false');
                    const revealed = readingShortRevealed[q.id];
                    const focusText = focusLabelAr(q.focus);

                    return (
                      <div key={q.id} className="df-card rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {focusText && (
                            <span className="px-2 py-0.5 rounded-md bg-[#C8962E]/15 text-[#966C14] dark:text-[#E8C35A] font-semibold">
                              {focusText}
                            </span>
                          )}
                          {q.sourceRef && (
                            <span className="px-2 py-0.5 rounded-md bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#9EC5BE]">
                              المرجع: {q.sourceRef}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold font-german" dir="ltr">{q.questionDe}</p>
                        <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{q.questionAr}</p>

                        {isShort ? (
                          <div className="space-y-2">
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={chosen || ''}
                                onChange={(e) => setReadingAnswers((p) => ({ ...p, [q.id]: e.target.value }))}
                                placeholder="اكتب إجابتك المختصرة هنا..."
                                dir="ltr"
                                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0D4A42]/18 dark:border-[#3EF2DF]/24 text-xs font-german"
                              />
                              <button
                                type="button"
                                onClick={() => setReadingShortRevealed((p) => ({ ...p, [q.id]: true }))}
                                className="px-3.5 py-2 rounded-xl bg-[#093D38] text-white text-xs font-semibold cursor-pointer shrink-0"
                              >
                                تحقق من الإجابة النموذجية
                              </button>
                            </div>
                            {revealed && (
                              <div className="rounded-xl bg-[#093D38]/10 dark:bg-[#3EF2DF]/10 border border-[#093D38]/20 p-3 text-xs space-y-1">
                                <p className="font-bold text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                                  الإجابة النموذجية: {q.correctAnswer}
                                </p>
                                <p className="text-[#52615D] dark:text-[#CFE5E0]">{q.explanationAr}</p>
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {(q.options || ['Richtig', 'Falsch']).map((opt) => {
                                const isPicked = chosen === opt;
                                const isRight = opt === q.correctAnswer;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setReadingAnswers((p) => ({ ...p, [q.id]: opt }))}
                                    className={`px-3 py-2 rounded-xl text-xs text-start font-german border cursor-pointer ${
                                      !chosen
                                        ? 'bg-[#F7F3EA] dark:bg-[#041B18] border-[#0D4A42]/15 dark:border-[#3EF2DF]/22'
                                        : isRight
                                        ? 'bg-[#093D38] text-[#7FF9EB] border-[#3EF2DF]'
                                        : isPicked
                                        ? 'bg-[#D85A40]/20 text-[#D85A40] border-[#D85A40]'
                                        : 'opacity-65 bg-[#F7F3EA] dark:bg-[#041B18]'
                                    }`}
                                    dir="ltr"
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {chosen && chosen !== q.correctAnswer && (
                            <button
                              type="button"
                              onClick={() =>
                                setExplainPayload({
                                  promptDe: q.questionDe || q.explanationAr || 'Lesen/Horen',
                                  contextDe: q.questionAr,
                                  correctAnswer: q.correctAnswer,
                                  userAnswer: chosen,
                                  cefrLevel: lesson?.overview?.cefrLevel,
                                  sectionHint: 'comprehension',
                                })
                              }
                              className="w-full mt-2 rounded-xl border-2 border-[#E8C35A]/60 bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/35 px-3 py-2 text-[11px] font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] hover:border-[#C8962E] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <MessagesSquare className="w-3.5 h-3.5" /> اشرح إجابتي — لماذا هذا الخطأ؟
                            </button>
                            )}
                            {chosen && <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{q.explanationAr}</p>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* STEP 7: LISTENING COMPREHENSION + REAL TIMELINE SEEK */}
              {step === 'listening' && (
                <div className="space-y-4">
                  <div className="df-card rounded-2xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[#093D38] dark:text-[#E8C35A] flex items-center gap-2">
                          <Headphones className="w-4 h-4" />
                          <span>التدريب السمعي (Listening Comprehension)</span>
                        </h3>
                        <p className="text-[11px] font-semibold text-[#C8962E] mt-0.5">
                          {lesson.listeningComprehension.audioLabelAr ||
                            (lesson.overview.audioUrl
                              ? 'التسجيل الصوتي الأصلي'
                              : lesson.overview.videoId
                              ? 'الفيديو الأصلي مع التفريغ المتزامن'
                              : 'النطق المساعد للمتصفح (de-DE TTS)')}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {lesson.overview.audioUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              playDirectAudioUrl({
                                id: lesson.sourceId,
                                title: lesson.overview.titleDe,
                                subtitle: lesson.overview.sourceName,
                                audioUrl: lesson.overview.audioUrl!,
                                url: lesson.overview.sourceUrl,
                                seekSeconds: 0,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl bg-[#093D38] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>تشغيل الصوت الأصلي</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => speakDe(lesson.listeningComprehension.transcriptExcerptDe)}
                          className="px-3.5 py-2 rounded-xl bg-[#D85A40] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Volume2 className="w-4 h-4" />
                          <span>نطق المقتطف (Browser TTS de-DE)</span>
                        </button>
                      </div>
                    </div>

                    {lesson.overview.videoId && (
                      <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-[#0D4A42]/20">
                        <iframe
                          ref={youtubeIframeRef}
                          title={lesson.overview.titleDe}
                          src={`https://www.youtube.com/embed/${encodeURIComponent(lesson.overview.videoId)}?enablejsapi=1&rel=0&start=${ytStartAt}`}
                          className="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    )}

                    <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                      {lesson.listeningComprehension.noteAr}
                    </p>

                    {lesson.transcriptSegments && lesson.transcriptSegments.length > 0 ? (
                      <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#093D38] dark:text-[#7FF9EB]">
                            النص المفرغ التفاعلي ({lesson.transcriptSegments.length} مقطع — اضغط على أي مقطع للانتقال والاستماع)
                          </span>
                          {audioMode === 'podcast' && (
                            <span className="font-mono-num text-[11px] text-[#C8962E]">
                              {formatTimestamp(audioCurrentTime)}
                            </span>
                          )}
                        </div>
                        <div className="max-h-64 overflow-y-auto space-y-1.5 pe-1">
                          {lesson.transcriptSegments.map((seg, idx) => {
                            const isActive = activeSegmentIdx === idx;
                            return (
                              <button
                                key={idx}
                                ref={(el) => {
                                  segRefs.current[idx] = el;
                                }}
                                type="button"
                                onClick={() => handleSeekTranscriptSegment(seg, idx)}
                                className={`w-full text-start px-3 py-2 rounded-xl text-xs border transition-colors cursor-pointer flex items-start gap-2.5 ${
                                  isActive
                                    ? 'bg-[#093D38] text-white border-[#E8C35A]'
                                    : 'bg-white dark:bg-[#072B26] border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 hover:border-[#C8962E]'
                                }`}
                                dir="ltr"
                              >
                                <span className="font-mono-num text-[11px] font-bold text-[#C8962E] shrink-0 mt-0.5">
                                  {seg.tSec > 0 ? formatTimestamp(seg.tSec) : seg.paragraphRef || `#${idx + 1}`}
                                </span>
                                <span className="font-german leading-relaxed">
                                  {seg.speaker ? <strong className="me-1">{seg.speaker}:</strong> : null}
                                  {seg.textDe}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <details className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-3 text-xs">
                        <summary className="cursor-pointer font-semibold text-[#093D38] dark:text-[#7FF9EB]">
                          إظهار النص المقروء (المقتبس من المصدر فقط)
                        </summary>
                        <p className="mt-2 font-german leading-relaxed" dir="ltr">
                          {lesson.listeningComprehension.transcriptExcerptDe}
                        </p>
                      </details>
                    )}
                  </div>

                  {lesson.listeningComprehension.questions.map((q) => {
                    const chosen = listeningAnswers[q.id];
                    return (
                      <div key={q.id} className="df-card rounded-2xl p-4 space-y-2.5">
                        <p className="text-sm font-bold font-german" dir="ltr">{q.questionDe}</p>
                        <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{q.questionAr}</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(q.options || ['Richtig', 'Falsch']).map((opt) => {
                            const isPicked = chosen === opt;
                            const isRight = opt === q.correctAnswer;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setListeningAnswers((p) => ({ ...p, [q.id]: opt }))}
                                className={`px-3 py-2 rounded-xl text-xs text-start font-german border cursor-pointer ${
                                  !chosen
                                    ? 'bg-[#F7F3EA] dark:bg-[#041B18] border-[#0D4A42]/15 dark:border-[#3EF2DF]/22'
                                    : isRight
                                    ? 'bg-[#093D38] text-[#7FF9EB] border-[#3EF2DF]'
                                    : isPicked
                                    ? 'bg-[#D85A40]/20 text-[#D85A40] border-[#D85A40]'
                                    : 'opacity-65 bg-[#F7F3EA] dark:bg-[#041B18]'
                                }`}
                                dir="ltr"
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {chosen && chosen !== q.correctAnswer && (
                          <button
                            type="button"
                            onClick={() =>
                              setExplainPayload({
                                promptDe: q.questionDe || q.explanationAr || 'Lesen/Horen',
                                contextDe: q.questionAr,
                                correctAnswer: q.correctAnswer,
                                userAnswer: chosen,
                                cefrLevel: lesson?.overview?.cefrLevel,
                                sectionHint: 'listening',
                              })
                            }
                            className="w-full mt-2 rounded-xl border-2 border-[#E8C35A]/60 bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/35 px-3 py-2 text-[11px] font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] hover:border-[#C8962E] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <MessagesSquare className="w-3.5 h-3.5" /> اشرح إجابتي — لماذا هذا الخطأ؟
                          </button>
                        )}
                        {chosen && <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{q.explanationAr}</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* STEP 8: AI WRITING EVALUATOR WITH 6-METRIC RUBRIC */}
              {step === 'writing' && (
                <div className="df-card rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 text-base font-bold text-[#093D38] dark:text-[#E8C35A]">
                    <PenLine className="w-5 h-5" />
                    <span>تدريب الكتابة والتصحيح الفوري بالذكاء الاصطناعي</span>
                  </div>

                  <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-4 space-y-2">
                    <p className="text-sm font-bold font-german" dir="ltr">{lesson.writingPractice.promptDe}</p>
                    <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{lesson.writingPractice.promptAr}</p>
                    <p className="text-xs text-[#C8962E] font-semibold">
                      كلمات مقترحة للاستخدام: {lesson.writingPractice.targetWords.join(' · ')}
                    </p>
                  </div>

                  <textarea
                    rows={4}
                    value={writingText}
                    onChange={(e) => setWritingText(e.target.value)}
                    dir="ltr"
                    placeholder="Schreiben Sie Ihre deutsche Antwort hier..."
                    className="w-full px-4 py-3 rounded-2xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 text-sm font-german"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono-num text-[#52615D] dark:text-[#9EC5BE]">
                      عدد الكلمات: {writingWordCount} / الهدف ~{lesson.writingPractice.minWords}
                    </span>
                    <button
                      type="button"
                      disabled={evaluatingWriting || writingWordCount < 4}
                      onClick={() => void handleEvaluateWriting()}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {evaluatingWriting ? 'جارٍ التقييم...' : 'قيّم كتابتي الآن'}
                    </button>
                  </div>

                  {writingError && (
                    <div className="rounded-xl bg-[#D85A40]/12 border border-[#D85A40]/30 p-3 text-xs text-[#D85A40]">
                      {writingError}
                    </div>
                  )}

                  {writingEval && (
                    <div className="rounded-2xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#3EF2DF]/30 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#093D38] dark:text-[#7FF9EB]">
                            التقييم العام: {writingEval.scorePct}%
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#072B26] text-[#52615D] dark:text-[#9EC5BE]">
                            {writingEval.provider === 'gemini' || writingEval.provider === 'cloud_llm'
                              ? `تقييم ${writingEval.providerName || 'الذكاء الاصطناعي'}`
                              : 'تقييم حتمي مدمج'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => speakDe(writingEval.correctedGerman)}
                          className="px-2.5 py-1 rounded-lg bg-[#093D38] text-white text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>نطق النسخة المصححة</span>
                        </button>
                      </div>

                      {writingEval.rubric && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                          {(
                            [
                              { label: 'القواعد', val: writingEval.rubric.grammar },
                              { label: 'المفردات', val: writingEval.rubric.vocabulary },
                              { label: 'الإملاء والكتابة', val: writingEval.rubric.spelling },
                              { label: 'الترابط', val: writingEval.rubric.coherence },
                              { label: 'تحقيق المهمة', val: writingEval.rubric.taskCompletion },
                              { label: 'ملاءمة CEFR', val: writingEval.rubric.cefrFit },
                            ] as const
                          ).map((m) => (
                            <div key={m.label} className="rounded-xl bg-white dark:bg-[#072B26] p-2 space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="text-[#52615D] dark:text-[#9EC5BE]">{m.label}</span>
                                <span className="font-mono-num font-bold">{m.val}%</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[#093D38]/12 dark:bg-white/10 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#C8962E]"
                                  style={{ width: `${m.val}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="rounded-xl bg-white dark:bg-[#072B26] p-3">
                        <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mb-1">الصياغة الألمانية المصححة:</p>
                        <p className="text-sm font-german font-semibold text-[#093D38] dark:text-[#7FF9EB]" dir="ltr">
                          {writingEval.correctedGerman}
                        </p>
                      </div>
                      <p className="text-xs leading-relaxed">{writingEval.feedbackAr}</p>
                      {writingEval.grammarNotesAr.length > 0 && (
                        <ul className="text-xs space-y-1 text-[#52615D] dark:text-[#9EC5BE] list-disc ps-4">
                          {writingEval.grammarNotesAr.map((n, i) => (
                            <li key={i}>{n}</li>
                          ))}
                        </ul>
                      )}
                      {writingEval.vocabularyTipAr && (
                        <p className="text-xs text-[#C8962E] font-medium">{writingEval.vocabularyTipAr}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 9: MULTI-FORMAT FINAL QUIZ + COMPLETION */}
              {step === 'quiz' && (
                <div className="space-y-4">
                  {lesson.finalQuiz.map((q, qIdx) => {
                    const qType = q.questionType || 'mcq';
                    const outcome = quizSubmitted ? isQuizQuestionCorrect(q) : null;

                    return (
                      <div key={q.id} className="df-card rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[#C8962E]">
                              سؤال {qIdx + 1} · {q.skill} · {qType}
                            </span>
                            {q.difficultyTier && (
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  q.difficultyTier === 'foundation'
                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                    : q.difficultyTier === 'challenge'
                                    ? 'bg-[#D85A40]/15 text-[#D85A40]'
                                    : 'bg-[#093D38]/12 text-[#093D38] dark:text-[#7FF9EB]'
                                }`}
                              >
                                {q.difficultyTier === 'foundation'
                                  ? 'أساسي'
                                  : q.difficultyTier === 'challenge'
                                  ? 'تحدي'
                                  : 'متوسط'}
                              </span>
                            )}
                          </div>
                          {q.sourceRef && (
                            <span className="text-[#52615D] dark:text-[#9EC5BE]">المرجع: {q.sourceRef}</span>
                          )}
                        </div>
                        <p className="text-sm font-bold font-german" dir="ltr">{q.promptDe}</p>
                        <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{q.promptAr}</p>
                        {q.hintAr && !quizSubmitted && (
                          <details className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">
                            <summary className="cursor-pointer font-semibold text-[#C8962E]">
                              عرض تلميح مساعد
                            </summary>
                            <p className="mt-1">{q.hintAr}</p>
                          </details>
                        )}

                        {qType === 'sentence_order' && q.scrambledTokens?.length ? (
                          <div className="space-y-2.5">
                            <div
                              className="min-h-[44px] rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-dashed border-[#0D4A42]/25 dark:border-[#3EF2DF]/30 p-2 flex flex-wrap items-center gap-1.5"
                              dir="ltr"
                            >
                              {(quizOrderAnswers[q.id] || []).length === 0 ? (
                                <span className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                                  اضغط على الكلمات أدناه بالترتيب الصحيح...
                                </span>
                              ) : (
                                (quizOrderAnswers[q.id] || []).map((tok, tIdx) => (
                                  <button
                                    key={`${tok}_${tIdx}`}
                                    type="button"
                                    disabled={quizSubmitted}
                                    onClick={() =>
                                      setQuizOrderAnswers((p) => ({
                                        ...p,
                                        [q.id]: (p[q.id] || []).filter((_, i) => i !== tIdx),
                                      }))
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-[#093D38] text-white text-xs font-german font-semibold cursor-pointer"
                                  >
                                    {tok}
                                  </button>
                                ))
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
                              {q.scrambledTokens.map((tok, sIdx) => {
                                const usedCount = (quizOrderAnswers[q.id] || []).filter((t) => t === tok).length;
                                const totalCount = q.scrambledTokens!.filter((t) => t === tok).length;
                                const exhausted = usedCount >= totalCount;
                                return (
                                  <button
                                    key={`${tok}_${sIdx}`}
                                    type="button"
                                    disabled={quizSubmitted || exhausted}
                                    onClick={() =>
                                      setQuizOrderAnswers((p) => ({
                                        ...p,
                                        [q.id]: [...(p[q.id] || []), tok],
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded-lg text-xs font-german border cursor-pointer ${
                                      exhausted
                                        ? 'opacity-35 bg-[#F7F3EA] dark:bg-[#041B18]'
                                        : 'bg-white dark:bg-[#05231F] border-[#0D4A42]/20 dark:border-[#3EF2DF]/25 hover:border-[#C8962E]'
                                    }`}
                                  >
                                    {tok}
                                  </button>
                                );
                              })}
                              {!quizSubmitted && (quizOrderAnswers[q.id]?.length || 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setQuizOrderAnswers((p) => ({ ...p, [q.id]: [] }))}
                                  className="px-2 py-1 rounded-lg text-[11px] text-[#D85A40] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>إعادة</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ) : qType === 'short_answer' && q.options.length === 0 ? (
                          <input
                            type="text"
                            disabled={quizSubmitted}
                            value={quizTextAnswers[q.id] || ''}
                            onChange={(e) => setQuizTextAnswers((p) => ({ ...p, [q.id]: e.target.value }))}
                            dir="ltr"
                            placeholder="اكتب إجابتك هنا..."
                            className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0D4A42]/18 dark:border-[#3EF2DF]/24 text-xs font-german"
                          />
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, oIdx) => {
                              const picked = quizAnswers[q.id];
                              const selected = picked === oIdx;
                              const correct = oIdx === q.correctIndex;
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  disabled={quizSubmitted}
                                  onClick={() => setQuizAnswers((p) => ({ ...p, [q.id]: oIdx }))}
                                  className={`px-3 py-2 rounded-xl text-xs text-start font-german border cursor-pointer ${
                                    !quizSubmitted
                                      ? selected
                                        ? 'bg-[#093D38] text-white border-[#E8C35A]'
                                        : 'bg-[#F7F3EA] dark:bg-[#041B18] border-[#0D4A42]/15 dark:border-[#3EF2DF]/22'
                                      : correct
                                      ? 'bg-[#093D38] text-[#7FF9EB] border-[#3EF2DF]'
                                      : selected
                                      ? 'bg-[#D85A40]/20 text-[#D85A40] border-[#D85A40]'
                                      : 'opacity-65 bg-[#F7F3EA] dark:bg-[#041B18]'
                                  }`}
                                  dir="ltr"
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {quizSubmitted && outcome && (
                          <div className="rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] p-2.5 text-xs space-y-1">
                            <p className={`font-bold ${outcome.correct ? 'text-emerald-700 dark:text-emerald-300' : 'text-[#D85A40]'}`}>
                              {outcome.correct
                                ? 'إجابة صحيحة'
                                : `الإجابة الصحيحة: ${outcome.expectedLabel}`}
                            </p>
                            {!outcome.correct && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExplainPayload({
                                    promptDe: q.promptDe,
                                    contextDe: q.promptAr,
                                    correctAnswer: outcome.expectedLabel,
                                    userAnswer: outcome.userLabel,
                                    cefrLevel: lesson?.overview?.cefrLevel,
                                    sectionHint: 'final_quiz',
                                  })
                                }
                                className="w-full rounded-xl border-2 border-[#E8C35A]/60 bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/35 px-3 py-2 text-[11px] font-extrabold text-[#6E4F12] dark:text-[#FBE8A6] hover:border-[#C8962E] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <MessagesSquare className="w-3.5 h-3.5" /> اشرح إجابتي — لماذا هذا الخطأ؟
                              </button>
                            )}
                            <p className="text-[#52615D] dark:text-[#9EC5BE]">{q.explanationAr}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="df-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                    {quizSubmitted && quizScorePct !== null ? (
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-8 h-8 text-[#3EF2DF]" />
                        <div>
                          <p className="text-base font-bold text-[#093D38] dark:text-[#7FF9EB]">
                            النتيجة النهائية: {quizScorePct}%
                          </p>
                          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                            تم تسجيل إتمام الدرس وحفظ النقاط ونقاط الضعف في ملفك التعليمي.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                        أكمل جميع الأسئلة واضغط لإنهاء الدرس والحصول على نقاط الخبرة Flow XP.
                      </p>
                    )}

                    {!quizSubmitted ? (
                      <button
                        type="button"
                        onClick={() => void handleSubmitFinalQuiz()}
                        className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] text-xs font-bold cursor-pointer"
                      >
                        إنهاء الدرس وحساب النتيجة
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={closeLearningEngine}
                        className="px-5 py-2.5 rounded-xl bg-[#093D38] text-white text-xs font-bold cursor-pointer"
                      >
                        إغلاق والعودة
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
      {explainPayload && (
        <ExplainMyAnswerPanel payload={explainPayload} lang={lang} onClose={() => setExplainPayload(null)} />
      )}
    </div>
  );
};
