import crypto from 'crypto';
import { Type, type Schema } from '@google/genai';
import {
  AllProvidersUnavailableError,
  GEMINI_TRANSCRIBE_MODEL,
  PRIMARY_GEMINI_MODEL,
  ProviderCancelledError,
  generateStructuredJson,
  getBestActiveTextProvider,
  getProviderSnapshots,
  type StructuredJsonResponse,
} from './aiProviders.js';
import { lookupGermanDictionary } from './dictionary.js';
import { applyLessonQualityGate } from './lessonQualityGate.js';
import { buildLocalLesson, evaluateWritingLocally } from './localLessonEngine.js';
import { extractAuthenticContent } from './transcriptionEngine.js';
import type {
  CEFRLevel,
  ExtractionReport,
  ExtractionStatus,
  FinalQuizQuestionType,
  LearningContentInput,
  LearningDifficulty,
  LearningJobStage,
  LearningLesson,
  LessonComprehensionQuestion,
  LessonGrammarPoint,
  LessonQuizQuestion,
  LessonVocabularyItem,
  SentenceAnalysisResult,
  TranscriptSegment,
  WordCategory,
  WritingEvaluationResult,
} from '../src/types/media.js';

const LESSON_CACHE = new Map<string, LearningLesson>();
const SENTENCE_CACHE = new Map<string, SentenceAnalysisResult>();
const RATE_LIMIT_BUCKETS = new Map<string, { count: number; windowStart: number }>();

export const GEMINI_TEXT_MODEL = PRIMARY_GEMINI_MODEL;
export const GEMINI_TRANSCRIPTION_MODEL = GEMINI_TRANSCRIBE_MODEL;

export type GeminiErrorReason = 'api_key_missing' | 'quota_exceeded' | 'timeout' | 'model_error';

const ENGINE_TELEMETRY = {
  totalLessonsGenerated: 0,
  aiRequestsCount: 0,
  aiCacheHitsCount: 0,
  aiErrorsCount: 0,
  quotaExceededCount: 0,
  lastGeminiError: '',
  lastErrorReason: '' as '' | GeminiErrorReason,
};

export function getLearningEngineTelemetry() {
  return { ...ENGINE_TELEMETRY };
}

export function isGeminiConfigured(): boolean {
  return Boolean(getProviderSnapshots().find((s) => s.id === 'gemini_primary' && s.configured));
}

export function getLearningEngineStatus() {
  return {
    geminiConfigured: isGeminiConfigured(),
    textModel: GEMINI_TEXT_MODEL,
    transcriptionModel: GEMINI_TRANSCRIPTION_MODEL,
    activeTextProvider: getBestActiveTextProvider()?.name || null,
    providers: getProviderSnapshots(),
    telemetry: getLearningEngineTelemetry(),
  };
}

function checkRateLimit(bucketKey: string, limit = 35, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const prev = RATE_LIMIT_BUCKETS.get(bucketKey);
  if (!prev || now - prev.windowStart > windowMs) {
    RATE_LIMIT_BUCKETS.set(bucketKey, { count: 1, windowStart: now });
    return true;
  }
  if (prev.count >= limit) return false;
  prev.count += 1;
  return true;
}

export function makeContentHash(input: LearningContentInput): string {
  const normalized = [
    input.sourceId,
    input.contentType,
    input.difficulty,
    input.targetCefr || '',
    (input.learnerWeaknesses || []).slice(0, 3).join(','),
    input.title.trim(),
    input.text.trim().slice(0, 1800),
  ].join('|');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function normalizeCefr(val: unknown, fallback: CEFRLevel = 'B1'): CEFRLevel {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'A1' || s === 'A2' || s === 'B1' || s === 'B2' || s === 'C1' || s === 'C2') return s;
  return fallback;
}

function normalizeWordCategory(val: unknown): WordCategory {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'noun' || s === 'verb' || s === 'adjective' || s === 'expression') return s;
  return 'other';
}

function normalizeQuizType(val: unknown): FinalQuizQuestionType {
  const s = String(val || '').trim().toLowerCase();
  if (
    s === 'mcq' ||
    s === 'true_false' ||
    s === 'cloze' ||
    s === 'translate_de_ar' ||
    s === 'translate_ar_de' ||
    s === 'sentence_order' ||
    s === 'grammar_correction' ||
    s === 'short_answer'
  ) {
    return s;
  }
  return 'mcq';
}

function formatGermanNounCasing(word: string, cat: WordCategory, article?: string): string {
  const trimmed = word.trim();
  if (!trimmed) return trimmed;
  if (cat === 'noun' || (article && /^(der|die|das)$/i.test(article.trim()))) {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }
  return trimmed;
}

function deterministicScramble(tokens: string[]): string[] {
  if (tokens.length <= 1) return [...tokens];
  const copy = [...tokens];
  // Rotate and swap deterministically so order differs from original
  const mid = Math.floor(copy.length / 2);
  const rotated = [...copy.slice(mid), ...copy.slice(0, mid)].reverse();
  if (rotated.join(' ') === tokens.join(' ') && rotated.length >= 2) {
    const tmp = rotated[0];
    rotated[0] = rotated[1];
    rotated[1] = tmp;
  }
  return rotated;
}

function formatDurationLabel(seconds?: number): string | undefined {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')} min`;
}

function extractCandidateSentences(title: string, text: string): string[] {
  const raw = `${title}. ${text}`.replace(/\s+/g, ' ').trim();
  const split = raw
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16 && /[a-zA-ZäöüÄÖÜß]/.test(s));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of split) {
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
    if (out.length >= 10) break;
  }
  return out;
}

function difficultyInstruction(diff: LearningDifficulty, targetCefr?: CEFRLevel): string {
  if (diff === 'simplified') {
    return `Adapt explanations, German summary, reading questions, and practice tasks to a simplified learner level (${targetCefr || 'A2'}), while staying strictly faithful to the facts present in the source.`;
  }
  if (diff === 'advanced') {
    return `Adapt explanations, German summary, grammar depth, and expressions to an advanced learner level (${targetCefr || 'B2'}), while staying strictly faithful to the source text.`;
  }
  return `Keep the original source difficulty and natural journalism/media register (${targetCefr || 'B1'}), explaining nuances clearly for Arabic-speaking learners.`;
}

function chunkSourceText(text: string, maxChunkChars = 4800, maxChunks = 4): string[] {
  const clean = text.trim();
  if (!clean) return [''];
  if (clean.length <= maxChunkChars) return [clean];

  const paragraphs = clean.split(/\n+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (c: string) => {
    const trimmed = c.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const p of paragraphs) {
    if (current.length + p.length + 1 <= maxChunkChars) {
      current = current ? `${current}\n${p}` : p;
      continue;
    }
    if (current) {
      pushChunk(current);
      current = '';
      if (chunks.length >= maxChunks) break;
    }
    if (p.length <= maxChunkChars) {
      current = p;
    } else {
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        if (current.length + s.length + 1 <= maxChunkChars) {
          current = current ? `${current} ${s}` : s;
        } else {
          if (current) pushChunk(current);
          current = s.slice(0, maxChunkChars);
          if (chunks.length >= maxChunks) break;
        }
      }
    }
    if (chunks.length >= maxChunks) break;
  }

  if (current && chunks.length < maxChunks) {
    pushChunk(current);
  }

  return chunks.length ? chunks : [clean.slice(0, maxChunkChars)];
}

export class JobCancelledError extends Error {
  constructor() {
    super('تم إيقاف إنشاء الدرس بناءً على طلب المتعلّم.');
    this.name = 'JobCancelledError';
  }
}

function classifyProviderFailureReason(err: unknown): GeminiErrorReason {
  if (err instanceof AllProvidersUnavailableError) {
    if (err.reason === 'unconfigured') return 'api_key_missing';
    if (err.reason === 'quota_exceeded') return 'quota_exceeded';
    if (err.reason === 'timeout') return 'timeout';
    return 'model_error';
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('429') || msg.includes('quota') || msg.includes('rate limit')) {
    return 'quota_exceeded';
  }
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('aborted')) {
    return 'timeout';
  }
  return 'model_error';
}

