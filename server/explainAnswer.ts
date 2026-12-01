// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Explain My Answer engine (Pillar 2, server side)
// Uses the existing Gemini provider chain for contextual explanations, with a
// fully deterministic rule-based fallback so the feature NEVER degrades into
// a generic message. Language adaptation: A1–A2 Arabic-first, B1–B2 balanced,
// C1–C2 German-first, manual preference always wins.
// ---------------------------------------------------------------------------

import { Type, type Schema } from '@google/genai';
import { generateStructuredJson } from './aiProviders.js';

export type ExplanationLanguageMode = 'auto' | 'ar_first' | 'balanced' | 'de_first';
export type ResolvedLanguageMode = 'ar_first' | 'balanced' | 'de_first';

export interface ExplainAnswerRequest {
  /** The full German sentence / question the student answered (context). */
  contextDe?: string;
  /** The exact exercise prompt or question text. */
  promptDe: string;
  correctAnswer: string;
  userAnswer: string;
  cefrLevel?: string;
  languagePref?: ExplanationLanguageMode;
  /** Which exercise family produced the answer (grammar/quiz/reading/...). */
  sectionHint?: string;
}

export interface ExplanationToken {
  t: string;
  /** Grammar focus (verb, article, preposition...). */
  focus?: boolean;
  /** The student's wrong token. */
  wrong?: boolean;
  /** The corrected token. */
  correct?: boolean;
}

export interface ExplainExample {
  de: string;
  ar?: string;
  note?: string;
}

export interface ExplainFollowUp {
  questionDe: string;
  options: string[];
  correctIndex: number;
  explanationAr?: string;
}

export interface ExplainAnswerResult {
  ok: boolean;
  languageUsed: ResolvedLanguageMode;
  grammarTopic: string;
  verdict: 'incorrect' | 'correct';
  diagnosisAr: string;
  diagnosisDe: string;
  ruleSummaryAr: string;
  ruleSummaryDe: string;
  wrongTokens: ExplanationToken[];
  correctTokens: ExplanationToken[];
  examples: ExplainExample[];
  followUp: ExplainFollowUp | null;
  provider: string;
  /** True when the deterministic rule engine produced the explanation. */
  deterministic: boolean;
}

export function resolveExplanationLanguage(pref: ExplanationLanguageMode | undefined, cefrLevel?: string): ResolvedLanguageMode {
  if (pref && pref !== 'auto') return pref;
  const lv = (cefrLevel || 'A1').toUpperCase();
  if (lv.startsWith('A')) return 'ar_first';
  if (lv.startsWith('B')) return 'balanced';
  return 'de_first';
}

// ---------------------------------------------------------------------------
// Deterministic linguistic rule tables (verified data, not AI guesses)
// ---------------------------------------------------------------------------

const DATIV_PREPOSITIONS = new Set(['mit', 'nach', 'aus', 'bei', 'seit', 'von', 'zu', 'ab', 'außer', 'entgegen', 'gegenüber', 'gemäß', 'entsprechend', 'zufolge', 'neben']);
const AKK_PREPOSITIONS = new Set(['durch', 'für', 'gegen', 'ohne', 'um', 'bis', 'entlang', 'wider']);
const WECHSEL_PREPOSITIONS = new Set(['an', 'auf', 'hinter', 'in', 'neben', 'über', 'unter', 'vor', 'zwischen', 'along']);

const DATIV_VERBS: Record<string, string> = {
  helfen: 'helfen يأخذ Dativ دائماً (jemandem helfen)',
  danken: 'danken يأخذ Dativ (jemandem danken)',
  gefallen: 'gefallen يأخذ Dativ (jemandem gefallen)',
  gehoren: 'gehören يأخذ Dativ (jemandem gehören)',
  folgen: 'folgen يأخذ Dativ غالباً (jemandem folgen)',
  antworten: 'antworten يأخذ Dativ (jemandem antworten)',
  passen: 'passen يأخذ Dativ (jemandem passen)',
  schmecken: 'schmecken يأخذ Dativ (jemandem schmecken)',
  begegnen: 'begegnen يأخذ Dativ (jemandem begegnen)',
  gratulieren: 'gratulieren يأخذ Dativ (jemandem gratulieren)',
  vertrauen: 'vertrauen يأخذ Dativ (jemandem vertrauen)',
  widersprechen: 'widersprechen يأخذ Dativ (jemandem widersprechen)',
};

