// Spoken captions (speech-synchronized CC) for news studio videos
// ------------------------------------------------------------------
// Publishers don't ship downloadable caption files for these clips, so the
// server produces them itself: ffmpeg extracts clean mono MP3 audio from the
// publisher's own video (progressive MP4 *or* HLS m3u8 — ZDF heute), the MP3
// is chunked with byte-precise offsets (CBR 32 kbps ⇒ exact seconds math),
// each chunk is transcribed through the existing multi-provider engine
// (Gemini → Groq Whisper → OpenAI Whisper → Deepgram), and the merged timed
// segments become CC cues whose on-screen timing matches the ACTUALLY SPOKEN
// narration — not a proportional guess over the article text.
//
// Jobs are serialized (one ffmpeg/ASR pipeline at a time — free Render
// instances), results cached 12 h, and every state is honest: processing /
// queued / unavailable with a reason.

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ffmpegPath from 'ffmpeg-static';
import { transcribeAudioBuffer } from './aiProviders.js';
import { validatePublicHttpUrl } from './transcripts.js';

export interface SpokenCue {
  /** Start time in seconds within the video. */
  t0: number;
  /** End time in seconds. */
  t1: number;
  /** Spoken German text of this cue. */
  de: string;
}

export type SpokenCaptionsState =
  | { status: 'ready'; cues: SpokenCue[]; provider: string }
  | { status: 'processing' }
  | { status: 'queued'; position: number }
  | { status: 'unavailable'; reason: string };

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const AUDIO_BITRATE_BPS = 32_000; // CBR mono — duration = bytes*8/bitrate
const CHUNK_BYTES = 3_400_000; // ~14 min of audio per chunk, below upload limits
const MAX_CHUNKS = 10; // covers ~2.5 h of speech
const FFMPEG_TIMEOUT_MS = 240_000;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CUES = 500;

const cache = new Map<string, { state: SpokenCaptionsState; at: number }>();
const inflight = new Set<string>();
const jobQueue: string[] = [];
let jobActive = false;

/** Only publisher video hosts — the endpoint must never become a proxy. */
const ALLOWED_VIDEO_HOST = /(\.ard-mcdn\.de|adaptive\.tagesschau\.de|\.tagesschau\.de|zdfheute\.de|\.zdf\.de|welt\.de|dw\.com|n-tv\.de)$/i;

export function isAllowedCaptionSource(raw: string): boolean {
  const u = validatePublicHttpUrl(raw);
  return Boolean(u && ALLOWED_VIDEO_HOST.test(u.hostname) && /^https?:$/.test(u.protocol));
}

function cacheKey(url: string): string {
  return url.split('?')[0].toLowerCase();
}

function cacheGet(key: string): SpokenCaptionsState | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.state;
}

function ffmpegBinary(): string | null {
  try {
    return typeof ffmpegPath === 'string' && ffmpegPath.length > 0 ? ffmpegPath : null;
  } catch {
    return null;
  }
}

/** Extract mono 16 kHz CBR-32k MP3 audio from any mp4/HLS video URL. */
async function extractAudio(videoUrl: string, outFile: string): Promise<void> {
  const bin = ffmpegBinary();
  if (!bin) throw new Error('ffmpeg binary unavailable');
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-user_agent',
    UA,
    '-i',
    videoUrl,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    `${Math.round(AUDIO_BITRATE_BPS / 1000)}k`,
    '-f',
    'mp3',
    '-y',
    outFile,
  ];
  await new Promise<void>((resolve, reject) => {
    execFile(
      bin,
      args,
      { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).slice(-300).trim();
          reject(new Error(`ffmpeg: ${msg || err.message}`));
        } else resolve();
      }
    );
  });
}

interface SegmentLike {
  tSec: number;
  endSec?: number;
  textDe: string;
}

/** Collapse whisper segments into caption-sized cues (merge tiny, cap length). */
function toCues(segments: SegmentLike[]): SpokenCue[] {
  const cues: SpokenCue[] = [];
  for (const s of segments) {
    const text = String(s.textDe || '').trim();
    if (!text) continue;
    const t0 = Math.max(0, Number(s.tSec) || 0);
    const t1 = Math.max(t0 + 0.6, Number(s.endSec) || t0 + 2);
    const last = cues[cues.length - 1];
    // Merge fragments shorter than a natural caption (≤3 words) into the previous cue.
    if (last && text.split(/\s+/).length <= 3 && t0 - last.t1 < 1.2) {
      last.de = `${last.de} ${text}`.trim();
      last.t1 = t1;
      continue;
    }
    cues.push({ t0: Math.round(t0 * 10) / 10, t1: Math.round(t1 * 10) / 10, de: text });
    if (cues.length >= MAX_CUES) break;
  }
  return cues;
}