function buildHonestFallbackNoteAr(err: unknown, reason: GeminiErrorReason): string {
  if (err instanceof AllProvidersUnavailableError && err.attempts.length > 0) {
    const quotaHit = err.attempts.some((a) => a.reason === 'quota_exceeded');
    const summary = err.attempts.map((a) => `${a.name}: ${a.reason}`).join(' | ');
    if (quotaHit) {
      return `وضع المحلّل اللغوي المدمج (نفاد حصة مزودي السحابة — ${summary}): بُني هذا الدرس حتمياً انطلاقاً من النص الحقيقي للمصدر فقط.`;
    }
    return `وضع المحلّل اللغوي المدمج (${summary}): تعذر الوصول إلى مزودي الذكاء الاصطناعي حالياً، وبُني هذا الدرس انطلاقاً من النص الحقيقي للمصدر فقط.`;
  }
  switch (reason) {
    case 'api_key_missing':
      return 'وضع عدم الاتصال (محلّل لغوي مدمج): لا يوجد مزود ذكاء اصطناعي مهيأ على الخادم؛ هذا الدرس مولّد حتمياً من النص الحقيقي للمصدر.';
    case 'quota_exceeded':
      return 'وضع عدم الاتصال المؤقت (HTTP 429 — نفاد الحصة): تم تجاوز حصة الطلبات في مزودي السحابة؛ بُني هذا الدرس بالمحلّل اللغوي المدمج من النص الحقيقي للمصدر.';
    case 'timeout':
      return 'وضع عدم الاتصال المؤقت: انتهت مهلة الاتصال بمزود الذكاء الاصطناعي؛ بُني هذا الدرس بالمحلّل اللغوي المدمج من النص الحقيقي للمصدر.';
    default:
      return 'وضع عدم الاتصال المؤقت: تعذر إكمال التحليل السحابي في هذه المحاولة؛ بُني هذا الدرس بالمحلّل اللغوي المدمج من النص الحقيقي للمصدر.';
  }
}

interface Stage1Understanding {
  topicAr: string;
  topicEn: string;
  sourceCefrLevel: CEFRLevel;
  summaryDe: string;
  summaryAr: string;
  learningObjectivesAr: string[];
  personalizationNoteAr: string;
  keyClaims: string[];
  estimatedMinutes: number;
}

interface Stage23Linguistic {
  importantVocabulary: LessonVocabularyItem[];
  grammarInContext: LessonGrammarPoint[];
  importantExpressions: Array<{
    expressionDe: string;
    register: 'formal' | 'informal' | 'idiomatic' | 'collocation';
    meaningAr: string;
    usageNoteAr: string;
    exampleDe: string;
    exampleAr?: string;
    origin?: 'source' | 'ai_supplementary';
    sourceRef?: string;
  }>;
  sentenceAnalysisBank: Array<{
    sentenceDe: string;
    translationAr: string;
    grammarNoteAr: string;
    verbIdentified: string;
    caseAnalysisAr: string;
    wordOrderNoteAr: string;
    sourceRef?: string;
    wordByWord: Array<{ token: string; lemma: string; role: string; meaningAr: string }>;
  }>;
}

interface Stage45Assessment {
  readingComprehension: LessonComprehensionQuestion[];
  listeningComprehension: {
    transcriptExcerptDe: string;
    noteAr: string;
    questions: LessonComprehensionQuestion[];
  };
  writingPractice: {
    promptDe: string;
    promptAr: string;
    targetWords: string[];
    minWords: number;
    modelExampleDe: string;
  };
  finalQuiz: LessonQuizQuestion[];
}

interface StageMeta {
  providerId: StructuredJsonResponse['providerId'];
  providerName: string;
  model: string;
  isGemini: boolean;
  failoverTriggered: boolean;
  failoverNotes: string[];
}

async function runStage1Understanding(params: {
  input: LearningContentInput;
  cleanTitle: string;
  effectiveText: string;
  extractionReport: ExtractionReport;
  signal?: AbortSignal;
}): Promise<{ data: Stage1Understanding; meta: StageMeta }> {
  const { input, cleanTitle, effectiveText, extractionReport, signal } = params;
  const chunks = chunkSourceText(effectiveText, 4800, 4);
  let rollingContext = '';
  const allNotes: string[] = [];
  let failoverTriggered = false;

  const rollingSchema: Schema = {
    type: Type.OBJECT,
    properties: {
      rollingSummaryDe: { type: Type.STRING },
      keyFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['rollingSummaryDe', 'keyFacts'],
  };

  if (chunks.length > 1) {
    for (let i = 0; i < chunks.length - 1; i++) {
      if (signal?.aborted) throw new JobCancelledError();
      ENGINE_TELEMETRY.aiRequestsCount += 1;
      const resp = await generateStructuredJson<{ rollingSummaryDe?: string; keyFacts?: string[] }>({
        prompt: `Summarize the German key facts and entities from segment ${i + 1}/${chunks.length} concisely so the next segment preserves context.
Title: ${cleanTitle}
Prior summary: ${rollingContext || '(start)'}
Segment ${i + 1}:
${chunks[i]}`,
        geminiSchema: rollingSchema,
        jsonSchemaHint: '{"rollingSummaryDe":"string","keyFacts":["string"]}',
        timeoutMs: 22000,
        signal,
      });
      if (resp.failoverTriggered) failoverTriggered = true;
      allNotes.push(...resp.failoverNotes);
      rollingContext = [rollingContext, resp.data.rollingSummaryDe, ...(resp.data.keyFacts || [])]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 1800);
    }
  }

  const finalChunk = chunks[chunks.length - 1];
  const learnerLevel = input.targetCefr || 'B1';
  const weaknessList = (input.learnerWeaknesses || []).slice(0, 5).join(', ') || 'none recorded';

  const stage1Schema: Schema = {
    type: Type.OBJECT,
    properties: {
      topicAr: { type: Type.STRING },
      topicEn: { type: Type.STRING },
      sourceCefrLevel: { type: Type.STRING },
      summaryDe: { type: Type.STRING },
      summaryAr: { type: Type.STRING },
      learningObjectivesAr: { type: Type.ARRAY, items: { type: Type.STRING } },
      personalizationNoteAr: { type: Type.STRING },
      keyClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
      estimatedMinutes: { type: Type.INTEGER },
    },
    required: [
      'topicAr',
      'topicEn',
      'sourceCefrLevel',
      'summaryDe',
      'summaryAr',
      'learningObjectivesAr',
      'personalizationNoteAr',
      'keyClaims',
      'estimatedMinutes',
    ],
  };

  ENGINE_TELEMETRY.aiRequestsCount += 1;
  const resp = await generateStructuredJson<Record<string, any>>({
    prompt: `You are DeutschFlow Stage 1 (Source Understanding & Personalization).
Analyze ONLY the real German source content below. Never invent facts not in the source.
Keep the primary focus on German learning; make Arabic summaries concise (~180-260 chars, max 2 crisp sentences).
${difficultyInstruction(input.difficulty, learnerLevel)}

SOURCE INFO:
- Content Type: ${input.contentType}
- Source Name: ${input.sourceName}
- Extraction Status: ${extractionReport.status} (${extractionReport.coveragePct}% coverage)
- Title: ${cleanTitle}
- Learner Target CEFR: ${learnerLevel}
- Learner Weaknesses: ${weaknessList}
${rollingContext ? `- Prior Chunks Context: ${rollingContext}` : ''}
- Source Text:
${finalChunk || cleanTitle}

Return JSON with:
- topicAr, topicEn
- sourceCefrLevel (A1..C2 estimate of the authentic source)
- summaryDe (faithful German summary adapted to requested difficulty)
- summaryAr (concise Arabic summary grounded strictly in the source)
- learningObjectivesAr (3 crisp Arabic learning goals)
- personalizationNoteAr (1 concise Arabic sentence explaining adaptation to ${learnerLevel} and weaknesses: ${weaknessList})
- keyClaims (3-5 key facts/claims directly from the source)
- estimatedMinutes (integer 5..25)`,
    geminiSchema: stage1Schema,
    jsonSchemaHint:
      '{"topicAr":"string","topicEn":"string","sourceCefrLevel":"B1","summaryDe":"string","summaryAr":"string","learningObjectivesAr":["string"],"personalizationNoteAr":"string","keyClaims":["string"],"estimatedMinutes":12}',
    timeoutMs: 28000,
    signal,
  });

  const parsed = resp.data || {};
  return {
    data: {
      topicAr: String(parsed.topicAr || 'الإعلام والأخبار الألمانية'),
      topicEn: String(parsed.topicEn || 'German Media'),
      sourceCefrLevel: normalizeCefr(parsed.sourceCefrLevel, learnerLevel),
      summaryDe: String(parsed.summaryDe || effectiveText.slice(0, 600) || cleanTitle),
      summaryAr: String(parsed.summaryAr || ''),
      learningObjectivesAr: Array.isArray(parsed.learningObjectivesAr)
        ? parsed.learningObjectivesAr.map(String).slice(0, 4)
        : [],
      personalizationNoteAr: String(parsed.personalizationNoteAr || ''),
      keyClaims: Array.isArray(parsed.keyClaims) ? parsed.keyClaims.map(String).slice(0, 6) : [],
      estimatedMinutes: Math.max(5, Math.min(25, Number(parsed.estimatedMinutes || 12))),
    },
    meta: {
      providerId: resp.providerId,
      providerName: resp.providerName,
      model: resp.model,
      isGemini: resp.isGemini,
      failoverTriggered: failoverTriggered || resp.failoverTriggered,
      failoverNotes: [...allNotes, ...resp.failoverNotes],
    },
  };
}