const AKK_VERBS: Record<string, string> = {
  sehen: 'sehen يأخذ Akkusativ (jemanden sehen)',
  finden: 'finden يأخذ Akkusativ',
  brauchen: 'brauchen يأخذ Akkusativ',
  lesen: 'lesen يأخذ Akkusativ',
  kaufen: 'kaufen يأخذ Akkusativ',
  machen: 'machen يأخذ Akkusativ',
  nehmen: 'nehmen يأخذ Akkusativ',
  besuchen: 'besuchen يأخذ Akkusativ',
  fragen: 'fragen يأخذ Akkusativ (جوابه يكون Dativ اختياري)',
  lieben: 'lieben يأخذ Akkusativ',
};

const GENDER_SUFFIX_RULES: Array<{ suffix: string; article: string; noteAr: string }> = [
  { suffix: 'ung', article: 'die', noteAr: 'الاسم المنتهي بـ -ung يكون مؤنثاً (die)' },
  { suffix: 'heit', article: 'die', noteAr: 'الاسم المنتهي بـ -heit يكون مؤنثاً (die)' },
  { suffix: 'keit', article: 'die', noteAr: 'الاسم المنتهي بـ -keit يكون مؤنثاً (die)' },
  { suffix: 'schaft', article: 'die', noteAr: 'الاسم المنتهي بـ -schaft يكون مؤنثاً (die)' },
  { suffix: 'tion', article: 'die', noteAr: 'الاسم المنتهي بـ -tion يكون مؤنثاً (die)' },
  { suffix: 'tät', article: 'die', noteAr: 'الاسم المنتهي بـ -tät يكون مؤنثاً (die)' },
  { suffix: 'ei', article: 'die', noteAr: 'الاسم المنتهي بـ -ei يكون مؤنثاً (die)' },
  { suffix: 'schaft', article: 'die', noteAr: 'الاسم المنتهي بـ -schaft يكون مؤنثاً (die)' },
  { suffix: 'chen', article: 'das', noteAr: 'الاسم المنتهي بـ -chen يكون محايداً (das)' },
  { suffix: 'lein', article: 'das', noteAr: 'الاسم المنتهي بـ -lein يكون محايداً (das)' },
  { suffix: 'ment', article: 'das', noteAr: 'الاسم المنتهي بـ -ment يكون محايداً (das)' },
  { suffix: 'um', article: 'das', noteAr: 'الاسم المنتهي بـ -um يكون محايداً (das)' },
  { suffix: 'ling', article: 'der', noteAr: 'الاسم المنتهي بـ -ling يكون مذكّراً (der)' },
  { suffix: 'or', article: 'der', noteAr: 'الاسم المنتهي بـ -or يكون مذكّراً (der)' },
  { suffix: 'ismus', article: 'der', noteAr: 'الاسم المنتهي بـ -ismus يكون مذكّراً (der)' },
];

const CASE_ARTICLES: Record<string, Record<string, string>> = {
  // [case][gender] -> definite article
  nominativ: { m: 'der', f: 'die', n: 'das', pl: 'die' },
  akkusativ: { m: 'den', f: 'die', n: 'das', pl: 'die' },
  dativ: { m: 'dem', f: 'der', n: 'dem', pl: 'den' },
  genitiv: { m: 'des', f: 'der', n: 'des', pl: 'der' },
};

