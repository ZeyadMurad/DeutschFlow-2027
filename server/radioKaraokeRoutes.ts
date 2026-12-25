// DeutschFlow Phase 3.1 — Live Radio Karaoke transcript engine (Brief §4).
//
// Transcript source hierarchy (honest by design):
//   Priority A — DW "Langsam gesprochene Nachrichten": the official DW
//   slow-news podcast (rss.dw.com/xml/DKpodcast_lgn_de) provides the audio
//   MP3 AND the official Manuskript text on learngerman.dw.com. The official
//   text is aligned to the audio via Deepgram utterance timestamps →
//   TRUE karaoke sync with clean official German. When alignment fails the
//   raw ASR timing is used instead — never a fake sync.
//   Priority A2 — provider registry for externally timed transcripts.
//   Priority B — live speech recognition: user-initiated capture of a short
//   window (≤ 20 s) from a live station stream. Live streams never end, so
//   the capture is BOUNDED by wall-clock time and a byte cap (the previous
//   implementation hung forever on arrayBuffer() of an infinite stream).
//   Transcription is Deepgram-first (fast German nova-2, independent of the
//   text-LLM keys), falling back to the existing multi-provider engine on
//   the now-finite buffer.
//   Priority C — clearly labeled non-synchronized fallback. Never faked.
//
// Cost awareness (§10.3): captures and alignments are manual, rate-limited
// per learner, cached server-side, and never run continuously in background.

import express from 'express';
import { XMLParser } from 'fast-xml-parser';
import { transcribeAudioBuffer } from './aiProviders.js';
import { fetchArticleBodyDetailed } from './transcripts.js';
import { getValidatedProfileId } from './profileRequest.js';
import type { TranscriptSegment } from '../src/types/media.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const MAX_CAPTURE_SECONDS = 20;
const MIN_CAPTURE_SECONDS = 8;
const MAX_CAPTURE_BYTES = 4_500_000; // plenty for 20 s of radio audio
const MAX_ALIGN_BYTES = 14_000_000; // DW slow news MP3 ≈ 4–7 MB

function deepgramKey(): string | null {
  const key = process.env.DEEPGRAM_API_KEY?.trim();
  return key ? key : null;
}

// ---------------------------------------------------------------------------
// Priority B — bounded live-stream window reader
// ---------------------------------------------------------------------------

async function readLiveWindow(
  streamUrl: string,
  seconds: number,
  maxBytes: number
): Promise<{ buffer: Buffer; mimeType: string } | { error: string }> {
  const controller = new AbortController();
  const hardTimer = setTimeout(() => controller.abort(), (seconds + 10) * 1000);
  try {
    const res = await fetch(streamUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'audio/*' },
    });
    if (!res.ok || !res.body) {
      return { error: `تعذر فتح البث المباشر (HTTP ${res.status}).` };
    }
    const mimeType = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim();

    const startedAt = Date.now();
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of res.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        chunks.push(buf);
        total += buf.length;
        if (total >= maxBytes || (Date.now() - startedAt) / 1000 >= seconds) break;
      }
    } catch {
      // Window reached (abort by design) or a stream hiccup — keep what we have
    }
    clearTimeout(hardTimer);
    const buffer = Buffer.concat(chunks);
    if (buffer.length < 40_000) {
      return { error: 'اللقطة الملتقطة قصيرة جداً من هذا البث — جرّب مرة أخرى.' };
    }
    return { buffer, mimeType };
  } catch (err) {
    clearTimeout(hardTimer);
    return { error: err instanceof Error ? `تعذر قراءة البث: ${err.message.slice(0, 90)}` : 'تعذر قراءة البث.' };
  } finally {
    clearTimeout(hardTimer);
  }
}

// ---------------------------------------------------------------------------
// Deepgram direct transcription (utterance-level timestamps, German nova-2)
// ---------------------------------------------------------------------------

interface DgUtterance {
  start?: number;
  end?: number;
  transcript?: string;
}