async function runStage23Linguistic(params: {
  input: LearningContentInput;
  cleanTitle: string;
  effectiveText: string;
  stage1: Stage1Understanding;
  signal?: AbortSignal;
}): Promise<{ data: Stage23Linguistic; meta: StageMeta }> {
  const { input, cleanTitle, effectiveText, stage1, signal } = params;
  const learnerLevel = input.targetCefr || stage1.sourceCefrLevel;
  const savedSet = (input.learnerSavedWords || []).slice(0, 12).join(', ');
  const textSlice = effectiveText.slice(0, 9500);

  const stage23Schema: Schema = {
    type: Type.OBJECT,
    properties: {
      importantVocabulary: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            word: { type: Type.STRING },
            lemma: { type: Type.STRING },
            article: { type: Type.STRING },
            plural: { type: Type.STRING },
            wordCategory: { type: Type.STRING },
            meaningAr: { type: Type.STRING },
            meaningEn: { type: Type.STRING },
            phoneticHint: { type: Type.STRING },
            exampleDe: { type: Type.STRING },
            exampleAr: { type: Type.STRING },
            exampleOrigin: { type: Type.STRING },
            sourceRef: { type: Type.STRING },
            cefrLevel: { type: Type.STRING },
            contextualMeaningAr: { type: Type.STRING },
            verbForms: {
              type: Type.OBJECT,
              properties: {
                infinitive: { type: Type.STRING },
                presentConjugation: { type: Type.STRING },
                pastParticiple: { type: Type.STRING },
                auxiliaryVerb: { type: Type.STRING },
              },
            },
          },
          required: ['word', 'wordCategory', 'meaningAr', 'exampleDe', 'exampleAr', 'cefrLevel', 'contextualMeaningAr'],
        },
      },
      grammarInContext: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            titleDe: { type: Type.STRING },
            titleAr: { type: Type.STRING },
            explanationAr: { type: Type.STRING },
            structureFormula: { type: Type.STRING },
            reasonUsedAr: { type: Type.STRING },
            examples: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  de: { type: Type.STRING },
                  ar: { type: Type.STRING },
                  origin: { type: Type.STRING },
                  sourceRef: { type: Type.STRING },
                },
                required: ['de', 'ar'],
              },
            },
            practiceQuestion: {
              type: Type.OBJECT,
              properties: {
                prompt: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctIndex: { type: Type.INTEGER },
                explanationAr: { type: Type.STRING },
              },
              required: ['prompt', 'options', 'correctIndex', 'explanationAr'],
            },
          },
          required: [
            'titleDe',
            'titleAr',
            'explanationAr',
            'structureFormula',
            'reasonUsedAr',
            'examples',
            'practiceQuestion',
          ],
        },
      },
      importantExpressions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            expressionDe: { type: Type.STRING },
            register: { type: Type.STRING },
            meaningAr: { type: Type.STRING },
            usageNoteAr: { type: Type.STRING },
            exampleDe: { type: Type.STRING },
            exampleAr: { type: Type.STRING },
            origin: { type: Type.STRING },
            sourceRef: { type: Type.STRING },
          },
          required: ['expressionDe', 'register', 'meaningAr', 'usageNoteAr', 'exampleDe'],
        },
      },
      sentenceAnalysisBank: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sentenceDe: { type: Type.STRING },
            translationAr: { type: Type.STRING },
            grammarNoteAr: { type: Type.STRING },
            verbIdentified: { type: Type.STRING },
            caseAnalysisAr: { type: Type.STRING },
            wordOrderNoteAr: { type: Type.STRING },
            sourceRef: { type: Type.STRING },
            wordByWord: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  token: { type: Type.STRING },
                  lemma: { type: Type.STRING },
                  role: { type: Type.STRING },
                  meaningAr: { type: Type.STRING },
                },
                required: ['token', 'lemma', 'role', 'meaningAr'],
              },
            },
          },
          required: [
            'sentenceDe',
            'translationAr',
            'grammarNoteAr',
            'verbIdentified',
            'caseAnalysisAr',
            'wordOrderNoteAr',
            'wordByWord',
          ],
        },
      },
    },
    required: ['importantVocabulary', 'grammarInContext', 'importantExpressions', 'sentenceAnalysisBank'],
  };

  ENGINE_TELEMETRY.aiRequestsCount += 1;
  const resp = await generateStructuredJson<Record<string, any>>({
    prompt: `You are DeutschFlow Stage 2 & 3 (Linguistic Analysis & Arabic Pedagogical Interpretation).
Extract authentic German vocabulary, contextual grammar, natural expressions, and sentence breakdowns STRICTLY from this source.

RULES:
- German nouns MUST keep standard German capitalization (capital first letter) and include article (der/die/das/die (Pl.)) + plural when applicable.
- For verbs include verbForms (infinitive, presentConjugation, pastParticiple, auxiliaryVerb).
- Do NOT include English loan-noise tokens unless essential technical terms, and NEVER echo German words untranslated in Arabic fields.
- Keep Arabic explanations concise and focused so German text stays prominent.
- For grammarInContext, tag every example with origin="source" (verbatim/near-verbatim from source) or "ai_supplementary" (extra practice sentence). Never pretend supplementary sentences came from the source.
- Include sourceRef such as "P1", "P2", or "Title" where possible.
- Learner CEFR: ${learnerLevel}. ${difficultyInstruction(input.difficulty, learnerLevel)}
${savedSet ? `- Learner already saved: ${savedSet} (prioritize fresh, high-value words from the source).` : ''}

TITLE: ${cleanTitle}
KEY CLAIMS: ${stage1.keyClaims.join(' | ')}
SOURCE TEXT:
${textSlice || cleanTitle}`,
    geminiSchema: stage23Schema,
    jsonSchemaHint:
      '{"importantVocabulary":[{"word":"string","lemma":"string","article":"der|die|das","plural":"string","wordCategory":"noun|verb|adjective|expression|other","meaningAr":"string","exampleDe":"string","exampleAr":"string","cefrLevel":"B1","contextualMeaningAr":"string"}],"grammarInContext":[{"titleDe":"string","titleAr":"string","explanationAr":"string","structureFormula":"string","reasonUsedAr":"string","examples":[{"de":"string","ar":"string","origin":"source"}],"practiceQuestion":{"prompt":"string","options":["a","b","c","d"],"correctIndex":0,"explanationAr":"string"}}],"importantExpressions":[{"expressionDe":"string","register":"collocation|formal|informal|idiomatic","meaningAr":"string","usageNoteAr":"string","exampleDe":"string","exampleAr":"string"}],"sentenceAnalysisBank":[{"sentenceDe":"string","translationAr":"string","grammarNoteAr":"string","verbIdentified":"string","caseAnalysisAr":"string","wordOrderNoteAr":"string","wordByWord":[{"token":"string","lemma":"string","role":"string","meaningAr":"string"}]}]}',
    timeoutMs: 32000,
    signal,
  });

  const parsed = resp.data || {};
  const cefrFallback = stage1.sourceCefrLevel;

  const importantVocabulary: LessonVocabularyItem[] = Array.isArray(parsed.importantVocabulary)
    ? parsed.importantVocabulary
        .slice(0, 10)
        .map((v: any) => {
          const cat = normalizeWordCategory(v.wordCategory);
          const article = v.article ? String(v.article).trim() : undefined;
          const rawWord = String(v.word || '').trim();
          const formattedWord = formatGermanNounCasing(rawWord, cat, article);
          return {
            word: formattedWord,
            lemma: formatGermanNounCasing(String(v.lemma || formattedWord).trim(), cat, article),
            article: article || undefined,
            plural: v.plural ? String(v.plural).trim() : undefined,
            wordCategory: cat,
            meaningAr: String(v.meaningAr || '').trim(),
            meaningEn: v.meaningEn ? String(v.meaningEn).trim() : undefined,
            phoneticHint: v.phoneticHint ? String(v.phoneticHint).trim() : undefined,
            exampleDe: String(v.exampleDe || '').trim(),
            exampleAr: String(v.exampleAr || '').trim(),
            exampleOrigin: v.exampleOrigin === 'ai_supplementary' ? 'ai_supplementary' : 'source',
            sourceRef: v.sourceRef ? String(v.sourceRef).trim() : undefined,
            cefrLevel: normalizeCefr(v.cefrLevel, cefrFallback),
            contextualMeaningAr: String(v.contextualMeaningAr || v.meaningAr || '').trim(),
            verbForms:
              cat === 'verb' && v.verbForms && typeof v.verbForms === 'object'
                ? {
                    infinitive: v.verbForms.infinitive ? String(v.verbForms.infinitive) : undefined,
                    presentConjugation: v.verbForms.presentConjugation
                      ? String(v.verbForms.presentConjugation)
                      : undefined,
                    pastParticiple: v.verbForms.pastParticiple ? String(v.verbForms.pastParticiple) : undefined,
                    auxiliaryVerb: v.verbForms.auxiliaryVerb ? String(v.verbForms.auxiliaryVerb) : undefined,
                  }
                : undefined,
          } as LessonVocabularyItem;
        })
        .filter((v) => v.word && v.meaningAr && v.meaningAr.toLowerCase() !== v.word.toLowerCase())
    : [];

  const grammarInContext: LessonGrammarPoint[] = Array.isArray(parsed.grammarInContext)
    ? parsed.grammarInContext.slice(0, 4).map((g: any) => ({
        titleDe: String(g.titleDe || ''),
        titleAr: String(g.titleAr || ''),
        explanationAr: String(g.explanationAr || ''),
        structureFormula: String(g.structureFormula || ''),
        reasonUsedAr: String(g.reasonUsedAr || ''),
        examples: Array.isArray(g.examples)
          ? g.examples.slice(0, 3).map((ex: any) => ({
              de: String(ex.de || ''),
              ar: String(ex.ar || ''),
              origin: ex.origin === 'ai_supplementary' ? 'ai_supplementary' : 'source',
              sourceRef: ex.sourceRef ? String(ex.sourceRef) : undefined,
            }))
          : [],
        practiceQuestion: {
          prompt: String(g.practiceQuestion?.prompt || ''),
          options: Array.isArray(g.practiceQuestion?.options) ? g.practiceQuestion.options.map(String).slice(0, 4) : [],
          correctIndex: Math.max(
            0,
            Math.min(
              Math.max(0, (g.practiceQuestion?.options?.length || 1) - 1),
              Number(g.practiceQuestion?.correctIndex || 0)
            )
          ),
          explanationAr: String(g.practiceQuestion?.explanationAr || ''),
        },
      }))
    : [];

  const importantExpressions = Array.isArray(parsed.importantExpressions)
    ? parsed.importantExpressions.slice(0, 5).map((e: any) => ({
        expressionDe: String(e.expressionDe || '').trim(),
        register:
          e.register === 'formal' ||
          e.register === 'informal' ||
          e.register === 'idiomatic' ||
          e.register === 'collocation'
            ? e.register
            : ('collocation' as const),
        meaningAr: String(e.meaningAr || '').trim(),
        usageNoteAr: String(e.usageNoteAr || '').trim(),
        exampleDe: String(e.exampleDe || '').trim(),
        exampleAr: e.exampleAr ? String(e.exampleAr).trim() : undefined,
        origin: e.origin === 'ai_supplementary' ? ('ai_supplementary' as const) : ('source' as const),
        sourceRef: e.sourceRef ? String(e.sourceRef) : undefined,
      }))
    : [];

  const sentenceAnalysisBank = Array.isArray(parsed.sentenceAnalysisBank)
    ? parsed.sentenceAnalysisBank.slice(0, 6).map((s: any) => ({
        sentenceDe: String(s.sentenceDe || '').trim(),
        translationAr: String(s.translationAr || '').trim(),
        grammarNoteAr: String(s.grammarNoteAr || '').trim(),
        verbIdentified: String(s.verbIdentified || '').trim(),
        caseAnalysisAr: String(s.caseAnalysisAr || '').trim(),
        wordOrderNoteAr: String(s.wordOrderNoteAr || '').trim(),
        sourceRef: s.sourceRef ? String(s.sourceRef) : undefined,
        wordByWord: Array.isArray(s.wordByWord)
          ? s.wordByWord.slice(0, 18).map((w: any) => ({
              token: String(w.token || ''),
              lemma: String(w.lemma || ''),
              role: String(w.role || ''),
              meaningAr: String(w.meaningAr || ''),
            }))
          : [],
      }))
    : [];

  return {
    data: {
      importantVocabulary,
      grammarInContext,
      importantExpressions,
      sentenceAnalysisBank,
    },
    meta: {
      providerId: resp.providerId,
      providerName: resp.providerName,
      model: resp.model,
      isGemini: resp.isGemini,
      failoverTriggered: resp.failoverTriggered,
      failoverNotes: resp.failoverNotes,
    },
  };
}