const FOLLOW_UP_BANK: Record<string, ExplainFollowUp[]> = {
  dativ: [
    { questionDe: 'Ich helfe ___ Mann.', options: ['dem', 'den', 'des'], correctIndex: 0, explanationAr: 'helfen يأخذ Dativ، ولذلك الأداة الصحيحة للمذكّر هي dem.' },
    { questionDe: 'Wir danken ___ Lehrerin.', options: ['der', 'den', 'die'], correctIndex: 0, explanationAr: 'danken + Dativ؛ المؤنث في Dativ يبقى der (die Lehrerin → der Lehrerin في Dativ) — لكن الأداة أمام Lehrerin هي der.' },
    { questionDe: 'Das Buch gehört ___ Kind.', options: ['dem', 'den', 'das'], correctIndex: 0, explanationAr: 'gehören + Dativ؛ المحايد في Dativ هو dem.' },
    { questionDe: 'Er hilft ___ Frauen.', options: ['den', 'dem', 'der'], correctIndex: 0, explanationAr: 'الجمع في Dativ يأخذ den (+ n على الاسم).' },
  ],
  akkusativ: [
    { questionDe: 'Ich sehe ___ Mann.', options: ['den', 'dem', 'der'], correctIndex: 0, explanationAr: 'sehen + Akkusativ؛ المذكّر في Akkusativ هو den.' },
    { questionDe: 'Wir brauchen ___ Auto.', options: ['ein', 'einen', 'einem'], correctIndex: 0, explanationAr: 'das Auto محايد؛ المحايد في Akkusativ يبقى ein.' },
    { questionDe: 'Sie besucht ___ Freund.', options: ['ihren', 'ihrem', 'ihrer'], correctIndex: 0, explanationAr: 'der Freund مذكّر → Akkusativ: ihren.' },
  ],
  article: [
    { questionDe: '___ Entscheidung ist wichtig.', options: ['Die', 'Der', 'Das'], correctIndex: 0, explanationAr: 'الكلمات المنتهية بـ -ung مؤنثة دائماً: die Entscheidung.' },
    { questionDe: '___ Mädchen spielt.', options: ['Das', 'Der', 'Die'], correctIndex: 0, explanationAr: 'الكلمات المنتهية بـ -chen محايدة: das Mädchen.' },
    { questionDe: '___ Montag beginnt die Woche.', options: ['Der', 'Die', 'Das'], correctIndex: 0, explanationAr: 'أيام الأسبوع مذكّرة: der Montag.' },
  ],
  prepositions: [
    { questionDe: 'Ich fahre ___ Berlin.', options: ['nach', 'zu', 'in'], correctIndex: 0, explanationAr: 'مع المدن نستخدم nach (بدون أداة).' },
    { questionDe: 'Wir bleiben ___ Haus.', options: ['im', 'zum', 'zur'], correctIndex: 0, explanationAr: 'in + dem = im (Dativ مع المكان الثابت).' },
    { questionDe: 'Er geht ___ Arzt.', options: ['zum', 'nach', 'im'], correctIndex: 0, explanationAr: 'zu + dem = zum (الاتجاه للأشخاص والمهن).' },
  ],
  verb_conjugation: [
    { questionDe: 'Du ___ (fahren) nach Berlin.', options: ['fährst', 'fährt', 'fahren'], correctIndex: 0, explanationAr: 'مع du نضيف -st: du fährst (مع تغيير جذر a→ä).' },
    { questionDe: 'Er ___ (lesen) ein Buch.', options: ['liest', 'lese', 'lesst'], correctIndex: 0, explanationAr: 'فعل قوي مع تغيير الجذر: er liest.' },
  ],
  word_order: [
    { questionDe: 'Heute ___ ich ins Kino.', options: ['gehe', 'ich gehe', 'gehe ich'], correctIndex: 0, explanationAr: 'الفعل المصرَّف يأتي دائماً في الموضع الثاني.' },
    { questionDe: 'Ich weiß, dass er morgen ___.', options: ['kommt', 'er kommt', 'kommt er nicht'], correctIndex: 0, explanationAr: 'بعد dass ينتقل الفعل المصرَّف إلى نهاية الجملة.' },
  ],
  adjective_declension: [
    { questionDe: 'Der alte Mann hat einen ___ Hund.', options: ['alten', 'alter', 'altes'], correctIndex: 0, explanationAr: 'بعد أداة متغيرة (einen) تأخذ الصفة النهاية -en: einen alten Hund.' },
    { questionDe: 'Ich mag ___ gute Kaffee.', options: ['den', 'dem', 'der'], correctIndex: 0, explanationAr: 'der Kaffee مذكّر وهو مفعول به → Akkusativ: den.' },
  ],
  grammar: [
    { questionDe: 'Ich habe gestern ___ Buch gelesen.', options: ['das', 'dies', 'diese'], correctIndex: 0, explanationAr: 'das Buch محايد، والفاعل المفعول به Akkusativ المحايد يبقى das.' },
    { questionDe: '___ du morgen Zeit?', options: ['Hast', 'Haben', 'Bist'], correctIndex: 0, explanationAr: 'مع du نصرف haben إلى hast.' },
  ],
};

