// Multi-Provider AI Orchestrator, Health Monitor & Circuit Breaker (server-only)
// -----------------------------------------------------------------------------
// Provides high-availability structured JSON generation and German audio
// transcription with automatic failover across configured cloud providers:
//   Text/JSON:     Gemini Primary -> Gemini Fallback -> Groq -> OpenAI -> OpenRouter -> Mistral
//   Transcription: Gemini Transcribe -> Gemini Fallback -> Groq Whisper -> OpenAI Whisper -> Deepgram
//
// Strict honesty policy:
//   - No provider is ever marked "verified" unless an actual request or probe succeeded.
//   - All API keys come strictly from server-side process.env.
import { GoogleGenAI, type Schema } from '@google/genai';
import type {
  AIProviderCapability,
  AIProviderCircuitState,
  AIProviderHealthStatus,
  AIProviderId,
  AIProviderSnapshot,
  TranscriptSegment,
} from '../src/types/media.js';

export type ProviderErrorKind =
  | 'unconfigured'
  | 'circuit_open'
  | 'quota_exceeded'
  | 'auth_error'
  | 'timeout'
  | 'network_error'
  | 'model_error';

export class AllProvidersUnavailableError extends Error {
  reason: ProviderErrorKind;
  attempts: Array<{ providerId: AIProviderId; name: string; reason: ProviderErrorKind; message: string }>;

  constructor(
    reason: ProviderErrorKind,
    attempts: Array<{ providerId: AIProviderId; name: string; reason: ProviderErrorKind; message: string }>
  ) {
    const summary = attempts.map((a) => `${a.name}: ${a.reason}`).join(' | ') || reason;
    super(`All AI providers unavailable (${summary})`);
    this.name = 'AllProvidersUnavailableError';
    this.reason = reason;
    this.attempts = attempts;
  }
}

export class ProviderCancelledError extends Error {
  constructor() {
    super('تم إيقاف المهمة بناءً على طلب المتعلّم.');
    this.name = 'ProviderCancelledError';
  }
}

interface ProviderDefinition {
  id: AIProviderId;
  name: string;
  labelAr: string;
  capability: AIProviderCapability;
  isConfigured: () => boolean;
  getModel: () => string;
}

interface InternalCircuitRecord {
  circuitState: AIProviderCircuitState;
  healthStatus: AIProviderHealthStatus;
  consecutiveFailures: number;
  successCount: number;
  errorCount: number;
  cooldownUntilMs: number;
  lastCheckedAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  latencyMs?: number;
}