async function runStage45Assessment(params: {
  input: LearningContentInput;
  cleanTitle: string;
  effectiveText: string;
  stage1: Stage1Understanding;
  stage23: Stage23Linguistic;
  signal?: AbortSignal;
}): Promise<{ data: Stage45Assessment; meta: StageMeta }> {
  const { input, cleanTitle, effectiveText, stage1, stage23, signal } = params;
  const vocabList = stage23.importantVocabulary.map((v) => v.word).slice(0, 8);
  const weaknessList = (input.learnerWeaknesses || []).slice(0, 5).join(', ') || 'general balance';

  const stage45Schema: Schema = {
    type: Type.OBJECT,
    properties: {
      readingComprehension: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            type: { type: Type.STRING },
            focus: { type: Type.STRING },
            questionDe: { type: Type.STRING },
            questionAr: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctAnswer: { type: Type.STRING },
            explanationAr: { type: Type.STRING },
            sourceRef: { type: Type.STRING },
          },
          required: ['id', 'type', 'questionDe', 'questionAr', 'correctAnswer', 'explanationAr'],
        },
      },
      listeningComprehension: {
        type: Type.OBJECT,
        properties: {
          transcriptExcerptDe: { type: Type.STRING },
          noteAr: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                type: { type: Type.STRING },
                questionDe: { type: Type.STRING },
                questionAr: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctAnswer: { type: Type.STRING },
                explanationAr: { type: Type.STRING },
              },
              required: ['id', 'type', 'questionDe', 'questionAr', 'correctAnswer', 'explanationAr'],
            },
          },
        },
        required: ['transcriptExcerptDe', 'noteAr', 'questions'],
      },
      writingPractice: {
        type: Type.OBJECT,
        properties: {
          promptDe: { type: Type.STRING },
          promptAr: { type: Type.STRING },
          targetWords: { type: Type.ARRAY, items: { type: Type.STRING } },
          minWords: { type: Type.INTEGER },
          modelExampleDe: { type: Type.STRING },
        },
        required: ['promptDe', 'promptAr', 'targetWords', 'minWords', 'modelExampleDe'],
      },
      finalQuiz: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            skill: { type: Type.STRING },
            questionType: { type: Type.STRING },
            difficultyTier: { type: Type.STRING },
            promptDe: { type: Type.STRING },
            promptAr: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctIndex: { type: Type.INTEGER },
            correctText: { type: Type.STRING },
            orderedTokens: { type: Type.ARRAY, items: { type: Type.STRING } },
            hintAr: { type: Type.STRING },
            sourceRef: { type: Type.STRING },
            weaknessTag: { type: Type.STRING },
            explanationAr: { type: Type.STRING },
          },
          required: [
            'id',
            'skill',
            'questionType',
            'difficultyTier',
            'promptDe',
            'promptAr',
            'options',
            'correctIndex',
            'explanationAr',
          ],
        },
      },
    },
    required: ['readingComprehension', 'listeningComprehension', 'writingPractice', 'finalQuiz'],
  };

  ENGINE_TELEMETRY.aiRequestsCount += 1;
  const resp = await generateStructuredJson<Record<string, any>>({
    prompt: `You are DeutschFlow Stage 4 & 5 (Educational Transformation, Reading/Listening Drills, Writing Prompt, and Multi-Format Adaptive Assessment).
Build assessment modules strictly grounded in the German source content and extracted linguistic items. Keep Arabic explanations concise.

TARGET WEAKNESSES TO REINFORCE: ${weaknessList}
TARGET VOCABULARY: ${vocabList.join(', ')}
KEY CLAIMS: ${stage1.keyClaims.join(' | ')}
TITLE: ${cleanTitle}
SOURCE EXCERPT:
${effectiveText.slice(0, 6500)}

Produce:
1. readingComprehension: 4 questions mixing "mcq", "true_false", and 1 "short_answer" (with focus in ["main_idea","detail","argument","cause_effect","speaker_opinion"], options for mcq/true_false, correctAnswer exact string, sourceRef).
2. listeningComprehension: transcriptExcerptDe (verbatim excerpt from source text, max 420 chars, NEVER fabricated), noteAr, and 2 listening questions.
3. writingPractice: promptDe, promptAr, targetWords (3-5 from TARGET VOCABULARY), minWords (25..55), modelExampleDe.
4. finalQuiz: 6 to 7 diverse questions using questionType across:
   - "mcq" (4 options, correctIndex 0..3)
   - "true_false" (options ["Richtig","Falsch"], correctIndex 0|1)
   - "cloze" (sentence with "_____" blank + 4 options + correctIndex)
   - "translate_de_ar" (4 Arabic options + correctIndex)
   - "translate_ar_de" (4 German options + correctIndex)
   - "sentence_order" (include orderedTokens array of 5-7 German tokens from a clear German sentence, options=[], correctIndex=0)
   - "grammar_correction" (4 options where 1 is grammatically correct + correctIndex)
   Tag every question with difficultyTier ("foundation" | "core" | "challenge"), skill ("vocabulary"|"grammar"|"comprehension"|"expressions"|"translation"|"syntax"), concise hintAr, and weaknessTag.`,
    geminiSchema: stage45Schema,
    jsonSchemaHint:
      '{"readingComprehension":[{"id":"rc_1","type":"mcq","focus":"main_idea","questionDe":"string","questionAr":"string","options":["a","b","c","d"],"correctAnswer":"a","explanationAr":"string"}],"listeningComprehension":{"transcriptExcerptDe":"string","noteAr":"string","questions":[{"id":"lc_1","type":"true_false","questionDe":"string","questionAr":"string","options":["Richtig","Falsch"],"correctAnswer":"Richtig","explanationAr":"string"}]},"writingPractice":{"promptDe":"string","promptAr":"string","targetWords":["string"],"minWords":25,"modelExampleDe":"string"},"finalQuiz":[{"id":"fq_1","skill":"vocabulary","questionType":"mcq","difficultyTier":"foundation","promptDe":"string","promptAr":"string","options":["a","b","c","d"],"correctIndex":0,"hintAr":"string","explanationAr":"string"}]}',
    timeoutMs: 30000,
    signal,
  });

  const parsed = resp.data || {};

  const mapComp = (arr: unknown, prefix: string): LessonComprehensionQuestion[] =>
    Array.isArray(arr)
      ? arr.slice(0, 5).map((q: any, idx: number) => ({
          id: String(q.id || `${prefix}_${idx}`),
          type: q.type === 'true_false' ? 'true_false' : q.type === 'short_answer' ? 'short_answer' : 'mcq',
          focus:
            q.focus === 'main_idea' ||
            q.focus === 'detail' ||
            q.focus === 'argument' ||
            q.focus === 'cause_effect' ||
            q.focus === 'speaker_opinion' ||
            q.focus === 'paragraph_relation'
              ? q.focus
              : undefined,
          questionDe: String(q.questionDe || ''),
          questionAr: String(q.questionAr || ''),
          options: Array.isArray(q.options) ? q.options.map(String) : undefined,
          correctAnswer: String(q.correctAnswer || ''),
          explanationAr: String(q.explanationAr || ''),
          sourceRef: q.sourceRef ? String(q.sourceRef) : undefined,
        }))
      : [];

  const finalQuiz: LessonQuizQuestion[] = Array.isArray(parsed.finalQuiz)
    ? parsed.finalQuiz.slice(0, 8).map((q: any, idx: number) => {
        const qType = normalizeQuizType(q.questionType);
        const options = Array.isArray(q.options) ? q.options.map(String) : [];
        const orderedTokens = Array.isArray(q.orderedTokens)
          ? q.orderedTokens.map(String).filter(Boolean)
          : undefined;
        const maxIdx = Math.max(0, options.length - 1);
        const difficultyTier =
          q.difficultyTier === 'foundation' || q.difficultyTier === 'challenge'
            ? q.difficultyTier
            : ('core' as const);
        return {
          id: String(q.id || `fq_${idx}`),
          skill:
            q.skill === 'grammar' ||
            q.skill === 'comprehension' ||
            q.skill === 'expressions' ||
            q.skill === 'listening' ||
            q.skill === 'translation' ||
            q.skill === 'syntax'
              ? q.skill
              : 'vocabulary',
          questionType: qType,
          difficultyTier,
          promptDe: String(q.promptDe || ''),
          promptAr: String(q.promptAr || ''),
          options,
          correctIndex: Math.max(0, Math.min(maxIdx, Number(q.correctIndex || 0))),
          correctText:
            q.correctText
              ? String(q.correctText)
              : orderedTokens && orderedTokens.length > 0
              ? orderedTokens.join(' ')
              : options[Number(q.correctIndex || 0)] || undefined,
          orderedTokens,
          scrambledTokens: orderedTokens ? deterministicScramble(orderedTokens) : undefined,
          hintAr: q.hintAr ? String(q.hintAr) : undefined,
          sourceRef: q.sourceRef ? String(q.sourceRef) : undefined,
          weaknessTag: q.weaknessTag ? String(q.weaknessTag) : undefined,
          explanationAr: String(q.explanationAr || ''),
        };
      })
    : [];

  return {
    data: {
      readingComprehension: mapComp(parsed.readingComprehension, 'rc'),
      listeningComprehension: {
        transcriptExcerptDe: String(
          parsed.listeningComprehension?.transcriptExcerptDe || effectiveText.slice(0, 420) || cleanTitle
        ),
        noteAr: String(parsed.listeningComprehension?.noteAr || ''),
        questions: mapComp(parsed.listeningComprehension?.questions, 'lc').slice(0, 3),
      },
      writingPractice: {
        promptDe: String(parsed.writingPractice?.promptDe || `Schreiben Sie 3–4 Sätze über „${cleanTitle}“.`),
        promptAr: String(
          parsed.writingPractice?.promptAr ||
            'اكتب 3 إلى 4 جمل بالألمانية تلخص رأيك في هذا المحتوى باستخدام الكلمات المقترحة.'
        ),
        targetWords: Array.isArray(parsed.writingPractice?.targetWords)
          ? parsed.writingPractice.targetWords.map(String).slice(0, 6)
          : vocabList.slice(0, 4),
        minWords: Math.max(15, Math.min(75, Number(parsed.writingPractice?.minWords || 25))),
        modelExampleDe: String(parsed.writingPractice?.modelExampleDe || ''),
      },
      finalQuiz,
    },
    meta: {
      providerId: resp.providerId,
      providerName: resp.providerName,
      model: resp.model,
      isGemini: resp.isGemini,
      failoverTriggered: resp.failoverTriggered,
      failoverNotes: resp.failoverNotes,
    },
  };
}