async function deepgramTranscribe(
  buffer: Buffer,
  mimeType: string,
  timeoutMs = 60_000
): Promise<{ segments: TranscriptSegment[]; textDe: string; provider: string }> {
  const key = deepgramKey();
  if (!key) throw new Error('Deepgram not configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url =
      'https://api.deepgram.com/v1/listen?model=nova-2&language=de&punctuate=true&utterances=true&smart_format=true';
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Token ${key}`, 'Content-Type': mimeType || 'audio/mpeg' },
      body: new Uint8Array(buffer),
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 160)}`);
    const json = JSON.parse(raw) as {
      results?: { utterances?: DgUtterance[]; channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    };
    const utterances = json.results?.utterances || [];
    const segments: TranscriptSegment[] = utterances
      .map((u, idx) => ({
        tSec: Math.max(0, Math.round((Number(u.start) || 0) * 10) / 10),
        endSec: u.end !== undefined ? Math.max(1, Math.round(Number(u.end) * 10) / 10) : undefined,
        textDe: (u.transcript || '').replace(/\s+/g, ' ').trim(),
        sequence: idx + 1,
      }))
      .filter((s) => s.textDe.length >= 2);
    const textDe =
      json.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ||
      segments.map((s) => s.textDe).join(' ');
    return { segments, textDe, provider: 'deepgram nova-2' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Per-learner rate limiting (cost guard)
// ---------------------------------------------------------------------------

interface CaptureLedger {
  timestamps: number[];
  lastCapture: number;
}
const captureLedger = new Map<string, CaptureLedger>();
const COOLDOWN_MS = 10_000;
const MAX_CAPTURES_PER_HOUR = 40;
const MAX_ALIGNS_PER_HOUR = 12;

function rateLimitStatus(
  profileId: string,
  kind: 'capture' | 'align'
): { allowed: boolean; retryAfterMs?: number; reason?: string } {
  const now = Date.now();
  const ledger = captureLedger.get(profileId) || { timestamps: [], lastCapture: 0 };
  const cooldown = kind === 'capture' ? COOLDOWN_MS : COOLDOWN_MS * 6;
  if (now - ledger.lastCapture < cooldown) {
    return { allowed: false, retryAfterMs: cooldown - (now - ledger.lastCapture), reason: 'cooldown' };
  }
  ledger.timestamps = ledger.timestamps.filter((t) => now - t < 60 * 60 * 1000);
  const cap = kind === 'capture' ? MAX_CAPTURES_PER_HOUR : MAX_ALIGNS_PER_HOUR;
  if (ledger.timestamps.length >= cap) {
    return { allowed: false, retryAfterMs: undefined, reason: 'hourly_limit' };
  }
  return { allowed: true };
}

function recordUsage(profileId: string): void {
  const now = Date.now();
  const ledger = captureLedger.get(profileId) || { timestamps: [], lastCapture: 0 };
  ledger.timestamps.push(now);
  ledger.lastCapture = now;
  captureLedger.set(profileId, ledger);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of captureLedger) {
    v.timestamps = v.timestamps.filter((t) => now - t < 60 * 60 * 1000);
    if (now - v.lastCapture > 3 * 60 * 60 * 1000) captureLedger.delete(k);
  }
}, 30 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Priority A — DW Langsam gesprochene Nachrichten (official text + audio)
// ---------------------------------------------------------------------------

const DW_SLOW_NEWS_FEED = 'https://rss.dw.com/xml/DKpodcast_lgn_de';

export interface SlowNewsItem {
  id: string;
  titleDe: string;
  audioUrl: string;
  articleUrl: string;
  pubDate: string | null;
}

let slowNewsCache: { items: SlowNewsItem[]; fetchedAt: number } | null = null;
let slowNewsInFlight: Promise<SlowNewsItem[]> | null = null;

function extractArticleId(articleUrl: string): string | null {
  const m = articleUrl.match(/a-(\d+)/);
  return m ? `a-${m[1]}` : null;
}

async function fetchSlowNewsItems(): Promise<SlowNewsItem[]> {
  if (slowNewsCache && Date.now() - slowNewsCache.fetchedAt < 15 * 60 * 1000) {
    return slowNewsCache.items;
  }
  if (!slowNewsInFlight) {
    slowNewsInFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch(DW_SLOW_NEWS_FEED, {
          signal: controller.signal,
          headers: { 'User-Agent': UA },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const xml = await res.text();
        const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });
        const doc = parser.parse(xml) as {
          'rdf:RDF'?: { item?: unknown[] | Record<string, unknown> };
          rss?: { channel?: { item?: unknown[] | Record<string, unknown> } };
        };
        const rawItems: Array<Record<string, unknown>> = Array.isArray(doc['rdf:RDF']?.item)
          ? (doc['rdf:RDF']!.item as Array<Record<string, unknown>>)
          : Array.isArray(doc.rss?.channel?.item)
            ? (doc.rss!.channel!.item as Array<Record<string, unknown>>)
            : doc.rss?.channel?.item
              ? [doc.rss.channel.item as Record<string, unknown>]
              : [];
        const items: SlowNewsItem[] = [];
        for (const it of rawItems) {
          const link = String(it.link || '');
          const enclosure = it.enclosure as Record<string, unknown> | undefined;
          const audioUrl = String(enclosure?.['@_url'] || '');
          const id = extractArticleId(link);
          if (!id || !/^https:\/\//.test(audioUrl) || !/^https:\/\//.test(link)) continue;
          items.push({
            id,
            titleDe: String(it.title || '').replace(/\s+/g, ' ').trim(),
            audioUrl,
            articleUrl: link,
            pubDate: it['dc:date'] ? String(it['dc:date']) : it.pubDate ? String(it.pubDate) : null,
          });
          if (items.length >= 30) break;
        }
        slowNewsCache = { items, fetchedAt: Date.now() };
        return items;
      } finally {
        clearTimeout(timer);
        slowNewsInFlight = null;
      }
    })();
  }
  return slowNewsInFlight;
}