function detectTopic(prompt: string, correct: string, user: string): string {
  const lc = correct.toLowerCase();
  const lu = user.toLowerCase();
  const lp = prompt.toLowerCase();

  // Verb case table first — stem matching catches conjugated forms
  // (helfe/hilft → helfen, danke → danken …).
  const stemMatches = (verb: string, text: string): boolean => {
    const stem = verb.slice(0, Math.max(4, verb.length - 3));
    return text.includes(stem);
  };
  for (const verb of Object.keys(DATIV_VERBS)) {
    if (stemMatches(verb, lp) || stemMatches(verb, lc)) return 'dativ';
  }
  for (const verb of Object.keys(AKK_VERBS)) {
    if (stemMatches(verb, lp) || stemMatches(verb, lc)) return 'akkusativ';
  }
  // Preposition-based case detection: differing token after a dative/accusative preposition.
  const tokensC = correct.split(/\s+/);
  for (let i = 0; i < tokensC.length - 1; i++) {
    const w = tokensC[i].toLowerCase().replace(/[.,!?;:]/g, '');
    if (DATIV_PREPOSITIONS.has(w)) return 'dativ';
    if (AKK_PREPOSITIONS.has(w)) return 'akkusativ';
  }
  // Articles differing?
  const artTokens = ['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines'];
  const diffIdx = findDiffIndices(user.split(/\s+/), correct.split(/\s+/));
  if (diffIdx.some((i) => artTokens.includes(tokensC[i]?.toLowerCase().replace(/[.,!?;:]/g, '')))) {
    return 'article';
  }
  // Preposition itself differs?
  if (diffIdx.some((i) => DATIV_PREPOSITIONS.has(tokensC[i]?.toLowerCase().replace(/[.,!?;:]/g, '')) || AKK_PREPOSITIONS.has(tokensC[i]?.toLowerCase().replace(/[.,!?;:]/g, '')))) {
    return 'prepositions';
  }
  // Conjugation: same stem, different ending on a verb-looking token.
  if (diffIdx.length === 1 && tokensC[diffIdx[0]] && user.split(/\s+/)[diffIdx[0]]) {
    const c = tokensC[diffIdx[0]].toLowerCase();
    const u = user.split(/\s+/)[diffIdx[0]].toLowerCase();
    if (c.length > 4 && u.length > 4 && c.startsWith(u.slice(0, 4)) && (c.endsWith('e') || c.endsWith('t') || c.endsWith('st'))) {
      return 'verb_conjugation';
    }
  }
  if (lc.includes('dass') || lc.includes('weil') || lc.startsWith('heute') || lc.startsWith('morgen')) return 'word_order';
  return 'grammar';
}

function findDiffIndices(uTokens: string[], cTokens: string[]): number[] {
  const n = Math.min(uTokens.length, cTokens.length);
  let start = 0;
  while (start < n && uTokens[start] === cTokens[start]) start++;
  let endU = uTokens.length - 1;
  let endC = cTokens.length - 1;
  while (endU > start && endC > start && uTokens[endU] === cTokens[endC]) {
    endU--;
    endC--;
  }
  const out: number[] = [];
  for (let i = start; i <= Math.min(endC, cTokens.length - 1); i++) out.push(i);
  return out;
}