function attachSegmentTimestampsToSentences(
  sentenceBank: Stage23Linguistic['sentenceAnalysisBank'],
  segments?: TranscriptSegment[]
): Stage23Linguistic['sentenceAnalysisBank'] {
  if (!segments?.length) return sentenceBank;
  return sentenceBank.map((item) => {
    const snippet = item.sentenceDe.slice(0, 32).toLowerCase();
    const match = segments.find((seg) => seg.textDe.toLowerCase().includes(snippet));
    return match ? { ...item, tSec: match.tSec, sourceRef: item.sourceRef || match.paragraphRef } : item;
  });
}

export interface GenerateLessonOptions {
  onProgress?: (stage: LearningJobStage, pct: number, extractionStatus?: ExtractionStatus) => void;
  signal?: AbortSignal;
}

export async function generateLearningLesson(
  input: LearningContentInput,
  rateKey: string,
  options?: GenerateLessonOptions
): Promise<{ ok: true; lesson: LearningLesson } | { ok: false; status: number; error: string }> {
  const cleanTitle = (input.title || '').trim().slice(0, 260);
  const cleanText = (input.text || '').trim().slice(0, 8000);
  const combinedText = `${cleanTitle}\n${cleanText}`.trim();

  if (combinedText.length < 20 || !/[a-zA-ZäöüÄÖÜß]{3,}/.test(combinedText)) {
    return {
      ok: false,
      status: 400,
      error:
        'لا يتوفر نص ألماني أو وصف كافٍ لهذا المحتوى لتحويله إلى درس متكامل (قد يفتقر الفيديو أو البودكاست إلى نص تفريغي أو وصف مفصّل).',
    };
  }

  const hash = makeContentHash(input);
  if (!input.forceRefresh) {
    const cached = LESSON_CACHE.get(hash);
    if (cached) {
      const bestActive = getBestActiveTextProvider();
      const shouldBypassStaleFallback =
        cached.aiStatus === 'offline_fallback' && bestActive?.healthStatus === 'verified';
      if (!shouldBypassStaleFallback) {
        ENGINE_TELEMETRY.aiCacheHitsCount += 1;
        options?.onProgress?.('completed', 100, cached.extractionReport?.status);
        return { ok: true, lesson: { ...cached, cached: true } };
      }
    }
  }

  if (!checkRateLimit(`lesson:${rateKey}`, 30)) {
    return {
      ok: false,
      status: 429,
      error: 'تم بلوغ الحد المؤقت لإنشاء الدروس الذكية. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.',
    };
  }

  // Stage 0: Authentic Extraction & Multi-Provider Audio Transcription
  options?.onProgress?.(input.contentType === 'podcast' ? 'transcribing' : 'extracting', 14);
  const extracted = await extractAuthenticContent({
    sourceId: input.sourceId,
    contentType: input.contentType,
    title: cleanTitle,
    currentText: cleanText,
    sourceUrl: input.sourceUrl,
    videoId: input.videoId,
    audioUrl: input.audioUrl,
    sourceName: input.sourceName,
  });

  if (options?.signal?.aborted) throw new JobCancelledError();

  const effectiveText = (extracted.textDe || cleanText || cleanTitle).slice(0, 24000);
  const report = extracted.report;
  const coverage: LearningLesson['coverage'] =
    report.status === 'COMPLETE' ? 'full' : report.status === 'PARTIAL' ? 'partial' : 'unavailable';
  const coverageNoteAr = extracted.sourceKindAr;

  const isLimited = report.status !== 'COMPLETE';
  const sourceLimitationNoteAr = isLimited ? report.explanationAr : undefined;
  const sourceLimitationNoteEn = isLimited ? report.explanationEn : undefined;

  try {
    // Stage 1: Source Understanding & Personalization
    options?.onProgress?.('analyzing_language', 34, report.status);
    const s1 = await runStage1Understanding({
      input,
      cleanTitle,
      effectiveText,
      extractionReport: report,
      signal: options?.signal,
    });

    // Stage 2 & 3: Linguistic Analysis & Arabic Interpretation
    options?.onProgress?.('translating_arabic', 58, report.status);
    const s23 = await runStage23Linguistic({
      input,
      cleanTitle,
      effectiveText,
      stage1: s1.data,
      signal: options?.signal,
    });

    // Stage 4 & 5: Educational Transformation & Multi-Format Assessment
    options?.onProgress?.('generating_modules', 80, report.status);
    const s45 = await runStage45Assessment({
      input,
      cleanTitle,
      effectiveText,
      stage1: s1.data,
      stage23: s23.data,
      signal: options?.signal,
    });

    // Stage 6: Validation, Grounding & Pre-Delivery Quality Gate
    options?.onProgress?.('validating', 93, report.status);
    const candidateSentences = extractCandidateSentences(cleanTitle, effectiveText);
    const sentenceBank = attachSegmentTimestampsToSentences(
      s23.data.sentenceAnalysisBank.length > 0
        ? s23.data.sentenceAnalysisBank
        : candidateSentences.slice(0, 3).map((s) => ({
            sentenceDe: s,
            translationAr: '',
            grammarNoteAr: '',
            verbIdentified: '',
            caseAnalysisAr: '',
            wordOrderNoteAr: '',
            wordByWord: [],
          })),
      extracted.segments
    );

    const hasOriginalAudio = Boolean(input.audioUrl);
    const hasOriginalVideo = Boolean(input.videoId);
    const audioLabelAr = hasOriginalAudio
      ? `الصوت الأصلي متاح (${input.sourceName})`
      : hasOriginalVideo
      ? `الفيديو الأصلي متاح (${input.sourceName})`
      : 'متاح عبر النطق المساعد (Browser TTS de-DE)';

    const primaryMeta = s45.meta || s23.meta || s1.meta;
    const allFailoverNotes = Array.from(
      new Set([
        ...(extracted.failoverNotes || []),
        ...s1.meta.failoverNotes,
        ...s23.meta.failoverNotes,
        ...s45.meta.failoverNotes,
      ])
    );
    const failoverTriggered = Boolean(
      extracted.failoverTriggered ||
        s1.meta.failoverTriggered ||
        s23.meta.failoverTriggered ||
        s45.meta.failoverTriggered
    );

    const rawLesson: LearningLesson = {
      lessonId: `eng_${hash}`,
      sourceId: input.sourceId,
      contentType: input.contentType,
      difficulty: input.difficulty,
      provider: primaryMeta.isGemini ? 'gemini' : 'cloud_llm',
      aiStatus: primaryMeta.isGemini ? 'gemini_verified' : 'ai_verified',
      aiStatusNoteAr: failoverTriggered
        ? `تم توليد هذا الدرس بنجاح عبر المزود الاحتياطي ${primaryMeta.providerName} (${primaryMeta.model}) بعد تفعيل التحويل التلقائي.`
        : `تم بناء هذا الدرس وتخصيصه عبر ${primaryMeta.providerName} (${primaryMeta.model}) انطلاقاً من النص الحقيقي للمصدر.`,
      aiModelUsed: primaryMeta.model,
      providerUsed: primaryMeta.providerId,
      providerName: primaryMeta.providerName,
      failoverTriggered,
      failoverNotes: allFailoverNotes.length ? allFailoverNotes : undefined,
      stagesCompleted: [
        'extracting',
        'analyzing_language',
        'translating_arabic',
        'generating_modules',
        'validating',
        'finalizing',
      ],
      cached: false,
      createdAt: new Date().toISOString(),
      sourceLimitationNoteAr,
      sourceLimitationNoteEn,
      coverage,
      coverageNoteAr,
      extractionReport: report,
      transcriptSegments: extracted.segments.slice(0, 120),
      overview: {
        titleDe: cleanTitle,
        sourceName: input.sourceName,
        publisher: input.sourceName,
        sourceUrl: input.sourceUrl,
        topicAr: s1.data.topicAr,
        topicEn: s1.data.topicEn,
        cefrLevel: s1.data.sourceCefrLevel,
        sourceCefrLevel: s1.data.sourceCefrLevel,
        learnerTargetCefr: input.targetCefr || s1.data.sourceCefrLevel,
        summaryDe: s1.data.summaryDe,
        summaryAr: s1.data.summaryAr,
        learningObjectivesAr: s1.data.learningObjectivesAr,
        personalizationNoteAr: s1.data.personalizationNoteAr,
        estimatedMinutes: s1.data.estimatedMinutes,
        sourceDurationLabel: formatDurationLabel(report.durationSec),
        audioAvailable: Boolean(input.audioUrl || input.videoId || effectiveText.length >= 25),
        audioUrl: input.audioUrl,
        videoId: input.videoId,
      },
      importantVocabulary: s23.data.importantVocabulary,
      grammarInContext: s23.data.grammarInContext,
      importantExpressions: s23.data.importantExpressions,
      sentenceAnalysisBank: sentenceBank,
      readingComprehension: s45.data.readingComprehension,
      listeningComprehension: {
        available: Boolean(input.audioUrl || input.videoId || effectiveText.length > 30),
        hasOriginalAudio,
        hasOriginalVideo,
        audioLabelAr,
        transcriptExcerptDe: s45.data.listeningComprehension.transcriptExcerptDe,
        noteAr:
          s45.data.listeningComprehension.noteAr ||
          (hasOriginalAudio || hasOriginalVideo
            ? 'يمكنك تشغيل المصدر الأصلي أو النقر على أي مقطع في النص المفرغ للانتقال مباشرة إلى تلك اللحظة.'
            : 'يتاح الاستماع عبر نطق المتصفح الألماني الواضح (de-DE TTS).'),
        questions: s45.data.listeningComprehension.questions,
      },
      writingPractice: s45.data.writingPractice,
      finalQuiz: s45.data.finalQuiz,
    };

    const lesson = applyLessonQualityGate(rawLesson, effectiveText);

    if (LESSON_CACHE.size >= 120) {
      const oldestKey = LESSON_CACHE.keys().next().value;
      if (oldestKey) LESSON_CACHE.delete(oldestKey);
    }
    LESSON_CACHE.set(hash, lesson);
    ENGINE_TELEMETRY.totalLessonsGenerated += 1;
    options?.onProgress?.('finalizing', 98, report.status);

    return { ok: true, lesson };
  } catch (err) {
    if (err instanceof JobCancelledError || err instanceof ProviderCancelledError) {
      throw new JobCancelledError();
    }
    const reason = classifyProviderFailureReason(err);
    ENGINE_TELEMETRY.aiErrorsCount += 1;
    if (reason === 'quota_exceeded') ENGINE_TELEMETRY.quotaExceededCount += 1;
    ENGINE_TELEMETRY.lastErrorReason = reason;
    ENGINE_TELEMETRY.lastGeminiError = (err instanceof Error ? err.message : String(err)).slice(0, 320);
    console.error('[learningEngine] Multi-provider pipeline fell back to local engine:', ENGINE_TELEMETRY.lastGeminiError);

    options?.onProgress?.('validating', 90, report.status);
    const localLesson = await buildLocalLesson({ ...input, text: effectiveText }, hash, extracted.segments);
    if (localLesson) {
      const failoverNotes = Array.from(
        new Set([
          ...(extracted.failoverNotes || []),
          ...(err instanceof AllProvidersUnavailableError
            ? err.attempts.map((a) => `${a.name}: ${a.reason}`)
            : [ENGINE_TELEMETRY.lastGeminiError]),
        ])
      ).filter(Boolean);

      localLesson.provider = 'structured_fallback';
      localLesson.aiStatus = 'offline_fallback';
      localLesson.providerUsed = 'local_deterministic';
      localLesson.providerName = 'محلّل لغوي مدمج';
      localLesson.failoverTriggered = true;
      localLesson.failoverNotes = failoverNotes.length ? failoverNotes : undefined;
      localLesson.aiStatusNoteAr = buildHonestFallbackNoteAr(err, reason);
      localLesson.aiModelUsed = 'local_deterministic_v2';
      localLesson.stagesCompleted = ['extracting', 'local_analysis', 'validating', 'finalizing'];
      localLesson.coverage = coverage;
      localLesson.coverageNoteAr = coverageNoteAr;
      localLesson.sourceLimitationNoteAr = sourceLimitationNoteAr;
      localLesson.sourceLimitationNoteEn = sourceLimitationNoteEn;
      localLesson.extractionReport = report;
      if (report.durationSec) {
        localLesson.overview.sourceDurationLabel = formatDurationLabel(report.durationSec);
      }
      if (extracted.segments.length) {
        localLesson.transcriptSegments = extracted.segments.slice(0, 120);
      }

      const gatedLocal = applyLessonQualityGate(localLesson, effectiveText);

      if (LESSON_CACHE.size >= 120) {
        const oldestKey = LESSON_CACHE.keys().next().value;
        if (oldestKey) LESSON_CACHE.delete(oldestKey);
      }
      LESSON_CACHE.set(hash, gatedLocal);
      ENGINE_TELEMETRY.totalLessonsGenerated += 1;
      options?.onProgress?.('finalizing', 98, report.status);
      return { ok: true, lesson: gatedLocal };
    }

    return {
      ok: false,
      status: 503,
      error:
        'تعذر توليد الدرس التعليمي حالياً. يمكنك قراءة المحتوى والنقر على الكلمات للترجمة والحفظ في المعجم.',
    };
  }
}