// ---------------------------------------------------------------------------
// Official-text alignment: merge DW Manuskript sentences with ASR timing
// ---------------------------------------------------------------------------

function normalizeSentence(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);
}

function tokenOverlap(a: string, b: string): number {
  const sa = new Set(normalizeSentence(a).split(' ').filter((w) => w.length > 2));
  const sb = new Set(normalizeSentence(b).split(' ').filter((w) => w.length > 2));
  if (sa.size === 0 || sb.size === 0) return 0;
  let hits = 0;
  for (const w of sa) if (sb.has(w)) hits += 1;
  return hits / Math.max(1, Math.min(sa.size, sb.size));
}

/** Merge official sentences into ASR utterances (sequential fuzzy matching). */
function alignOfficialText(asrSegments: TranscriptSegment[], officialSentences: string[]): TranscriptSegment[] {
  if (officialSentences.length === 0) return asrSegments;
  let pointer = 0;
  const out: TranscriptSegment[] = [];
  for (const seg of asrSegments) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = pointer; i < Math.min(officialSentences.length, pointer + 4); i += 1) {
      const score = tokenOverlap(seg.textDe, officialSentences[i]);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0 && bestScore >= 0.34) {
      pointer = bestIdx + 1;
      out.push({ ...seg, textDe: officialSentences[bestIdx] });
    } else {
      out.push(seg);
    }
  }
  return out;
}

/**
 * Merge consecutive fragments into readable karaoke lines:
 * - segments sharing the same matched official sentence collapse into one
 *   line spanning their full time range;
 * - unmatched ASR fragments merge until sentence-final punctuation or a
 *   reasonable word count, so slow-news word-by-word utterances read as
 *   natural clauses without losing timing accuracy.
 */
function mergeKaraokeLines(segments: TranscriptSegment[]): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  for (const seg of segments) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ ...seg });
      continue;
    }
    // Same matched official sentence repeated across fragments → extend span
    if (prev.textDe === seg.textDe && /[.!?!…]$/.test(prev.textDe)) {
      prev.endSec = seg.endSec || prev.endSec;
      continue;
    }
    // Incomplete clause (slow-news pauses split sentences) → join fragments
    const prevWords = prev.textDe.split(/\s+/).length;
    const prevEnd = Number(prev.endSec ?? prev.tSec);
    if (!/[.!?!…]$/.test(prev.textDe.trim()) && prevWords < 14 && seg.tSec - prevEnd < 3.5) {
      prev.textDe = `${prev.textDe} ${seg.textDe}`.replace(/\s+/g, ' ').trim();
      prev.endSec = seg.endSec || seg.tSec;
      continue;
    }
    out.push({ ...seg });
  }
  return out;
}

const alignCache = new Map<
  string,
  { segments: TranscriptSegment[]; officialMatched: boolean; at: number; synced: boolean }
>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of alignCache) if (now - v.at > 24 * 3600 * 1000) alignCache.delete(k);
}, 3600 * 1000).unref();