export interface StructuredJsonRequest {
  prompt: string;
  systemPrompt?: string;
  geminiSchema?: Schema;
  jsonSchemaHint?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface StructuredJsonResponse<T = Record<string, unknown>> {
  data: T;
  providerId: AIProviderId;
  providerName: string;
  model: string;
  isGemini: boolean;
  failoverTriggered: boolean;
  failoverNotes: string[];
  latencyMs: number;
}

export interface AudioTranscriptionResponse {
  textDe: string;
  segments: TranscriptSegment[];
  providerId: AIProviderId;
  providerName: string;
  model: string;
  failoverTriggered: boolean;
  failoverNotes: string[];
}

export interface ProviderTestTransport {
  callText?: (providerId: AIProviderId, req: StructuredJsonRequest) => Promise<Record<string, unknown>>;
  callTranscription?: (
    providerId: AIProviderId,
    audioBuffer: Buffer,
    mimeType: string,
    fileName: string
  ) => Promise<{ textDe: string; segments?: TranscriptSegment[] }>;
}

let testTransportOverride: ProviderTestTransport | null = null;

export function setProviderTestTransport(transport: ProviderTestTransport | null) {
  testTransportOverride = transport;
}

function cleanEnvKey(name: string): string {
  const raw = process.env[name]?.trim() || '';
  if (!raw || raw.startsWith('MY_')) return '';
  return raw;
}

export const PRIMARY_GEMINI_MODEL = cleanEnvKey('GEMINI_MODEL') || 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODEL = cleanEnvKey('GEMINI_FALLBACK_MODEL') || 'gemini-3.1-flash-lite';
export const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const PROVIDER_DEFS: ProviderDefinition[] = [
  {
    id: 'gemini_primary',
    name: 'Google Gemini',
    labelAr: 'Gemini الأساسي',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('GEMINI_API_KEY')),
    getModel: () => PRIMARY_GEMINI_MODEL,
  },
  {
    id: 'gemini_fallback',
    name: 'Google Gemini Fallback',
    labelAr: 'Gemini الاحتياطي',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('GEMINI_FALLBACK_API_KEY') || cleanEnvKey('GEMINI_API_KEY_2')),
    getModel: () => FALLBACK_GEMINI_MODEL,
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    labelAr: 'Groq السريع',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('GROQ_API_KEY')),
    getModel: () => cleanEnvKey('GROQ_MODEL') || 'llama-3.3-70b-versatile',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    labelAr: 'OpenAI',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('OPENAI_API_KEY')),
    getModel: () => cleanEnvKey('OPENAI_MODEL') || 'gpt-4o-mini',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    labelAr: 'OpenRouter',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('OPENROUTER_API_KEY')),
    getModel: () => cleanEnvKey('OPENROUTER_MODEL') || 'meta-llama/llama-3.3-70b-instruct:free',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    labelAr: 'Mistral AI',
    capability: 'text',
    isConfigured: () => Boolean(cleanEnvKey('MISTRAL_API_KEY')),
    getModel: () => cleanEnvKey('MISTRAL_MODEL') || 'mistral-small-latest',
  },
  {
    id: 'deepgram',
    name: 'Deepgram Nova',
    labelAr: 'Deepgram الصوتي',
    capability: 'transcription',
    isConfigured: () => Boolean(cleanEnvKey('DEEPGRAM_API_KEY')),
    getModel: () => 'nova-2',
  },
];

const TEXT_CHAIN: AIProviderId[] = [
  'gemini_primary',
  'gemini_fallback',
  'groq',
  'openai',
  'openrouter',
  'mistral',
];

const TRANSCRIPTION_CHAIN: AIProviderId[] = [
  'gemini_primary',
  'gemini_fallback',
  'groq',
  'openai',
  'deepgram',
];

const circuitMap = new Map<AIProviderId, InternalCircuitRecord>();

function getCircuit(id: AIProviderId): InternalCircuitRecord {
  let rec = circuitMap.get(id);
  if (!rec) {
    rec = {
      circuitState: 'closed',
      healthStatus: 'unknown',
      consecutiveFailures: 0,
      successCount: 0,
      errorCount: 0,
      cooldownUntilMs: 0,
    };
    circuitMap.set(id, rec);
  }
  return rec;
}

export function resetAllProviderCircuits() {
  circuitMap.clear();
}

function classifyProviderError(err: unknown): ProviderErrorKind {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('insufficient_quota')
  ) {
    return 'quota_exceeded';
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key_invalid') ||
    msg.includes('unauthorized')
  ) {
    return 'auth_error';
  }
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('aborted')) {
    return 'timeout';
  }
  if (msg.includes('fetch failed') || msg.includes('econn') || msg.includes('enotfound') || msg.includes('network')) {
    return 'network_error';
  }
  return 'model_error';
}

function recordProviderSuccess(id: AIProviderId, latencyMs: number) {
  const rec = getCircuit(id);
  const nowIso = new Date().toISOString();
  rec.circuitState = 'closed';
  rec.healthStatus = 'verified';
  rec.consecutiveFailures = 0;
  rec.successCount += 1;
  rec.cooldownUntilMs = 0;
  rec.lastCheckedAt = nowIso;
  rec.lastSuccessAt = nowIso;
  rec.lastError = undefined;
  rec.latencyMs = latencyMs;
}