async function processJob(videoUrl: string): Promise<SpokenCaptionsState> {
  const key = cacheKey(videoUrl);
  const dir = path.join(os.tmpdir(), `df-cc-${key.replace(/[^a-z0-9]/gi, '').slice(-40) || 'v'}`);
  const outFile = path.join(dir, 'audio.mp3');
  try {
    await fs.mkdir(dir, { recursive: true });
    await extractAudio(videoUrl, outFile);
    const stat = await fs.stat(outFile);
    if (stat.size < 20_000) {
      return { status: 'unavailable', reason: 'لا يوجد مسار صوتي منطوق داخل هذا الفيديو.' };
    }
    // CBR math: exact second offset for every byte cut.
    const totalDurationSec = (stat.size * 8) / AUDIO_BITRATE_BPS;
    const buffers: Array<{ buf: Buffer; offsetSec: number }> = [];
    const raw = await fs.readFile(outFile);
    for (let i = 0, c = 0; i < raw.length && c < MAX_CHUNKS; i += CHUNK_BYTES, c++) {
      const slice = raw.subarray(i, Math.min(raw.length, i + CHUNK_BYTES));
      if (slice.length < 8_000) break;
      buffers.push({ buf: slice, offsetSec: (i * 8) / AUDIO_BITRATE_BPS });
    }
    const segments: SegmentLike[] = [];
    let provider = '';
    for (let i = 0; i < buffers.length; i++) {
      const out = await transcribeAudioBuffer({
        audioBuffer: buffers[i].buf,
        mimeType: 'audio/mpeg',
        fileName: `cc_${i + 1}.mp3`,
        offsetSec: buffers[i].offsetSec,
      });
      provider = provider || out.providerName || '';
      segments.push(...(out.segments || []));
      if (!out.segments?.length && out.textDe?.trim()) {
        // Provider without segment timing: spread its text across the chunk window.
        const t0 = buffers[i].offsetSec;
        const t1 = Math.min(totalDurationSec, t0 + (buffers[i].buf.length * 8) / AUDIO_BITRATE_BPS);
        segments.push({ tSec: t0, endSec: t1, textDe: out.textDe.trim() });
      }
    }
    const cues = toCues(segments);
    if (cues.length === 0) {
      return { status: 'unavailable', reason: 'تعذر التعرف على كلام منطوق واضح داخل هذا المقطع.' };
    }
    return { status: 'ready', cues, provider };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/GEMINI_API_KEY|GROQ_API_KEY|OPENAI_API_KEY|DEEPGRAM_API_KEY|unconfigured/i.test(msg)) {
      return {
        status: 'unavailable',
        reason: 'التفريغ الصوتي يتطلب ضبط مفتاح مزود على الخادم.',
      };
    }
    return { status: 'unavailable', reason: `تعذر تحليل الكلام المنطوق: ${msg.slice(0, 120)}` };
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function pumpQueue(): void {
  if (jobActive || jobQueue.length === 0) return;
  const url = jobQueue.shift() as string;
  jobActive = true;
  processJob(url)
    .then((state) => {
      cache.set(cacheKey(url), { state, at: Date.now() });
    })
    .catch((e) => {
      cache.set(cacheKey(url), {
        state: { status: 'unavailable', reason: e instanceof Error ? e.message.slice(0, 120) : 'خطأ' },
        at: Date.now(),
      });
    })
    .finally(() => {
      jobActive = false;
      inflight.delete(cacheKey(url));
      pumpQueue();
    });
}

/** Public API — never throws, never blocks: returns the current honest state. */
export function getSpokenCaptions(videoUrl: string): SpokenCaptionsState {
  if (!isAllowedCaptionSource(videoUrl)) {
    return { status: 'unavailable', reason: 'مصدر الفيديو غير مسموح للتفريغ الصوتي.' };
  }
  const key = cacheKey(videoUrl);
  const cached = cacheGet(key);
  if (cached) return cached;
  if (!ffmpegBinary()) {
    return { status: 'unavailable', reason: 'محرك استخراج الصوت غير متاح على هذا الخادم.' };
  }
  if (inflight.has(key)) {
    const pos = jobQueue.indexOf(key);
    return pos >= 0 ? { status: 'queued', position: pos + 1 } : { status: 'processing' };
  }
  inflight.add(key);
  cache.set(key, { state: { status: 'processing' }, at: Date.now() });
  jobQueue.push(key);
  pumpQueue();
  return { status: 'processing' };
}

/** Debug counters (wired into /api/debug/tsvideo-style introspection if needed). */
export const spokenCaptionsDebug = {
  get size() {
    return cache.size;
  },
  get queue() {
    return jobQueue.length;
  },
};