async function downloadAudioBounded(
  url: string,
  maxBytes: number,
  timeoutMs: number
): Promise<{ buffer: Buffer; mimeType: string } | { error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'User-Agent': UA } });
    if (!res.ok || !res.body) return { error: `تعذر تنزيل الملف الصوتي (HTTP ${res.status}).` };
    const mimeType = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim();
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res.body) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      chunks.push(buf);
      total += buf.length;
      if (total >= maxBytes) break;
    }
    return { buffer: Buffer.concat(chunks), mimeType };
  } catch (err) {
    return { error: err instanceof Error ? `تعذر تنزيل الملف: ${err.message.slice(0, 90)}` : 'تعذر تنزيل الملف.' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Priority A2 — registry for externally supplied timed transcripts
// ---------------------------------------------------------------------------

export interface TimedTranscriptProvider {
  id: string;
  /** Station ids this provider can serve (exact match on station.id). */
  stationIds: string[];
  getTimedTranscript(): Promise<{ segments: TranscriptSegment[]; fetchedAt: string } | null>;
}

export const TIMED_TRANSCRIPT_PROVIDERS: TimedTranscriptProvider[] = [];

// ---------------------------------------------------------------------------
// Route factory
// ---------------------------------------------------------------------------

export function createRadioKaraokeRouter(): express.Router {
  const router = express.Router();

  router.get('/api/radio-karaoke/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const dg = deepgramKey();
    res.json({
      liveTranscriptionAvailable: Boolean(dg),
      transcriptionProviders: dg ? [{ id: 'deepgram', name: 'Deepgram Nova-2', model: 'nova-2' }] : [],
      syncFallbackAvailable: true,
      syncFallbackNote: dg
        ? 'المزامنة الكاملة مفعلة (Deepgram).'
        : 'النص الرسمي غير المتزامن متاح دائماً؛ أضف DEEPGRAM_API_KEY لتفعيل المزامنة التلقائية.',
      maxCaptureSeconds: MAX_CAPTURE_SECONDS,
      capturesPerHour: MAX_CAPTURES_PER_HOUR,
      slowNewsAvailable: true,
      priorityATimedProviders: TIMED_TRANSCRIPT_PROVIDERS.map((p) => p.id),
    });
  });

  // ---- Priority A: DW slow news list --------------------------------------
  router.get('/api/radio-karaoke/slow-news', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const items = await fetchSlowNewsItems();
      res.json({ available: items.length > 0, items: items.slice(0, 20), source: 'DW — Langsam gesprochene Nachrichten' });
    } catch (err) {
      res.json({
        available: false,
        items: [],
        reason: err instanceof Error ? err.message.slice(0, 120) : 'تعذر جلب الأخبار البطيئة.',
      });
    }
  });

  // ---- Priority A: align audio with official text (karaoke sync) ----------
  router.post('/api/radio-karaoke/slow-news/align', async (req, res) => {
    const profileId = getValidatedProfileId(req);
    const body = (req.body || {}) as { id?: string; audioUrl?: string; articleUrl?: string };
    const id = String(body.id || '');
    const audioUrl = String(body.audioUrl || '');
    if (!id || !/^https:\/\//.test(audioUrl)) {
      res.status(400).json({ error: 'id و audioUrl مطلوبان.', code: 'MISSING_PARAMS' });
      return;
    }
    if (profileId) {
      const rl = rateLimitStatus(profileId, 'align');
      if (!rl.allowed) {
        res.status(429).json({
          error:
            rl.reason === 'cooldown'
              ? 'لحظات قليلة — المحاولة التالية بعد ثوانٍ.'
              : 'الحد الأقصى للمزامنة في هذه الساعة (حماية التكلفة).',
          code: rl.reason === 'cooldown' ? 'COOLDOWN' : 'HOURLY_LIMIT',
        });
        return;
      }
    }
    const cached = alignCache.get(id);
    if (cached) {
      res.json({
        available: true,
        source: cached.synced ? 'dw_langsam_synced' : 'dw_langsam_official_text',
        sourceLabel: cached.synced
          ? cached.officialMatched
            ? 'نص DW الرسمي المتزامن مع الصوت'
            : 'تفريغ صوتي متزامن (Deepgram)'
          : 'نص DW الرسمي (غير متزامن) — المزامنة التلقائية تحتاج DEEPGRAM_API_KEY',
        synced: cached.synced,
        segments: cached.segments,
        officialMatched: cached.officialMatched,
        cached: true,
      });
      return;
    }

    if (!deepgramKey()) {
      // Honest Priority-C fallback: serve the OFFICIAL DW Manuskript text, clearly
      // labeled non-synced, so the radio transcript and the whiteboard DW board keep
      // working until DEEPGRAM_API_KEY is configured for true karaoke alignment.
      // Never faked: no timing is invented; every segment is the official sentence.
      const articleUrl = String(body.articleUrl || '');
      if (!/^https:\/\//.test(articleUrl)) {
        res.status(400).json({ error: 'articleUrl مطلوب لمسار النص الرسمي.', code: 'MISSING_PARAMS' });
        return;
      }
      try {
        const article = await fetchArticleBodyDetailed(articleUrl);
        const bodyText =
          article && (article.status === 'COMPLETE' || article.status === 'PARTIAL') ? article.textDe : '';
        if (!bodyText || bodyText.length < 200) {
          res.json({
            available: false,
            source: 'dw_langsam_official_text',
            synced: false,
            reason: 'تعذر جلب النص الرسمي لهذا الخبر — أعد المحاولة لاحقاً أو أضف DEEPGRAM_API_KEY للمزامنة الكاملة.',
          });
          return;
        }
        const sentences = splitSentences(bodyText);
        if (sentences.length < 2) {
          res.json({
            available: false,
            source: 'dw_langsam_official_text',
            synced: false,
            reason: 'النص الرسمي لهذا الخبر غير كافٍ للعرض — أضف DEEPGRAM_API_KEY للمزامنة الكاملة.',
          });
          return;
        }
        // Group sentences pairwise and cap the line count so the whiteboard canvas
        // stays readable; the full official text remains available in textDe.
        const lines: string[] = [];
        for (let i = 0; i < sentences.length && lines.length < 20; i += 2) {
          lines.push(sentences.slice(i, i + 2).join(' '));
        }
        const segments: TranscriptSegment[] = lines.map((textDe, idx) => ({
          tSec: 0,
          textDe,
          sequence: idx + 1,
        }));
        alignCache.set(id, { segments, officialMatched: true, at: Date.now(), synced: false });
        res.json({
          available: true,
          source: 'dw_langsam_official_text',
          sourceLabel: 'نص DW الرسمي (غير متزامن) — المزامنة التلقائية تحتاج DEEPGRAM_API_KEY على الخادم',
          synced: false,
          segments,
          officialMatched: true,
          textDe: bodyText.slice(0, 4000),
        });
      } catch {
        res.json({
          available: false,
          source: 'dw_langsam_official_text',
          synced: false,
          reason: 'تعذر جلب النص الرسمي الآن — حاول مرة أخرى بعد لحظات.',
        });
      }
      return;
    }

    try {
      const dl = await downloadAudioBounded(audioUrl, MAX_ALIGN_BYTES, 45_000);
      if ('error' in dl) {
        res.json({ available: false, source: 'dw_langsam_synced', reason: dl.error });
        return;
      }
      const dg = await deepgramTranscribe(dl.buffer, dl.mimeType, 110_000);
      if (dg.segments.length === 0 || !dg.textDe.trim()) {
        res.json({ available: false, source: 'dw_langsam_synced', reason: 'لم يتم التعرف على كلام في هذا الملف.' });
        return;
      }
      if (profileId) recordUsage(profileId);

      // Official text (best effort — ASR text remains the honest fallback)
      let officialSentences: string[] = [];
      let officialMatched = false;
      const articleUrl = String(body.articleUrl || '');
      if (/^https:\/\//.test(articleUrl)) {
        const article = await fetchArticleBodyDetailed(articleUrl).catch(() => null);
        const bodyText =
          article && (article.status === 'COMPLETE' || article.status === 'PARTIAL') ? article.textDe : '';
        if (bodyText && bodyText.length > 200) {
          officialSentences = splitSentences(bodyText);
        }
      }
      let segments = dg.segments;
      if (officialSentences.length >= 3) {
        segments = alignOfficialText(dg.segments, officialSentences);
        officialMatched = true;
      }
      segments = mergeKaraokeLines(segments);
      alignCache.set(id, { segments, officialMatched, at: Date.now(), synced: true });
      res.json({
        available: true,
        source: 'dw_langsam_synced',
        sourceLabel: officialMatched ? 'نص DW الرسمي المتزامن مع الصوت' : 'تفريغ صوتي متزامن (Deepgram)',
        synced: true,
        segments,
        officialMatched,
        textDe: dg.textDe.slice(0, 4000),
      });
    } catch (err) {
      res.status(502).json({
        available: false,
        source: 'dw_langsam_synced',
        reason: 'تعذر إنشاء المزامنة الآن — حاول مرة أخرى بعد لحظات.',
        detail: err instanceof Error ? err.message.slice(0, 140) : undefined,
      });
    }
  });

  // ---- Priority B: capture + transcribe a short live window ---------------
  router.post('/api/radio-karaoke/transcribe', async (req, res) => {
    const profileId = getValidatedProfileId(req);
    const body = (req.body || {}) as { streamUrl?: string; seconds?: number };
    const streamUrl = String(body.streamUrl || '').trim();
    const seconds = Math.max(
      MIN_CAPTURE_SECONDS,
      Math.min(MAX_CAPTURE_SECONDS, Math.round(Number(body.seconds) || MAX_CAPTURE_SECONDS))
    );

    if (!/^https:\/\//.test(streamUrl)) {
      res.status(400).json({ error: 'streamUrl is required.', code: 'MISSING_URL' });
      return;
    }
    if (profileId) {
      const rl = rateLimitStatus(profileId, 'capture');
      if (!rl.allowed) {
        res.status(429).json({
          error:
            rl.reason === 'cooldown'
              ? 'لحظات قليلة — محاولة أخرى بعد ثوانٍ.'
              : 'تم الوصول للحد الأقصى للتحويل في هذه الساعة (حماية التكلفة).',
          code: rl.reason === 'cooldown' ? 'COOLDOWN' : 'HOURLY_LIMIT',
          retryAfterMs: rl.retryAfterMs,
        });
        return;
      }
    }

    const captureStartedAt = new Date().toISOString();
    try {
      // 1) Bounded live capture (never hangs: wall-clock + byte capped)
      const window = await readLiveWindow(streamUrl, seconds, MAX_CAPTURE_BYTES);
      if ('error' in window) {
        res.json({ available: false, source: 'live_recognition', reason: window.error, captureStartedAt, captureSeconds: seconds });
        return;
      }

      // 2) Deepgram first (fast, German nova-2, independent of LLM keys)
      let segments: TranscriptSegment[] = [];
      let textDe = '';
      let provider = '';
      let partialRange = false;
      try {
        const dg = await deepgramTranscribe(window.buffer, window.mimeType, 55_000);
        segments = dg.segments;
        textDe = dg.textDe;
        provider = dg.provider;
      } catch {
        // 3) Fall back to the existing multi-provider engine (finite buffer now)
        const result = await transcribeAudioBuffer({
          audioBuffer: window.buffer,
          mimeType: window.mimeType,
          fileName: 'capture.mp3',
        });
        segments = result.segments;
        textDe = result.textDe;
        provider = result.providerName || 'multi-provider';
        partialRange = true;
      }

      if (!textDe.trim() || segments.length === 0) {
        res.json({
          available: false,
          source: 'live_recognition',
          reason: 'لم يتم التعرف على كلام ألماني واضح في هذه اللقطة (قد تكون موسيقى أو فاصل إعلاني).',
          captureStartedAt,
          captureSeconds: seconds,
        });
        return;
      }
      if (profileId) recordUsage(profileId);
      res.json({
        available: true,
        source: 'live_recognition',
        sourceLabel: 'Live-Erkennung (Deepgram)',
        textDe,
        segments: mergeKaraokeLines(segments),
        captureStartedAt,
        captureSeconds: seconds,
        partialRange,
        provider,
      });
    } catch (err) {
      res.status(502).json({
        available: false,
        source: 'live_recognition',
        reason: 'تعذر تحويل لقطة الصوت الآن. جرّب محطة أخرى أو حاول لاحقاً.',
        detail: err instanceof Error ? err.message.slice(0, 140) : undefined,
        captureStartedAt,
      });
    }
  });

  // ---- Priority A2 lookup: provider-supplied timed transcripts --------------
  router.get('/api/radio-karaoke/timed-transcript', async (req, res) => {
    const stationId = String(req.query.stationId || '');
    const provider = TIMED_TRANSCRIPT_PROVIDERS.find((p) => p.stationIds.includes(stationId));
    if (!provider) {
      res.json({ available: false, reason: 'لا يوجد نص مزامَن رسمي لهذه المحطة.' });
      return;
    }
    try {
      const t = await provider.getTimedTranscript();
      if (!t) {
        res.json({ available: false, reason: 'تعذر جلب النص المزامَن حالياً.' });
        return;
      }
      res.json({ available: true, source: 'provider_timed', sourceLabel: 'نص مزامَن من المصدر', segments: t.segments, fetchedAt: t.fetchedAt });
    } catch {
      res.json({ available: false, reason: 'تعذر جلب النص المزامَن حالياً.' });
    }
  });

  return router;
}