function recordProviderFailure(id: AIProviderId, kind: ProviderErrorKind, message: string, latencyMs: number) {
  const rec = getCircuit(id);
  const now = Date.now();
  rec.consecutiveFailures += 1;
  rec.errorCount += 1;
  rec.lastCheckedAt = new Date(now).toISOString();
  rec.lastError = message.slice(0, 260);
  rec.latencyMs = latencyMs;

  if (kind === 'quota_exceeded') {
    rec.healthStatus = 'quota_exceeded';
    rec.circuitState = 'open';
    rec.cooldownUntilMs = now + 10 * 60 * 1000;
    return;
  }
  if (kind === 'auth_error') {
    rec.healthStatus = 'down';
    rec.circuitState = 'open';
    rec.cooldownUntilMs = now + 30 * 60 * 1000;
    return;
  }

  rec.healthStatus = 'down';
  if (rec.consecutiveFailures >= 2 || kind === 'timeout') {
    rec.circuitState = 'open';
    rec.cooldownUntilMs = now + 2 * 60 * 1000;
  }
}

function canAttemptProvider(def: ProviderDefinition): boolean {
  if (!def.isConfigured() && !testTransportOverride) return false;
  const rec = getCircuit(def.id);
  if (rec.circuitState === 'open') {
    if (Date.now() >= rec.cooldownUntilMs) {
      rec.circuitState = 'half_open';
      return true;
    }
    return false;
  }
  return true;
}

export function getProviderSnapshots(): AIProviderSnapshot[] {
  return PROVIDER_DEFS.map((def) => {
    const configured = def.isConfigured();
    const rec = getCircuit(def.id);
    let circuitState = rec.circuitState;
    if (circuitState === 'open' && Date.now() >= rec.cooldownUntilMs) {
      circuitState = 'half_open';
    }
    return {
      id: def.id,
      name: def.name,
      labelAr: def.labelAr,
      capability: def.capability,
      configured,
      model: def.getModel(),
      circuitState,
      healthStatus: configured ? rec.healthStatus : 'unconfigured',
      lastCheckedAt: rec.lastCheckedAt,
      lastSuccessAt: rec.lastSuccessAt,
      lastError: rec.lastError,
      latencyMs: rec.latencyMs,
      successCount: rec.successCount,
      errorCount: rec.errorCount,
      cooldownUntil: rec.cooldownUntilMs > Date.now() ? new Date(rec.cooldownUntilMs).toISOString() : undefined,
    };
  });
}

export function getBestActiveTextProvider(): AIProviderSnapshot | null {
  const snaps = getProviderSnapshots();
  return (
    snaps.find((s) => TEXT_CHAIN.includes(s.id) && s.configured && s.healthStatus === 'verified') ||
    snaps.find((s) => TEXT_CHAIN.includes(s.id) && s.configured && s.circuitState !== 'open') ||
    null
  );
}

// ---------------------------------------------------------------------------
// JSON Extraction Helper for OpenAI-Compatible Providers
// ---------------------------------------------------------------------------

function parseJsonObjectFromLlm(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error('Empty JSON response from provider');
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    if (fenced) {
      return JSON.parse(fenced.trim()) as Record<string, unknown>;
    }
    const first = trimmed.indexOf('{');
    const last = trimmed.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(trimmed.slice(first, last + 1)) as Record<string, unknown>;
    }
    throw new Error('Provider response was not valid JSON');
  }
}