function tokenizeMarked(sentence: string, wrongIdx: Set<number>, correctIdx: Set<number>): ExplanationToken[] {
  return sentence.split(/\s+/).filter(Boolean).map((t, i) => ({
    t,
    wrong: wrongIdx.has(i) || undefined,
    correct: correctIdx.has(i) || undefined,
  }));
}

function pickFollowUp(topic: string, seed: number): ExplainFollowUp {
  const bank = FOLLOW_UP_BANK[topic] || FOLLOW_UP_BANK.grammar;
  return bank[seed % bank.length];
}

function buildDeterministicExplanation(req: ExplainAnswerRequest, lang: ResolvedLanguageMode): ExplainAnswerResult {
  const topic = detectTopic(req.promptDe || '', req.correctAnswer, req.userAnswer);
  const cTokens = req.correctAnswer.split(/\s+/).filter(Boolean);
  const uTokens = req.userAnswer.split(/\s+/).filter(Boolean);
  const diff = findDiffIndices(uTokens, cTokens);
  const wrongSet = new Set(diff);
  const correctSet = new Set(diff);
  const wrongTokens = tokenizeMarked(req.userAnswer, wrongSet, new Set());
  const correctTokens = tokenizeMarked(req.correctAnswer, new Set(), correctSet);

  // Highlight the governing verb / preposition when we can identify one.
  for (const verb of Object.keys(DATIV_VERBS)) {
    for (const tok of wrongTokens) {
      if (tok.t.toLowerCase().replace(/[.,!?;:]/g, '').startsWith(verb.slice(0, 5))) tok.focus = true;
    }
  }

  let ruleAr = '';
  let ruleDe = '';
  if (topic === 'dativ') {
    const verbKey = Object.keys(DATIV_VERBS).find((v) => (req.promptDe || '').toLowerCase().includes(v));
    const verbRule = verbKey ? DATIV_VERBS[verbKey] : 'هذا الفعل يحكم حالة الجر Dativ';
    ruleAr = `القاعدة: ${verbRule}. المذكّر في Dativ يصبح dem بدل den، والمحايد يبقى dem، والمؤنث der.`;
    ruleDe = 'Regel: Dieses Verb verlangt den Dativ. Maskulin: dem, Neutral: dem, Feminin: der, Plural: den.';
  } else if (topic === 'akkusativ') {
    ruleAr = 'القاعدة: الفعل هنا يأخذ Akkusativ (المفعول المباشر). المذكّر يتحول إلى den، والمؤنث والمحايد يبقيان die/das.';
    ruleDe = 'Regel: Dieses Verb verlangt den Akkusativ (direktes Objekt). Maskulin: den, Feminin: die, Neutral: das.';
  } else if (topic === 'article') {
    const nounToken = cTokens.find((t) => /^[A-ZÄÖÜ]/.test(t) && t.length > 3) || '';
    const suffixRule = GENDER_SUFFIX_RULES.find((r) => nounToken.toLowerCase().endsWith(r.suffix));
    ruleAr = suffixRule
      ? `القاعدة: ${suffixRule.noteAr}.`
      : 'القاعدة: أدوات التعريف der/die/das تعتمد على جنس الاسم (مذكّر/مؤنث/محايد) وتتغير حسب الحالة الإعرابية.';
    ruleDe = 'Regel: Der Artikel hängt vom Genus des Substantivs und vom Kasus ab.';
  } else if (topic === 'prepositions') {
    ruleAr = 'القاعدة: حروف الجر تحدد الحالة الإعرابية — mit/nach/aus/bei/seit/von/zu تأخذ Dativ، وdurch/für/gegen/ohne/um تأخذ Akkusativ.';
    ruleDe = 'Regel: Präpositionen bestimmen den Kasus — mit/nach/aus/bei/seit/von/zu + Dativ, durch/für/gegen/ohne/um + Akkusativ.';
  } else if (topic === 'verb_conjugation') {
    ruleAr = 'القاعدة: التصريف يعتمد على الضمير — ich/-e، du/-st، er·sie·es/-t، مع تغيرات الجذر في الأفعال القوية.';
    ruleDe = 'Regel: Die Endung hängt vom Pronomen ab — ich/-e, du/-st, er/sie/es/-t.';
  } else if (topic === 'word_order') {
    ruleAr = 'القاعدة: الفعل المصرَّف يحتل الموضع الثاني في الجملة الرئيسية، وينتقل إلى النهاية بعد dass/weil أو في السؤال غير المباشر.';
    ruleDe = 'Regel: Das konjugierte Verb steht im Hauptsatz auf Position 2, im Nebensatz (dass/weil) am Ende.';
  } else if (topic === 'adjective_declension') {
    ruleAr = 'القاعدة: نهاية الصفة تعتمد على نوع الأداة قبلها — بعد أداة محددة تأخذ -e/-en، وبعد أداة متغيرة تأخذ تصريفاً أقوى (-er/-en/-es).';
    ruleDe = 'Regel: Die Adjektivendung hängt vom vorangestellten Artikelwort ab.';
  } else {
    ruleAr = 'القاعدة: راجع بناء الجملة الألمانية — الفعل المصرَّف في الموضع الثاني والحالات الإعرابية تتبع الفعل وحروف الجر.';
    ruleDe = 'Regel: Prüfe Satzstruktur und Kasusbildung.';
  }

  const diagAr = `إجابتك «${req.userAnswer}» ليست الصيغة الصحيحة هنا؛ الصواب «${req.correctAnswer}». الفرق في: ${diff.map((i) => cTokens[i] || '').filter(Boolean).join(' / ') || 'بنية الجملة'}.`;
  const diagDe = `Deine Antwort „${req.userAnswer}“ passt hier nicht; richtig ist „${req.correctAnswer}“.`;

  const examples: ExplainExample[] = [];
  if (topic === 'dativ') {
    examples.push({ de: 'Ich helfe dem Lehrer.', ar: 'أساعد المعلم (helfen + Dativ).' });
    examples.push({ de: 'Sie dankt ihrer Mutter.', ar: 'تشكر أمها (danken + Dativ).' });
  } else if (topic === 'akkusativ') {
    examples.push({ de: 'Ich sehe den Film.', ar: 'أشاهد الفيلم (sehen + Akkusativ).' });
    examples.push({ de: 'Er kauft ein Auto.', ar: 'يشتري سيارة (kaufen + Akkusativ).' });
  } else if (topic === 'article') {
    examples.push({ de: 'Die Entscheidung war schwierig.', ar: 'كان القرار صعباً (-ung مؤنث).' });
    examples.push({ de: 'Das Mädchen liest.', ar: 'الفتاة تقرأ (-chen محايد).' });
  } else if (topic === 'prepositions') {
    examples.push({ de: 'Wir fahren mit dem Zug.', ar: 'نسافر بالقطار (mit + Dativ).' });
    examples.push({ de: 'Ich gehe ohne dich.', ar: 'أذهب بدونك (ohne + Akkusativ).' });
  } else if (topic === 'word_order') {
    examples.push({ de: 'Heute gehe ich ins Kino.', ar: 'اليوم أذهب للسينما (الفعل في الموضع الثاني).' });
    examples.push({ de: 'Ich weiß, dass er kommt.', ar: 'أعرف أنه يأتي (الفعل في النهاية بعد dass).' });
  } else {
    examples.push({ de: req.correctAnswer, ar: 'الجملة الصحيحة.' });
  }

  return {
    ok: true,
    languageUsed: lang,
    grammarTopic: topic,
    verdict: 'incorrect',
    diagnosisAr: diagAr,
    diagnosisDe: diagDe,
    ruleSummaryAr: ruleAr,
    ruleSummaryDe: ruleDe,
    wrongTokens,
    correctTokens,
    examples: examples.slice(0, lang === 'de_first' ? 3 : 2),
    followUp: pickFollowUp(topic, (req.promptDe || 'x').length + req.correctAnswer.length),
    provider: 'deterministic_rules',
    deterministic: true,
  };
}

