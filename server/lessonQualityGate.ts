// Pre-Delivery Lesson Quality Gate (server-only)
// ---------------------------------------------------------------------------
// Validates, repairs, and scores every LearningLesson before it is returned
// or persisted to cache. Guarantees:
//   1. Source grounding & German language sanity
//   2. Proper German noun capitalization & valid der/die/das articles
//   3. Non-duplicated vocabulary, grammar points, and quiz questions
//   4. Valid quiz answer consistency (options[correctIndex] / non-empty answer)
//   5. Monotonic valid transcript segment timestamps (tSec <= endSec)
//   6. Concise supportive Arabic without long walls of text
import type {
  LearningLesson,
  LessonQualityReport,
  TranscriptSegment,
} from '../src/types/media.js';

const VALID_ARTICLES = new Set(['der', 'die', 'das', 'die (pl.)', 'die (pl)']);

const NOISE_WORDS = new Set([
  'black', 'friday', 'cyber', 'monday', 'breaking', 'subscribe', 'youtube',
  'channel', 'podcast', 'episode', 'click', 'here', 'read', 'more', 'share',
]);

function countGermanWords(text: string): number {
  return (text.match(/[A-Za-zÄÖÜäöüß]{2,}/g) || []).length;
}

function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[.,!?;:„"«»'()[\]]/g, '').replace(/\s+/g, ' ').trim();
}

function conciseArabic(text: string, maxChars: number): { text: string; trimmed: boolean } {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return { text: clean, trimmed: false };
  const slice = clean.slice(0, maxChars);
  const lastPeriod = Math.max(slice.lastIndexOf('।'), slice.lastIndexOf('.'), slice.lastIndexOf('،'));
  const finalStr = lastPeriod > maxChars * 0.55 ? slice.slice(0, lastPeriod + 1) : `${slice.trim()}…`;
  return { text: finalStr, trimmed: true };
}

function checkTokenOverlap(candidate: string, sourceLower: string): boolean {
  const tokens = (candidate.toLowerCase().match(/[a-zäöüß]{4,}/g) || []).filter((t) => !NOISE_WORDS.has(t));
  if (tokens.length === 0) return false;
  let hits = 0;
  for (const t of tokens) {
    if (sourceLower.includes(t)) hits += 1;
  }
  return hits / tokens.length >= 0.35;
}