async function raceWithTimeoutAndAbort<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) throw new ProviderCancelledError();
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Provider request timed out after ${timeoutMs}ms`)), timeoutMs)
    ),
    ...(signal
      ? [
          new Promise<never>((_, reject) => {
            signal.addEventListener('abort', () => reject(new ProviderCancelledError()), { once: true });
          }),
        ]
      : []),
  ]);
}

// ---------------------------------------------------------------------------
// Individual Provider Adapters (Text/JSON)
// ---------------------------------------------------------------------------

function makeGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callGeminiText(
  apiKey: string,
  model: string,
  req: StructuredJsonRequest
): Promise<Record<string, unknown>> {
  const ai = makeGeminiClient(apiKey);
  const fullPrompt = req.systemPrompt ? `${req.systemPrompt}\n\n${req.prompt}` : req.prompt;
  const response = await raceWithTimeoutAndAbort(
    ai.models.generateContent({
      model,
      contents: fullPrompt,
      config: req.geminiSchema
        ? {
            responseMimeType: 'application/json',
            responseSchema: req.geminiSchema,
          }
        : {
            responseMimeType: 'application/json',
          },
    }),
    req.timeoutMs || 90000,
    req.signal
  );
  return parseJsonObjectFromLlm(response.text || '');
}

async function callOpenAICompatibleText(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
  req: StructuredJsonRequest;
  supportsJsonObjectFormat?: boolean;
}): Promise<Record<string, unknown>> {
  const { endpoint, apiKey, model, extraHeaders, req, supportsJsonObjectFormat = true } = params;
  const controller = new AbortController();
  const timeoutMs = req.timeoutMs || 90000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  req.signal?.addEventListener('abort', onAbort, { once: true });

  const sysMsg = [
    req.systemPrompt || 'You are a precise German-Arabic pedagogy engine.',
    'Respond strictly with a single valid JSON object. Do not output markdown prose outside JSON.',
    req.jsonSchemaHint ? `Required JSON structure:\n${req.jsonSchemaHint}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const bodyPayload: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: sysMsg },
        { role: 'user', content: req.prompt },
      ],
    };
    if (supportsJsonObjectFormat) {
      bodyPayload.response_format = { type: 'json_object' };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(extraHeaders || {}),
      },
      body: JSON.stringify(bodyPayload),
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 220)}`);
    }
    const parsed = JSON.parse(rawText) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = parsed.choices?.[0]?.message?.content || '';
    return parseJsonObjectFromLlm(content);
  } catch (err) {
    if (req.signal?.aborted) throw new ProviderCancelledError();
    throw err;
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
  }
}

async function invokeSingleTextProvider(
  def: ProviderDefinition,
  req: StructuredJsonRequest
): Promise<Record<string, unknown>> {
  if (testTransportOverride?.callText) {
    return testTransportOverride.callText(def.id, req);
  }
  switch (def.id) {
    case 'gemini_primary':
      return callGeminiText(cleanEnvKey('GEMINI_API_KEY'), def.getModel(), req);
    case 'gemini_fallback':
      return callGeminiText(
        cleanEnvKey('GEMINI_FALLBACK_API_KEY') || cleanEnvKey('GEMINI_API_KEY_2'),
        def.getModel(),
        req
      );
    case 'groq':
      return callOpenAICompatibleText({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: cleanEnvKey('GROQ_API_KEY'),
        model: def.getModel(),
        req,
      });
    case 'openai':
      return callOpenAICompatibleText({
        endpoint: 'https://api.openai.com/openai/v1/chat/completions',
        apiKey: cleanEnvKey('OPENAI_API_KEY'),
        model: def.getModel(),
        req,
      });
    case 'openrouter':
      return callOpenAICompatibleText({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: cleanEnvKey('OPENROUTER_API_KEY'),
        model: def.getModel(),
        extraHeaders: {
          'HTTP-Referer': process.env.APP_URL || 'https://deutschflow-304k.onrender.com',
          'X-Title': 'DeutschFlow Smart Classroom',
        },
        supportsJsonObjectFormat: false,
        req,
      });
    case 'mistral':
      return callOpenAICompatibleText({
        endpoint: 'https://api.mistral.ai/v1/chat/completions',
        apiKey: cleanEnvKey('MISTRAL_API_KEY'),
        model: def.getModel(),
        req,
      });
    default:
      throw new Error(`Unsupported text provider: ${def.id}`);
  }
}

export async function generateStructuredJson<T = Record<string, unknown>>(
  req: StructuredJsonRequest
): Promise<StructuredJsonResponse<T>> {
  if (req.signal?.aborted) throw new ProviderCancelledError();

  const attempts: AllProvidersUnavailableError['attempts'] = [];
  const failoverNotes: string[] = [];
  let sawPrimaryFailure = false;

  for (const id of TEXT_CHAIN) {
    const def = PROVIDER_DEFS.find((d) => d.id === id);
    if (!def) continue;

    if (!def.isConfigured() && !testTransportOverride) {
      continue;
    }

    if (!canAttemptProvider(def)) {
      const rec = getCircuit(id);
      attempts.push({
        providerId: id,
        name: def.name,
        reason: 'circuit_open',
        message: rec.lastError || 'Circuit breaker open during cooldown',
      });
      failoverNotes.push(`${def.name}: skipped (circuit open)`);
      sawPrimaryFailure = true;
      continue;
    }

    const started = Date.now();
    try {
      const data = await invokeSingleTextProvider(def, req);
      const latencyMs = Date.now() - started;
      recordProviderSuccess(id, latencyMs);
      return {
        data: data as T,
        providerId: id,
        providerName: def.name,
        model: def.getModel(),
        isGemini: id === 'gemini_primary' || id === 'gemini_fallback',
        failoverTriggered: sawPrimaryFailure,
        failoverNotes,
        latencyMs,
      };
    } catch (err) {
      if (err instanceof ProviderCancelledError) throw err;
      const latencyMs = Date.now() - started;
      const kind = classifyProviderError(err);
      const msg = err instanceof Error ? err.message : String(err);
      recordProviderFailure(id, kind, msg, latencyMs);
      attempts.push({ providerId: id, name: def.name, reason: kind, message: msg.slice(0, 200) });
      failoverNotes.push(`${def.name} -> ${kind}`);
      sawPrimaryFailure = true;
    }
  }

  const topReason: ProviderErrorKind =
    attempts.find((a) => a.reason === 'quota_exceeded')?.reason ||
    attempts[0]?.reason ||
    'unconfigured';

  throw new AllProvidersUnavailableError(topReason, attempts);
}

// ---------------------------------------------------------------------------
// Multi-Provider Audio Transcription Adapters
// ---------------------------------------------------------------------------

function parseTimedLinesToSegments(rawText: string, offsetSec = 0): TranscriptSegment[] {
  const lines = rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  const parsed: TranscriptSegment[] = [];
  for (const line of lines) {
    const m = line.match(/^(?:\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*)?(?:(Sprecher\s*\d+|Host|Gast|Moderator)\s*:\s*)?(.*)$/i);
    if (!m) continue;
    const body = (m[5] || '').replace(/\s+/g, ' ').trim();
    if (body.length < 4) continue;
    let tSec = offsetSec;
    if (m[1] !== undefined && m[2] !== undefined) {
      tSec += m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
    }
    parsed.push({
      tSec,
      textDe: body,
      speaker: m[4] ? m[4].trim() : undefined,
      sequence: parsed.length + 1,
    });
  }
  return parsed;
}

async function callGeminiTranscription(
  apiKey: string,
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ textDe: string; segments: TranscriptSegment[] }> {
  const ai = makeGeminiClient(apiKey);
  const response = await raceWithTimeoutAndAbort(
    ai.models.generateContent({
      model: GEMINI_TRANSCRIBE_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType, data: audioBuffer.toString('base64') } },
          {
            text:
              'Transcribe this German spoken audio verbatim with accurate German orthography and noun capitalization. ' +
              'Never invent words that are not spoken. Start each spoken sentence or turn on a new line with ' +
              '[MM:SS] timestamp and speaker label when clear. Output only the German transcript.',
          },
        ],
      },
    }),
    120000
  );
  const textDe = (response.text || '').trim();
  return {
    textDe,
    segments: parseTimedLinesToSegments(textDe),
  };
}

async function callOpenAIWhisperTranscription(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  audioBuffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<{ textDe: string; segments: TranscriptSegment[] }> {
  const { endpoint, apiKey, model, audioBuffer, mimeType, fileName } = params;
  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
  form.append('file', blob, fileName);
  form.append('model', model);
  form.append('language', 'de');
  form.append('response_format', 'verbose_json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 220)}`);
    const json = JSON.parse(raw) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };
    const segments: TranscriptSegment[] = (json.segments || [])
      .map((s, idx) => ({
        tSec: Math.max(0, Math.round(Number(s.start || 0))),
        endSec: s.end !== undefined ? Math.max(1, Math.round(Number(s.end))) : undefined,
        textDe: (s.text || '').replace(/\s+/g, ' ').trim(),
        sequence: idx + 1,
      }))
      .filter((s) => s.textDe.length >= 2);
    return {
      textDe: (json.text || segments.map((s) => s.textDe).join(' ')).trim(),
      segments,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callDeepgramTranscription(
  apiKey: string,
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ textDe: string; segments: TranscriptSegment[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-2&language=de&punctuate=true&utterances=true&smart_format=true',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Token ${apiKey}`,
          'Content-Type': mimeType,
        },
        body: new Uint8Array(audioBuffer),
      }
    );
    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 220)}`);
    const json = JSON.parse(raw) as {
      results?: {
        utterances?: Array<{ start?: number; end?: number; transcript?: string; speaker?: number }>;
        channels?: Array<{ alternatives?: Array<{ transcript?: string }> }>;
      };
    };
    const utterances = json.results?.utterances || [];
    const segments: TranscriptSegment[] = utterances
      .map((u, idx) => ({
        tSec: Math.max(0, Math.round(Number(u.start || 0))),
        endSec: u.end !== undefined ? Math.max(1, Math.round(Number(u.end))) : undefined,
        textDe: (u.transcript || '').replace(/\s+/g, ' ').trim(),
        speaker: u.speaker !== undefined ? `Sprecher ${u.speaker + 1}` : undefined,
        sequence: idx + 1,
      }))
      .filter((s) => s.textDe.length >= 2);

    const textDe =
      json.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ||
      segments.map((s) => s.textDe).join(' ');
    return { textDe, segments };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudioBuffer(params: {
  audioBuffer: Buffer;
  mimeType: string;
  fileName?: string;
  offsetSec?: number;
}): Promise<AudioTranscriptionResponse> {
  const { audioBuffer, mimeType, fileName = 'episode.mp3', offsetSec = 0 } = params;
  const attempts: AllProvidersUnavailableError['attempts'] = [];
  const failoverNotes: string[] = [];
  let sawFailure = false;

  for (const id of TRANSCRIPTION_CHAIN) {
    const def = PROVIDER_DEFS.find((d) => d.id === id);
    if (!def) continue;
    if (!def.isConfigured() && !testTransportOverride) continue;

    if (!canAttemptProvider(def)) {
      attempts.push({
        providerId: id,
        name: def.name,
        reason: 'circuit_open',
        message: getCircuit(id).lastError || 'Circuit breaker open',
      });
      failoverNotes.push(`${def.name}: skipped (circuit open)`);
      sawFailure = true;
      continue;
    }

    const started = Date.now();
    try {
      let out: { textDe: string; segments?: TranscriptSegment[] };
      let modelUsed = def.getModel();

      if (testTransportOverride?.callTranscription) {
        out = await testTransportOverride.callTranscription(id, audioBuffer, mimeType, fileName);
      } else if (id === 'gemini_primary') {
        modelUsed = GEMINI_TRANSCRIBE_MODEL;
        out = await callGeminiTranscription(cleanEnvKey('GEMINI_API_KEY'), audioBuffer, mimeType);
      } else if (id === 'gemini_fallback') {
        modelUsed = GEMINI_TRANSCRIBE_MODEL;
        out = await callGeminiTranscription(
          cleanEnvKey('GEMINI_FALLBACK_API_KEY') || cleanEnvKey('GEMINI_API_KEY_2'),
          audioBuffer,
          mimeType
        );
      } else if (id === 'groq') {
        modelUsed = 'whisper-large-v3-turbo';
        out = await callOpenAIWhisperTranscription({
          endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
          apiKey: cleanEnvKey('GROQ_API_KEY'),
          model: modelUsed,
          audioBuffer,
          mimeType,
          fileName,
        });
      } else if (id === 'openai') {
        modelUsed = 'whisper-1';
        out = await callOpenAIWhisperTranscription({
          endpoint: 'https://api.openai.com/v1/audio/transcriptions',
          apiKey: cleanEnvKey('OPENAI_API_KEY'),
          model: modelUsed,
          audioBuffer,
          mimeType,
          fileName,
        });
      } else if (id === 'deepgram') {
        modelUsed = 'nova-2';
        out = await callDeepgramTranscription(cleanEnvKey('DEEPGRAM_API_KEY'), audioBuffer, mimeType);
      } else {
        continue;
      }

      const latencyMs = Date.now() - started;
      recordProviderSuccess(id, latencyMs);

      const shiftedSegments = (out.segments || []).map((seg, idx) => ({
        ...seg,
        tSec: Math.max(0, seg.tSec + offsetSec),
        endSec: seg.endSec !== undefined ? Math.max(1, seg.endSec + offsetSec) : undefined,
        sequence: idx + 1,
      }));

      return {
        textDe: out.textDe,
        segments: shiftedSegments,
        providerId: id,
        providerName: def.name,
        model: modelUsed,
        failoverTriggered: sawFailure,
        failoverNotes,
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const kind = classifyProviderError(err);
      const msg = err instanceof Error ? err.message : String(err);
      recordProviderFailure(id, kind, msg, latencyMs);
      attempts.push({ providerId: id, name: def.name, reason: kind, message: msg.slice(0, 200) });
      failoverNotes.push(`${def.name} -> ${kind}`);
      sawFailure = true;
    }
  }

  const topReason: ProviderErrorKind =
    attempts.find((a) => a.reason === 'quota_exceeded')?.reason ||
    attempts[0]?.reason ||
    'unconfigured';

  throw new AllProvidersUnavailableError(topReason, attempts);
}

// ---------------------------------------------------------------------------
// Live Health Probe (Honest Verification — Never Fakes Green Status)
// ---------------------------------------------------------------------------

export async function probeConfiguredProviders(): Promise<AIProviderSnapshot[]> {
  await Promise.all(
    PROVIDER_DEFS.map(async (def) => {
      if (!def.isConfigured()) {
        const rec = getCircuit(def.id);
        rec.healthStatus = 'unconfigured';
        rec.circuitState = 'closed';
        return;
      }

      const started = Date.now();
      try {
        if (def.id === 'deepgram') {
          const controller = new AbortController();
          const t = setTimeout(() => controller.abort(), 7000);
          const res = await fetch('https://api.deepgram.com/v1/projects', {
            signal: controller.signal,
            headers: { Authorization: `Token ${cleanEnvKey('DEEPGRAM_API_KEY')}` },
          }).finally(() => clearTimeout(t));
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          recordProviderSuccess(def.id, Date.now() - started);
          return;
        }

        await invokeSingleTextProvider(def, {
          prompt: 'Return strictly {"ok":true}',
          timeoutMs: 9000,
        });
        recordProviderSuccess(def.id, Date.now() - started);
      } catch (err) {
        const kind = classifyProviderError(err);
        const msg = err instanceof Error ? err.message : String(err);
        recordProviderFailure(def.id, kind, msg, Date.now() - started);
      }
    })
  );

  return getProviderSnapshots();
}
