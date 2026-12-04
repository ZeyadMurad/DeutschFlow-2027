// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Pillar 3: Sentence Mining workspace
// An immersive German reading environment: click any word for a CONTEXT-AWARE
// analysis (Schloss → castle or lock depending on the sentence), select whole
// sentences for full grammatical analysis, and mine words / expressions /
// sentences into the personal dictionary with preserved contexts, feeding
// SM-2 and the adaptive engine.
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  Ear,
  Languages,
  Loader2,
  Minus,
  Plus,
  Save,
  Search,
  Sparkles,
  StickyNote,
  Volume2,
  X,
} from 'lucide-react';
import { useUserData } from '../../context/UserDataContext';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import {
  analyzeSentenceViaEngine,
  fetchNewsFeed,
  translateGermanOnDemand,
  browserTranslateSentence,
} from '../../services/api';
import type { DictionaryLookupResult } from '../../types/media';
import type { SentenceAnalysisResult } from '../../types/media';

type UILang = 'ar' | 'de' | 'en';

const L = {
  ar: {
    title: 'ترجمة الجمل',
    subtitle: 'اقرأ الألمانية كما تُكتب — انقر أي كلمة لتحليلها في سياقها، واستخرج مفرداتك وجُمَلك',
    pickArticle: 'اختر نصاً من الأخبار المبسطة',
    pasteOwn: 'أو الصق نصك الألماني هنا',
    pastePh: 'الصق فقرة ألمانية (3–4 جمل على الأقل)…',
    loadBtn: 'افتح في مساحة القراءة',
    loading: 'يحمّل المحتوى…',
    empty: 'لا توجد أخبار متاحة الآن — الصق نصك الخاص بالأعلى وابدأ الترجمة والاستخراج.',
    fontSize: 'حجم النص',
    translateToggle: 'عرض الترجمة تحت الجمل',
    wordHint: 'انقر أي كلمة ألمانية للتحليل السياقي الكامل',
    sentenceHint: 'أو استخدم أزرار الجملة: استماع للنطق، ترجمة كاملة، تحليل قواعدي',
    listenSentence: 'استمع للجملة كاملة (النطق)',
    translateSentence: 'ترجم الجملة كاملة بالعربية',
    hideTranslation: 'إخفاء الترجمة',
    wordPanelTitle: 'الكلمة في سياقها',
    looking: 'يبحث…',
    meaning: 'المعنى في هذا السياق',
    article: 'الأداة', plural: 'الجمع', pos: 'النوع', cefr: 'المستوى', lemma: 'الأصل',
    explanation: 'الشرح',
    alternatives: 'معانٍ أخرى محتملة',
    contextSentence: 'جملة السياق',
    saveWord: 'احفظ في قاموسي',
    savedWord: 'محفوظة ✓ في قاموسك',
    saveContext: 'أضف هذا السياق لكلمة محفوظة',
    listen: 'استمع',
    grammarExpl: 'اشرح قواعد هذه الجملة',
    saveSentence: 'احفظ الجملة كاملة',
    sentenceSaved: 'الجملة في قاموسك ✓',
    addNote: 'ملاحظة',
    notePh: 'ملاحظتك على هذه الكلمة…',
    providerNote: 'المصدر',
    minedCount: 'ما استخرجته في هذه الجلسة',
    minedEmpty: 'لم تستخرج شيئاً بعد — انقر كلمة وابدأ!',
    sentencesTab: 'الجُمَل المستخرجة',
    wordsTab: 'الكلمات',
    analysisTitle: 'التحليل القواعدي للجملة',
    analyzing: 'يحلل الجملة…',
    translation: 'الترجمة العربية',
    structure: 'البنية',
    verb: 'الفعل الرئيسي', verbPos: 'موضع الفعل', cases: 'الحالات الإعرابية', order: 'ترتيب الكلمات',
    wordByWord: 'كلمة كلمة — انقر لحفظ أي كلمة',
    role: 'الوظيفة', meaning2: 'المعنى',
    analysisFallback: 'تحليل مبدئي (بدون ذكاء سحابي) — يعتمد على المعجم المدمج',
    close: 'إغلاق',
    source: 'المصدر',
    minedSentenceNote: 'جملة مستخرجة من سياق حقيقي',
    alreadyInDict: 'موجودة في قاموسك — أُضيف السياق الجديد',
    expressSave: 'احفظ كتعبير',
  },
  de: {
    title: 'Satzübersetzung',
    subtitle: 'Lies Deutsch — klicke Wörter für Kontext-Analyse und ernte Vokabeln & Sätze',
    pickArticle: 'Wähle einen vereinfachten Artikel',
    pasteOwn: 'oder füge deinen eigenen Text ein',
    pastePh: 'Deutsche Passage einfügen (mind. 3 Sätze)…',
    loadBtn: 'Im Lesebereich öffnen',
    loading: 'Lädt…',
    empty: 'Keine Artikel verfügbar — füge oben eigenen Text ein.',
    fontSize: 'Schriftgröße',
    translateToggle: 'Übersetzung unter den Sätzen',
    wordHint: 'Klicke ein Wort für die kontextuelle Analyse',
    sentenceHint: 'oder nutze die Satztasten: Anhören, ganz übersetzen, analysieren',
    listenSentence: 'Ganzen Satz anhören (Aussprache)',
    translateSentence: 'Ganzen Satz ins Arabische übersetzen',
    hideTranslation: 'Übersetzung ausblenden',
    wordPanelTitle: 'Das Wort im Kontext',
    looking: 'Suche…',
    meaning: 'Bedeutung im Kontext',
    article: 'Artikel', plural: 'Plural', pos: 'Wortart', cefr: 'Niveau', lemma: 'Lemma',
    explanation: 'Erklärung',
    alternatives: 'Weitere Bedeutungen',
    contextSentence: 'Kontextsatz',
    saveWord: 'In mein Wörterbuch',
    savedWord: 'Gespeichert ✓',
    saveContext: 'Diesen Kontext zu gespeichertem Wort hinzufügen',
    listen: 'Anhören',
    grammarExpl: 'Grammatik dieses Satzes erklären',
    saveSentence: 'Ganzen Satz speichern',
    sentenceSaved: 'Satz gespeichert ✓',
    addNote: 'Notiz',
    notePh: 'Deine Notiz…',
    providerNote: 'Quelle',
    minedCount: 'In dieser Sitzung geerntet',
    minedEmpty: 'Noch nichts geerntet — klicke ein Wort!',
    sentencesTab: 'Geerntete Sätze', wordsTab: 'Wörter',
    analysisTitle: 'Satzanalyse',
    analyzing: 'Analysiere…',
    translation: 'Arabische Übersetzung',
    structure: 'Struktur',
    verb: 'Hauptverb', verbPos: 'Verbposition', cases: 'Kasus', order: 'Wortstellung',
    wordByWord: 'Wort für Wort — klicken zum Speichern',
    role: 'Funktion', meaning2: 'Bedeutung',
    analysisFallback: 'Heuristische Analyse (offline)',
    close: 'Schließen',
    source: 'Quelle',
    minedSentenceNote: 'Aus echtem Kontext geerntet',
    alreadyInDict: 'Bereits im Wörterbuch — neuer Kontext ergänzt',
    expressSave: 'Als Ausdruck speichern',
  },
  en: {
    title: 'Sentence Translation',
    subtitle: 'Read German naturally — click words for context-aware analysis, mine vocabulary & sentences',
    pickArticle: 'Pick a simplified news article',
    pasteOwn: 'or paste your own German text',
    pastePh: 'Paste a German passage (3–4+ sentences)…',
    loadBtn: 'Open in reading workspace',
    loading: 'Loading…',
    empty: 'No articles available right now — paste your own text above to start mining.',
    fontSize: 'Text size',
    translateToggle: 'Show translation under sentences',
    wordHint: 'Click any German word for full contextual analysis',
    sentenceHint: 'or use the sentence buttons: listen, full translation, analysis',
    listenSentence: 'Listen to the full sentence (pronunciation)',
    translateSentence: 'Translate the full sentence to Arabic',
    hideTranslation: 'Hide translation',
    wordPanelTitle: 'The word in context',
    looking: 'Looking up…',
    meaning: 'Meaning in this context',
    article: 'Article', plural: 'Plural', pos: 'Type', cefr: 'Level', lemma: 'Lemma',
    explanation: 'Explanation',
    alternatives: 'Other possible meanings',
    contextSentence: 'Context sentence',
    saveWord: 'Save to my dictionary',
    savedWord: 'Saved ✓ to your dictionary',
    saveContext: 'Add this context to a saved word',
    listen: 'Listen',
    grammarExpl: 'Explain this sentence\'s grammar',
    saveSentence: 'Save the full sentence',
    sentenceSaved: 'Sentence saved ✓',
    addNote: 'Note',
    notePh: 'Your note about this word…',
    providerNote: 'Source',
    minedCount: 'Mined in this session',
    minedEmpty: 'Nothing mined yet — click a word to start!',
    sentencesTab: 'Mined sentences', wordsTab: 'Words',
    analysisTitle: 'Sentence analysis',
    analyzing: 'Analyzing…',
    translation: 'Arabic translation',
    structure: 'Structure',
    verb: 'Main verb', verbPos: 'Verb position', cases: 'Cases', order: 'Word order',
    wordByWord: 'Word by word — click to save any word',
    role: 'Role', meaning2: 'Meaning',
    analysisFallback: 'Heuristic analysis (offline)',
    close: 'Close',
    source: 'Source',
    minedSentenceNote: 'Mined from authentic context',
    alreadyInDict: 'Already in your dictionary — new context added',
    expressSave: 'Save as expression',
  },
} as const;