export async function analyzeGermanSentence(
  sentenceDe: string,
  rateKey: string
): Promise<{ ok: true; analysis: SentenceAnalysisResult } | { ok: false; status: number; error: string }> {
  const clean = sentenceDe.trim().slice(0, 600);
  if (clean.length < 4) {
    return { ok: false, status: 400, error: 'يرجى اختيار جملة ألمانية صالحة للتحليل.' };
  }

  const cacheKey = crypto.createHash('sha256').update(clean.toLowerCase()).digest('hex').slice(0, 16);
  const hit = SENTENCE_CACHE.get(cacheKey);
  if (hit) return { ok: true, analysis: hit };

  if (!checkRateLimit(`sent:${rateKey}`, 45)) {
    return { ok: false, status: 429, error: 'تم تجاوز الحد المؤقت لتحليل الجمل.' };
  }

  try {
    const sentenceSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        translationAr: { type: Type.STRING },
        grammarStructureAr: { type: Type.STRING },
        verbIdentified: { type: Type.STRING },
        caseAnalysisAr: { type: Type.STRING },
        wordOrderNoteAr: { type: Type.STRING },
        wordByWord: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              token: { type: Type.STRING },
              lemma: { type: Type.STRING },
              role: { type: Type.STRING },
              meaningAr: { type: Type.STRING },
            },
            required: ['token', 'lemma', 'role', 'meaningAr'],
          },
        },
      },
      required: ['translationAr', 'grammarStructureAr', 'verbIdentified', 'caseAnalysisAr', 'wordOrderNoteAr', 'wordByWord'],
    };

    const resp = await generateStructuredJson<Omit<SentenceAnalysisResult, 'sentenceDe' | 'provider' | 'providerName'>>({
      prompt: `Analyze this German sentence pedagogically for an Arabic learner (concise Arabic notes):
"${clean}"
Provide: natural Arabic translation, grammar structure in Arabic, main verb(s) identified, German grammatical cases present (Nominativ/Akkusativ/Dativ/Genitiv), word order explanation (V2 / Nebensatz / Klammer), and wordByWord breakdown.`,
      geminiSchema: sentenceSchema,
      jsonSchemaHint:
        '{"translationAr":"string","grammarStructureAr":"string","verbIdentified":"string","caseAnalysisAr":"string","wordOrderNoteAr":"string","wordByWord":[{"token":"string","lemma":"string","role":"string","meaningAr":"string"}]}',
      timeoutMs: 14000,
    });

    const parsed = resp.data;
    const result: SentenceAnalysisResult = {
      sentenceDe: clean,
      translationAr: parsed.translationAr || '',
      grammarStructureAr: parsed.grammarStructureAr || '',
      verbIdentified: parsed.verbIdentified || '',
      caseAnalysisAr: parsed.caseAnalysisAr || '',
      wordOrderNoteAr: parsed.wordOrderNoteAr || '',
      wordByWord: Array.isArray(parsed.wordByWord) ? parsed.wordByWord : [],
      provider: resp.isGemini ? 'gemini' : 'cloud_llm',
      providerName: resp.providerName,
    };
    SENTENCE_CACHE.set(cacheKey, result);
    return { ok: true, analysis: result };
  } catch (err) {
    console.error('[learningEngine] Cloud sentence analysis fallback:', err instanceof Error ? err.message : err);
  }

  const tokens = clean
    .split(/\s+/)
    .map((t) => t.replace(/^[„"«(\[\s']+|[.,!?;:»"')\]…\s']+$/g, ''))
    .filter(Boolean)
    .slice(0, 18);
  const wordByWord = await Promise.all(
    tokens.map(async (tok) => {
      const looked = await lookupGermanDictionary({ text: tok, sentence: clean, target: 'ar' }).catch(() => null);
      return {
        token: tok,
        lemma: looked?.lemma || tok,
        role: looked?.partOfSpeech || 'كلمة',
        meaningAr: looked?.translation || '—',
      };
    })
  );

  const fallback: SentenceAnalysisResult = {
    sentenceDe: clean,
    translationAr: wordByWord.map((w) => (w.meaningAr !== '—' ? w.meaningAr : w.token)).join(' '),
    grammarStructureAr: 'تحليل معجمي كلمة بكلمة (وضع المحلّل المدمج).',
    verbIdentified: wordByWord.find((w) => w.role.toLowerCase().includes('verb'))?.token || '—',
    caseAnalysisAr: 'راجع الحالات الإعرابية لكل أداة واسم حسب السياق.',
    wordOrderNoteAr: 'ترتيب الكلمات محفوظ كما في الجملة الأصلية.',
    wordByWord,
    provider: 'heuristic',
    providerName: 'المعجم المدمج',
  };
  return { ok: true, analysis: fallback };
}