export function applyLessonQualityGate(
  lesson: LearningLesson,
  authenticSourceText: string
): LearningLesson {
  const checksPassed: string[] = [];
  const warnings: string[] = [];
  let repairedCount = 0;

  const sourceLower = `${lesson.overview.titleDe}\n${authenticSourceText}`.toLowerCase();
  const germanWordCount = countGermanWords(authenticSourceText);

  // 1. German transcript / source sanity
  if (germanWordCount >= 8) {
    checksPassed.push('source_german_verified');
  } else {
    warnings.push('النص الألماني المستخرج قصير جداً؛ تم تقييد الأنشطة وفق المحتوى المتاح فقط.');
  }

  // 2. Clean & deduplicate vocabulary (orthography + valid article + non-echoed Arabic)
  const seenWords = new Set<string>();
  const cleanVocab = [];
  for (const item of lesson.importantVocabulary || []) {
    const rawWord = (item.word || '').trim();
    const lower = rawWord.toLowerCase();
    if (!rawWord || lower.length < 2 || NOISE_WORDS.has(lower) || seenWords.has(lower)) {
      repairedCount += 1;
      continue;
    }
    const meaningAr = (item.meaningAr || '').trim();
    if (!meaningAr || normalizeKey(meaningAr) === normalizeKey(rawWord)) {
      repairedCount += 1;
      continue;
    }

    let article = item.article?.trim();
    if (article && !VALID_ARTICLES.has(article.toLowerCase())) {
      article = undefined;
      repairedCount += 1;
    }

    const isNoun =
      item.wordCategory === 'noun' ||
      Boolean(article && /^(der|die|das)$/i.test(article));
    const fixedWord = isNoun ? rawWord.charAt(0).toUpperCase() + rawWord.slice(1) : rawWord;
    if (fixedWord !== rawWord) repairedCount += 1;

    const conciseMean = conciseArabic(meaningAr, 70);
    const conciseCtx = conciseArabic(item.contextualMeaningAr || conciseMean.text, 110);
    if (conciseMean.trimmed || conciseCtx.trimmed) repairedCount += 1;

    seenWords.add(lower);
    cleanVocab.push({
      ...item,
      word: fixedWord,
      lemma: isNoun && item.lemma ? item.lemma.charAt(0).toUpperCase() + item.lemma.slice(1) : item.lemma || fixedWord,
      article,
      meaningAr: conciseMean.text,
      contextualMeaningAr: conciseCtx.text,
      exampleOrigin: item.exampleOrigin === 'ai_supplementary' ? ('ai_supplementary' as const) : ('source' as const),
    });
  }
  lesson.importantVocabulary = cleanVocab;
  if (cleanVocab.length > 0) checksPassed.push('vocabulary_orthography_and_articles');

  // 3. Validate grammar points & practice questions
  const cleanGrammar = [];
  const seenGrammar = new Set<string>();
  for (const g of lesson.grammarInContext || []) {
    const gKey = normalizeKey(g.titleDe || g.titleAr || '');
    if (!gKey || seenGrammar.has(gKey)) {
      repairedCount += 1;
      continue;
    }
    seenGrammar.add(gKey);

    const validExamples = (g.examples || []).filter((ex) => ex.de?.trim() && ex.ar?.trim());
    if (validExamples.length === 0) {
      repairedCount += 1;
      continue;
    }

    const expShort = conciseArabic(g.explanationAr, 240);
    const whyShort = conciseArabic(g.reasonUsedAr, 160);
    if (expShort.trimmed || whyShort.trimmed) repairedCount += 1;

    let pq = g.practiceQuestion;
    if (pq && Array.isArray(pq.options)) {
      const uniqueOpts = Array.from(new Set(pq.options.map((o) => String(o).trim()).filter(Boolean)));
      if (uniqueOpts.length >= 2) {
        const expectedOpt = pq.options[pq.correctIndex] ?? uniqueOpts[0];
        const newIdx = Math.max(0, uniqueOpts.indexOf(expectedOpt));
        if (uniqueOpts.length !== pq.options.length || newIdx !== pq.correctIndex) repairedCount += 1;
        pq = {
          ...pq,
          options: uniqueOpts,
          correctIndex: newIdx,
          explanationAr: conciseArabic(pq.explanationAr, 160).text,
        };
      } else {
        pq = { prompt: '', options: [], correctIndex: 0, explanationAr: '' };
        repairedCount += 1;
      }
    }

    cleanGrammar.push({
      ...g,
      explanationAr: expShort.text,
      reasonUsedAr: whyShort.text,
      examples: validExamples.map((ex) => ({
        ...ex,
        origin: ex.origin === 'ai_supplementary' ? ('ai_supplementary' as const) : ('source' as const),
        ar: conciseArabic(ex.ar, 150).text,
      })),
      practiceQuestion: pq,
    });
  }
  lesson.grammarInContext = cleanGrammar;
  if (cleanGrammar.length > 0) checksPassed.push('grammar_structure_validated');

  // 4. Deduplicate expressions & cap Arabic length
  const seenExp = new Set<string>();
  lesson.importantExpressions = (lesson.importantExpressions || []).filter((exp) => {
    const key = normalizeKey(exp.expressionDe || '');
    if (!key || !exp.meaningAr?.trim() || seenExp.has(key)) {
      repairedCount += 1;
      return false;
    }
    seenExp.add(key);
    exp.meaningAr = conciseArabic(exp.meaningAr, 90).text;
    exp.usageNoteAr = conciseArabic(exp.usageNoteAr, 140).text;
    return true;
  });

  // 5. Validate reading & listening comprehension questions
  const sanitizeComp = (qs: typeof lesson.readingComprehension) =>
    (qs || []).filter((q) => {
      if (!q.questionDe?.trim() || !q.correctAnswer?.trim()) {
        repairedCount += 1;
        return false;
      }
      if (q.type !== 'short_answer' && q.options && q.options.length > 0) {
        const cleanOpts = Array.from(new Set(q.options.map((o) => o.trim()).filter(Boolean)));
        if (!cleanOpts.includes(q.correctAnswer.trim())) {
          cleanOpts[0] = q.correctAnswer.trim();
          repairedCount += 1;
        }
        q.options = cleanOpts;
      }
      q.questionAr = conciseArabic(q.questionAr, 140).text;
      q.explanationAr = conciseArabic(q.explanationAr, 160).text;
      return true;
    });

  lesson.readingComprehension = sanitizeComp(lesson.readingComprehension);
  lesson.listeningComprehension.questions = sanitizeComp(lesson.listeningComprehension.questions);

  // 6. Validate finalQuiz: deduplicate prompts, valid options/correctIndex, valid sentence_order
  const seenQuizPrompts = new Set<string>();
  const cleanQuiz = [];
  for (const q of lesson.finalQuiz || []) {
    const pKey = normalizeKey(q.promptDe || '');
    if (!pKey || seenQuizPrompts.has(pKey)) {
      repairedCount += 1;
      continue;
    }
    seenQuizPrompts.add(pKey);

    if (q.questionType === 'sentence_order') {
      const tokens = (q.orderedTokens || []).map((t) => t.trim()).filter(Boolean);
      if (tokens.length < 4) {
        repairedCount += 1;
        continue;
      }
      let scrambled = (q.scrambledTokens || []).filter(Boolean);
      if (scrambled.length !== tokens.length || scrambled.join(' ') === tokens.join(' ')) {
        scrambled = [...tokens].reverse();
        if (scrambled.join(' ') === tokens.join(' ')) {
          [scrambled[0], scrambled[1]] = [scrambled[1], scrambled[0]];
        }
        repairedCount += 1;
      }
      cleanQuiz.push({
        ...q,
        orderedTokens: tokens,
        scrambledTokens: scrambled,
        correctText: tokens.join(' '),
        promptAr: conciseArabic(q.promptAr, 130).text,
        explanationAr: conciseArabic(q.explanationAr, 160).text,
      });
      continue;
    }

    if (q.questionType === 'short_answer' && (!q.options || q.options.length === 0)) {
      if (!q.correctText?.trim()) {
        repairedCount += 1;
        continue;
      }
      cleanQuiz.push({
        ...q,
        promptAr: conciseArabic(q.promptAr, 130).text,
        explanationAr: conciseArabic(q.explanationAr, 160).text,
      });
      continue;
    }

    const opts = Array.from(new Set((q.options || []).map((o) => String(o).trim()).filter(Boolean)));
    if (opts.length < 2) {
      repairedCount += 1;
      continue;
    }
    const rawExpected = q.options?.[q.correctIndex] || q.correctText || opts[0];
    let idx = opts.indexOf(rawExpected);
    if (idx < 0) {
      opts[0] = rawExpected;
      idx = 0;
      repairedCount += 1;
    }
    cleanQuiz.push({
      ...q,
      options: opts,
      correctIndex: idx,
      correctText: opts[idx],
      promptAr: conciseArabic(q.promptAr, 130).text,
      explanationAr: conciseArabic(q.explanationAr, 160).text,
      hintAr: q.hintAr ? conciseArabic(q.hintAr, 90).text : undefined,
    });
  }
  lesson.finalQuiz = cleanQuiz;
  if (cleanQuiz.length >= 3) checksPassed.push('quiz_answer_keys_verified');

  // 7. Monotonic valid timestamps on transcriptSegments
  if (Array.isArray(lesson.transcriptSegments) && lesson.transcriptSegments.length > 0) {
    let prevStart = 0;
    const cleanSegments: TranscriptSegment[] = [];
    for (const seg of lesson.transcriptSegments) {
      const cleanDe = (seg.textDe || '').trim();
      if (!cleanDe) continue;
      let tSec = Number.isFinite(seg.tSec) && seg.tSec >= 0 ? Math.round(seg.tSec) : prevStart;
      if (tSec < prevStart) {
        tSec = prevStart;
        repairedCount += 1;
      }
      const endSec =
        seg.endSec !== undefined && Number.isFinite(seg.endSec)
          ? Math.max(tSec + 1, Math.round(seg.endSec))
          : undefined;
      prevStart = tSec;
      cleanSegments.push({
        ...seg,
        tSec,
        endSec,
        textDe: cleanDe,
        sequence: cleanSegments.length + 1,
      });
    }
    lesson.transcriptSegments = cleanSegments;
    if (cleanSegments.length > 0) checksPassed.push('transcript_timestamps_monotonic');
  }

  // 8. Check source grounding on German summary & sentence bank
  if (lesson.overview.summaryDe && checkTokenOverlap(lesson.overview.summaryDe, sourceLower)) {
    checksPassed.push('source_grounding_verified');
  } else if (lesson.overview.summaryDe && germanWordCount > 25) {
    warnings.push('تنبيه تحقق: تأكد من مطابقة الملخص للنص الأصلي.');
  }

  // 9. Keep overview Arabic summary crisp & non-bloated
  const summaryArTrimmed = conciseArabic(lesson.overview.summaryAr, 340);
  if (summaryArTrimmed.trimmed) {
    lesson.overview.summaryAr = summaryArTrimmed.text;
    repairedCount += 1;
  }
  const arabicRatioOk =
    (lesson.overview.summaryAr || '').length <= Math.max(360, (lesson.overview.summaryDe || '').length * 1.15);
  if (arabicRatioOk) checksPassed.push('german_first_concise_arabic');

  // Compute quality score (0..100)
  let score = 40;
  if (checksPassed.includes('source_german_verified')) score += 15;
  if (checksPassed.includes('vocabulary_orthography_and_articles')) score += 12;
  if (checksPassed.includes('grammar_structure_validated')) score += 10;
  if (checksPassed.includes('quiz_answer_keys_verified')) score += 12;
  if (checksPassed.includes('source_grounding_verified')) score += 6;
  if (checksPassed.includes('german_first_concise_arabic')) score += 5;
  score = Math.max(0, Math.min(100, score - Math.min(10, warnings.length * 4)));

  const qualityReport: LessonQualityReport = {
    scorePct: score,
    passed: score >= 70 && cleanQuiz.length > 0,
    checksPassed,
    warnings,
    repairedCount,
    germanWordCount,
    arabicRatioOk,
  };

  lesson.qualityReport = qualityReport;
  return lesson;
}
