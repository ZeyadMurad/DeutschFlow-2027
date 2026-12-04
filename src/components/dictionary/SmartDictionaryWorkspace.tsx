// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Pillar 1: Smart Dictionary workspace
// A premium personal German vocabulary laboratory: evidence-based mastery
// tiers, browsing with real filtering/sorting, a full linguistic profile per
// word, six interactive challenges wired to SM-2, and complete entry actions.
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  Ear,
  GraduationCap,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useUserData } from '../../context/UserDataContext';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import { translateGermanOnDemand } from '../../services/api';
import {
  buildVocabIntelligence,
  deriveMasteryTier,
  isDueForReview,
  MASTERY_TIER_LABELS,
  MASTERY_TIER_ORDER,
} from '../../services/learningIntelligence';
import type { CEFRLevel, VocabItem, WordCategory } from '../../types/media';
import type { VocabMasteryTier } from '../../types/intelligence';
import { VocabularyPracticeModal } from '../sections/VocabularyPracticeModal';
import type { PracticeExerciseMode } from '../sections/VocabularyPracticeModal';

type UILang = 'ar' | 'de' | 'en';

const L = {
  ar: {
    title: 'القاموس الذكي',
    subtitle: 'مختبر مفرداتك الشخصي — كل كلمة لها ملف لغوي كامل وسجل إتقان مبني على الأدلة',
    statTotal: 'كلمة محفوظة',
    statNew: 'جديدة',
    statLearning: 'قيد التعلّم والتمرين',
    statDue: 'مستحقة الآن',
    statMastered: 'متقَنة',
    statRecent: 'أُضيفت هذا الأسبوع',
    search: 'ابحث في الكلمات، الترجمة، الجمل أو الملاحظات…',
    allLevels: 'كل المستويات',
    allCats: 'كل الفئات',
    allTiers: 'كل درجات الإتقان',
    allCollections: 'كل المجموعات',
    sortNewest: 'الأحدث إضافة',
    sortMastery: 'الأقوى إتقاناً',
    sortDue: 'الأقرب للمراجعة',
    sortAlpha: 'أبجدياً',
    viewList: 'قائمة',
    viewCards: 'بطاقات',
    dueBadge: 'مراجعة مستحقة',
    mastery: 'الإتقان',
    nextReview: 'المراجعة التالية',
    emptyTitle: 'القاموس ينتظر أول كلمة',
    emptyBody: 'احفظ كلماتك من قارئ ترجمة الجمل أو من درس تفاعلي، أو أضف كلمة يدوياً — وستبني ملفها اللغوي وسجل الإتقان تلقائياً.',
    emptyCta: 'افتح ترجمة الجمل',
    back: 'عودة للقاموس',
    profile: 'الملف اللغوي الكامل',
    catNoun: 'اسم', catVerb: 'فعل', catAdjective: 'صفة', catExpression: 'تعبير', catOther: 'أخرى',
    article: 'الأداة', plural: 'الجمع', category: 'الفئة', meaning: 'المعنى', pronunciation: 'النطق',
    grammarSection: 'القواعد والاستخدام',
    grammarNounNote: 'سلوك النحو للاسم',
    verbInfinitive: 'المصدر', verbPrasens: 'التصريف في المضارع', verbPast: 'الماضي (Präteritum)', verbPerfekt: 'الشكل التام (Perfekt)', verbAux: 'الفعل المساعد', verbPartizip: 'Partizip II', verbRefl: 'انعكاسي', verbSep: 'قابل للفصل', verbPrep: 'حروف الجر المطلوبة',
    adjComparative: 'المقارنة', adjSuperlative: 'التفضيل',
    examplesSection: 'أمثلة من سياقك الحقيقي',
    relatedSection: 'لغة مرتبطة',
    relatedHint: 'مقترحات من المعجم الذكي — أضِفها بمراجعة سريعة',
    synonyms: 'مرادفات/بدائل لغوية',
    actions: 'إجراءات الكلمة',
    listen: 'استمع', edit: 'تعديل', delete: 'حذف', practice: 'تدرّب على هذه الكلمة', addCollection: 'مجموعة', saveContext: 'احفظ جملة سياق جديدة', enrich: 'أكمل بياناتها بالذكاء',
    enriching: 'يستعلم المعجم…',
    enrichDone: 'اكتمل الإثراء — راجع الملف اللغوي',
    enrichNone: 'لم يجد المعجم بيانات إضافية موثوقة لهذه الكلمة',
    notePlaceholder: 'ملاحظتك الشخصية على الكلمة…',
    saveNote: 'احفظ الملاحظة',
    noteSaved: 'حُفظت الملاحظة',
    contextsTitle: 'جُمل السياق المحفوظة',
    noContexts: 'لا توجد جُمل سياق إضافية بعد — احفظ الكلمة من سياقات جديدة لتثبيتها.',
    saveContextPh: 'الصق جملة ألمانية حقيقية تحتوي هذه الكلمة…',
    saveContextTrans: 'ترجمتها بالعربية (اختياري)',
    saveContextBtn: 'احفظ السياق',
    contextSaved: 'أُضيف السياق — أصبح متاحاً للمراجعات',
    challenges: 'تحدّيات تفاعلية',
    chArticle: 'تحدّي الأداة', chPlural: 'تحدّي الجمع', chVerb: 'تدريب التصريف', chMeaning: 'استدعاء المعنى', chSentence: 'التطبيق في جملة', chListen: 'التعرف بالسمع',
    chArticleQ: 'اختر الأداة الصحيحة:',
    chPluralQ: 'اكتب الجمع مع الأداة:',
    chVerbQ: 'أكمل التصريف (الشكل الثالث المفرد er/sie/es):',
    chMeaningQ: 'ما معنى هذه الكلمة؟ اكتبه بالعربية:',
    chSentenceQ: 'استخدم الكلمة في جملة ألمانية كاملة:',
    chListenQ: 'استمع ثم اختر الكلمة التي سمعتها:',
    check: 'تحقق', correct: 'صحيح!', wrong: 'غير صحيح', showAnswer: 'أظهر الإجابة', tryAnother: 'تحدٍ آخر', doneHint: 'نتيجتك تُسجَّل في سجل SM-2 لهذه الكلمة تلقائياً.',
    sm2Recorded: 'سُجّل في SM-2: {r}',
    editTitle: 'تعديل الكلمة',
    editWord: 'الكلمة', editArticle: 'الأداة', editPlural: 'الجمع', editTranslation: 'المعنى بالعربية', editSentence: 'الجملة المرجعية', editNote: 'ملاحظة', editPhonetic: 'النطق (phonetic)', editCat: 'الفئة', editCefr: 'المستوى',
    save: 'حفظ التعديلات', cancel: 'إلغاء', saved: 'حُفظ التعديل',
    deleteConfirm: 'حذف هذه الكلمة نهائياً من قاموسك؟',
    yes: 'حذف', no: 'تراجع',
    results: 'نتيجة التحديات',
    challengeScore: 'نقاط التحديات',
    loading: 'يحمّل القاموس…',
    aiSuggest: 'مقترح ذكاء — تحقق قبل الاعتماد',
    noWordsMatch: 'لا توجد كلمات تطابق هذا البحث/الفلتر',
    clearFilters: 'أزل الفلاتر',
  },
  de: {
    title: 'Smartes Wörterbuch',
    subtitle: 'Dein persönliches Vokabular-Labor — jedes Wort mit vollständigem Sprachprofil',
    statTotal: 'gespeicherte Wörter',
    statNew: 'neu',
    statLearning: 'im Lernen & Üben',
    statDue: 'jetzt fällig',
    statMastered: 'gemeistert',
    statRecent: 'diese Woche hinzugefügt',
    search: 'Wörter, Übersetzung, Sätze oder Notizen suchen…',
    allLevels: 'Alle Niveaus', allCats: 'Alle Kategorien', allTiers: 'Alle Meisterschaftsstufen', allCollections: 'Alle Sammlungen',
    sortNewest: 'Neueste', sortMastery: 'Stärkste Meisterschaft', sortDue: 'Nächste Wiederholung', sortAlpha: 'Alphabetisch',
    viewList: 'Liste', viewCards: 'Karten',
    dueBadge: 'Wiederholung fällig', mastery: 'Meisterschaft', nextReview: 'Nächste Wiederholung',
    emptyTitle: 'Das Wörterbuch wartet auf das erste Wort',
    emptyBody: 'Speichere Wörter aus dem Satzübersetzung oder aus einem interaktiven Lernziel — das Sprachprofil entsteht automatisch.',
    emptyCta: 'Zur Satzübersetzung', back: 'Zurück zum Wörterbuch',
    profile: 'Vollständiges Sprachprofil',
    catNoun: 'Substantiv', catVerb: 'Verb', catAdjective: 'Adjektiv', catExpression: 'Ausdruck', catOther: 'Sonstiges',
    article: 'Artikel', plural: 'Plural', category: 'Kategorie', meaning: 'Bedeutung', pronunciation: 'Aussprache',
    grammarSection: 'Grammatik & Verwendung',
    grammarNounNote: 'Grammatisches Verhalten',
    verbInfinitive: 'Infinitiv', verbPrasens: 'Präsens (er/sie/es)', verbPast: 'Präteritum', verbPerfekt: 'Perfekt', verbAux: 'Hilfsverb', verbPartizip: 'Partizip II', verbRefl: 'Reflexiv', verbSep: 'Trennbar', verbPrep: 'Präpositionen',
    adjComparative: 'Komparativ', adjSuperlative: 'Superlativ',
    examplesSection: 'Beispiele aus deinem echten Kontext',
    relatedSection: 'Verwandte Sprache', relatedHint: 'Vorschläge aus dem smarten Wörterbuch', synonyms: 'Synonyme / Alternativen',
    actions: 'Wortaktionen',
    listen: 'Anhören', edit: 'Bearbeiten', delete: 'Löschen', practice: 'Dieses Wort üben', addCollection: 'Sammlung', saveContext: 'Neuen Kontextsatz speichern', enrich: 'Mit KI ergänzen',
    enriching: 'Wörterbuch wird abgefragt…', enrichDone: 'Ergänzung abgeschlossen', enrichNone: 'Keine zusätzlichen verifizierten Daten gefunden',
    notePlaceholder: 'Deine persönliche Notiz…', saveNote: 'Notiz speichern', noteSaved: 'Notiz gespeichert',
    contextsTitle: 'Gespeicherte Kontextsätze', noContexts: 'Noch keine zusätzlichen Kontexte.', saveContextPh: 'Echten deutschen Satz einfügen…', saveContextTrans: 'Arabische Übersetzung (optional)', saveContextBtn: 'Kontext speichern', contextSaved: 'Kontext gespeichert',
    challenges: 'Interaktive Herausforderungen',
    chArticle: 'Artikel-Herausforderung', chPlural: 'Plural-Herausforderung', chVerb: 'Konjugationstraining', chMeaning: 'Bedeutung abrufen', chSentence: 'Im Satz anwenden', chListen: 'Hör-Erkennung',
    chArticleQ: 'Wähle den richtigen Artikel:', chPluralQ: 'Plural mit Artikel:', chVerbQ: 'Konjugation (er/sie/es):', chMeaningQ: 'Was bedeutet dieses Wort?', chSentenceQ: 'Verwende das Wort in einem ganzen Satz:', chListenQ: 'Anhören und Wort wählen:',
    check: 'Prüfen', correct: 'Richtig!', wrong: 'Falsch', showAnswer: 'Antwort zeigen', tryAnother: 'Weitere Aufgabe', doneHint: 'Ergebnis fließt automatisch in SM-2 ein.',
    sm2Recorded: 'SM-2 gespeichert: {r}',
    editTitle: 'Wort bearbeiten',
    editWord: 'Wort', editArticle: 'Artikel', editPlural: 'Plural', editTranslation: 'Bedeutung', editSentence: 'Referenzsatz', editNote: 'Notiz', editPhonetic: 'Aussprache', editCat: 'Kategorie', editCefr: 'Niveau',
    save: 'Speichern', cancel: 'Abbrechen', saved: 'Gespeichert',
    deleteConfirm: 'Dieses Wort endgültig löschen?', yes: 'Löschen', no: 'Abbrechen',
    results: 'Ergebnisse', challengeScore: 'Herausforderungspunkte', loading: 'Wörterbuch lädt…',
    aiSuggest: 'KI-Vorschlag — prüfen', noWordsMatch: 'Keine passenden Wörter', clearFilters: 'Filter zurücksetzen',
  },
  en: {
    title: 'Smart Dictionary',
    subtitle: 'Your personal German vocabulary lab — every word gets a full linguistic profile',
    statTotal: 'saved words', statNew: 'new', statLearning: 'learning & practicing', statDue: 'due now', statMastered: 'mastered', statRecent: 'added this week',
    search: 'Search words, translations, sentences or notes…',
    allLevels: 'All levels', allCats: 'All categories', allTiers: 'All mastery tiers', allCollections: 'All collections',
    sortNewest: 'Newest', sortMastery: 'Strongest mastery', sortDue: 'Next review', sortAlpha: 'A–Z',
    viewList: 'List', viewCards: 'Cards',
    dueBadge: 'Review due', mastery: 'Mastery', nextReview: 'Next review',
    emptyTitle: 'The dictionary awaits your first word',
    emptyBody: 'Save words from Sentence Translation or an interactive lesson — the profile and mastery record build automatically.',
    emptyCta: 'Open Sentence Translation', back: 'Back to dictionary',
    profile: 'Full linguistic profile',
    catNoun: 'Noun', catVerb: 'Verb', catAdjective: 'Adjective', catExpression: 'Expression', catOther: 'Other',
    article: 'Article', plural: 'Plural', category: 'Category', meaning: 'Meaning', pronunciation: 'Pronunciation',
    grammarSection: 'Grammar & usage', grammarNounNote: 'Grammatical behaviour',
    verbInfinitive: 'Infinitive', verbPrasens: 'Präsens (er/sie/es)', verbPast: 'Präteritum', verbPerfekt: 'Perfekt', verbAux: 'Auxiliary', verbPartizip: 'Partizip II', verbRefl: 'Reflexive', verbSep: 'Separable', verbPrep: 'Required prepositions',
    adjComparative: 'Comparative', adjSuperlative: 'Superlative',
    examplesSection: 'Examples from your real context', relatedSection: 'Related language', relatedHint: 'Suggestions from the smart dictionary', synonyms: 'Synonyms / alternatives',
    actions: 'Word actions',
    listen: 'Listen', edit: 'Edit', delete: 'Delete', practice: 'Practice this word', addCollection: 'Collection', saveContext: 'Save new context sentence', enrich: 'Enrich with AI',
    enriching: 'Querying dictionary…', enrichDone: 'Enrichment complete', enrichNone: 'No additional verified data found',
    notePlaceholder: 'Your personal note…', saveNote: 'Save note', noteSaved: 'Note saved',
    contextsTitle: 'Saved context sentences', noContexts: 'No extra contexts yet.', saveContextPh: 'Paste a real German sentence…', saveContextTrans: 'Arabic translation (optional)', saveContextBtn: 'Save context', contextSaved: 'Context saved',
    challenges: 'Interactive challenges',
    chArticle: 'Article Challenge', chPlural: 'Plural Challenge', chVerb: 'Verb Practice', chMeaning: 'Meaning Recall', chSentence: 'Sentence Application', chListen: 'Listening Recognition',
    chArticleQ: 'Pick the correct article:', chPluralQ: 'Write the plural with article:', chVerbQ: 'Complete (er/sie/es):', chMeaningQ: 'What does this word mean? (Arabic)', chSentenceQ: 'Use the word in a full German sentence:', chListenQ: 'Listen and pick the word:',
    check: 'Check', correct: 'Correct!', wrong: 'Incorrect', showAnswer: 'Show answer', tryAnother: 'Another challenge', doneHint: 'Results flow into the word\'s SM-2 record automatically.',
    sm2Recorded: 'SM-2 recorded: {r}',
    editTitle: 'Edit word',
    editWord: 'Word', editArticle: 'Article', editPlural: 'Plural', editTranslation: 'Meaning', editSentence: 'Reference sentence', editNote: 'Note', editPhonetic: 'Pronunciation', editCat: 'Category', editCefr: 'Level',
    save: 'Save changes', cancel: 'Cancel', saved: 'Saved',
    deleteConfirm: 'Permanently delete this word?', yes: 'Delete', no: 'Cancel',
    results: 'Results', challengeScore: 'Challenge score', loading: 'Loading dictionary…',
    aiSuggest: 'AI suggestion — verify', noWordsMatch: 'No matching words', clearFilters: 'Clear filters',
  },
};