// ---------------------------------------------------------------------------
// Gemini path — same schema as the fallback, richer contextual content.
// ---------------------------------------------------------------------------

const EXPLAIN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    grammarTopic: { type: Type.STRING, enum: ['article', 'dativ', 'akkusativ', 'adjective_declension', 'verb_conjugation', 'word_order', 'prepositions', 'tenses', 'sentence_construction', 'vocabulary', 'grammar'] },
    diagnosisAr: { type: Type.STRING },
    diagnosisDe: { type: Type.STRING },
    ruleSummaryAr: { type: Type.STRING },
    ruleSummaryDe: { type: Type.STRING },
    wrongTokens: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          t: { type: Type.STRING },
          focus: { type: Type.BOOLEAN },
          wrong: { type: Type.BOOLEAN },
        },
        required: ['t'],
      },
    },
    correctTokens: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          t: { type: Type.STRING },
          focus: { type: Type.BOOLEAN },
          correct: { type: Type.BOOLEAN },
        },
        required: ['t'],
      },
    },
    examples: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          de: { type: Type.STRING },
          ar: { type: Type.STRING },
        },
        required: ['de'],
      },
    },
    followUp: {
      type: Type.OBJECT,
      properties: {
        questionDe: { type: Type.STRING },
        options: { type: Type.ARRAY, items: { type: Type.STRING } },
        correctIndex: { type: Type.INTEGER },
        explanationAr: { type: Type.STRING },
      },
      required: ['questionDe', 'options', 'correctIndex'],
    },
  },
  required: ['grammarTopic', 'diagnosisAr', 'diagnosisDe', 'ruleSummaryAr', 'ruleSummaryDe', 'wrongTokens', 'correctTokens', 'examples', 'followUp'],
};