export async function evaluateWritingPractice(params: {
  promptDe: string;
  userText: string;
  targetWords: string[];
  cefrLevel: CEFRLevel;
  rateKey: string;
}): Promise<{ ok: true; evaluation: WritingEvaluationResult } | { ok: false; status: number; error: string }> {
  const userText = (params.userText || '').trim().slice(0, 2000);
  if (userText.length < 10) {
    return { ok: false, status: 400, error: 'يرجى كتابة إجابة ألمانية لا تقل عن جملة كاملة قبل التقييم.' };
  }

  if (!checkRateLimit(`write:${params.rateKey}`, 20)) {
    return { ok: false, status: 429, error: 'تم الوصول للحد المؤقت لتقييم الكتابة.' };
  }

  try {
    const writingSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        scorePct: { type: Type.INTEGER },
        correctedGerman: { type: Type.STRING },
        feedbackAr: { type: Type.STRING },
        strengthsAr: { type: Type.ARRAY, items: { type: Type.STRING } },
        grammarNotesAr: { type: Type.ARRAY, items: { type: Type.STRING } },
        vocabularyTipAr: { type: Type.STRING },
        rubric: {
          type: Type.OBJECT,
          properties: {
            grammar: { type: Type.INTEGER },
            vocabulary: { type: Type.INTEGER },
            spelling: { type: Type.INTEGER },
            coherence: { type: Type.INTEGER },
            taskCompletion: { type: Type.INTEGER },
            cefrFit: { type: Type.INTEGER },
          },
          required: ['grammar', 'vocabulary', 'spelling', 'coherence', 'taskCompletion', 'cefrFit'],
        },
      },
      required: ['scorePct', 'correctedGerman', 'feedbackAr', 'strengthsAr', 'grammarNotesAr', 'vocabularyTipAr', 'rubric'],
    };

    const resp = await generateStructuredJson<Omit<WritingEvaluationResult, 'provider' | 'providerName'>>({
      prompt: `Evaluate this German learner's writing response honestly and constructively.
Prompt: "${params.promptDe.slice(0, 300)}"
Target vocabulary words: ${params.targetWords.join(', ')}
Target CEFR: ${params.cefrLevel}
Learner text: "${userText}"

Provide:
- scorePct (0..100 overall fair rubric score)
- correctedGerman (natural corrected German version keeping learner's intended meaning)
- feedbackAr (2 clear concise sentences in Arabic)
- strengthsAr (2 short bullet points in Arabic)
- grammarNotesAr (up to 3 specific grammar/spelling fixes explained concisely in Arabic)
- vocabularyTipAr (1 helpful tip in Arabic about word choice/collocation)
- rubric: integer 0..100 for each of grammar, vocabulary, spelling, coherence, taskCompletion, cefrFit`,
      geminiSchema: writingSchema,
      jsonSchemaHint:
        '{"scorePct":80,"correctedGerman":"string","feedbackAr":"string","strengthsAr":["string"],"grammarNotesAr":["string"],"vocabularyTipAr":"string","rubric":{"grammar":80,"vocabulary":80,"spelling":85,"coherence":80,"taskCompletion":80,"cefrFit":80}}',
      timeoutMs: 16000,
    });

    const parsed = resp.data;
    const clamp = (n: unknown, def = 70) => Math.max(0, Math.min(100, Number(n ?? def)));
    return {
      ok: true,
      evaluation: {
        scorePct: clamp(parsed.scorePct, 70),
        correctedGerman: String(parsed.correctedGerman || userText),
        feedbackAr: String(parsed.feedbackAr || ''),
        strengthsAr: Array.isArray(parsed.strengthsAr) ? parsed.strengthsAr.map(String) : [],
        grammarNotesAr: Array.isArray(parsed.grammarNotesAr) ? parsed.grammarNotesAr.map(String) : [],
        vocabularyTipAr: String(parsed.vocabularyTipAr || ''),
        rubric: parsed.rubric
          ? {
              grammar: clamp(parsed.rubric.grammar),
              vocabulary: clamp(parsed.rubric.vocabulary),
              spelling: clamp(parsed.rubric.spelling),
              coherence: clamp(parsed.rubric.coherence),
              taskCompletion: clamp(parsed.rubric.taskCompletion),
              cefrFit: clamp(parsed.rubric.cefrFit),
            }
          : undefined,
        provider: resp.isGemini ? 'gemini' : 'cloud_llm',
        providerName: resp.providerName,
      },
    };
  } catch (err) {
    console.error('[learningEngine] Cloud writing evaluation fallback:', err instanceof Error ? err.message : err);
    return {
      ok: true,
      evaluation: evaluateWritingLocally({
        promptDe: params.promptDe,
        userText,
        targetWords: params.targetWords,
        minWords: 25,
      }),
    };
  }
}