const ARTICLE_COLORS: Record<string, string> = {
  der: '#3E7BC8',
  die: '#D85A40',
  das: '#2E9E6B',
};

function catLabel(cat: WordCategory | undefined, t: (typeof L)['ar']): string {
  switch (cat) {
    case 'noun': return t.catNoun;
    case 'verb': return t.catVerb;
    case 'adjective': return t.catAdjective;
    case 'expression': return t.catExpression;
    default: return t.catOther;
  }
}

function TierChip({ tier, lang }: { tier: VocabMasteryTier; lang: UILang }) {
  const meta = MASTERY_TIER_LABELS[tier];
  return (
    <span
      className="text-[9px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap"
      style={{ background: `${meta.color}1f`, color: meta.color }}
    >
      {lang === 'ar' ? meta.ar : meta.en}
    </span>
  );
}

function MasteryBar({ score, tier }: { score: number; tier: VocabMasteryTier }) {
  const color = MASTERY_TIER_LABELS[tier].color;
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex-1 h-1.5 rounded-full bg-[#0D4A42]/10 dark:bg-white/10 overflow-hidden">
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, score)}%`, background: color }} />
      </div>
      <span className="text-[9px] font-mono-num text-[#52615D] dark:text-[#9EC5BE] w-7 text-end">{score}%</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Interactive challenges (4.4) — every result updates the SM-2 record.
// ---------------------------------------------------------------------------

type ChallengeKind = 'article' | 'plural' | 'verb' | 'meaning' | 'sentence' | 'listen';

const CHALLENGE_ORDER: ChallengeKind[] = ['article', 'plural', 'verb', 'meaning', 'sentence', 'listen'];

function WordChallenges({
  word,
  lang,
  onRecord,
}: {
  word: VocabItem;
  lang: UILang;
  onRecord: (rating: 'again' | 'good' | 'easy', ok: boolean) => void;
}) {
  const t = L[lang];
  const { germanVoices, selectedVoiceURI } = useGlobalAudio();
  const [active, setActive] = useState<ChallengeKind | null>(null);
  const [input, setInput] = useState('');
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [listenOptions, setListenOptions] = useState<string[]>([]);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);

  const available = useMemo(() => {
    const kinds = new Set<ChallengeKind>();
    if (word.article && ['der', 'die', 'das'].includes(word.article.toLowerCase())) kinds.add('article');
    if (word.plural) kinds.add('plural');
    if (word.wordCategory === 'verb' && (word.verbForms?.presentConjugation || word.verbForms?.infinitive)) kinds.add('verb');
    if (word.translation) kinds.add('meaning');
    if (word.sentence && word.sentence.toLowerCase().includes(word.word.toLowerCase().slice(0, 4))) kinds.add('sentence');
    if (word.word) kinds.add('listen');
    return CHALLENGE_ORDER.filter((k) => kinds.has(k));
  }, [word]);

  const speak = useCallback(
    (text: string) => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'de-DE';
        u.rate = 0.85;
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

  const startListen = () => {
    // Build 3 options: the target word + 2 distractors from the deck (deterministic).
    const base = word.article ? `${word.article} ${word.word}` : word.word;
    const pool = [base];
    if (word.plural) pool.push(word.plural);
    if (word.lemma && word.lemma.toLowerCase() !== word.word.toLowerCase()) pool.push(word.lemma);
    setListenOptions(pool.slice(0, 3));
    setActive('listen');
    setResult(null);
    setInput('');
    setRevealed(false);
    setTimeout(() => speak(base), 350);
  };

  const finish = (ok: boolean) => {
    setResult(ok ? 'correct' : 'wrong');
    onRecord(ok ? 'good' : 'again', ok);
    setLastFeedback((t.sm2Recorded || '').replace('{r}', ok ? 'Good' : 'Again'));
  };

  const checkTyped = (expected: string, normalize?: (s: string) => string) => {
    const norm = normalize || ((s: string) => s.trim().toLowerCase());
    finish(norm(input) === norm(expected));
  };

  const resetChallenge = (k: ChallengeKind) => {
    setActive(k);
    setResult(null);
    setInput('');
    setRevealed(false);
    if (k === 'listen') startListen();
  };

  const challengeLabels: Record<ChallengeKind, { label: string; question: string }> = {
    article: { label: t.chArticle, question: t.chArticleQ },
    plural: { label: t.chPlural, question: t.chPluralQ },
    verb: { label: t.chVerb, question: t.chVerbQ },
    meaning: { label: t.chMeaning, question: t.chMeaningQ },
    sentence: { label: t.chSentence, question: t.chSentenceQ },
    listen: { label: t.chListen, question: t.chListenQ },
  };

  const verbs = word.verbForms;
  const verbExpected = verbs?.presentConjugation
    ? verbs.presentConjugation
    : verbs?.infinitive
      ? `${verbs.infinitive.replace(/(en|n)$/, 't')}`
      : '';

  return (
    <div className="space-y-2.5">
      <p className="text-[11px] font-bold text-[#093D38] dark:text-[#E8C35A]">{t.challenges}</p>
      <div className="flex flex-wrap gap-1.5">
        {available.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => resetChallenge(k)}
            className={`text-[10px] font-bold rounded-lg px-2.5 py-1.5 border transition-colors cursor-pointer ${
              active === k
                ? 'bg-[#093D38] text-white border-[#093D38] dark:bg-[#E8C35A] dark:text-[#041B18] dark:border-[#E8C35A]'
                : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#0E4B4B] dark:text-[#7FF9EB] hover:bg-[#0E4B4B]/8 dark:hover:bg-[#3EF2DF]/10'
            }`}
          >
            {challengeLabels[k].label}
          </button>
        ))}
      </div>

      {active && (
        <div className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-[#F7F3EA]/60 dark:bg-[#041B18]/70 p-3 space-y-2">
          <p className="text-[11px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{challengeLabels[active].question}</p>

          {active === 'article' && (
            <div className="flex gap-2">
              {['der', 'die', 'das'].map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => finish(a === word.article?.toLowerCase())}
                  className="flex-1 rounded-lg py-2 text-xs font-extrabold text-white transition-transform hover:scale-[1.03] cursor-pointer"
                  style={{ background: ARTICLE_COLORS[a] }}
                >
                  {a}
                </button>
              ))}
            </div>
          )}

          {(active === 'plural' || active === 'verb' || active === 'meaning') && (
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                dir={active === 'meaning' ? 'rtl' : 'ltr'}
                placeholder={active === 'plural' ? 'die …' : active === 'verb' ? 'er/sie/es …' : 'المعنى…'}
                className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (active === 'plural') checkTyped(word.plural || '');
                  else if (active === 'verb') checkTyped(verbExpected, (s) => s.trim().toLowerCase().replace(/\s+/g, ''));
                  else finish(input.trim().length > 1 && word.translation.includes(input.trim()));
                }}
                disabled={!input.trim()}
                className="rounded-lg bg-[#093D38] text-white px-3 py-2 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
              >
                {t.check}
              </button>
            </div>
          )}

          {active === 'sentence' && (
            <div className="space-y-1.5">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                dir="ltr"
                rows={2}
                placeholder={t.chSentenceQ}
                className="w-full rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const stem = word.word.toLowerCase().slice(0, Math.max(4, Math.floor(word.word.length * 0.6)));
                  finish(input.trim().toLowerCase().includes(stem) && input.trim().split(/\s+/).length >= 4);
                }}
                disabled={!input.trim()}
                className="rounded-lg bg-[#093D38] text-white px-3 py-1.5 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
              >
                {t.check}
              </button>
            </div>
          )}

          {active === 'listen' && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <button type="button" onClick={() => speak(word.article ? `${word.article} ${word.word}` : word.word)} className="rounded-lg border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 px-2.5 py-1.5 text-[11px] font-bold text-[#0E4B4B] dark:text-[#7FF9EB] inline-flex items-center gap-1 cursor-pointer">
                  <Volume2 className="w-3.5 h-3.5" /> {t.listen}
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                {listenOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => finish(opt === (word.article ? `${word.article} ${word.word}` : word.word))}
                    dir="ltr"
                    className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-xs font-bold text-start text-[#093D38] dark:text-white hover:bg-[#0E4B4B]/8 cursor-pointer"
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {result && (
            <div className={`text-[11px] font-bold rounded-lg px-3 py-2 ${result === 'correct' ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-[#D85A40]/12 text-[#D85A40]'}`}>
              {result === 'correct' ? t.correct : `${t.wrong}${revealed || active === 'article' ? '' : ` — ${t.showAnswer}: ${active === 'plural' ? word.plural : active === 'verb' ? verbExpected : active === 'meaning' ? word.translation : ''}`}`}
              {lastFeedback ? ` · ${lastFeedback}` : ''}
            </div>
          )}
          <p className="text-[9px] text-[#52615D]/80 dark:text-[#9EC5BE]/80">{t.doneHint}</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit modal