async function buildGeminiExplanation(req: ExplainAnswerRequest, lang: ResolvedLanguageMode): Promise<ExplainAnswerResult | null> {
  const langDirective =
    lang === 'ar_first'
      ? 'Write diagnosisAr and ruleSummaryAr in SIMPLE Arabic for a beginner; put full German examples with Arabic translations; diagnosisDe may stay brief.'
      : lang === 'balanced'
        ? 'Balance Arabic explanations with German grammatical terminology; increase German examples; keep Arabic translations short.'
        : 'Answer German-first: diagnosisDe and ruleSummaryDe are the primary explanations with advanced terminology; diagnosisAr is a short clarifying note only.';

  const prompt = `You are a precise German grammar tutor for an Arabic-speaking learner (CEFR ${req.cefrLevel || 'A1'}).
The student answered a German exercise incorrectly.
Exercise prompt: "${(req.promptDe || '').slice(0, 500)}"
Full sentence/context: "${(req.contextDe || req.promptDe || '').slice(0, 600)}"
Student's answer: "${req.userAnswer.slice(0, 200)}"
Correct answer: "${req.correctAnswer.slice(0, 200)}"

${langDirective}

Requirements:
- Identify the SINGLE most relevant grammar topic (grammarTopic from the enum).
- wrongTokens: tokenize the student's answer word by word, mark wrong:true on the erroneous word(s) and focus:true on the governing verb/preposition.
- correctTokens: tokenize the correct answer word by word, mark correct:true on the fixed word(s) and focus:true on the governing verb/preposition.
- diagnosis: explain EXACTLY why the student's answer is wrong — reference the specific verb, case, article or rule; no generic advice.
- ruleSummary: state the underlying rule concisely.
- examples: 2-3 short natural German examples that demonstrate the same rule (de required, ar translation helpful).
- followUp: ONE short follow-up German question targeting the exact mistake, options (3-4), correctIndex, explanationAr.
- Never invent rules; if uncertain, use the conservative rule from the evidence in the sentences.`;

  try {
    const res = await generateStructuredJson<Record<string, unknown>>({
      prompt,
      geminiSchema: EXPLAIN_SCHEMA,
      timeoutMs: 26000,
    });
    const d = res.data as Record<string, unknown>;
    const asTokens = (arr: unknown): ExplanationToken[] =>
      Array.isArray(arr)
        ? arr
            .map((x) => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : { t: String(x) }))
            .filter((x) => typeof x.t === 'string' && x.t.length > 0)
            .map((x) => ({ t: String(x.t), focus: Boolean(x.focus) || undefined, wrong: Boolean(x.wrong) || undefined, correct: Boolean(x.correct) || undefined }))
        : [];
    const examples = Array.isArray(d.examples)
      ? (d.examples as Array<Record<string, unknown>>)
          .filter((x) => typeof x?.de === 'string')
          .map((x) => ({ de: String(x.de), ar: typeof x.ar === 'string' ? x.ar : undefined }))
          .slice(0, 3)
      : [];
    const fu = (d.followUp || null) as Record<string, unknown> | null;
    const followUp: ExplainFollowUp | null =
      fu && typeof fu.questionDe === 'string' && Array.isArray(fu.options) && fu.options.length >= 2 && typeof fu.correctIndex === 'number'
        ? {
            questionDe: String(fu.questionDe),
            options: (fu.options as unknown[]).map(String).slice(0, 4),
            correctIndex: Math.max(0, Math.min((fu.options as unknown[]).length - 1, Number(fu.correctIndex))),
            explanationAr: typeof fu.explanationAr === 'string' ? fu.explanationAr : undefined,
          }
        : null;

    return {
      ok: true,
      languageUsed: lang,
      grammarTopic: typeof d.grammarTopic === 'string' ? d.grammarTopic : 'grammar',
      verdict: 'incorrect',
      diagnosisAr: String(d.diagnosisAr || ''),
      diagnosisDe: String(d.diagnosisDe || ''),
      ruleSummaryAr: String(d.ruleSummaryAr || ''),
      ruleSummaryDe: String(d.ruleSummaryDe || ''),
      wrongTokens: asTokens(d.wrongTokens),
      correctTokens: asTokens(d.correctTokens),
      examples,
      followUp,
      provider: res.providerName,
      deterministic: false,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Rate limiting (matches engine conventions: small per-IP bucket)
// ---------------------------------------------------------------------------

const buckets = new Map<string, number[]>();
const RATE_LIMIT = 30;
const WINDOW_MS = 10 * 60 * 1000;

function rateLimited(key: string): boolean {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= RATE_LIMIT) {
    buckets.set(key, arr);
    return true;
  }
  arr.push(now);
  buckets.set(key, arr);
  return false;
}

export async function explainAnswer(req: ExplainAnswerRequest, rateKey: string): Promise<ExplainAnswerResult> {
  if (rateLimited(rateKey)) {
    throw Object.assign(new Error('RATE_LIMITED'), { status: 429 });
  }
  const lang = resolveExplanationLanguage(req.languagePref, req.cefrLevel);
  const gemini = await buildGeminiExplanation(req, lang);
  if (gemini && gemini.wrongTokens.length > 0 && gemini.diagnosisAr) {
    return gemini;
  }
  return buildDeterministicExplanation(req, lang);
}

// Maps the engine topic to the closed UserMistake category union so the
// client can persist the error with the correct classification.
export function topicToMistakeCategory(topic: string): string {
  const allowed = ['article', 'plural', 'grammar', 'vocabulary', 'comprehension', 'spelling', 'dativ', 'akkusativ', 'adjective_declension', 'verb_conjugation', 'word_order', 'prepositions', 'tenses', 'sentence_construction'];
  return allowed.includes(topic) ? topic : 'grammar';
}