interface DisplaySentence {
  text: string;
  translationAr?: string;
}

function cleanToken(raw: string): string {
  return raw.replace(/^[^A-Za-zÄÖÜäöüß]+|[^A-Za-zÄÖÜäöüß]+$/g, '');
}

function splitSentences(text: string): DisplaySentence[] {
  const parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.map((p) => ({ text: p }));
}

export const SentenceMiningWorkspace: React.FC<{ lang: UILang; onBack?: () => void }> = ({ lang }) => {
  const t = L[lang];
  const { data, learnerProfile, addVocab, addVocabContextSentence, logLearningActivity } = useUserData();
  const { germanVoices, selectedVoiceURI } = useGlobalAudio();

  const [articles, setArticles] = useState<Array<{ id: string; title: string; excerpt: string; sourceName: string; link: string; cefrLevel?: string }>>([]);
  const [articlesLoading, setArticlesLoading] = useState(true);
  const [pasteText, setPasteText] = useState('');
  const [pasteSource, setPasteSource] = useState('');
  const [doc, setDoc] = useState<{ title: string; body: string; source: string } | null>(null);
  const [fontSizeStep, setFontSizeStep] = useState(1); // 0..3 → sm..xl
  const [showTranslations, setShowTranslations] = useState(false);
  /** Sentences the student explicitly translated via the per-sentence button. */
  const [translatedIdx, setTranslatedIdx] = useState<Set<number>>(new Set());
  const [sentences, setSentences] = useState<DisplaySentence[]>([]);

  const [lookup, setLookup] = useState<DictionaryLookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWord, setLookupWord] = useState('');
  const [lookupSentence, setLookupSentence] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [noteSavedFor, setNoteSavedFor] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<SentenceAnalysisResult | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisSentence, setAnalysisSentence] = useState('');

  const [sessionMined, setSessionMined] = useState<string[]>([]);
  const lookupCacheRef = useRef(new Map<string, DictionaryLookupResult>());

  const vocabList = learnerProfile?.vocabulary?.length ? learnerProfile.vocabulary : data.vocabulary;
  const knownWords = useMemo(() => new Set(vocabList.map((v) => v.word.trim().toLowerCase())), [vocabList]);

  const speak = useCallback(
    (text: string) => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'de-DE';
        u.rate = 0.9;
        const v = germanVoices.find((x) => x.voiceURI === selectedVoiceURI) || germanVoices[0];
        if (v) u.voice = v;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {
        /* TTS unavailable */
      }
    },
    [germanVoices, selectedVoiceURI]
  );

  useEffect(() => {
    let alive = true;
    setArticlesLoading(true);
    fetchNewsFeed({ category: 'simplified' })
      .then((res) => {
        if (!alive) return;
        setArticles(
          res.articles.slice(0, 24).map((a) => ({
            id: a.id,
            title: a.title,
            excerpt: a.excerpt,
            sourceName: a.sourceName,
            link: a.link,
            cefrLevel: a.cefrLevel,
          }))
        );
      })
      .catch(() => alive && setArticles([]))
      .finally(() => alive && setArticlesLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const openDoc = (title: string, body: string, source: string) => {
    setDoc({ title, body, source });
    setSentences(splitSentences(`${title}. ${body}`));
    setLookup(null);
    setAnalysis(null);
    setSessionMined([]);
    setTranslatedIdx(new Set());
    void logLearningActivity({ type: 'reading', durationSeconds: 30, skill: 'reading', sourceTitle: source });
  };

  const handleWordClick = async (rawToken: string, sentenceText: string) => {
    const word = cleanToken(rawToken);
    if (!word || word.length < 2) return;
    setLookupWord(word);
    setLookupSentence(sentenceText);
    setNoteInput('');
    setNoteSavedFor(null);
    const cacheKey = `${word}::${sentenceText.slice(0, 60)}`;
    const cached = lookupCacheRef.current.get(cacheKey);
    if (cached) {
      setLookup(cached);
      return;
    }
    setLookupLoading(true);
    setLookup(null);
    try {
      const res = await translateGermanOnDemand(word, 'ar', sentenceText);
      lookupCacheRef.current.set(cacheKey, res);
      setLookup(res);
    } catch {
      setLookup(null);
    } finally {
      setLookupLoading(false);
    }
  };

  const isWordSaved = (word: string) => {
    const w = word.trim().toLowerCase();
    return knownWords.has(w) || [...knownWords].some((k) => k && (w.startsWith(k) || k === w));
  };

  const mineWord = async (info: DictionaryLookupResult, sentenceText: string, note?: string) => {
    const already = isWordSaved(info.lemma || info.word);
    addVocab({
      word: info.word,
      translation: info.translation || '—',
      sentence: sentenceText,
      sourceTitle: `${t.minedSentenceNote} · ${doc?.source || 'DeutschFlow'}`,
      lemma: info.lemma,
      partOfSpeech: info.partOfSpeech,
      article: info.article,
      plural: info.plural,
      note,
      wordCategory: inferCategory(info.partOfSpeech),
    });
    if (already) {
      // The context dedupe merge in UserDataContext preserves the previous
      // sentence and appends this one — surface that to the student.
      const existing = vocabList.find((v) => v.word.trim().toLowerCase() === (info.lemma || info.word).trim().toLowerCase());
      if (existing) {
        await addVocabContextSentence(existing.id, { text: sentenceText, sourceTitle: doc?.source || 'DeutschFlow' });
      }
    }
    setSavedIds((ids) => (ids.includes(info.word) ? ids : [...ids, info.word]));
    setSessionMined((m) => (m.includes(info.word) ? m : [...m, info.word]));
    void logLearningActivity({ type: 'vocab_added', skill: 'vocabulary', sourceTitle: doc?.source });
  };

  const analyzeSentence = async (sentenceText: string) => {
    setAnalysisSentence(sentenceText);
    setAnalysisLoading(true);
    setAnalysis(null);
    try {
      const res = await analyzeSentenceViaEngine(sentenceText);
      setAnalysis(res);
    } catch {
      setAnalysis(null);
    } finally {
      setAnalysisLoading(false);
    }
  };

  const saveSentenceAsExpression = async (sentenceText: string, translationAr?: string) => {
    addVocab({
      word: sentenceText,
      translation: translationAr || analysis?.translationAr || '—',
      sentence: sentenceText,
      sentenceTranslationAr: translationAr || analysis?.translationAr,
      sourceTitle: `${t.minedSentenceNote} · ${doc?.source || 'DeutschFlow'}`,
      wordCategory: 'expression',
      collections: ['Mined Sentences'],
    });
    setSessionMined((m) => (m.includes(sentenceText.slice(0, 40)) ? m : [...m, sentenceText.slice(0, 40)]));
    void logLearningActivity({ type: 'vocab_added', skill: 'reading', sourceTitle: doc?.source });
  };

  const fontSizes = ['text-[15px]', 'text-[17px]', 'text-[19px]', 'text-[22px]'];
  const fontClass = fontSizes[fontSizeStep];

  const select = 'rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:outline-none';

  const sentenceTranslationCache = useRef(new Map<string, string>());
  /** Deduplicates concurrent fetches for the same sentence (toggle + card). */
  const sentenceTranslationsInFlight = useRef(new Map<string, Promise<string>>());

  const translateSentenceOnDemand = async (sentenceText: string): Promise<string> => {
    const cached = sentenceTranslationCache.current.get(sentenceText);
    if (cached) return cached;
    const inFlight = sentenceTranslationsInFlight.current.get(sentenceText);
    if (inFlight) return inFlight;
    const p = (async () => {
      try {
        const res = await translateGermanOnDemand(sentenceText, 'ar', '');
        const out = (res.translation || '').trim();
        if (!out) throw new Error('empty translation');
        sentenceTranslationCache.current.set(sentenceText, out);
        return out;
      } catch {
        // Server path unavailable (no AI provider keys configured / free
        // translators block cloud IPs) — translate from the learner's own
        // browser, whose device IP the free providers serve normally.
        const out = await browserTranslateSentence(sentenceText);
        sentenceTranslationCache.current.set(sentenceText, out);
        return out;
      } finally {
        sentenceTranslationsInFlight.current.delete(sentenceText);
      }
    })();
    sentenceTranslationsInFlight.current.set(sentenceText, p);
    return p;
  };

  /** Per-sentence full translation toggle — prefetches into the cache so the
   * translation appears as soon as the state flips (one tap = one request,
   * deduplicated with the card's own fetch). */
  const toggleSentenceTranslation = (idx: number, sentenceText: string) => {
    setTranslatedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
        void translateSentenceOnDemand(sentenceText).catch(() => {});
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="df-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#093D38] dark:text-white inline-flex items-center gap-2">
              <Languages className="w-5 h-5 text-[#E8C35A]" /> {t.title}
            </h2>
            <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5 max-w-2xl">{t.subtitle}</p>
          </div>
          {doc && (
            <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2 text-center">
              <p className="text-lg font-extrabold font-mono-num text-[#0E4F47] dark:text-[#3EF2DF]">{sessionMined.length}</p>
              <p className="text-[9px] text-[#52615D] dark:text-[#9EC5BE]">{t.minedCount}</p>
            </div>
          )}
        </div>

        {/* Source selection */}
        <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3">
            <p className="text-[11px] font-bold text-[#093D38] dark:text-[#E8C35A] mb-2 inline-flex items-center gap-1.5"><BookOpen className="w-3.5 h-3.5" /> {t.pickArticle}</p>
            {articlesLoading ? (
              <p className="text-[11px] text-[#52615D] flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> {t.loading}</p>
            ) : articles.length === 0 ? (
              <p className="text-[11px] text-[#52615D]">{t.empty}</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pe-1">
                {articles.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => openDoc(a.title, a.excerpt, a.sourceName)}
                    className="w-full text-start rounded-xl px-2.5 py-2 hover:bg-[#0E4F47]/8 dark:hover:bg-white/8 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-bold text-[#093D38] dark:text-white line-clamp-2" dir="ltr" lang="de">{a.title}</p>
                    <p className="text-[9px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">{a.sourceName}{a.cefrLevel ? ` · ${a.cefrLevel}` : ''}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3 space-y-2">
            <p className="text-[11px] font-bold text-[#093D38] dark:text-[#E8C35A]">{t.pasteOwn}</p>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              dir="ltr"
              lang="de"
              placeholder={t.pastePh}
              className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs font-german text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                value={pasteSource}
                onChange={(e) => setPasteSource(e.target.value)}
                placeholder={t.source}
                className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-[11px] text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => pasteText.trim().length > 40 && openDoc(pasteSource || t.pasteOwn, pasteText.trim(), pasteSource || t.pasteOwn)}
                disabled={pasteText.trim().length <= 40}
                className="rounded-lg bg-[#0E4F47] text-white px-3.5 py-2 text-xs font-extrabold disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Brain className="w-3.5 h-3.5" /> {t.loadBtn}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Reading workspace */}
      {doc && (
        <div className="df-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] font-bold text-[#52615D] dark:text-[#9EC5BE]">
              {t.wordHint} · {t.sentenceHint}
            </p>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-0.5">
                <button type="button" onClick={() => setFontSizeStep((s) => Math.max(0, s - 1))} className="p-1 text-[#52615D] cursor-pointer" aria-label="smaller"><Minus className="w-3.5 h-3.5" /></button>
                <span className="text-[9px] font-bold text-[#52615D] px-1">{t.fontSize}</span>
                <button type="button" onClick={() => setFontSizeStep((s) => Math.min(3, s + 1))} className="p-1 text-[#52615D] cursor-pointer" aria-label="bigger"><Plus className="w-3.5 h-3.5" /></button>
              </div>
              <button
                type="button"
                onClick={() => setShowTranslations((v) => !v)}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold border cursor-pointer transition-colors ${showTranslations ? 'border-[#E8C35A] bg-[#FFF9E8]/70 text-[#6E4F12] dark:bg-[#3A2E05]/40 dark:text-[#FBE8A6]' : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE]'}`}
              >
                {t.translateToggle}
              </button>
            </div>
          </div>

          <p className="text-xs font-bold text-[#093D38] dark:text-[#E8C35A]" dir="ltr" lang="de">{doc.title}</p>

          <div className="space-y-3">
            {sentences.map((sent, sIdx) => {
              const tokens = sent.text.split(/(\s+)/);
              const hasAnalysisBtn = sent.text.length > 12;
              const cachedTr = sentenceTranslationCache.current.get(sent.text);
              const sentenceTranslated = translatedIdx.has(sIdx) || showTranslations;
              const sentenceBtn = `rounded-lg border p-1.5 transition-colors cursor-pointer shrink-0`;
              return (
                <div key={sIdx} className="group flex items-start gap-1.5">
                  <div className="flex-1 min-w-0">
                    <p
                      className={`${fontClass} font-german leading-loose text-[#172320] dark:text-[#F4EFE3]`}
                      dir="ltr"
                      lang="de"
                      title={t.translateSentence}
                      onClick={(e) => {
                        // Clicking the sentence's whitespace (beside a word / empty
                        // line area) toggles the full-sentence translation; word
                        // buttons keep their own contextual lookup.
                        const el = e.target as HTMLElement;
                        if (el.tagName !== 'BUTTON') toggleSentenceTranslation(sIdx, sent.text);
                      }}
                    >
                      {tokens.map((tok, ti) =>
                        /^\s+$/.test(tok) ? (
                          <span key={ti}>{tok}</span>
                        ) : (
                          <button
                            key={ti}
                            type="button"
                            onClick={() => handleWordClick(tok, sent.text)}
                            title={t.wordHint}
                            className={`rounded px-0.5 -mx-0.5 transition-colors cursor-pointer hover:bg-[#C8962E]/25 ${lookupWord && cleanToken(tok).toLowerCase() === lookupWord.toLowerCase() ? 'bg-[#C8962E]/40 ring-1 ring-[#C8962E]' : ''}`}
                          >
                            {tok}
                          </button>
                        )
                      )}
                    </p>
                    {sentenceTranslated && cachedTr && <p className="text-[11px] text-[#D85A40] dark:text-[#FF957E] mt-0.5 leading-relaxed" dir="rtl">{cachedTr}</p>}
                    {sentenceTranslated && !cachedTr && <SentenceTranslationCard sentence={sent.text} loader={translateSentenceOnDemand} lang={lang} />}
                  </div>
                  {/* Visible per-sentence action cluster: listen · full translation · analysis */}
                  <div className="flex items-start gap-1 mt-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => speak(sent.text)}
                      title={t.listenSentence}
                      aria-label={t.listenSentence}
                      className={`${sentenceBtn} border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#0E4B4B] dark:text-[#7FF9EB] hover:bg-[#0E4F47]/10 dark:hover:bg-[#3EF2DF]/12`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSentenceTranslation(sIdx, sent.text)}
                      title={translatedIdx.has(sIdx) ? t.hideTranslation : t.translateSentence}
                      aria-label={translatedIdx.has(sIdx) ? t.hideTranslation : t.translateSentence}
                      className={`${sentenceBtn} ${translatedIdx.has(sIdx) ? 'border-[#E8C35A] bg-[#E8C35A]/20 text-[#6E4F12] dark:text-[#FBE8A6]' : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE] hover:bg-[#C8962E]/12'}`}
                    >
                      <Languages className="w-3.5 h-3.5" />
                    </button>
                    {hasAnalysisBtn && (
                      <button
                        type="button"
                        onClick={() => void analyzeSentence(sent.text)}
                        title={t.grammarExpl}
                        aria-label={t.grammarExpl}
                        className={`${sentenceBtn} ${analysisSentence === sent.text ? 'border-[#E8C35A] bg-[#E8C35A]/20 text-[#6E4F12] dark:text-[#FBE8A6]' : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE] hover:bg-[#0E4F47]/10 dark:hover:bg-[#3EF2DF]/12'}`}
                      >
                        <Search className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[9px] text-[#52615D]/70 dark:text-[#9EC5BE]/70">{t.providerNote}: {doc.source}</p>
        </div>
      )}

      {/* Contextual word panel */}
      {lookupWord && (
        <div className="df-card rounded-3xl p-4 sm:p-5 space-y-3 border-2 border-[#E8C35A]/40">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.wordPanelTitle}</p>
              <div className="flex items-baseline gap-2" dir="ltr" lang="de">
                <span className="font-german text-xl font-extrabold text-[#093D38] dark:text-white">{lookupWord}</span>
                {lookup?.article && <span className="text-sm font-extrabold text-[#3E7BC8]">{lookup.article}</span>}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => speak(lookupWord)} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-2 text-[#0E4B4B] dark:text-[#7FF9EB] cursor-pointer" title={t.listen}><Volume2 className="w-4 h-4" /></button>
              <button type="button" onClick={() => { setLookupWord(''); setLookup(null); }} className="text-[#52615D] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
          </div>

          {lookupLoading ? (
            <p className="text-xs text-[#52615D] flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.looking}</p>
          ) : lookup ? (
            <>
              <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2.5 space-y-1">
                <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.meaning}</p>
                <p className="text-lg font-extrabold text-[#D85A40] dark:text-[#FF957E]" dir="rtl">{lookup.translation}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {lookup.lemma && <span className="text-[9px] font-bold rounded-full bg-white/60 dark:bg-white/10 px-2 py-0.5 text-[#093D38] dark:text-white" dir="ltr">{t.lemma}: {lookup.lemma}</span>}
                  {lookup.partOfSpeech && <span className="text-[9px] font-bold rounded-full bg-white/60 dark:bg-white/10 px-2 py-0.5 text-[#093D38] dark:text-white" dir="ltr">{lookup.partOfSpeech}</span>}
                  {lookup.article && <span className="text-[9px] font-bold rounded-full bg-white/60 dark:bg-white/10 px-2 py-0.5 text-[#093D38] dark:text-white" dir="ltr">{t.article}: {lookup.article}</span>}
                  {lookup.plural && <span className="text-[9px] font-bold rounded-full bg-white/60 dark:bg-white/10 px-2 py-0.5 text-[#093D38] dark:text-white" dir="ltr">{t.plural}: {lookup.plural}</span>}
                </div>
              </div>
              {lookup.explanation && (
                <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] leading-relaxed" dir="rtl">{lookup.explanation}</p>
              )}
              {lookup.alternatives && lookup.alternatives.length > 0 && (
                <p className="text-[10px] text-[#52615D] dark:text-[#9EC5BE]"><span className="font-bold">{t.alternatives}:</span> {lookup.alternatives.join(' · ')}</p>
              )}
              <div className="rounded-xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 px-3 py-2" dir="ltr" lang="de">
                <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE] mb-0.5">{t.contextSentence}</p>
                <p className="font-german text-xs text-[#0E4B4B] dark:text-[#7FF9EB]">{lookupSentence}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void mineWord(lookup, lookupSentence, noteInput.trim() || undefined)}
                  className="rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] px-3.5 py-2 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isWordSaved(lookup.lemma || lookup.word) ? <><Sparkles className="w-3.5 h-3.5" /> {t.saveContext}</> : <><Save className="w-3.5 h-3.5" /> {t.saveWord}</>}
                </button>
                {savedIds.includes(lookup.word) && (
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" /> {t.savedWord}</span>
                )}
                <button
                  type="button"
                  onClick={() => void analyzeSentence(lookupSentence)}
                  className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[11px] font-bold text-[#093D38] dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Brain className="w-3.5 h-3.5" /> {t.grammarExpl}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={t.notePh}
                  dir="rtl"
                  className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void mineWord(lookup, lookupSentence, noteInput.trim() || undefined)}
                  disabled={!noteInput.trim()}
                  className="rounded-lg bg-[#0E4F47] text-white px-3 py-2 text-xs font-bold disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  <StickyNote className="w-3.5 h-3.5" /> {t.addNote}
                </button>
              </div>
              {noteSavedFor === lookupWord && <p className="text-[10px] font-bold text-emerald-700">{t.savedWord}</p>}
              <p className="text-[9px] text-[#52615D]/70">{t.providerNote}: {lookup.provider}</p>
            </>
          ) : (
            <p className="text-xs text-[#D85A40]">{t.looking} ✕</p>
          )}
        </div>
      )}

      {/* Sentence analysis panel */}
      {(analysisLoading || analysis) && (
        <div className="df-card rounded-3xl p-4 sm:p-5 space-y-3 border-2 border-[#3EF2DF]/30">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A]">{t.analysisTitle}</p>
            <button type="button" onClick={() => { setAnalysis(null); setAnalysisSentence(''); }} className="text-[#52615D] cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
          {analysisSentence && <p className="font-german text-sm text-[#0E4B4B] dark:text-[#7FF9EB]" dir="ltr" lang="de">{analysisSentence}</p>}
          {analysisLoading ? (
            <p className="text-xs text-[#52615D] flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.analyzing}</p>
          ) : analysis ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {analysis.translationAr && (
                  <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2">
                    <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.translation}</p>
                    <p className="text-xs font-bold text-[#D85A40] dark:text-[#FF957E]" dir="rtl">{analysis.translationAr}</p>
                  </div>
                )}
                {analysis.grammarStructureAr && (
                  <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2">
                    <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.structure}</p>
                    <p className="text-xs font-bold text-[#093D38] dark:text-white" dir="rtl">{analysis.grammarStructureAr}</p>
                  </div>
                )}
                {analysis.verbIdentified && (
                  <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2">
                    <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.verb}</p>
                    <p className="text-xs font-bold text-[#093D38] dark:text-white" dir="ltr">{analysis.verbIdentified}</p>
                  </div>
                )}
                {analysis.caseAnalysisAr && (
                  <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2">
                    <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.cases}</p>
                    <p className="text-xs font-bold text-[#093D38] dark:text-white" dir="rtl">{analysis.caseAnalysisAr}</p>
                  </div>
                )}
                {analysis.wordOrderNoteAr && (
                  <div className="rounded-xl bg-[#0E4F47]/8 dark:bg-white/8 px-3 py-2">
                    <p className="text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.order}</p>
                    <p className="text-xs font-bold text-[#093D38] dark:text-white" dir="rtl">{analysis.wordOrderNoteAr}</p>
                  </div>
                )}
              </div>
              {analysis.provider === 'heuristic' && <p className="text-[9px] text-[#52615D]/70">{t.analysisFallback}</p>}
              {(analysis.wordByWord?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.wordByWord}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.wordByWord.map((w, i) => (
                      <button
                        key={`${w.token}-${i}`}
                        type="button"
                        onClick={() => handleWordClick(w.token, analysisSentence)}
                        className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-2.5 py-1.5 hover:bg-[#0E4F47]/8 cursor-pointer text-start"
                      >
                        <span className="font-german text-xs font-bold text-[#093D38] dark:text-white" dir="ltr">{w.token}</span>
                        <span className="text-[9px] text-[#52615D] dark:text-[#9EC5BE] block" dir="rtl">{w.meaningAr} · {w.role}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void saveSentenceAsExpression(analysisSentence, analysis.translationAr)}
                  className="rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] px-3.5 py-2 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {t.saveSentence}
                </button>
                <button type="button" onClick={() => speak(analysisSentence)} className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[11px] font-bold text-[#093D38] dark:text-white inline-flex items-center gap-1.5 cursor-pointer">
                  <Ear className="w-3.5 h-3.5" /> {t.listen}
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#D85A40]">✕</p>
          )}
        </div>
      )}

      {/* Session mined summary */}
      {doc && (
        <div className="df-card rounded-2xl p-3.5">
          <p className="text-[11px] font-bold text-[#093D38] dark:text-[#E8C35A] mb-1.5">{t.minedCount}</p>
          {sessionMined.length === 0 ? (
            <p className="text-[10px] text-[#52615D] dark:text-[#9EC5BE]">{t.minedEmpty}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {sessionMined.map((m) => (
                <span key={m} className="text-[10px] font-bold rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 px-2.5 py-1" dir="ltr">{m.length > 44 ? `${m.slice(0, 44)}…` : m}</span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Full-sentence translation card: honest loading state, translation text, and
 * a retry affordance on failure — never a silent blank. */
function SentenceTranslationCard({
  sentence,
  loader,
  lang,
}: {
  sentence: string;
  loader: (s: string) => Promise<string>;
  lang: UILang;
}) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ok'; text: string } | { status: 'error' }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    loader(sentence)
      .then((out) => {
        if (!alive) return;
        const clean = out.trim();
        setState(clean ? { status: 'ok', text: clean } : { status: 'error' });
      })
      .catch(() => alive && setState({ status: 'error' }));
    return () => {
      alive = false;
    };
  }, [sentence, loader, attempt]);

  const retry = () => setAttempt((n) => n + 1);

  if (state.status === 'ok') {
    return <p className="text-[11px] text-[#D85A40] dark:text-[#FF957E] mt-0.5 leading-relaxed" dir="rtl">{state.text}</p>;
  }
  if (state.status === 'loading') {
    const label = lang === 'de' ? 'Ganzer Satz wird übersetzt…' : lang === 'en' ? 'Translating the full sentence…' : 'جارٍ ترجمة الجملة الكاملة…';
    return (
      <p className="text-[11px] text-[#52615D]/85 dark:text-[#9EC5BE]/85 mt-0.5 inline-flex items-center gap-1.5" dir="rtl">
        <Loader2 className="w-3 h-3 animate-spin" /> {label}
      </p>
    );
  }
  const failedLabel = lang === 'de' ? 'Übersetzung fehlgeschlagen' : lang === 'en' ? 'Translation failed' : 'تعذرت الترجمة';
  const retryLabel = lang === 'de' ? 'Erneut versuchen' : lang === 'en' ? 'Retry' : 'أعد المحاولة';
  return (
    <span className="inline-flex items-center gap-2 mt-0.5" dir="rtl">
      <span className="text-[11px] text-[#D85A40] dark:text-[#FF957E]">{failedLabel}</span>
      <button
        type="button"
        onClick={retry}
        className="text-[11px] font-bold text-[#C8962E] hover:text-[#E8C35A] underline underline-offset-2 cursor-pointer"
      >
        {retryLabel}
      </button>
    </span>
  );
}

function inferCategory(partOfSpeech?: string): 'noun' | 'verb' | 'adjective' | 'expression' | 'other' {
  const p = (partOfSpeech || '').toLowerCase();
  if (p.includes('substantiv') || p.includes('noun') || p.includes('اسم')) return 'noun';
  if (p.includes('verb') || p.includes('فعل')) return 'verb';
  if (p.includes('adjektiv') || p.includes('adjective') || p.includes('صفة')) return 'adjective';
  return 'other';
}