// ---------------------------------------------------------------------------

function VocabEditModal({
  word,
  lang,
  onClose,
}: {
  word: VocabItem;
  lang: UILang;
  onClose: () => void;
}) {
  const t = L[lang];
  const { editVocabEntry } = useUserData();
  const [form, setForm] = useState({
    word: word.word,
    article: word.article || '',
    plural: word.plural || '',
    translation: word.translation,
    sentence: word.sentence,
    note: word.note || '',
    phonetic: word.phonetic || '',
    wordCategory: (word.wordCategory || 'other') as WordCategory,
    cefrLevel: (word.cefrLevel || 'A1') as CEFRLevel,
  });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const field = 'w-full rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none';
  const label = 'text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE] mb-1 block';

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-[#FAF7F0] dark:bg-[#05231F] shadow-2xl p-5 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#093D38] dark:text-white">{t.editTitle}</h3>
          <button type="button" onClick={onClose} className="text-[#52615D] hover:text-[#D85A40] cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <label className={label}>{t.editWord}</label>
            <input dir="ltr" value={form.word} onChange={(e) => setForm({ ...form, word: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>{t.editArticle}</label>
            <input dir="ltr" value={form.article} onChange={(e) => setForm({ ...form, article: e.target.value })} placeholder="der/die/das" className={field} />
          </div>
          <div>
            <label className={label}>{t.editPlural}</label>
            <input dir="ltr" value={form.plural} onChange={(e) => setForm({ ...form, plural: e.target.value })} className={field} />
          </div>
          <div className="col-span-2">
            <label className={label}>{t.editTranslation}</label>
            <input dir="rtl" value={form.translation} onChange={(e) => setForm({ ...form, translation: e.target.value })} className={field} />
          </div>
          <div className="col-span-2">
            <label className={label}>{t.editSentence}</label>
            <textarea dir="ltr" rows={2} value={form.sentence} onChange={(e) => setForm({ ...form, sentence: e.target.value })} className={field} />
          </div>
          <div className="col-span-2">
            <label className={label}>{t.editNote}</label>
            <input dir="rtl" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>{t.editPhonetic}</label>
            <input dir="ltr" value={form.phonetic} onChange={(e) => setForm({ ...form, phonetic: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>{t.editCat}</label>
            <select value={form.wordCategory} onChange={(e) => setForm({ ...form, wordCategory: e.target.value as WordCategory })} className={field}>
              {(['noun', 'verb', 'adjective', 'expression', 'other'] as WordCategory[]).map((c) => (
                <option key={c} value={c}>{catLabel(c, t)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{t.editCefr}</label>
            <select value={form.cefrLevel} onChange={(e) => setForm({ ...form, cefrLevel: e.target.value as CEFRLevel })} className={field}>
              {(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[]).map((lv) => (
                <option key={lv} value={lv}>{lv}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={async () => {
              setSaving(true);
              try {
                await editVocabEntry(word.id, {
                  word: form.word.trim() || word.word,
                  translation: form.translation.trim() || word.translation,
                  article: form.article.trim(),
                  plural: form.plural.trim(),
                  sentence: form.sentence.trim(),
                  note: form.note.trim(),
                  phonetic: form.phonetic.trim(),
                  wordCategory: form.wordCategory,
                  cefrLevel: form.cefrLevel,
                });
                setDone(true);
                setTimeout(onClose, 700);
              } finally {
                setSaving(false);
              }
            }}
            disabled={saving || !form.word.trim() || !form.translation.trim()}
            className="flex-1 rounded-lg bg-[#0E4F47] text-white py-2 text-xs font-extrabold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {done ? t.saved : t.save}
          </button>
          <button type="button" onClick={onClose} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-4 py-2 text-xs font-bold text-[#52615D] dark:text-[#9EC5BE] cursor-pointer">
            {t.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The full linguistic profile panel (4.3)
// ---------------------------------------------------------------------------

function VocabDetailPanel({
  word,
  lang,
  onClose,
}: {
  word: VocabItem;
  lang: UILang;
  onClose: () => void;
}) {
  const t = L[lang];
  const { removeVocab, editVocabEntry, addVocabContextSentence, reviewVocabWord, updateVocabCollections } = useUserData();
  const { germanVoices, selectedVoiceURI } = useGlobalAudio();
  const [showEdit, setShowEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState(word.note || '');
  const [noteSaved, setNoteSaved] = useState(false);
  const [contextText, setContextText] = useState('');
  const [contextAr, setContextAr] = useState('');
  const [contextSaved, setContextSaved] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState<string | null>(null);
  const [related, setRelated] = useState<string[]>(word.plural ? [] : []);
  const [challScore, setChallScore] = useState({ ok: 0, total: 0 });
  const [collectionInput, setCollectionInput] = useState('');
  const speakRef = useRef<(s: string) => void>(() => {});

  const speak = useCallback(
    (text: string) => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'de-DE';
        u.rate = 0.88;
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
  speakRef.current = speak;

  const tier = deriveMasteryTier(word);
  const contexts = word.contextSentences || [];
  const verbs = word.verbForms;
  const adj = word.adjectiveForms;

  const enrich = async () => {
    setEnriching(true);
    setEnrichMsg(null);
    try {
      const res = await translateGermanOnDemand(word.lemma || word.word, 'ar', word.sentence.slice(0, 120));
      const patches: Parameters<typeof editVocabEntry>[1] = {};
      let found = false;
      if (res.article && !word.article) { patches.article = res.article; found = true; }
      if (res.plural && !word.plural) { patches.plural = res.plural; found = true; }
      if (res.partOfSpeech && !word.partOfSpeech) { patches.partOfSpeech = res.partOfSpeech; found = true; }
      if (res.word && !word.lemma) { patches.word = word.word; found = true; }
      if (found) {
        await editVocabEntry(word.id, patches);
        setEnrichMsg(t.enrichDone);
      } else {
        setEnrichMsg(t.enrichNone);
      }
      if (res.alternatives?.length) setRelated(res.alternatives.slice(0, 3));
    } catch {
      setEnrichMsg(t.enrichNone);
    } finally {
      setEnriching(false);
    }
  };

  const highlightWord = (sentence: string) => {
    const stem = word.word.slice(0, Math.max(4, Math.floor(word.word.length * 0.6)));
    const re = new RegExp(`(${word.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|[A-Za-zÄÖÜäöüß]*${stem}[a-zäöüß]*)`, 'g');
    return sentence.split(re).map((part, i) =>
      re.test(part) && part.toLowerCase().includes(stem.toLowerCase()) ? (
        <mark key={i} className="bg-[#E8C35A]/30 text-[#093D38] dark:text-[#FBE8A6] rounded px-0.5" lang="de">{part}</mark>
      ) : (
        <span key={i}>{part}</span>
      )
    );
  };

  const rowLabel = 'text-[9px] font-bold text-[#52615D] dark:text-[#9EC5BE]';
  const rowValue = 'text-xs font-bold text-[#093D38] dark:text-white';

  return (
    <div className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-2xl max-h-[94vh] sm:max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-[#FAF7F0] dark:bg-[#05231F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — linguistic identity */}
        <div className="sticky top-0 z-10 bg-gradient-to-br from-[#093D38] to-[#0D4A42] text-[#F7F3EA] p-5 pb-4 rounded-t-3xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap" dir="ltr" lang="de">
                {word.article && (
                  <span className="text-xl font-extrabold" style={{ color: ARTICLE_COLORS[word.article.toLowerCase()] || '#E8C35A' }}>
                    {word.article}
                  </span>
                )}
                <span className="font-german text-2xl sm:text-3xl font-extrabold tracking-tight">{word.word}</span>
              </div>
              <p className="text-sm text-[#FBE8A6] mt-1" dir="rtl">{word.translation}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {word.plural && <span className="text-[10px] font-bold rounded-full bg-white/12 px-2 py-0.5" dir="ltr">Pl. {word.plural}</span>}
                <span className="text-[10px] font-bold rounded-full bg-white/12 px-2 py-0.5">{catLabel(word.wordCategory, t)}</span>
                {word.cefrLevel && <span className="text-[10px] font-bold rounded-full bg-[#E8C35A]/25 px-2 py-0.5">CEFR {word.cefrLevel}</span>}
                {word.phonetic && <span className="text-[10px] font-mono-num rounded-full bg-white/12 px-2 py-0.5" dir="ltr">[{word.phonetic}]</span>}
              </div>
            </div>
            <button type="button" onClick={onClose} className="text-white/70 hover:text-white cursor-pointer" aria-label="close"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button type="button" onClick={() => speak(word.article ? `${word.article} ${word.word}` : word.word)} className="rounded-lg bg-white/12 hover:bg-white/20 px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Volume2 className="w-3.5 h-3.5" /> {t.listen}
            </button>
            <TierChip tier={tier} lang={lang} />
            <div className="flex-1 min-w-[80px]"><MasteryBar score={word.masteryScore ?? 0} tier={tier} /></div>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Grammar & usage — only applicable fields (4.3) */}
          <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5 space-y-2">
            <h4 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5"><GraduationCap className="w-4 h-4" /> {t.grammarSection}</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {word.wordCategory === 'noun' && word.article && (
                <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                  <p className={rowLabel}>{t.grammarNounNote}</p>
                  <p className={rowValue} dir="ltr" style={{ color: ARTICLE_COLORS[word.article.toLowerCase()] }}>
                    {word.article} → {word.article === 'der' ? 'den/dem/des' : word.article === 'die' ? 'die/der/der' : 'das/dem/des'}
                  </p>
                </div>
              )}
              {word.article && (
                <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                  <p className={rowLabel}>{t.article}</p>
                  <p className={rowValue} dir="ltr">{word.article}</p>
                </div>
              )}
              {word.plural && (
                <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                  <p className={rowLabel}>{t.plural}</p>
                  <p className={rowValue} dir="ltr">{word.plural}</p>
                </div>
              )}
              {word.wordCategory === 'verb' && verbs && (
                <>
                  {verbs.infinitive && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.verbInfinitive}</p>
                      <p className={rowValue} dir="ltr">{verbs.infinitive}</p>
                    </div>
                  )}
                  {verbs.presentConjugation && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.verbPrasens}</p>
                      <p className={rowValue} dir="ltr">{verbs.presentConjugation}</p>
                    </div>
                  )}
                  {verbs.pastParticiple && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.verbPartizip}</p>
                      <p className={rowValue} dir="ltr">{verbs.pastParticiple}</p>
                    </div>
                  )}
                  {verbs.auxiliaryVerb && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.verbAux}</p>
                      <p className={rowValue} dir="ltr">{verbs.auxiliaryVerb}</p>
                    </div>
                  )}
                  {verbs.prepositions && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.verbPrep}</p>
                      <p className={rowValue} dir="ltr">{verbs.prepositions}</p>
                    </div>
                  )}
                </>
              )}
              {word.wordCategory === 'adjective' && adj && (
                <>
                  {adj.comparative && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.adjComparative}</p>
                      <p className={rowValue} dir="ltr">{adj.comparative}</p>
                    </div>
                  )}
                  {adj.superlative && (
                    <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                      <p className={rowLabel}>{t.adjSuperlative}</p>
                      <p className={rowValue} dir="ltr">{adj.superlative}</p>
                    </div>
                  )}
                </>
              )}
              <div className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 px-2.5 py-2">
                <p className={rowLabel}>{t.category}</p>
                <p className={rowValue}>{catLabel(word.wordCategory, t)}</p>
              </div>
            </div>
            {!word.article && !word.plural && word.wordCategory !== 'verb' && (
              <button type="button" onClick={() => void enrich()} disabled={enriching} className="text-[10px] font-bold text-[#0E4F47] dark:text-[#3EF2DF] underline underline-offset-2 inline-flex items-center gap-1 cursor-pointer">
                {enriching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {enriching ? t.enriching : t.enrich}
              </button>
            )}
            {enrichMsg && <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{enrichMsg}</p>}
          </section>

          {/* Examples from the student's real contexts */}
          <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5 space-y-2">
            <h4 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5"><BookOpen className="w-4 h-4" /> {t.examplesSection}</h4>
            <div className="rounded-xl bg-white/60 dark:bg-[#03201D]/80 border border-[#0D4A42]/10 dark:border-white/10 px-3 py-2.5 space-y-1" dir="ltr" lang="de">
              <p className="text-sm font-german text-[#0E4B4B] dark:text-[#7FF9EB] leading-relaxed">{highlightWord(word.sentence)}</p>
              {word.sentenceTranslationAr && <p className="text-[11px] text-[#D85A40] dark:text-[#FF957E] text-end" dir="rtl">{word.sentenceTranslationAr}</p>}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[9px] text-[#52615D]/80 dark:text-[#9EC5BE]/80">{word.sourceTitle}</span>
                <button type="button" onClick={() => speak(word.sentence)} className="text-[#0E4F47] dark:text-[#3EF2DF] cursor-pointer"><Volume2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            {contexts.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE]">{t.contextsTitle} ({contexts.length})</p>
                {contexts.map((c) => (
                  <div key={c.id} className="rounded-xl bg-white/60 dark:bg-[#03201D]/80 border border-[#0D4A42]/10 dark:border-white/10 px-3 py-2 space-y-0.5" dir="ltr" lang="de">
                    <p className="text-xs font-german text-[#0E4B4B] dark:text-[#7FF9EB] leading-relaxed">{highlightWord(c.text)}</p>
                    {c.translationAr && <p className="text-[10px] text-[#D85A40] dark:text-[#FF957E] text-end" dir="rtl">{c.translationAr}</p>}
                    {c.sourceTitle && <p className="text-[9px] text-[#52615D]/70">{c.sourceTitle}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-[#52615D]/80 dark:text-[#9EC5BE]/80">{t.noContexts}</p>
            )}
            <div className="space-y-1.5 pt-1">
              <textarea
                value={contextText}
                onChange={(e) => setContextText(e.target.value)}
                rows={2}
                dir="ltr"
                placeholder={t.saveContextPh}
                className="w-full rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  value={contextAr}
                  onChange={(e) => setContextAr(e.target.value)}
                  dir="rtl"
                  placeholder={t.saveContextTrans}
                  className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!contextText.trim()) return;
                    await addVocabContextSentence(word.id, { text: contextText, translationAr: contextAr, sourceTitle: t.saveContext });
                    setContextSaved(true);
                    setContextText('');
                    setContextAr('');
                    setTimeout(() => setContextSaved(false), 2200);
                  }}
                  disabled={!contextText.trim()}
                  className="rounded-lg bg-[#0E4F47] text-white px-3 py-2 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                >
                  {contextSaved ? <Check className="w-3.5 h-3.5" /> : t.saveContextBtn}
                </button>
              </div>
            </div>
          </section>

          {/* Related language — only displayed when reliable data exists */}
          {(related.length > 0 || word.partOfSpeech) && (
            <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5 space-y-2">
              <h4 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A] inline-flex items-center gap-1.5"><Layers className="w-4 h-4" /> {t.relatedSection}</h4>
              {word.partOfSpeech && (
                <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]"><span className="font-bold">{t.category}:</span> <span dir="ltr">{word.partOfSpeech}</span></p>
              )}
              {related.length > 0 && (
                <div>
                  <p className={rowLabel}>{t.synonyms} · <span className="font-normal">{t.relatedHint} · {t.aiSuggest}</span></p>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {related.map((r) => (
                      <span key={r} className="text-[10px] font-bold rounded-full bg-[#0E4F47]/10 dark:bg-white/10 px-2.5 py-1 text-[#093D38] dark:text-white" dir="ltr">{r}</span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Interactive challenges — results update SM-2 */}
          <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5">
            <WordChallenges
              word={word}
              lang={lang}
              onRecord={(_rating, ok) => {
                setChallScore((s) => ({ ok: s.ok + (ok ? 1 : 0), total: s.total + 1 }));
                void reviewVocabWord(word.id, ok ? 'good' : 'again').catch(() => {});
              }}
            />
            {challScore.total > 0 && (
              <p className="text-[10px] font-bold text-[#52615D] dark:text-[#9EC5BE] mt-2">
                {t.challengeScore}: {challScore.ok}/{challScore.total}
              </p>
            )}
          </section>

          {/* Personal actions (4.5) */}
          <section className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5 space-y-2.5">
            <h4 className="text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A]">{t.actions}</h4>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setShowEdit(true)} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-1.5 text-[11px] font-bold text-[#093D38] dark:text-white hover:bg-[#0E4F47]/8 inline-flex items-center gap-1.5 cursor-pointer">
                <Pencil className="w-3.5 h-3.5" /> {t.edit}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmDelete) {
                    removeVocab(word.id);
                    onClose();
                  } else setConfirmDelete(true);
                }}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  confirmDelete
                    ? 'bg-[#B3261E] text-white border-[#B3261E]'
                    : 'border-[#B3261E]/30 text-[#B3261E] dark:text-[#FFB4AB] hover:bg-[#B3261E]/8'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" /> {confirmDelete ? t.yes : t.delete}
              </button>
              {confirmDelete && (
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-1.5 text-[11px] font-bold text-[#52615D] cursor-pointer">
                  {t.no}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                value={collectionInput}
                onChange={(e) => setCollectionInput(e.target.value)}
                placeholder={`${t.addCollection}…`}
                className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  const name = collectionInput.trim();
                  if (!name) return;
                  await updateVocabCollections(word.id, Array.from(new Set([...(word.collections || []), name])), word.note);
                  setCollectionInput('');
                }}
                disabled={!collectionInput.trim()}
                className="rounded-lg bg-[#0E4F47] text-white px-3 py-2 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            {(word.collections || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {word.collections!.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => void updateVocabCollections(word.id, (word.collections || []).filter((x) => x !== c), word.note)}
                    className="text-[10px] font-bold rounded-full bg-[#0E4F47]/10 dark:bg-white/10 px-2.5 py-1 text-[#093D38] dark:text-white inline-flex items-center gap-1 cursor-pointer"
                    title="remove"
                  >
                    {c} <X className="w-2.5 h-2.5" />
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-1">
              <textarea
                value={note}
                onChange={(e) => { setNote(e.target.value); setNoteSaved(false); }}
                rows={2}
                placeholder={t.notePlaceholder}
                className="w-full rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  await editVocabEntry(word.id, { note: note.trim() });
                  setNoteSaved(true);
                  setTimeout(() => setNoteSaved(false), 2000);
                }}
                disabled={note === (word.note || '')}
                className="text-[11px] font-bold text-[#0E4F47] dark:text-[#3EF2DF] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                {noteSaved ? <Check className="w-3.5 h-3.5" /> : null} {t.saveNote}
              </button>
            </div>
            <p className="text-[9px] text-[#52615D]/70 dark:text-[#9EC5BE]/70">{t.nextReview}: {word.nextReviewAt ? new Date(word.nextReviewAt).toLocaleDateString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB') : '—'}</p>
          </section>
        </div>
      </div>
      {showEdit && <VocabEditModal word={word} lang={lang} onClose={() => setShowEdit(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main workspace
// ---------------------------------------------------------------------------

export const SmartDictionaryWorkspace: React.FC<{ lang: UILang; onBack: () => void; onGoMining?: () => void }> = ({ lang, onBack, onGoMining }) => {
  const t = L[lang];
  const { data, learnerProfile } = useUserData();
  const vocabList = learnerProfile?.vocabulary?.length ? learnerProfile.vocabulary : data.vocabulary;
  const [search, setSearch] = useState('');
  const [cefrFilter, setCefrFilter] = useState<'all' | CEFRLevel>('all');
  const [catFilter, setCatFilter] = useState<'all' | WordCategory>('all');
  const [tierFilter, setTierFilter] = useState<'all' | VocabMasteryTier | 'due'>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [sort, setSort] = useState<'newest' | 'mastery' | 'due' | 'alpha'>('newest');
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [detail, setDetail] = useState<VocabItem | null>(null);
  const [practiceMode, setPracticeMode] = useState<PracticeExerciseMode | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const intel = useMemo(() => buildVocabIntelligence(vocabList), [vocabList]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = vocabList.filter((v) => {
      if (q) {
        const hay = `${v.word} ${v.translation} ${v.sentence} ${v.lemma || ''} ${v.note || ''} ${(v.collections || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (cefrFilter !== 'all' && v.cefrLevel !== cefrFilter) return false;
      if (catFilter !== 'all' && (v.wordCategory || 'other') !== catFilter) return false;
      if (collectionFilter !== 'all' && !(v.collections || []).includes(collectionFilter)) return false;
      if (tierFilter === 'due') {
        if (!isDueForReview(v)) return false;
      } else if (tierFilter !== 'all' && deriveMasteryTier(v) !== tierFilter) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sort === 'mastery') return (b.masteryScore ?? 0) - (a.masteryScore ?? 0);
      if (sort === 'due') {
        const ad = isDueForReview(a) ? 1 : 0;
        const bd = isDueForReview(b) ? 1 : 0;
        if (ad !== bd) return bd - ad;
        return new Date(a.nextReviewAt || 0).getTime() - new Date(b.nextReviewAt || 0).getTime();
      }
      return a.word.localeCompare(b.word, 'de');
    });
    return list;
  }, [vocabList, search, cefrFilter, catFilter, tierFilter, collectionFilter, sort]);

  const hasFilters = search || cefrFilter !== 'all' || catFilter !== 'all' || tierFilter !== 'all' || collectionFilter !== 'all';
  const select = 'rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-2 py-1.5 text-[11px] font-bold text-[#093D38] dark:text-white focus:outline-none max-w-[9rem]';
  const inputCls = 'flex-1 min-w-[140px] rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none';

  return (
    <div className="space-y-4">
      {/* Overview — real database-derived statistics (4.2A) */}
      <div className="df-card rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#093D38] dark:text-white inline-flex items-center gap-2">
              <Brain className="w-5 h-5 text-[#E8C35A]" /> {t.title}
            </h2>
            <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">{t.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setPracticeMode('sm2_srs')}
            disabled={vocabList.length === 0}
            className="rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] px-3.5 py-2 text-[11px] font-extrabold shadow-md hover:shadow-lg transition-shadow disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <GraduationCap className="w-4 h-4" /> SM-2 ({intel.dueForReview})
          </button>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {[
            { label: t.statTotal, value: intel.total, color: '#093D38' },
            { label: t.statNew, value: intel.distribution.new, color: '#52615D' },
            { label: t.statLearning, value: intel.distribution.learning + intel.distribution.familiar + intel.distribution.practicing, color: '#D85A40' },
            { label: t.statDue, value: intel.dueForReview, color: '#C8962E' },
            { label: t.statMastered, value: intel.distribution.mastered, color: '#2E9E6B' },
            { label: t.statRecent, value: intel.addedLast7Days, color: '#3EA79B' },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 border border-[#0D4A42]/10 dark:border-white/10 px-2 py-2.5 text-center">
              <p className="text-lg font-extrabold font-mono-num" style={{ color: s.color }}>{s.value}</p>
              <p className="text-[9px] text-[#52615D] dark:text-[#9EC5BE] leading-tight mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
        {/* Six-tier mastery distribution */}
        {intel.total > 0 && (
          <div>
            <div className="flex h-2.5 rounded-full overflow-hidden bg-[#0D4A42]/10 dark:bg-white/10">
              {MASTERY_TIER_ORDER.map((tier) => {
                const count = intel.distribution[tier];
                if (!count) return null;
                return <div key={tier} style={{ width: `${(count / intel.total) * 100}%`, background: MASTERY_TIER_LABELS[tier].color }} title={MASTERY_TIER_LABELS[tier].ar} />;
              })}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              {MASTERY_TIER_ORDER.map((tier) => (
                <span key={tier} className="text-[9px] font-bold inline-flex items-center gap-1 text-[#52615D] dark:text-[#9EC5BE]">
                  <span className="w-2 h-2 rounded-full" style={{ background: MASTERY_TIER_LABELS[tier].color }} />
                  {lang === 'ar' ? MASTERY_TIER_LABELS[tier].ar : MASTERY_TIER_LABELS[tier].en} · {intel.distribution[tier]}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Browsing toolbar (4.2B) */}
      <div className="df-card rounded-2xl p-3 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-1 min-w-[200px] rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#03201D] px-3">
            <Search className="w-4 h-4 text-[#52615D]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.search} className="w-full py-2 bg-transparent text-xs text-[#093D38] dark:text-white focus:outline-none" />
          </div>
          <div className="flex rounded-lg overflow-hidden border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25">
            <button type="button" onClick={() => setView('cards')} className={`px-2.5 py-1.5 text-[10px] font-bold cursor-pointer ${view === 'cards' ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]' : 'text-[#52615D] dark:text-[#9EC5BE]'}`}>{t.viewCards}</button>
            <button type="button" onClick={() => setView('list')} className={`px-2.5 py-1.5 text-[10px] font-bold cursor-pointer ${view === 'list' ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]' : 'text-[#52615D] dark:text-[#9EC5BE]'}`}>{t.viewList}</button>
          </div>
          <button type="button" onClick={() => setFiltersOpen((o) => !o)} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${filtersOpen || hasFilters ? 'border-[#E8C35A] text-[#6E4F12] bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/40 dark:text-[#FBE8A6]' : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE]'}`}>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} /> {hasFilters ? '•••' : ''}
          </button>
        </div>
        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select value={cefrFilter} onChange={(e) => setCefrFilter(e.target.value as 'all' | CEFRLevel)} className={select}>
              <option value="all">{t.allLevels}</option>
              {(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[]).map((lv) => <option key={lv} value={lv}>{lv}</option>)}
            </select>
            <select value={catFilter} onChange={(e) => setCatFilter(e.target.value as 'all' | WordCategory)} className={select}>
              <option value="all">{t.allCats}</option>
              {(['noun', 'verb', 'adjective', 'expression', 'other'] as WordCategory[]).map((c) => <option key={c} value={c}>{catLabel(c, t)}</option>)}
            </select>
            <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value as 'all' | VocabMasteryTier | 'due')} className={select}>
              <option value="all">{t.allTiers}</option>
              <option value="due">{t.statDue}</option>
              {MASTERY_TIER_ORDER.map((tier) => <option key={tier} value={tier}>{lang === 'ar' ? MASTERY_TIER_LABELS[tier].ar : MASTERY_TIER_LABELS[tier].en}</option>)}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'mastery' | 'due' | 'alpha')} className={select}>
              <option value="newest">{t.sortNewest}</option>
              <option value="mastery">{t.sortMastery}</option>
              <option value="due">{t.sortDue}</option>
              <option value="alpha">{t.sortAlpha}</option>
            </select>
            {intel.collections.length > 0 && (
              <select value={collectionFilter} onChange={(e) => setCollectionFilter(e.target.value)} className={select}>
                <option value="all">{t.allCollections}</option>
                {intel.collections.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            )}
            {hasFilters && (
              <button type="button" onClick={() => { setSearch(''); setCefrFilter('all'); setCatFilter('all'); setTierFilter('all'); setCollectionFilter('all'); }} className="text-[10px] font-bold text-[#D85A40] underline underline-offset-2 cursor-pointer">
                {t.clearFilters}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Collection */}
      {vocabList.length === 0 ? (
        <div className="df-card rounded-3xl p-8 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#0E4F47]/10 dark:bg-white/10 flex items-center justify-center mx-auto">
            <Brain className="w-7 h-7 text-[#0E4F47] dark:text-[#3EF2DF]" />
          </div>
          <h3 className="text-sm font-extrabold text-[#093D38] dark:text-white">{t.emptyTitle}</h3>
          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] max-w-md mx-auto leading-relaxed">{t.emptyBody}</p>
          {onGoMining && (
            <button type="button" onClick={onGoMining} className="rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 mx-auto cursor-pointer">
              <Ear className="w-4 h-4" /> {t.emptyCta}
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="df-card rounded-2xl p-6 text-center text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.noWordsMatch}</div>
      ) : view === 'cards' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((v) => {
            const tier = deriveMasteryTier(v);
            const due = isDueForReview(v);
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setDetail(v)}
                className="df-card df-card-hover rounded-2xl p-3.5 text-start space-y-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0" dir="ltr" lang="de">
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      {v.article && <span className="text-xs font-extrabold" style={{ color: ARTICLE_COLORS[v.article.toLowerCase()] || '#52615D' }}>{v.article}</span>}
                      <span className="font-german text-base font-extrabold text-[#093D38] dark:text-white truncate">{v.word}</span>
                    </div>
                  </div>
                  <TierChip tier={tier} lang={lang} />
                </div>
                <p className="text-xs text-[#D85A40] dark:text-[#FF957E] font-bold truncate" dir="rtl">{v.translation}</p>
                {v.sentence && <p className="text-[10px] font-german text-[#52615D] dark:text-[#9EC5BE] truncate" dir="ltr" lang="de">{v.sentence}</p>}
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="flex-1"><MasteryBar score={v.masteryScore ?? 0} tier={tier} /></div>
                  {due && <span className="text-[9px] font-extrabold rounded-full bg-[#C8962E]/20 text-[#6E4F12] dark:text-[#FBE8A6] px-2 py-0.5 whitespace-nowrap">{t.dueBadge}</span>}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="df-card rounded-2xl overflow-hidden">
          {filtered.map((v, i) => {
            const tier = deriveMasteryTier(v);
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setDetail(v)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-start hover:bg-[#0E4F47]/6 dark:hover:bg-white/6 cursor-pointer ${i !== filtered.length - 1 ? 'border-b border-[#0D4A42]/8 dark:border-white/8' : ''}`}
              >
                <div className="min-w-0 flex-1" dir="ltr" lang="de">
                  <div className="flex items-baseline gap-1.5">
                    {v.article && <span className="text-[10px] font-extrabold" style={{ color: ARTICLE_COLORS[v.article.toLowerCase()] || '#52615D' }}>{v.article}</span>}
                    <span className="font-german text-sm font-extrabold text-[#093D38] dark:text-white truncate">{v.word}</span>
                    {v.plural && <span className="text-[9px] text-[#52615D] dark:text-[#9EC5BE] truncate">· {v.plural}</span>}
                  </div>
                  <p className="text-[10px] text-[#D85A40] dark:text-[#FF957E] truncate" dir="rtl">{v.translation}</p>
                </div>
                <div className="hidden sm:block w-24"><MasteryBar score={v.masteryScore ?? 0} tier={tier} /></div>
                {isDueForReview(v) && <span className="text-[9px] font-extrabold rounded-full bg-[#C8962E]/20 text-[#6E4F12] dark:text-[#FBE8A6] px-2 py-0.5 whitespace-nowrap">{t.dueBadge}</span>}
                <TierChip tier={tier} lang={lang} />
              </button>
            );
          })}
        </div>
      )}

      {detail && <VocabDetailPanel word={detail} lang={lang} onClose={() => setDetail(null)} />}
      {practiceMode && (
        <VocabularyPracticeModal
          lang={lang}
          mode={practiceMode}
          words={vocabList}
          onClose={() => setPracticeMode(null)}
        />
      )}
    </div>
  );
};
